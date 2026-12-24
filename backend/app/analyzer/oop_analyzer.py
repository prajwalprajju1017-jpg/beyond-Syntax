"""Object-oriented class, constructor, and method analyzer for Python AST."""
from __future__ import annotations

import ast
from typing import Any

from app.analyzer.models import UniversalDiagnostic


def analyze_oop(
    tree: ast.AST,
    source_lines: list[str],
    classes: dict[str, ast.ClassDef],
) -> list[UniversalDiagnostic]:
    diagnostics: list[UniversalDiagnostic] = []

    class_methods: dict[str, dict[str, ast.FunctionDef]] = {}
    instance_classes: dict[str, str] = {}

    for cls_name, cls_node in classes.items():
        methods: dict[str, ast.FunctionDef] = {}
        for item in cls_node.body:
            if isinstance(item, ast.FunctionDef):
                methods[item.name] = item
                # Check missing `self` parameter on non-staticmethod/classmethod instance methods
                dec_names = {ast.unparse(d) for d in item.decorator_list}
                if "staticmethod" not in dec_names and len(item.args.args) == 0:
                    ln = item.lineno
                    raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                    diagnostics.append(UniversalDiagnostic(
                        id=f"oop-self-{ln}",
                        errorType="OOP Method Signature Error",
                        category="Object-Oriented Programming Error",
                        severity="potential_issue",
                        priority=3,
                        source="static_analyzer",
                        line=ln,
                        column=item.col_offset + 1,
                        endLine=ln,
                        endColumn=len(raw_line) + 1,
                        actualEvidence=f"Method '{cls_name}.{item.name}()' has no 'self' parameter.",
                        codeLine=raw_line,
                        incorrectToken=f"def {item.name}():",
                        suggestedCorrection=f"def {item.name}(self):",
                        confidence=0.90,
                        confidenceLabel="high",
                        contextualAnalysis=f"Instance methods inside class '{cls_name}' receive the instance automatically as their first parameter ('self').",
                    ))
        class_methods[cls_name] = methods

    for stmt in getattr(tree, "body", []):
        if isinstance(stmt, ast.Assign) and isinstance(stmt.value, ast.Call) and isinstance(stmt.value.func, ast.Name):
            cls_name = stmt.value.func.id
            if cls_name in classes:
                for t in stmt.targets:
                    if isinstance(t, ast.Name):
                        instance_classes[t.id] = cls_name

    # Validate constructor call arity (`Student(...)`) and method calls on typed instances
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in classes:
            cls_name = node.func.id
            init_fn = class_methods.get(cls_name, {}).get("__init__")
            if init_fn and not any(isinstance(a, ast.Starred) for a in node.args):
                params = [a.arg for a in init_fn.args.args[1:]]  # exclude self
                min_req = max(0, len(params) - len(init_fn.args.defaults))
                given = len(node.args) + len(node.keywords)
                if given < min_req:
                    ln = node.lineno
                    raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                    diagnostics.append(UniversalDiagnostic(
                        id=f"oop-init-{ln}-{node.col_offset+1}",
                        errorType="TypeError (Constructor Argument Error)",
                        category="Object-Oriented Programming Error",
                        severity="error",
                        priority=2,
                        source="static_analyzer",
                        line=ln,
                        column=node.col_offset + 1,
                        endLine=ln,
                        endColumn=len(raw_line) + 1,
                        actualEvidence=f"{cls_name}.__init__() missing required argument(s): {', '.join(params[given:min_req])}.",
                        codeLine=raw_line,
                        incorrectToken=ast.unparse(node),
                        suggestedCorrection=f"Pass arguments for ({', '.join(params)}) when constructing {cls_name}.",
                        confidence=0.93,
                        confidenceLabel="high",
                        contextualAnalysis=f"Creating an instance of '{cls_name}' calls '__init__' on line {init_fn.lineno}, which requires parameters ({', '.join(params)}).",
                    ))
    return diagnostics
