"""Python language diagnostic adapter orchestrating AST, tokenize, static, and runtime analysis."""
from __future__ import annotations

import ast
from typing import Any

from app.analyzer.collection_analyzer import analyze_collections_and_loops
from app.analyzer.function_analyzer import analyze_functions
from app.analyzer.indentation_analyzer import analyze_indentation_error
from app.analyzer.logical_analyzer import analyze_logic
from app.analyzer.models import UniversalDiagnostic
from app.analyzer.oop_analyzer import analyze_oop
from app.analyzer.runtime_analyzer import analyze_python_runtime_error
from app.analyzer.security_analyzer import analyze_quality_and_security
from app.analyzer.syntax_analyzer import analyze_syntax_error
from app.analyzer.type_analyzer import analyze_types
from app.analyzer.variable_analyzer import analyze_variables, collect_symbol_table


def analyze_python(
    source_code: str,
    stderr: str = "",
    stdout: str | None = None,
    expected_output: str | None = None,
    exec_status: str | None = None,
    problem_description: str | None = None,
) -> tuple[list[UniversalDiagnostic], str]:
    lines = source_code.splitlines()
    if not source_code.strip():
        return [], "Empty source file"

    diagnostics: list[UniversalDiagnostic] = []
    tree: ast.AST | None = None
    symtab: dict[str, Any] | None = None

    try:
        tree = ast.parse(source_code, filename="main.py")
    except IndentationError as exc:
        diagnostics.append(analyze_indentation_error(exc, lines, stderr))
        return diagnostics, f"{type(exc).__name__} on line {exc.lineno}"
    except SyntaxError as exc:
        diagnostics.append(analyze_syntax_error(exc, source_code, lines, stderr))
        return diagnostics, f"SyntaxError on line {exc.lineno}: {exc.msg}"

    symtab = collect_symbol_table(tree)
    diagnostics.extend(analyze_variables(tree, lines, symtab))
    diagnostics.extend(analyze_types(tree, lines))
    diagnostics.extend(analyze_collections_and_loops(tree, lines))
    diagnostics.extend(analyze_functions(tree, lines, symtab["functions"]))
    diagnostics.extend(analyze_oop(tree, lines, symtab["classes"]))
    logic_diags, cfg_summary = analyze_logic(
        tree,
        lines,
        actual_output=stdout if exec_status == "success" else None,
        expected_output=expected_output,
        problem_description=problem_description,
    )
    diagnostics.extend(logic_diags)
    diagnostics.extend(analyze_quality_and_security(tree, lines, symtab))

    if stderr.strip() and exec_status in ("runtime_error", "compile_error", "timeout", None):
        diagnostics.extend(analyze_python_runtime_error(stderr, lines, tree, symtab))

    patterns = ", ".join(cfg_summary.get("patternsObserved") or [])
    ast_summary = (
        f"AST/CFG parsed ({sum(1 for _ in ast.walk(tree))} nodes; "
        f"loops={cfg_summary.get('loops', 0)}, branches={cfg_summary.get('branches', 0)}, "
        f"functions={len(symtab['functions'])}, classes={len(symtab['classes'])}"
        + (f", patterns=[{patterns}]" if patterns else "")
        + ")"
    )
    return diagnostics, ast_summary
