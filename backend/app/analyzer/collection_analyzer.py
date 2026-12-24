"""Collection, array bounds, dict key, and loop boundary static analyzer."""
from __future__ import annotations

import ast
from typing import Any

from app.analyzer.models import QuickFixProposal, SuggestionAlternative, UniversalDiagnostic


def analyze_collections_and_loops(tree: ast.AST, source_lines: list[str]) -> list[UniversalDiagnostic]:
    diagnostics: list[UniversalDiagnostic] = []
    known_seq_lengths: dict[str, int] = {}
    known_dict_keys: dict[str, set[Any]] = {}

    for stmt in getattr(tree, "body", []):
        if isinstance(stmt, ast.Assign):
            for t in stmt.targets:
                if isinstance(t, ast.Name):
                    if isinstance(stmt.value, (ast.List, ast.Tuple)):
                        known_seq_lengths[t.id] = len(stmt.value.elts)
                    elif isinstance(stmt.value, ast.Dict):
                        keys = set()
                        for k in stmt.value.keys:
                            if isinstance(k, ast.Constant):
                                keys.add(k.value)
                        known_dict_keys[t.id] = keys

        # Check static out-of-range indexing: scores = [85, 90, 78]; print(scores[3])
        for node in ast.walk(stmt):
            if isinstance(node, ast.Subscript) and isinstance(node.value, ast.Name):
                arr_name = node.value.id
                if (
                    arr_name in known_seq_lengths
                    and isinstance(node.slice, ast.Constant)
                    and isinstance(node.slice.value, int)
                    and not isinstance(node.slice.value, bool)
                ):
                    idx_val = node.slice.value
                    length = known_seq_lengths[arr_name]
                    if idx_val >= length or idx_val < -length:
                        ln = node.lineno
                        raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                        expr_src = ast.unparse(node)
                        col = node.col_offset + 1
                        end_col = (getattr(node, "end_col_offset", col + len(expr_src)) or col + len(expr_src)) + 1
                        last_idx = max(0, length - 1)
                        suggested_expr = f"{arr_name}[{last_idx}]"
                        qf = (
                            QuickFixProposal(
                                title=f"Use last valid index {suggested_expr}",
                                line=ln,
                                column=col,
                                endLine=ln,
                                endColumn=end_col,
                                beforeCode=raw_line,
                                afterCode=raw_line.replace(expr_src, suggested_expr, 1),
                                replacementText=suggested_expr,
                            )
                            if length > 0 and expr_src in raw_line
                            else None
                        )
                        diagnostics.append(UniversalDiagnostic(
                            id=f"idx-oob-{ln}-{col}",
                            errorType="IndexError",
                            category="Array / Collection Error",
                            severity="error",
                            priority=2,
                            source="static_analyzer",
                            line=ln,
                            column=col,
                            endLine=ln,
                            endColumn=end_col,
                            actualEvidence=f"Index {idx_val} exceeds valid bounds [0, {last_idx}] for '{arr_name}' (length {length}).",
                            codeLine=raw_line,
                            incorrectToken=expr_src,
                            suggestedCorrection=(
                                f"{suggested_expr} (only if accessing the last element is intended; valid indices: 0 to {last_idx})"
                                if length > 0
                                else "Ensure the list is non-empty before indexing."
                            ),
                            confidence=0.95,
                            confidenceLabel="high",
                            contextualAnalysis=f"The list '{arr_name}' has {length} elements with zero-based indices 0..{last_idx}, so index {idx_val} is out of bounds.",
                            alternatives=([SuggestionAlternative(replacement=suggested_expr, confidence=0.82, reason=f"Access final element '{suggested_expr}'.", quickFix=qf)] if qf else []),
                            quickFix=qf,
                        ))

                # Known dictionary missing constant key
                if (
                    arr_name in known_dict_keys
                    and isinstance(node.slice, ast.Constant)
                    and node.slice.value not in known_dict_keys[arr_name]
                ):
                    ln = node.lineno
                    raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                    expr_src = ast.unparse(node)
                    col = node.col_offset + 1
                    end_col = (getattr(node, "end_col_offset", col + len(expr_src)) or col + len(expr_src)) + 1
                    diagnostics.append(UniversalDiagnostic(
                        id=f"key-miss-{ln}-{col}",
                        errorType="KeyError",
                        category="Array / Collection Error",
                        severity="potential_issue",
                        priority=3,
                        source="static_analyzer",
                        line=ln,
                        column=col,
                        endLine=ln,
                        endColumn=end_col,
                        actualEvidence=f"Key {repr(node.slice.value)} is not present in '{arr_name}' literal keys ({sorted(map(repr, known_dict_keys[arr_name]))}).",
                        codeLine=raw_line,
                        incorrectToken=expr_src,
                        suggestedCorrection=f"Use {arr_name}.get({repr(node.slice.value)}) or an existing key.",
                        confidence=0.86,
                        confidenceLabel="moderate",
                        contextualAnalysis=f"Indexing '{arr_name}' with '{repr(node.slice.value)}' raises KeyError unless the key is added first or accessed safely via .get().",
                    ))

        # Off-by-one loop boundary check: `for i in range(1, len(scores) + 1): ... scores[i]`
        for node in ast.walk(stmt):
            if (
                isinstance(node, ast.For)
                and isinstance(node.target, ast.Name)
                and isinstance(node.iter, ast.Call)
                and isinstance(node.iter.func, ast.Name)
                and node.iter.func.id == "range"
                and len(node.iter.args) >= 2
            ):
                loop_var = node.target.id
                arg0 = node.iter.args[0]
                arg1 = node.iter.args[1]
                starts_at_one = isinstance(arg0, ast.Constant) and arg0.value == 1
                plus_one_len = (
                    isinstance(arg1, ast.BinOp)
                    and isinstance(arg1.op, ast.Add)
                    and isinstance(arg1.right, ast.Constant)
                    and arg1.right.value == 1
                    and isinstance(arg1.left, ast.Call)
                    and isinstance(arg1.left.func, ast.Name)
                    and arg1.left.func.id == "len"
                    and len(arg1.left.args) == 1
                    and isinstance(arg1.left.args[0], ast.Name)
                )
                if starts_at_one and plus_one_len:
                    seq_name = arg1.left.args[0].id  # type: ignore
                    sub_match = next(
                        (
                            sub
                            for body_stmt in node.body
                            for sub in ast.walk(body_stmt)
                            if isinstance(sub, ast.Subscript)
                            and isinstance(sub.value, ast.Name)
                            and sub.value.id == seq_name
                            and isinstance(sub.slice, ast.Name)
                            and sub.slice.id == loop_var
                        ),
                        None,
                    )
                    if sub_match:
                        ln = node.lineno
                        raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                        bad_range = ast.unparse(node.iter)
                        good_range = f"range(len({seq_name}))"
                        after_ln = raw_line.replace(bad_range, good_range, 1)
                        col = node.iter.col_offset + 1
                        end_col = (getattr(node.iter, "end_col_offset", col + len(bad_range)) or col + len(bad_range)) + 1
                        qf = (
                            QuickFixProposal(
                                title=f"Fix loop range to {good_range}",
                                line=ln,
                                column=col,
                                endLine=ln,
                                endColumn=min(len(raw_line) + 1, end_col),
                                beforeCode=raw_line,
                                afterCode=after_ln,
                                replacementText=good_range,
                            )
                            if bad_range in raw_line
                            else None
                        )
                        diagnostics.append(UniversalDiagnostic(
                            id=f"loop-oob-{ln}-{col}",
                            errorType="Potential Indexing / Loop Boundary Error",
                            category="Loop / Iteration Error",
                            severity="potential_issue",
                            priority=3,
                            source="static_analyzer",
                            line=ln,
                            column=col,
                            endLine=ln,
                            endColumn=min(len(raw_line) + 1, end_col),
                            actualEvidence=f"Loop header uses '{bad_range}' while body indexes '{seq_name}[{loop_var}]' on line {sub_match.lineno}.",
                            codeLine=raw_line,
                            incorrectToken=bad_range,
                            suggestedCorrection=good_range,
                            confidence=0.91,
                            confidenceLabel="high",
                            contextualAnalysis=(
                                f"The loop starts at 1 and stops after len({seq_name}), skipping index 0 and "
                                f"reaching invalid index len({seq_name}) on the final iteration."
                            ),
                            alternatives=([SuggestionAlternative(replacement=good_range, confidence=0.91, reason=f"Iterate valid zero-based indices 0..len({seq_name})-1.", quickFix=qf)] if qf else []),
                            quickFix=qf,
                        ))

            # Unintended constant infinite loop `while True:` with no break/return inside
            if (
                isinstance(node, ast.While)
                and isinstance(node.test, ast.Constant)
                and node.test.value is True
            ):
                has_exit = any(
                    isinstance(child, (ast.Break, ast.Return, ast.Raise))
                    for child in ast.walk(node)
                )
                if not has_exit:
                    ln = node.lineno
                    raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                    diagnostics.append(UniversalDiagnostic(
                        id=f"inf-loop-{ln}",
                        errorType="Infinite Loop Warning",
                        category="Loop / Iteration Error",
                        severity="potential_issue",
                        priority=3,
                        source="static_analyzer",
                        line=ln,
                        column=node.col_offset + 1,
                        endLine=ln,
                        endColumn=len(raw_line) + 1,
                        actualEvidence="'while True:' loop has no 'break', 'return', or 'raise' exit path inside its body.",
                        codeLine=raw_line,
                        incorrectToken="while True:",
                        suggestedCorrection="Add an exit condition ('break' / 'return') or finite condition.",
                        confidence=0.88,
                        confidenceLabel="moderate",
                        contextualAnalysis="Without a termination condition or 'break' statement, a 'while True' loop runs indefinitely until timed out.",
                    ))
    return diagnostics
