"""Static Python function call and argument-count analyzer."""
from __future__ import annotations

import ast
from typing import Any

from app.analyzer.models import UniversalDiagnostic


def analyze_functions(
    tree: ast.AST,
    source_lines: list[str],
    functions: dict[str, ast.FunctionDef],
) -> list[UniversalDiagnostic]:
    diagnostics: list[UniversalDiagnostic] = []

    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
            fn_name = node.func.id
            fn_def = functions.get(fn_name)
            if not fn_def:
                continue

            # Compute min required positional arguments and max positional args
            pos_args = fn_def.args.posonlyargs + fn_def.args.args
            has_vararg = fn_def.args.vararg is not None
            defaults_count = len(fn_def.args.defaults)
            min_required = max(0, len(pos_args) - defaults_count)
            max_allowed = None if has_vararg else len(pos_args)

            given_pos = len([a for a in node.args if not isinstance(a, ast.Starred)])
            has_starred = any(isinstance(a, ast.Starred) for a in node.args) or any(kw.arg is None for kw in node.keywords)
            if has_starred:
                continue

            given_kw_names = {kw.arg for kw in node.keywords if kw.arg}
            allowed_kw_names = {a.arg for a in pos_args + fn_def.args.kwonlyargs}

            # Unknown keyword argument check
            if not fn_def.args.kwarg:
                bad_kws = sorted(given_kw_names - allowed_kw_names)
                if bad_kws:
                    ln = node.lineno
                    raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                    call_src = ast.unparse(node)
                    diagnostics.append(UniversalDiagnostic(
                        id=f"fn-kw-{ln}-{node.col_offset+1}",
                        errorType="TypeError (Function Argument Error)",
                        category="Function Error",
                        severity="error",
                        priority=2,
                        source="static_analyzer",
                        line=ln,
                        column=node.col_offset + 1,
                        endLine=ln,
                        endColumn=getattr(node, "end_col_offset", node.col_offset + len(call_src)) + 1,
                        actualEvidence=f"{fn_name}() got an unexpected keyword argument '{bad_kws[0]}'.",
                        codeLine=raw_line,
                        incorrectToken=call_src,
                        suggestedCorrection=f"Allowed parameter names for {fn_name}: {', '.join(sorted(allowed_kw_names)) or 'none'}.",
                        confidence=0.95,
                        confidenceLabel="high",
                        contextualAnalysis=f"Function '{fn_name}' defined on line {fn_def.lineno} does not accept keyword argument '{bad_kws[0]}'.",
                    ))
                    continue

            # Covered parameters by positional or keyword
            covered = set()
            for idx in range(min(given_pos, len(pos_args))):
                covered.add(pos_args[idx].arg)
            covered |= given_kw_names

            required_param_names = [a.arg for a in pos_args[:min_required]]
            missing = [p for p in required_param_names if p not in covered]

            if missing:
                ln = node.lineno
                raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                call_src = ast.unparse(node)
                diagnostics.append(UniversalDiagnostic(
                    id=f"fn-miss-{ln}-{node.col_offset+1}",
                    errorType="Function Argument Error",
                    category="Function Error",
                    severity="error",
                    priority=2,
                    source="static_analyzer",
                    line=ln,
                    column=node.col_offset + 1,
                    endLine=ln,
                    endColumn=getattr(node, "end_col_offset", node.col_offset + len(call_src)) + 1,
                    actualEvidence=f"TypeError: {fn_name}() missing {len(missing)} required positional argument(s): {', '.join(repr(m) for m in missing)}.",
                    codeLine=raw_line,
                    incorrectToken=call_src,
                    suggestedCorrection=f"Pass value(s) for missing parameter(s): {', '.join(missing)}.",
                    confidence=0.96,
                    confidenceLabel="high",
                    contextualAnalysis=f"'{fn_name}' (defined on line {fn_def.lineno}) requires {min_required} argument(s) ({', '.join(a.arg for a in pos_args)}), but {len(missing)} missing.",
                ))
            elif max_allowed is not None and given_pos > max_allowed:
                ln = node.lineno
                raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                call_src = ast.unparse(node)
                diagnostics.append(UniversalDiagnostic(
                    id=f"fn-extra-{ln}-{node.col_offset+1}",
                    errorType="Function Argument Error",
                    category="Function Error",
                    severity="error",
                    priority=2,
                    source="static_analyzer",
                    line=ln,
                    column=node.col_offset + 1,
                    endLine=ln,
                    endColumn=getattr(node, "end_col_offset", node.col_offset + len(call_src)) + 1,
                    actualEvidence=f"TypeError: {fn_name}() takes {max_allowed} positional argument(s) but {given_pos} were given.",
                    codeLine=raw_line,
                    incorrectToken=call_src,
                    suggestedCorrection=f"Pass at most {max_allowed} argument(s) to {fn_name}().",
                    confidence=0.96,
                    confidenceLabel="high",
                    contextualAnalysis=f"Too many arguments were passed to '{fn_name}' compared to its definition on line {fn_def.lineno}.",
                ))
    return diagnostics
