"""Evidence-grounded multi-layer logical analyzer orchestrating AST, CFG/DFA, and output comparison."""
from __future__ import annotations

import ast
from typing import Any

from app.analyzer.cfg_dfa_analyzer import analyze_cfg_and_dataflow
from app.analyzer.models import QuickFixProposal, SuggestionAlternative, UniversalDiagnostic


def _outputs_match(actual: str, expected: str) -> bool:
    norm_actual = "\n".join(line.rstrip() for line in actual.strip().splitlines())
    norm_expected = "\n".join(line.rstrip() for line in expected.strip().splitlines())
    if norm_actual == norm_expected:
        return True
    if "\n" not in norm_actual and "\n" not in norm_expected and ":" not in norm_expected and ":" in norm_actual:
        trailing = norm_actual.split(":")[-1].strip()
        if trailing == norm_expected:
            return True
    try:
        if ":" not in norm_expected and abs(float(norm_actual.split(":")[-1].strip()) - float(norm_expected)) < 1e-6:
            return True
    except ValueError:
        pass
    return False


def _display_actual_for_expected(actual: str, expected: str) -> str:
    norm_actual = actual.strip()
    norm_expected = expected.strip()
    if "\n" not in norm_actual and "\n" not in norm_expected and ":" not in norm_expected and ":" in norm_actual:
        return norm_actual.split(":")[-1].strip()
    return norm_actual


def _make_quick_fix(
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


def analyze_logic(
    tree: ast.AST,
    source_lines: list[str],
    actual_output: str | None = None,
    expected_output: str | None = None,
    problem_description: str | None = None,
) -> tuple[list[UniversalDiagnostic], dict[str, Any]]:
    diagnostics: list[UniversalDiagnostic] = []
    has_requirements = bool(
        (expected_output and expected_output.strip())
        or (problem_description and problem_description.strip())
    )

    # Layer 2 & Layer 3: Control-Flow and Data-Flow analysis
    cfg_diags, cfg_summary = analyze_cfg_and_dataflow(
        tree, source_lines, has_requirements=has_requirements
    )
    diagnostics.extend(cfg_diags)

    # Track sequences, accumulators & initializations across module + functions for formula/math checks
    seq_lengths: dict[str, int] = {}
    seq_vars: set[str] = set()
    summed_from_seq: dict[str, str] = {}
    init_values: dict[str, Any] = {}
    divisor_findings: list[UniversalDiagnostic] = []

    def _collect_facts(node_list: list[ast.stmt]) -> None:
        for st in node_list:
            if isinstance(st, ast.FunctionDef):
                for arg in st.args.args:
                    seq_vars.add(arg.arg)
                _collect_facts(st.body)
            elif isinstance(st, ast.Assign):
                for tgt in st.targets:
                    if isinstance(tgt, ast.Name):
                        if isinstance(st.value, (ast.List, ast.Tuple, ast.Set)):
                            seq_lengths[tgt.id] = len(st.value.elts)
                            seq_vars.add(tgt.id)
                        elif isinstance(st.value, ast.Constant) and not isinstance(st.value.value, bool) and isinstance(st.value.value, (int, float)):
                            init_values[tgt.id] = st.value.value
                        elif (
                            isinstance(st.value, ast.Call)
                            and isinstance(st.value.func, ast.Name)
                            and st.value.func.id == "sum"
                            and len(st.value.args) == 1
                            and isinstance(st.value.args[0], ast.Name)
                        ):
                            summed_from_seq[tgt.id] = st.value.args[0].id
                            seq_vars.add(st.value.args[0].id)
            elif isinstance(st, ast.For):
                seq_name: str | None = None
                if isinstance(st.iter, ast.Name):
                    seq_name = st.iter.id
                elif (
                    isinstance(st.iter, ast.Call)
                    and isinstance(st.iter.func, ast.Name)
                    and st.iter.func.id == "range"
                ):
                    for arg in st.iter.args:
                        if (
                            isinstance(arg, ast.Call)
                            and isinstance(arg.func, ast.Name)
                            and arg.func.id == "len"
                            and len(arg.args) == 1
                            and isinstance(arg.args[0], ast.Name)
                        ):
                            seq_name = arg.args[0].id
                if seq_name:
                    seq_vars.add(seq_name)
                    for inner in st.body:
                        if isinstance(inner, ast.AugAssign) and isinstance(inner.target, ast.Name) and isinstance(inner.op, ast.Add):
                            summed_from_seq[inner.target.id] = seq_name
                        elif (
                            isinstance(inner, ast.Assign)
                            and len(inner.targets) == 1
                            and isinstance(inner.targets[0], ast.Name)
                            and isinstance(inner.value, ast.BinOp)
                            and isinstance(inner.value.op, ast.Add)
                            and isinstance(inner.value.left, ast.Name)
                            and inner.value.left.id == inner.targets[0].id
                        ):
                            summed_from_seq[inner.targets[0].id] = seq_name

    _collect_facts(getattr(tree, "body", []))

    # 1. Mathematical formula check: hardcoded divisor on accumulated collection sum (`total / 4` when `len(scores) == 5`)
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.BinOp)
            and isinstance(node.op, (ast.Div, ast.FloorDiv))
            and isinstance(node.left, ast.Name)
            and isinstance(node.right, ast.Constant)
            and isinstance(node.right.value, (int, float))
            and not isinstance(node.right.value, bool)
            and node.right.value > 0
            and node.left.id in summed_from_seq
        ):
            acc_var = node.left.id
            seq_var = summed_from_seq[acc_var]
            divisor = node.right.value
            known_len = seq_lengths.get(seq_var)
            if known_len is not None and divisor == known_len:
                continue

            ln = node.lineno
            raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
            expr_src = ast.unparse(node)
            op_str = "/" if isinstance(node.op, ast.Div) else "//"
            suggested_expr = f"{acc_var} {op_str} len({seq_var})"
            col = node.col_offset + 1
            end_col = (getattr(node, "end_col_offset", None) or (col + len(expr_src) - 1)) + 1

            if known_len is not None:
                analysis = (
                    f"The program accumulates '{acc_var}' over '{seq_var}' ({known_len} elements), "
                    f"but divides by hardcoded {divisor} instead of len({seq_var}) ({known_len})."
                )
                conf = 0.94
                conf_label = "high"
            else:
                analysis = (
                    f"'{acc_var}' accumulates elements from '{seq_var}', but divides by constant {divisor}. "
                    f"Dividing by len({seq_var}) prevents mismatch if the collection size differs from {divisor}."
                )
                conf = 0.80
                conf_label = "moderate"

            qf = (
                _make_quick_fix(
                    title=f"Replace '{expr_src}' with '{suggested_expr}'",
                    line=ln,
                    col=col,
                    end_col=min(len(raw_line) + 1, end_col),
                    raw_line=raw_line,
                    old_expr=expr_src,
                    replacement=suggested_expr,
                )
                if has_requirements or known_len is not None
                else None
            )
            diag = UniversalDiagnostic(
                id=f"logic-divisor-{ln}-{col}",
                errorType="Logical Error",
                category="Logical Error",
                severity="potential_issue",
                priority=3,
                source="static_analyzer",
                line=ln,
                column=col,
                endLine=ln,
                endColumn=min(len(raw_line) + 1, end_col),
                actualEvidence=f"Expression '{expr_src}' divides accumulated '{acc_var}' by hardcoded {divisor} while '{seq_var}' has {known_len if known_len is not None else 'variable'} element(s).",
                codeLine=raw_line,
                incorrectToken=expr_src,
                suggestedCorrection=suggested_expr,
                actualBehaviour=f"Divides total by {divisor} instead of element count.",
                expectedBehaviour=f"Divide by len({seq_var}) when computing the mean over all elements." if has_requirements else None,
                confidence=conf,
                confidenceLabel=conf_label,
                contextualAnalysis=analysis,
                alternatives=([SuggestionAlternative(replacement=suggested_expr, confidence=conf, reason=f"Divide by len({seq_var}) so divisor matches collection size.", quickFix=qf)] if qf else []),
                quickFix=qf,
                statusBadge="POTENTIAL LOGICAL ISSUE",
            )
            divisor_findings.append(diag)
            diagnostics.append(diag)

    # 2. Operator precedence bug (`average = a + b / 2` -> `(a + b) / 2`)
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.Assign)
            and len(node.targets) == 1
            and isinstance(node.targets[0], ast.Name)
            and isinstance(node.value, ast.BinOp)
            and isinstance(node.value.op, ast.Add)
            and isinstance(node.value.right, ast.BinOp)
            and isinstance(node.value.right.op, ast.Div)
            and isinstance(node.value.right.right, ast.Constant)
            and node.value.right.right.value == 2
        ):
            target_name = node.targets[0].id.lower()
            if any(k in target_name for k in ("avg", "average", "mean", "mid")):
                ln = node.lineno
                raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                expr_src = ast.unparse(node.value)
                lhs_src = ast.unparse(node.value.left)
                rhs_num = ast.unparse(node.value.right.left)
                suggested_expr = f"({lhs_src} + {rhs_num}) / 2"
                col = node.value.col_offset + 1
                end_col = (getattr(node.value, "end_col_offset", None) or (col + len(expr_src) - 1)) + 1
                qf = _make_fix(
                    title=f"Group addition before dividing: {suggested_expr}",
                    line=ln,
                    col=col,
                    end_col=min(len(raw_line) + 1, end_col),
                    raw_line=raw_line,
                    old_expr=expr_src,
                    replacement=suggested_expr,
                )
                diagnostics.append(UniversalDiagnostic(
                    id=f"logic-precedence-{ln}-{col}",
                    errorType="Operator Precedence Logical Issue",
                    category="Logical Error",
                    severity="potential_issue",
                    priority=3,
                    source="static_analyzer",
                    line=ln,
                    column=col,
                    endLine=ln,
                    endColumn=min(len(raw_line) + 1, end_col),
                    actualEvidence=f"'{expr_src}' divides only '{rhs_num}' by 2 before adding '{lhs_src}'.",
                    codeLine=raw_line,
                    incorrectToken=expr_src,
                    suggestedCorrection=suggested_expr,
                    actualBehaviour=f"Evaluates {lhs_src} + ({rhs_num} / 2) due to division precedence.",
                    confidence=0.90,
                    confidenceLabel="high",
                    contextualAnalysis="Division (/) binds tighter than addition (+). Wrap the sum in parentheses before dividing by 2.",
                    quickFix=qf,
                    statusBadge="POTENTIAL LOGICAL ISSUE",
                ))

    # 3. Multiplicative accumulator initialized to 0 (`fact = 0; for ...: fact *= i`)
    for node in ast.walk(tree):
        if isinstance(node, (ast.For, ast.While)):
            for inner in ast.walk(node):
                if (
                    isinstance(inner, ast.AugAssign)
                    and isinstance(inner.op, ast.Mult)
                    and isinstance(inner.target, ast.Name)
                    and init_values.get(inner.target.id) == 0
                ):
                    vname = inner.target.id
                    ln = inner.lineno
                    raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                    # Locate init line for cleaner guidance / QuickFix when unique
                    init_ln = next(
                        (
                            st.lineno
                            for st in ast.walk(tree)
                            if isinstance(st, ast.Assign)
                            and len(st.targets) == 1
                            and isinstance(st.targets[0], ast.Name)
                            and st.targets[0].id == vname
                            and isinstance(st.value, ast.Constant)
                            and st.value.value == 0
                            and st.lineno < ln
                        ),
                        None,
                    )
                    init_raw = source_lines[init_ln - 1] if init_ln and 1 <= init_ln <= len(source_lines) else ""
                    qf = (
                        _make_quick_fix(
                            title=f"Initialize '{vname} = 1' for multiplication",
                            line=init_ln,
                            col=1,
                            end_col=len(init_raw) + 1,
                            raw_line=init_raw,
                            old_expr=init_raw.strip(),
                            replacement=f"{vname} = 1",
                        )
                        if init_ln and init_raw and has_requirements
                        else None
                    )
                    diagnostics.append(UniversalDiagnostic(
                        id=f"logic-zero-mult-{ln}",
                        errorType="Logical Error",
                        category="Logical Error",
                        severity="potential_issue",
                        priority=3,
                        source="static_analyzer",
                        line=init_ln or ln,
                        column=1,
                        endLine=init_ln or ln,
                        endColumn=len(init_raw or raw_line) + 1,
                        actualEvidence=f"'{vname}' is initialized to 0{f' on line {init_ln}' if init_ln else ''} and updated with '*=' inside loop on line {ln}.",
                        codeLine=init_raw or raw_line,
                        incorrectToken=f"{vname} = 0",
                        suggestedCorrection=f"{vname} = 1",
                        actualBehaviour=f"Multiplying 0 in a loop keeps '{vname}' fixed at 0 for all inputs.",
                        expectedBehaviour=f"Start multiplicative accumulator '{vname}' at identity element 1." if has_requirements else None,
                        confidence=0.95,
                        confidenceLabel="high",
                        contextualAnalysis=f"0 is the multiplicative annihilator: multiplying 0 by any iteration value always evaluates to 0 instead of the product.",
                        quickFix=qf,
                        statusBadge="POTENTIAL LOGICAL ISSUE",
                    ))

    # 4. Off-by-one loop starting at index 1 (`for i in range(1, len(seq)): ... seq[i]`)
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.For)
            and isinstance(node.target, ast.Name)
            and isinstance(node.iter, ast.Call)
            and isinstance(node.iter.func, ast.Name)
            and node.iter.func.id == "range"
            and len(node.iter.args) >= 2
        ):
            loop_var = node.target.id
            arg0, arg1 = node.iter.args[0], node.iter.args[1]
            starts_at_one = isinstance(arg0, ast.Constant) and arg0.value == 1
            plain_len = (
                isinstance(arg1, ast.Call)
                and isinstance(arg1.func, ast.Name)
                and arg1.func.id == "len"
                and len(arg1.args) == 1
                and isinstance(arg1.args[0], ast.Name)
            )
            if starts_at_one and plain_len:
                seq_name = arg1.args[0].id  # type: ignore
                uses_sub = any(
                    isinstance(sub, ast.Subscript)
                    and isinstance(sub.value, ast.Name)
                    and sub.value.id == seq_name
                    and isinstance(sub.slice, ast.Name)
                    and sub.slice.id == loop_var
                    for body_st in node.body
                    for sub in ast.walk(body_st)
                )
                if uses_sub:
                    ln = node.lineno
                    raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                    bad_range = ast.unparse(node.iter)
                    good_range = f"range(len({seq_name}))"
                    col = node.iter.col_offset + 1
                    end_col = (getattr(node.iter, "end_col_offset", None) or (col + len(bad_range) - 1)) + 1
                    qf = _make_quick_fix(
                        title=f"Start traversal at index 0 with {good_range}",
                        line=ln,
                        col=col,
                        end_col=min(len(raw_line) + 1, end_col),
                        raw_line=raw_line,
                        old_expr=bad_range,
                        replacement=good_range,
                    ) if has_requirements else None
                    diagnostics.append(UniversalDiagnostic(
                        id=f"logic-skip-zero-{ln}-{col}",
                        errorType="Loop Boundary Skips Index 0",
                        category="Logical Error",
                        severity="potential_issue",
                        priority=3,
                        source="static_analyzer",
                        line=ln,
                        column=col,
                        endLine=ln,
                        endColumn=min(len(raw_line) + 1, end_col),
                        actualEvidence=f"'{bad_range}' starts at 1, skipping '{seq_name}[0]' during traversal.",
                        codeLine=raw_line,
                        incorrectToken=bad_range,
                        suggestedCorrection=good_range if has_requirements else f"Confirm whether index 0 ('{seq_name}[0]') should be included with {good_range}.",
                        actualBehaviour=f"Skips the first element '{seq_name}[0]'.",
                        confidence=0.84,
                        confidenceLabel="moderate",
                        contextualAnalysis=f"Python lists are zero-indexed, so starting range() at 1 omits the first element {seq_name}[0].",
                        quickFix=qf,
                        statusBadge="POTENTIAL LOGICAL ISSUE",
                    ))

    # 5. Duplicate/overlapping elif, self-comparison, contradictory bounds, and branch-output polarity hint
    for node in ast.walk(tree):
        if isinstance(node, ast.If):
            seen_tests: list[str] = [ast.unparse(node.test)]
            curr = node
            while len(curr.orelse) == 1 and isinstance(curr.orelse[0], ast.If):
                nxt = curr.orelse[0]
                nxt_src = ast.unparse(nxt.test)
                if nxt_src in seen_tests:
                    ln = nxt.lineno
                    raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                    diagnostics.append(UniversalDiagnostic(
                        id=f"logic-dup-branch-{ln}",
                        errorType="Unreachable Condition",
                        category="Logical Error",
                        severity="potential_issue",
                        priority=3,
                        source="static_analyzer",
                        line=ln,
                        column=nxt.col_offset + 1,
                        endLine=ln,
                        endColumn=len(raw_line) + 1,
                        actualEvidence=f"Condition '{nxt_src}' repeats an earlier branch in the same if/elif chain.",
                        codeLine=raw_line,
                        incorrectToken=nxt_src,
                        suggestedCorrection="Update the elif condition so it tests a distinct case.",
                        actualBehaviour="This elif branch can never be reached.",
                        confidence=0.93,
                        confidenceLabel="high",
                        contextualAnalysis=f"Because '{nxt_src}' already triggered an earlier branch, Python will never enter this elif block.",
                        statusBadge="POTENTIAL LOGICAL ISSUE",
                    ))
                seen_tests.append(nxt_src)
                curr = nxt

        if isinstance(node, ast.Compare) and len(node.ops) == 1 and len(node.comparators) == 1:
            left_s = ast.unparse(node.left)
            right_s = ast.unparse(node.comparators[0])
            if left_s == right_s:
                ln = node.lineno
                raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                expr_s = ast.unparse(node)
                always = "True" if isinstance(node.ops[0], (ast.Eq, ast.LtE, ast.GtE, ast.Is)) else "False"
                diagnostics.append(UniversalDiagnostic(
                    id=f"logic-self-cmp-{ln}-{node.col_offset + 1}",
                    errorType="Redundant Comparison Condition",
                    category="Logical Error",
                    severity="potential_issue",
                    priority=3,
                    source="static_analyzer",
                    line=ln,
                    column=node.col_offset + 1,
                    endLine=ln,
                    endColumn=len(raw_line) + 1,
                    actualEvidence=f"'{expr_s}' compares '{left_s}' to itself, which always evaluates to {always}.",
                    codeLine=raw_line,
                    incorrectToken=expr_s,
                    suggestedCorrection="Compare against the intended second variable or expected threshold.",
                    actualBehaviour=f"Condition always evaluates to {always}.",
                    confidence=0.93,
                    confidenceLabel="high",
                    contextualAnalysis="Comparing an expression to itself is almost always an unintended variable reference.",
                    statusBadge="POTENTIAL LOGICAL ISSUE",
                ))

        if isinstance(node, ast.BoolOp) and isinstance(node.op, ast.And) and len(node.values) == 2:
            v0, v1 = node.values[0], node.values[1]
            if (
                isinstance(v0, ast.Compare)
                and isinstance(v1, ast.Compare)
                and len(v0.ops) == 1
                and len(v1.ops) == 1
                and ast.unparse(v0.left) == ast.unparse(v1.left)
                and isinstance(v0.comparators[0], ast.Constant)
                and isinstance(v1.comparators[0], ast.Constant)
                and isinstance(v0.comparators[0].value, (int, float))
                and isinstance(v1.comparators[0].value, (int, float))
            ):
                var_s = ast.unparse(v0.left)
                c0, c1 = v0.comparators[0].value, v1.comparators[0].value
                impossible = (
                    (isinstance(v0.ops[0], (ast.Gt, ast.GtE)) and isinstance(v1.ops[0], (ast.Lt, ast.LtE)) and c0 >= c1)
                    or (isinstance(v1.ops[0], (ast.Gt, ast.GtE)) and isinstance(v0.ops[0], (ast.Lt, ast.LtE)) and c1 >= c0)
                )
                if impossible:
                    ln = node.lineno
                    raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                    expr_s = ast.unparse(node)
                    diagnostics.append(UniversalDiagnostic(
                        id=f"logic-contradiction-{ln}-{node.col_offset + 1}",
                        errorType="Contradictory Condition",
                        category="Logical Error",
                        severity="potential_issue",
                        priority=3,
                        source="static_analyzer",
                        line=ln,
                        column=node.col_offset + 1,
                        endLine=ln,
                        endColumn=len(raw_line) + 1,
                        actualEvidence=f"'{expr_s}' requires '{var_s}' to satisfy incompatible bounds simultaneously (always False).",
                        codeLine=raw_line,
                        incorrectToken=expr_s,
                        suggestedCorrection="Use 'or' instead of 'and', or verify the upper and lower bounds.",
                        actualBehaviour="Condition is always False.",
                        confidence=0.94,
                        confidenceLabel="high",
                        contextualAnalysis="No value can satisfy both bounds at once with 'and', so this branch never executes.",
                        statusBadge="POTENTIAL LOGICAL ISSUE",
                    ))

    # 6. Early unconditional return inside loop
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef):
            for st in node.body:
                if isinstance(st, ast.For):
                    for inner in st.body:
                        if isinstance(inner, ast.Return):
                            ln = inner.lineno
                            raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                            diagnostics.append(UniversalDiagnostic(
                                id=f"logic-early-return-{ln}",
                                errorType="Premature Return Inside Loop",
                                category="Logical Error",
                                severity="potential_issue",
                                priority=3,
                                source="static_analyzer",
                                line=ln,
                                column=inner.col_offset + 1,
                                endLine=ln,
                                endColumn=len(raw_line) + 1,
                                actualEvidence=f"Unconditional '{raw_line.strip()}' executes on iteration 1 of the loop on line {st.lineno}.",
                                codeLine=raw_line,
                                incorrectToken=raw_line.strip(),
                                suggestedCorrection="Unindent 'return' outside the loop or guard it with an 'if' condition.",
                                actualBehaviour="Exits the function immediately after the very first iteration.",
                                confidence=0.91,
                                confidenceLabel="high",
                                contextualAnalysis="An unconditional return inside a loop exits on iteration 1 before processing the rest of the sequence.",
                                statusBadge="POTENTIAL LOGICAL ISSUE",
                            ))

    # 7. Unreachable code after return/break/continue/raise
    def check_unreachable(stmts: list[ast.stmt]):
        terminated_at: int | None = None
        for st in stmts:
            if terminated_at is not None:
                ln = st.lineno
                raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                diagnostics.append(UniversalDiagnostic(
                    id=f"logic-unreachable-{ln}",
                    errorType="Unreachable Code Warning",
                    category="Logical / Code Quality Warning",
                    severity="warning",
                    priority=5,
                    source="static_analyzer",
                    line=ln,
                    column=st.col_offset + 1,
                    endLine=ln,
                    endColumn=len(raw_line) + 1,
                    actualEvidence=f"Statement on line {ln} appears after a terminating statement on line {terminated_at}.",
                    codeLine=raw_line,
                    incorrectToken=raw_line.strip(),
                    suggestedCorrection="Move this statement before 'return' / 'break' / 'continue' or remove it.",
                    actualBehaviour=f"Control flow exits on line {terminated_at}, so line {ln} never runs.",
                    confidence=0.91,
                    confidenceLabel="high",
                    contextualAnalysis=f"Control flow always exits the block on line {terminated_at}, so line {ln} can never execute.",
                ))
                break
            if isinstance(st, (ast.Return, ast.Break, ast.Continue, ast.Raise)):
                terminated_at = st.lineno
            elif isinstance(st, (ast.FunctionDef, ast.ClassDef, ast.For, ast.While, ast.If)):
                for child_list_name in ("body", "orelse"):
                    sub = getattr(st, child_list_name, None)
                    if isinstance(sub, list):
                        check_unreachable(sub)

    check_unreachable(getattr(tree, "body", []))

    # 8. METHOD B: Confirmed Output Mismatch Comparison when expected_output is explicitly supplied
    if expected_output is not None and expected_output.strip() != "" and actual_output is not None:
        if not _outputs_match(actual_output, expected_output):
            shown_actual = _display_actual_for_expected(actual_output, expected_output)
            shown_expected = expected_output.strip()

            logical_suspects = [d for d in diagnostics if d.category == "Logical Error"]
            if divisor_findings or logical_suspects:
                primary = divisor_findings[0] if divisor_findings else logical_suspects[0]
                primary.severity = "error"
                primary.priority = 2
                primary.source = "runtime_evidence"
                primary.statusBadge = "CONFIRMED LOGICAL ERROR"
                primary.actualOutput = shown_actual
                primary.expectedOutput = shown_expected
                primary.actualBehaviour = f"Program produced {repr(shown_actual)}."
                primary.expectedBehaviour = (
                    (problem_description.strip() + " · ") if problem_description and problem_description.strip() else ""
                ) + f"Expected output {repr(shown_expected)}."
                primary.actualEvidence = (
                    f"Expected output {repr(shown_expected)}, but program produced {repr(shown_actual)} "
                    f"(suspect expression '{primary.incorrectToken}' on Line {primary.line})."
                )
                primary.confidence = 0.97
                primary.confidenceLabel = "high"
            else:
                # Attach confirmation to most relevant comparison/return/expression line
                anchor_line = None
                anchor_expr = None
                anchor_fix: QuickFixProposal | None = None
                anchor_suggested = "Inspect the comparison, formula, or loop bounds producing the mismatched result."
                for node in ast.walk(tree):
                    if isinstance(node, ast.If) and isinstance(node.test, ast.Compare) and len(node.test.ops) == 1:
                        anchor_line = node.lineno
                        anchor_expr = ast.unparse(node.test)
                        # If single Lt/Gt comparison mismatch (e.g. `marks < 35`), offer flipped >= / <= suggestion cleanly
                        op = node.test.ops[0]
                        flip_map = {ast.Lt: ">=", ast.LtE: ">", ast.Gt: "<=", ast.GtE: "<"}
                        if type(op) in flip_map and len(node.test.comparators) == 1:
                            flipped = f"{ast.unparse(node.test.left)} {flip_map[type(op)]} {ast.unparse(node.test.comparators[0])}"
                            raw_ln = source_lines[anchor_line - 1]
                            col = node.test.col_offset + 1
                            end_col = (getattr(node.test, "end_col_offset", None) or (col + len(anchor_expr) - 1)) + 1
                            anchor_suggested = flipped
                            anchor_fix = _make_quick_fix(
                                title=f"Update condition to '{flipped}'",
                                line=anchor_line,
                                col=col,
                                end_col=min(len(raw_ln) + 1, end_col),
                                raw_line=raw_ln,
                                old_expr=anchor_expr,
                                replacement=flipped,
                            )
                        break
                if anchor_line is None:
                    for node in ast.walk(tree):
                        if isinstance(node, (ast.BinOp, ast.Return)):
                            anchor_line = getattr(node, "lineno", None)
                            anchor_expr = ast.unparse(node)
                            break
                raw_line = source_lines[anchor_line - 1] if anchor_line and 1 <= anchor_line <= len(source_lines) else ""
                diagnostics.append(UniversalDiagnostic(
                    id="logic-expected-mismatch",
                    errorType="Logical Error",
                    category="Logical Error",
                    severity="error",
                    priority=2,
                    source="runtime_evidence",
                    line=anchor_line,
                    column=1 if anchor_line else None,
                    endLine=anchor_line,
                    endColumn=(len(raw_line) + 1) if raw_line else None,
                    actualEvidence=f"Actual output ({repr(shown_actual)}) does not match expected output ({repr(shown_expected)}).",
                    codeLine=raw_line,
                    incorrectToken=anchor_expr or (raw_line.strip() if raw_line else None),
                    suggestedCorrection=anchor_suggested,
                    actualOutput=shown_actual,
                    expectedOutput=shown_expected,
                    actualBehaviour=f"Program produced {repr(shown_actual)}.",
                    expectedBehaviour=(
                        (problem_description.strip() + " · ") if problem_description and problem_description.strip() else ""
                    ) + f"Expected output {repr(shown_expected)}.",
                    confidence=0.95,
                    confidenceLabel="high",
                    contextualAnalysis=f"Program executed cleanly without runtime errors, but produced {repr(shown_actual)} instead of {repr(shown_expected)}.",
                    quickFix=anchor_fix,
                    statusBadge="CONFIRMED LOGICAL ERROR",
                ))

    return diagnostics, cfg_summary


def _make_fix(
    title: str,
    line: int,
    col: int,
    end_col: int,
    raw_line: str,
    old_expr: str,
    replacement: str,
) -> QuickFixProposal | None:
    return _make_quick_fix(title, line, col, end_col, raw_line, old_expr, replacement)
