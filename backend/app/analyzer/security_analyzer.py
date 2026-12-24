"""Code quality and security warning analyzer for Python AST."""
from __future__ import annotations

import ast
import re
from typing import Any

from app.analyzer.models import UniversalDiagnostic

SECRET_NAME_RE = re.compile(r"(api_?key|secret|password|passwd|token|auth_?key)", re.I)


def analyze_quality_and_security(
    tree: ast.AST,
    source_lines: list[str],
    symtab: dict[str, Any],
) -> list[UniversalDiagnostic]:
    diagnostics: list[UniversalDiagnostic] = []

    # 1. Unused module-level variables (warning only — skip loop vars & '_' prefix)
    used_names: set[str] = symtab["used_names"]
    for name, ln in symtab["assigned"].items():
        if name.startswith("_") or name in symtab["functions"] or name in symtab["classes"] or name in symtab["imports"]:
            continue
        if name not in used_names:
            raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
            # Ensure variable was not a loop target variable
            is_loop_target = False
            for node in ast.walk(tree):
                if isinstance(node, ast.For) and node.lineno == ln:
                    is_loop_target = True
                    break
            if is_loop_target:
                continue
            diagnostics.append(UniversalDiagnostic(
                id=f"quality-unused-{name}-{ln}",
                errorType="Unused Variable Warning",
                category="Code Quality Warning",
                severity="warning",
                priority=5,
                source="security_quality",
                line=ln,
                column=1,
                endLine=ln,
                endColumn=len(raw_line) + 1,
                actualEvidence=f"Variable '{name}' assigned on line {ln} is never referenced.",
                codeLine=raw_line,
                incorrectToken=name,
                suggestedCorrection=f"Use '{name}' in an expression or remove the unused assignment.",
                confidence=0.84,
                confidenceLabel="moderate",
                contextualAnalysis=f"'{name}' is created on line {ln} without being read later, which may indicate dead code or a typo elsewhere.",
            ))

    # 2. Unsafe dynamic code execution (`eval()` / `exec()`) & hardcoded credentials
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in {"eval", "exec"}:
            ln = node.lineno
            raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
            diagnostics.append(UniversalDiagnostic(
                id=f"sec-eval-{ln}",
                errorType="Security Warning",
                category="Security Warning",
                severity="warning",
                priority=5,
                source="security_quality",
                line=ln,
                column=node.col_offset + 1,
                endLine=ln,
                endColumn=getattr(node, "end_col_offset", node.col_offset + 5) + 1,
                actualEvidence=f"Use of dynamic code execution '{node.func.id}()' detected.",
                codeLine=raw_line,
                incorrectToken=f"{node.func.id}(...)",
                suggestedCorrection="Use ast.literal_eval() or explicit parsing instead of eval/exec.",
                confidence=0.92,
                confidenceLabel="high",
                contextualAnalysis=f"Passing user input into '{node.func.id}()' can execute arbitrary code and create code-injection risks.",
            ))
        elif (
            isinstance(node, ast.Assign)
            and len(node.targets) == 1
            and isinstance(node.targets[0], ast.Name)
            and SECRET_NAME_RE.search(node.targets[0].id)
            and isinstance(node.value, ast.Constant)
            and isinstance(node.value.value, str)
            and len(node.value.value) >= 8
        ):
            var_name = node.targets[0].id
            ln = node.lineno
            raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
            diagnostics.append(UniversalDiagnostic(
                id=f"sec-secret-{ln}",
                errorType="Hardcoded Secret Warning",
                category="Security Warning",
                severity="warning",
                priority=5,
                source="security_quality",
                line=ln,
                column=node.col_offset + 1,
                endLine=ln,
                endColumn=len(raw_line) + 1,
                actualEvidence=f"Hardcoded credential-like string assigned to '{var_name}'.",
                codeLine=raw_line,
                incorrectToken=var_name,
                suggestedCorrection="Store sensitive keys in environment variables (.env) instead of source code.",
                confidence=0.80,
                confidenceLabel="moderate",
                contextualAnalysis=f"Placing secret values directly in code risks leaking credentials if the file is shared or committed.",
            ))

    return diagnostics
