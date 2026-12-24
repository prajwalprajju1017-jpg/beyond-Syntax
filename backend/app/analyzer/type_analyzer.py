"""Static data-type and expression incompatibility analyzer for Python AST."""
from __future__ import annotations

import ast
from typing import Any

from app.analyzer.models import QuickFixProposal, SuggestionAlternative, UniversalDiagnostic


def _infer_expr_type(node: ast.AST, var_types: dict[str, str]) -> str | None:
    if isinstance(node, ast.Constant):
        if isinstance(node.value, bool):
            return "bool"
        if isinstance(node.value, int):
            return "int"
        if isinstance(node.value, float):
            return "float"
        if isinstance(node.value, str):
            return "str"
        if node.value is None:
            return "None"
    if isinstance(node, ast.List):
        return "list"
    if isinstance(node, ast.Tuple):
        return "tuple"
    if isinstance(node, ast.Dict):
        return "dict"
    if isinstance(node, ast.Set):
        return "set"
    if isinstance(node, ast.Name):
        return var_types.get(node.id)
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
        if node.func.id in {"int", "len"}:
            return "int"
        if node.func.id in {"str", "input"}:
            return "str"
        if node.func.id == "float":
            return "float"
        if node.func.id == "list":
            return "list"
    return None


def analyze_types(tree: ast.AST, source_lines: list[str]) -> list[UniversalDiagnostic]:
    diagnostics: list[UniversalDiagnostic] = []
    var_types: dict[str, str] = {}

    for stmt in getattr(tree, "body", []):
        if isinstance(stmt, ast.Assign):
            inferred = _infer_expr_type(stmt.value, var_types)
            for t in stmt.targets:
                if isinstance(t, ast.Name) and inferred:
                    var_types[t.id] = inferred

        for node in ast.walk(stmt):
            if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
                lt = _infer_expr_type(node.left, var_types)
                rt = _infer_expr_type(node.right, var_types)
                if (lt in {"int", "float"} and rt == "str") or (lt == "str" and rt in {"int", "float"}):
                    ln = node.lineno
                    raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                    num_node = node.left if lt in {"int", "float"} else node.right
                    start_idx = getattr(node, "col_offset", 0)
                    end_idx = getattr(node, "end_col_offset", len(raw_line))
                    expr_src = raw_line[start_idx:end_idx] if raw_line else ast.unparse(node)
                    n_start = getattr(num_node, "col_offset", start_idx)
                    n_end = getattr(num_node, "end_col_offset", end_idx)
                    num_src = raw_line[n_start:n_end] if raw_line else ast.unparse(num_node)
                    fixed_num = f"str({num_src})"
                    fixed_expr = f"str({expr_src})" if not isinstance(num_node, ast.Name) else raw_line[start_idx:n_start] + fixed_num + raw_line[n_end:end_idx]
                    col = start_idx + 1
                    end_col = end_idx + 1
                    after_ln = (
                        raw_line[:n_start] + fixed_num + raw_line[n_end:]
                        if raw_line and isinstance(num_node, ast.Name)
                        else ""
                    )
                    qf = (
                        QuickFixProposal(
                            title=f"Convert '{num_src}' with {fixed_num}",
                            line=ln,
                            column=n_start + 1,
                            endLine=ln,
                            endColumn=n_end + 1,
                            beforeCode=raw_line,
                            afterCode=after_ln,
                            replacementText=fixed_num,
                        )
                        if raw_line and isinstance(num_node, ast.Name)
                        else None
                    )
                    diagnostics.append(UniversalDiagnostic(
                        id=f"type-add-{ln}-{col}",
                        errorType="TypeError",
                        category="Data Type / Type Error",
                        severity="error",
                        priority=2,
                        source="static_analyzer",
                        line=ln,
                        column=col,
                        endLine=ln,
                        endColumn=min(len(raw_line) + 1, end_col),
                        actualEvidence=f"TypeError: unsupported operand type(s) for +: '{lt}' and '{rt}'.",
                        codeLine=raw_line,
                        incorrectToken=expr_src,
                        suggestedCorrection=f"Convert numeric value to string: {fixed_expr}" if isinstance(num_node, ast.Name) else "Use matching types with '+' or an f-string.",
                        confidence=0.94,
                        confidenceLabel="high",
                        contextualAnalysis=f"Python cannot concatenate '{lt}' and '{rt}' directly with '+'. Convert numbers with str() first.",
                        alternatives=([SuggestionAlternative(replacement=fixed_expr, confidence=0.94, reason="Convert integer/float to str before concatenating.", quickFix=qf)] if qf else []),
                        quickFix=qf,
                    ))

            if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Div, ast.FloorDiv, ast.Mod)):
                if isinstance(node.right, ast.Constant) and node.right.value == 0:
                    ln = node.lineno
                    raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                    expr_src = ast.unparse(node)
                    diagnostics.append(UniversalDiagnostic(
                        id=f"zero-div-{ln}-{node.col_offset+1}",
                        errorType="ZeroDivisionError",
                        category="Arithmetic / Runtime Error",
                        severity="error",
                        priority=2,
                        source="static_analyzer",
                        line=ln,
                        column=node.col_offset + 1,
                        endLine=ln,
                        endColumn=getattr(node, "end_col_offset", node.col_offset + len(expr_src)) + 1,
                        actualEvidence="ZeroDivisionError: division by zero.",
                        codeLine=raw_line,
                        incorrectToken=expr_src,
                        suggestedCorrection="Ensure the divisor is non-zero before dividing.",
                        confidence=0.98,
                        confidenceLabel="high",
                        contextualAnalysis="Dividing or taking modulo by 0 is mathematically undefined and always raises ZeroDivisionError.",
                    ))
    return diagnostics
