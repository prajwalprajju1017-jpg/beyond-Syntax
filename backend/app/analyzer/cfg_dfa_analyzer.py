"""Layer 2 (Control Flow) & Layer 3 (Data Flow) General-Purpose Python Logical Analyzer."""
from __future__ import annotations

import ast
from typing import Any

from app.analyzer.models import QuickFixProposal, SuggestionAlternative, UniversalDiagnostic


def _line_str(source_lines: list[str], ln: int) -> str:
    return source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""


def _make_fix(
    title: str,
    line: int,
    col: int,
    end_col: int,
    raw_line: str,
    old_expr: str,
    replacement: str,
) -> QuickFixProposal | None:
    if not raw_line or old_expr not in raw_line:
        return None
    after_ln = raw_line[: col - 1] + replacement + raw_line[end_col - 1 :]
    if after_ln == raw_line:
        after_ln = raw_line.replace(old_expr, replacement, 1)
    if after_ln == raw_line:
        return None
    return QuickFixProposal(
        title=title,
        line=line,
        column=col,
        endLine=line,
        endColumn=end_col,
        beforeCode=raw_line,
        afterCode=after_ln,
        replacementText=replacement,
    )


def _extract_names_in_expr(node: ast.AST) -> set[str]:
    return {n.id for n in ast.walk(node) if isinstance(n, ast.Name)}


def _extract_assigned_names(stmts: list[ast.stmt]) -> set[str]:
    written: set[str] = set()
    for st in stmts:
        for n in ast.walk(st):
            if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store):
                written.add(n.id)
            elif isinstance(n, ast.AugAssign) and isinstance(n.target, ast.Name):
                written.add(n.target.id)
    return written


def _has_loop_exit(stmts: list[ast.stmt]) -> bool:
    for st in stmts:
        for n in ast.walk(st):
            if isinstance(n, (ast.Break, ast.Return, ast.Raise)):
                return True
    return False


def analyze_cfg_and_dataflow(
    tree: ast.AST,
    source_lines: list[str],
    has_requirements: bool = False,
) -> tuple[list[UniversalDiagnostic], dict[str, Any]]:
    """Run general-purpose AST/CFG/DFA passes and return (diagnostics, summary_metadata)."""
    diagnostics: list[UniversalDiagnostic] = []
    cfg_summary: dict[str, Any] = {
        "functions": [],
        "loops": 0,
        "branches": 0,
        "trackedVariables": [],
        "patternsObserved": [],
    }

    def _analyze_block(
        stmts: list[ast.stmt],
        parent_inits: dict[str, Any],
        seq_lengths: dict[str, int],
        in_function: str | None = None,
    ) -> None:
        local_inits = dict(parent_inits)
        local_seqs = dict(seq_lengths)

        for idx, st in enumerate(stmts):
            following_reads: set[str] = set()
            for later in stmts[idx + 1 :]:
                following_reads |= {
                    n.id for n in ast.walk(later) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load)
                }

            if isinstance(st, ast.Assign) and len(st.targets) == 1 and isinstance(st.targets[0], ast.Name):
                vname = st.targets[0].id
                if isinstance(st.value, ast.Constant) and not isinstance(st.value.value, bool) and isinstance(st.value.value, (int, float)):
                    local_inits[vname] = st.value.value
                elif isinstance(st.value, ast.Constant) and isinstance(st.value.value, bool):
                    local_inits[vname] = st.value.value
                elif isinstance(st.value, (ast.List, ast.Tuple, ast.Set)):
                    local_seqs[vname] = len(st.value.elts)

            # Recurse into functions with parameter names tracked cleanly
            if isinstance(st, ast.FunctionDef):
                cfg_summary["functions"].append(st.name)
                fn_inits: dict[str, Any] = {}
                fn_seqs: dict[str, int] = dict(local_seqs)
                _analyze_block(st.body, fn_inits, fn_seqs, in_function=st.name)
                diagnostics.extend(_check_function_cfg(st, source_lines))
                continue

            if isinstance(st, ast.ClassDef):
                _analyze_block(st.body, {}, local_seqs, in_function=None)
                continue

            if isinstance(st, ast.If):
                cfg_summary["branches"] += 1
                _analyze_block(st.body, local_inits, local_seqs, in_function=in_function)
                _analyze_block(st.orelse, local_inits, local_seqs, in_function=in_function)
                continue

            if isinstance(st, ast.For):
                cfg_summary["loops"] += 1
                iter_target = st.target.id if isinstance(st.target, ast.Name) else None

                # DFA 1: Conditional Boolean flag overwritten in BOTH if and else inside loop without break/return
                for inner in st.body:
                    if isinstance(inner, ast.If) and inner.orelse and len(inner.body) >= 1:
                        # Skip chained elif unless leaf assignment exists; check direct if/else flag toggle
                        body_bools: dict[str, tuple[bool, ast.Assign]] = {}
                        else_bools: dict[str, tuple[bool, ast.Assign]] = {}
                        for b_st in inner.body:
                            if (
                                isinstance(b_st, ast.Assign)
                                and len(b_st.targets) == 1
                                and isinstance(b_st.targets[0], ast.Name)
                                and isinstance(b_st.value, ast.Constant)
                                and isinstance(b_st.value.value, bool)
                            ):
                                body_bools[b_st.targets[0].id] = (b_st.value.value, b_st)
                        for e_st in inner.orelse:
                            if (
                                isinstance(e_st, ast.Assign)
                                and len(e_st.targets) == 1
                                and isinstance(e_st.targets[0], ast.Name)
                                and isinstance(e_st.value, ast.Constant)
                                and isinstance(e_st.value.value, bool)
                            ):
                                else_bools[e_st.targets[0].id] = (e_st.value.value, e_st)

                        has_exit_in_if = _has_loop_exit(inner.body) or _has_loop_exit(inner.orelse)
                        for flag_name, (b_val, b_assign) in body_bools.items():
                            if (
                                flag_name in else_bools
                                and else_bools[flag_name][0] != b_val
                                and flag_name in local_inits
                                and isinstance(local_inits[flag_name], bool)
                                and not has_exit_in_if
                            ):
                                e_val, e_assign = else_bools[flag_name]
                                e_ln = e_assign.lineno
                                raw_e = _line_str(source_lines, e_ln)
                                init_bool = local_inits[flag_name]
                                cfg_summary["patternsObserved"].append("loop_flag_overwrite")
                                # Identify which branch resets back to the pre-loop default
                                reset_branch_assign = e_assign if e_val == init_bool else b_assign
                                r_ln = reset_branch_assign.lineno
                                r_raw = _line_str(source_lines, r_ln)
                                diagnostics.append(UniversalDiagnostic(
                                    id=f"dfa-flag-overwrite-{r_ln}",
                                    errorType="Logical Error",
                                    category="Logical Error",
                                    severity="potential_issue",
                                    priority=3,
                                    source="static_analyzer",
                                    line=r_ln,
                                    column=reset_branch_assign.col_offset + 1,
                                    endLine=r_ln,
                                    endColumn=len(r_raw) + 1,
                                    actualEvidence=f"'{flag_name}' is initialized to {init_bool} before the loop, then set to {b_val} in 'if' and overwritten to {e_val} in 'else' on line {r_ln} without breaking.",
                                    codeLine=r_raw,
                                    incorrectToken=f"{flag_name} = {e_val if e_val == init_bool else b_val}",
                                    suggestedCorrection=(
                                        f"Remove the resetting branch assigning '{flag_name} = {init_bool}' (and stop early with 'break' when {flag_name} becomes {not init_bool})."
                                    ),
                                    actualBehaviour=f"Each loop iteration resets '{flag_name}', so its final value only reflects the last iteration instead of all iterations.",
                                    expectedBehaviour=(
                                        "Preserve detection across earlier iterations without resetting the flag on subsequent iterations."
                                        if has_requirements
                                        else None
                                    ),
                                    confidence=0.92,
                                    confidenceLabel="high",
                                    contextualAnalysis=(
                                        f"Control-flow analysis detected that '{flag_name}' starts as {init_bool} before the loop, "
                                        f"but assigning both True and False in if/else without 'break' causes later iterations to overwrite earlier results."
                                    ),
                                    statusBadge="Potential Logical Issue",
                                ))

                # DFA 2: Extremum (min/max) pattern check:
                # e.g. `maximum = 0; for n in numbers: if n < maximum: maximum = n`
                for inner in st.body:
                    if (
                        isinstance(inner, ast.If)
                        and isinstance(inner.test, ast.Compare)
                        and len(inner.test.ops) == 1
                        and len(inner.test.comparators) == 1
                        and len(inner.body) == 1
                        and isinstance(inner.body[0], ast.Assign)
                        and len(inner.body[0].targets) == 1
                        and isinstance(inner.body[0].targets[0], ast.Name)
                    ):
                        tracked = inner.body[0].targets[0].id
                        op = inner.test.ops[0]
                        lhs_n = inner.test.left.id if isinstance(inner.test.left, ast.Name) else None
                        rhs_n = inner.test.comparators[0].id if isinstance(inner.test.comparators[0], ast.Name) else None
                        op_str = None
                        if lhs_n == iter_target and rhs_n == tracked:
                            if isinstance(op, (ast.Lt, ast.LtE)):
                                op_str = "<"
                            elif isinstance(op, (ast.Gt, ast.GtE)):
                                op_str = ">"
                        elif lhs_n == tracked and rhs_n == iter_target:
                            if isinstance(op, (ast.Gt, ast.GtE)):
                                op_str = "<"  # `maximum > n` picks smaller n
                            elif isinstance(op, (ast.Lt, ast.LtE)):
                                op_str = ">"  # `minimum < n` picks larger n

                        if op_str in {"<", ">"} and tracked in local_inits:
                            init_v = local_inits[tracked]
                            low_name = tracked.lower()
                            wants_max = any(k in low_name for k in ("max", "largest", "highest", "biggest"))
                            wants_min = any(k in low_name for k in ("min", "smallest", "lowest"))
                            ln = inner.lineno
                            raw_ln = _line_str(source_lines, ln)
                            cmp_src = ast.unparse(inner.test)
                            col = inner.test.col_offset + 1
                            end_col = (getattr(inner.test, "end_col_offset", None) or (col + len(cmp_src) - 1)) + 1

                            if (wants_max and op_str == "<") or (wants_min and op_str == ">"):
                                cfg_summary["patternsObserved"].append("reversed_extremum_comparison")
                                expected_op = ">" if wants_max else "<"
                                fixed_cmp = (
                                    f"{lhs_n} {expected_op} {rhs_n}"
                                    if lhs_n == iter_target
                                    else f"{rhs_n} {expected_op} {lhs_n}"
                                )
                                qf = _make_fix(
                                    title=f"Flip comparison to '{fixed_cmp}'",
                                    line=ln,
                                    col=col,
                                    end_col=min(len(raw_ln) + 1, end_col),
                                    raw_line=raw_ln,
                                    old_expr=cmp_src,
                                    replacement=fixed_cmp,
                                ) if has_requirements else None
                                diagnostics.append(UniversalDiagnostic(
                                    id=f"dfa-extremum-cmp-{ln}",
                                    errorType="Logical Error",
                                    category="Logical Error",
                                    severity="potential_issue",
                                    priority=3,
                                    source="static_analyzer",
                                    line=ln,
                                    column=col,
                                    endLine=ln,
                                    endColumn=min(len(raw_ln) + 1, end_col),
                                    actualEvidence=(
                                        f"Variable '{tracked}' uses '{cmp_src}', which updates '{tracked}' when a "
                                        f"{'smaller' if op_str == '<' else 'larger'} value is seen, and is initialized to {init_v}."
                                    ),
                                    codeLine=raw_ln,
                                    incorrectToken=cmp_src,
                                    suggestedCorrection=(
                                        fixed_cmp
                                        if has_requirements
                                        else f"Confirm whether '{tracked}' is intended to track the maximum ('>') or minimum ('<'), and initialize from the first element instead of {init_v}."
                                    ),
                                    actualBehaviour=f"Selects {'smaller' if op_str == '<' else 'larger'} elements relative to {init_v} rather than {'maximum' if wants_max else 'minimum'}.",
                                    expectedBehaviour=f"Compare using '{expected_op}' against all elements in the collection." if has_requirements else None,
                                    confidence=0.90 if has_requirements else 0.78,
                                    confidenceLabel="high" if has_requirements else "moderate",
                                    contextualAnalysis=(
                                        f"Data-flow analysis shows '{tracked}' (named for {'maximum' if wants_max else 'minimum'}) is updated on '{cmp_src}' (the opposite direction) "
                                        f"and initialized to constant {init_v}."
                                    ),
                                    quickFix=qf,
                                    statusBadge="Potential Logical Issue",
                                ))
                            elif init_v == 0 and isinstance(st.iter, ast.Name):
                                seq_n = st.iter.id
                                cfg_summary["patternsObserved"].append("zero_initialized_extremum")
                                diagnostics.append(UniversalDiagnostic(
                                    id=f"dfa-extremum-init-{ln}",
                                    errorType="Extremum Initialisation Edge-Case Risk",
                                    category="Logical Error",
                                    severity="potential_issue",
                                    priority=3,
                                    source="static_analyzer",
                                    line=ln,
                                    column=col,
                                    endLine=ln,
                                    endColumn=len(raw_ln) + 1,
                                    actualEvidence=f"'{tracked}' starts at 0 and only updates when '{cmp_src}'.",
                                    codeLine=raw_ln,
                                    incorrectToken=f"{tracked} = 0",
                                    suggestedCorrection=f"Initialize '{tracked} = {seq_n}[0]' (guarded if {seq_n} may be empty).",
                                    actualBehaviour=f"If all values in '{seq_n}' are {'positive' if op_str == '<' else 'negative'}, '{tracked}' remains 0.",
                                    confidence=0.83,
                                    confidenceLabel="moderate",
                                    contextualAnalysis=f"Initializing an extremum tracker to literal 0 fails on inputs whose values are all on the other side of 0.",
                                    statusBadge="Potential Logical Issue",
                                ))

                # DFA 3: Scalar overwrite inside loop when pre-initialized to 0 before loop & read after loop
                if iter_target:
                    for inner in st.body:
                        if (
                            isinstance(inner, ast.Assign)
                            and len(inner.targets) == 1
                            and isinstance(inner.targets[0], ast.Name)
                        ):
                            vname = inner.targets[0].id
                            rhs_names = _extract_names_in_expr(inner.value)
                            if (
                                vname in local_inits
                                and isinstance(local_inits[vname], (int, float))
                                and local_inits[vname] in (0, 0.0, 1, 1.0)
                                and vname not in rhs_names
                                and vname in following_reads
                                and iter_target in rhs_names
                            ):
                                ln = inner.lineno
                                raw_ln = _line_str(source_lines, ln)
                                rhs_src = ast.unparse(inner.value)
                                is_mult = local_inits[vname] == 1 and "*" in raw_ln
                                op_s = "*=" if is_mult else "+="
                                replacement = f"{vname} {op_s} {rhs_src}"
                                col = inner.col_offset + 1
                                end_col = len(raw_ln) + 1
                                cfg_summary["patternsObserved"].append("loop_accumulator_overwrite")
                                qf = _make_fix(
                                    title=f"Accumulate instead of overwriting: '{replacement}'",
                                    line=ln,
                                    col=col,
                                    end_col=end_col,
                                    raw_line=raw_ln,
                                    old_expr=raw_ln.strip(),
                                    replacement=replacement,
                                ) if has_requirements else None
                                diagnostics.append(UniversalDiagnostic(
                                    id=f"dfa-overwrite-{ln}-{vname}",
                                    errorType="Logical Error",
                                    category="Logical Error",
                                    severity="potential_issue",
                                    priority=3,
                                    source="static_analyzer",
                                    line=ln,
                                    column=col,
                                    endLine=ln,
                                    endColumn=end_col,
                                    actualEvidence=f"'{raw_ln.strip()}' reassigns '{vname}' directly inside the loop without referencing '{vname}', overwriting prior iterations.",
                                    codeLine=raw_ln,
                                    incorrectToken=raw_ln.strip(),
                                    suggestedCorrection=(
                                        replacement
                                        if has_requirements
                                        else f"If accumulation was intended, use '{replacement}' instead of overwriting '{vname}'."
                                    ),
                                    actualBehaviour=f"'{vname}' retains only the value from the final loop iteration.",
                                    expectedBehaviour=f"Combine each iteration's value into '{vname}' across the loop." if has_requirements else None,
                                    confidence=0.89 if has_requirements else 0.79,
                                    confidenceLabel="high" if has_requirements else "moderate",
                                    contextualAnalysis=f"Data-flow analysis shows '{vname}' was initialized to {local_inits[vname]} before the loop, unconditionally overwritten with '=' on line {ln}, and read after the loop.",
                                    quickFix=qf,
                                    statusBadge="Potential Logical Issue",
                                ))

                _analyze_block(st.body, local_inits, local_seqs, in_function=in_function)
                _analyze_block(st.orelse, local_inits, local_seqs, in_function=in_function)
                continue

            if isinstance(st, ast.While):
                cfg_summary["loops"] += 1
                # CFG/DFA: While loop whose non-constant test variables are never written in body
                test_vars = {
                    n.id
                    for n in ast.walk(st.test)
                    if isinstance(n, ast.Name) and n.id not in {"True", "False", "len", "int", "str"}
                }
                written_in_body = _extract_assigned_names(st.body)
                if test_vars and not (test_vars & written_in_body) and not _has_loop_exit(st.body):
                    ln = st.lineno
                    raw_ln = _line_str(source_lines, ln)
                    test_src = ast.unparse(st.test)
                    cfg_summary["patternsObserved"].append("while_missing_state_update")
                    diagnostics.append(UniversalDiagnostic(
                        id=f"cfg-while-update-{ln}",
                        errorType="Missing Loop Update / Infinite-Loop Risk",
                        category="Logical Error",
                        severity="potential_issue",
                        priority=3,
                        source="static_analyzer",
                        line=ln,
                        column=st.col_offset + 1,
                        endLine=ln,
                        endColumn=len(raw_ln) + 1,
                        actualEvidence=f"While condition '{test_src}' depends on ({', '.join(sorted(test_vars))}), which is never updated inside the loop body.",
                        codeLine=raw_ln,
                        incorrectToken=test_src,
                        suggestedCorrection=f"Update {', '.join(sorted(test_vars))} inside the loop or add a termination condition.",
                        actualBehaviour="The loop condition never changes state, creating an infinite loop risk whenever entered.",
                        confidence=0.90,
                        confidenceLabel="high",
                        contextualAnalysis=f"None of the condition variables ({', '.join(sorted(test_vars))}) are modified in the loop body, and no break/return statement exits the loop.",
                        statusBadge="Potential Logical Issue",
                    ))
                _analyze_block(st.body, local_inits, local_seqs, in_function=in_function)
                _analyze_block(st.orelse, local_inits, local_seqs, in_function=in_function)
                continue

        # Slice prefix self-comparison anomaly (`expr == expr[:1]`, `expr == expr[0:1]`, empty slices `arr[1:1]`)
        for st in stmts:
            for node in ast.walk(st):
                if (
                    isinstance(node, ast.Compare)
                    and len(node.ops) == 1
                    and isinstance(node.ops[0], (ast.Eq, ast.NotEq))
                    and len(node.comparators) == 1
                ):
                    left_n, right_n = node.left, node.comparators[0]
                    # Detect `x == x[:1]` or `x[:1] == x` (comparing full string/sequence to a 1-element slice of itself)
                    for full_candidate, slice_candidate in ((left_n, right_n), (right_n, left_n)):
                        if (
                            isinstance(slice_candidate, ast.Subscript)
                            and isinstance(slice_candidate.slice, ast.Slice)
                            and ast.unparse(full_candidate) == ast.unparse(slice_candidate.value)
                        ):
                            sl = slice_candidate.slice
                            is_single_prefix = (
                                sl.lower is None
                                and isinstance(sl.upper, ast.Constant)
                                and sl.upper.value == 1
                                and sl.step is None
                            )
                            is_zero_prefix = (
                                isinstance(sl.lower, ast.Constant)
                                and sl.lower.value == 0
                                and isinstance(sl.upper, ast.Constant)
                                and sl.upper.value == 1
                                and sl.step is None
                            )
                            if is_single_prefix or is_zero_prefix:
                                ln = node.lineno
                                raw_ln = _line_str(source_lines, ln)
                                target_s = ast.unparse(full_candidate)
                                bad_slice = ast.unparse(slice_candidate)
                                rev_slice = f"{target_s}[::-1]"
                                col = slice_candidate.col_offset + 1
                                end_col = (getattr(slice_candidate, "end_col_offset", None) or (col + len(bad_slice) - 1)) + 1
                                cfg_summary["patternsObserved"].append("single_char_slice_comparison")
                                qf = _make_fix(
                                    title=f"Reverse entire sequence with '{rev_slice}'",
                                    line=ln,
                                    col=col,
                                    end_col=min(len(raw_ln) + 1, end_col),
                                    raw_line=raw_ln,
                                    old_expr=bad_slice,
                                    replacement=rev_slice,
                                ) if has_requirements else None
                                diagnostics.append(UniversalDiagnostic(
                                    id=f"dfa-slice-cmp-{ln}-{col}",
                                    errorType="Logical Error",
                                    category="Logical Error",
                                    severity="potential_issue",
                                    priority=3,
                                    source="static_analyzer",
                                    line=ln,
                                    column=col,
                                    endLine=ln,
                                    endColumn=min(len(raw_ln) + 1, end_col),
                                    actualEvidence=f"Comparison '{ast.unparse(node)}' compares full sequence '{target_s}' against 1-element slice '{bad_slice}'.",
                                    codeLine=raw_ln,
                                    incorrectToken=bad_slice,
                                    suggestedCorrection=(
                                        rev_slice
                                        if has_requirements
                                        else f"Check slice syntax: '{bad_slice}' takes only index 0. Did you mean '{rev_slice}' to reverse or a different slice?"
                                    ),
                                    actualBehaviour=f"'{bad_slice}' extracts only the first element/character of '{target_s}', so equality holds only when length <= 1.",
                                    expectedBehaviour="Compare full sequence symmetry/reversal if checking palindromic or reversed equality." if has_requirements else None,
                                    confidence=0.90 if has_requirements else 0.80,
                                    confidenceLabel="high" if has_requirements else "moderate",
                                    contextualAnalysis=(
                                        f"In Python slicing syntax `[start:stop:step]`, `[:1]` slices up to index 1 (just the first item), "
                                        f"whereas `[::-1]` steps backward by -1 to reverse the entire sequence."
                                    ),
                                    quickFix=qf,
                                    statusBadge="Potential Logical Issue",
                                ))

        cfg_summary["trackedVariables"] = sorted(set(cfg_summary["trackedVariables"]) | set(local_inits.keys()))

    _analyze_block(getattr(tree, "body", []), {}, {})
    return diagnostics, cfg_summary


def _check_function_cfg(fn: ast.FunctionDef, source_lines: list[str]) -> list[UniversalDiagnostic]:
    """Check function-level CFG properties: mixed return paths & unguarded self-recursion."""
    diags: list[UniversalDiagnostic] = []

    def _definitely_returns(stmts: list[ast.stmt]) -> bool:
        for st in stmts:
            if isinstance(st, (ast.Return, ast.Raise)):
                return True
            if isinstance(st, ast.If) and st.orelse:
                if _definitely_returns(st.body) and _definitely_returns(st.orelse):
                    return True
        return False

    has_value_return = any(
        isinstance(n, ast.Return) and n.value is not None for n in ast.walk(fn)
    )
    if has_value_return and not _definitely_returns(fn.body):
        ln = fn.lineno
        raw_ln = _line_str(source_lines, ln)
        diags.append(UniversalDiagnostic(
            id=f"cfg-missing-return-{ln}-{fn.name}",
            errorType="Missing Return Path",
            category="Logical Error",
            severity="potential_issue",
            priority=3,
            source="static_analyzer",
            line=ln,
            column=fn.col_offset + 1,
            endLine=ln,
            endColumn=len(raw_ln) + 1,
            actualEvidence=f"Function '{fn.name}' returns a value on some paths, but can reach the end without returning (implicitly returns None).",
            codeLine=raw_ln,
            incorrectToken=f"def {fn.name}(...)",
            suggestedCorrection=f"Add an explicit 'return' statement for all execution paths in '{fn.name}'.",
            actualBehaviour=f"When conditional branches inside '{fn.name}' do not execute a return, Python returns None.",
            confidence=0.84,
            confidenceLabel="moderate",
            contextualAnalysis=f"Control-flow analysis found both value-returning branches and a fall-through exit path inside '{fn.name}'.",
            statusBadge="Potential Logical Issue",
        ))

    # Unguarded self-recursion check: calls `fn.name(...)` unconditionally with no base-case `return` before it
    for st in fn.body:
        if isinstance(st, ast.If):
            # Has conditional guard before direct statements
            if any(isinstance(n, (ast.Return, ast.Break)) for n in ast.walk(st)):
                break
        calls_self = any(
            isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == fn.name
            for n in ast.walk(st)
        )
        if calls_self:
            ln = st.lineno
            raw_ln = _line_str(source_lines, ln)
            diags.append(UniversalDiagnostic(
                id=f"cfg-unguarded-rec-{ln}",
                errorType="Missing Base Case in Recursion",
                category="Logical Error",
                severity="potential_issue",
                priority=3,
                source="static_analyzer",
                line=ln,
                column=st.col_offset + 1,
                endLine=ln,
                endColumn=len(raw_ln) + 1,
                actualEvidence=f"Function '{fn.name}' invokes itself recursively on line {ln} before any base-case 'if' return guard.",
                codeLine=raw_ln,
                incorrectToken=raw_ln.strip(),
                suggestedCorrection=f"Add a base-case termination check ('if ...: return ...') before calling '{fn.name}()'.",
                actualBehaviour="Unconditional self-recursion leads to infinite calls until RecursionError.",
                confidence=0.91,
                confidenceLabel="high",
                contextualAnalysis=f"Every recursive function needs an explicit base case reached before the recursive call.",
                statusBadge="Potential Logical Issue",
            ))
            break
        if isinstance(st, ast.Return):
            break

    return diags
