"""AST scope & symbol-table analyzer for Python NameError, typos, and shadowing."""
from __future__ import annotations

import ast
import builtins
from typing import Any

from app.analyzer.models import QuickFixProposal, SuggestionAlternative, UniversalDiagnostic
from app.analyzer.token_analyzer import COMMON_BUILTINS, find_closest_identifier
from app.services.python_syntax_analyzer import (
    LOOP_ONLY_KEYWORDS,
    damerau_levenshtein,
    string_similarity,
)

BUILTIN_NAMES = set(dir(builtins)) | COMMON_BUILTINS


def collect_symbol_table(tree: ast.AST) -> dict[str, Any]:
    """Collect module/function symbols, first assignment line, and class/import names."""
    assigned: dict[str, int] = {}
    functions: dict[str, ast.FunctionDef] = {}
    classes: dict[str, ast.ClassDef] = {}
    imports: set[str] = set()
    used_names: set[str] = set()

    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef):
            functions[node.name] = node
            assigned.setdefault(node.name, node.lineno)
        elif isinstance(node, ast.ClassDef):
            classes[node.name] = node
            assigned.setdefault(node.name, node.lineno)
        elif isinstance(node, ast.alias):
            bound = node.asname or node.name.split(".")[0]
            imports.add(bound)
            assigned.setdefault(bound, getattr(node, "lineno", 1))
        elif isinstance(node, ast.Name):
            if isinstance(node.ctx, ast.Store):
                assigned.setdefault(node.id, node.lineno)
            elif isinstance(node.ctx, ast.Load):
                used_names.add(node.id)
        elif isinstance(node, ast.ExceptHandler) and node.name:
            assigned.setdefault(node.name, node.lineno)

    return {
        "assigned": assigned,
        "functions": functions,
        "classes": classes,
        "imports": imports,
        "used_names": used_names,
        "all_defined": set(assigned.keys()) | set(functions.keys()) | set(classes.keys()) | imports,
    }


def analyze_variables(tree: ast.AST, source_lines: list[str], symtab: dict[str, Any]) -> list[UniversalDiagnostic]:
    diagnostics: list[UniversalDiagnostic] = []
    known_globals = set(symtab["all_defined"]) | BUILTIN_NAMES

    # Check standalone control keyword typos inside loops/functions (`brek`, `contin`, `retur`)
    def walk_block(stmts: list[ast.stmt], local_scope: set[str], in_loop: bool, in_func: bool, func_assigned_lines: dict[str, int]):
        for stmt in stmts:
            # Record targets defined in this statement if simple assignment
            if isinstance(stmt, ast.For):
                for target_node in ast.walk(stmt.target):
                    if isinstance(target_node, ast.Name):
                        local_scope.add(target_node.id)
                walk_block(stmt.body, local_scope, True, in_func, func_assigned_lines)
                walk_block(stmt.orelse, local_scope, in_loop, in_func, func_assigned_lines)
                continue
            if isinstance(stmt, ast.While):
                walk_block(stmt.body, local_scope, True, in_func, func_assigned_lines)
                walk_block(stmt.orelse, local_scope, in_loop, in_func, func_assigned_lines)
                continue
            if isinstance(stmt, ast.FunctionDef):
                fn_locals = set(local_scope)
                for a in stmt.args.args + stmt.args.kwonlyargs:
                    fn_locals.add(a.arg)
                fn_lines: dict[str, int] = {}
                for sub in ast.walk(stmt):
                    if isinstance(sub, ast.Name) and isinstance(sub.ctx, ast.Store):
                        fn_lines.setdefault(sub.id, sub.lineno)
                        fn_locals.add(sub.id)
                # Shadowing builtin warning (e.g. `list = [1, 2]`)
                for a in stmt.args.args:
                    if a.arg in {"list", "dict", "str", "int", "sum", "min", "max", "id"}:
                        ln_txt = source_lines[stmt.lineno - 1] if 1 <= stmt.lineno <= len(source_lines) else ""
                        diagnostics.append(UniversalDiagnostic(
                            id=f"shadow-param-{stmt.lineno}-{a.col_offset+1}",
                            errorType="Shadowing Warning",
                            category="Code Quality Warning",
                            severity="warning",
                            priority=5,
                            source="static_analyzer",
                            line=stmt.lineno,
                            column=a.col_offset + 1,
                            endLine=stmt.lineno,
                            endColumn=a.col_offset + 1 + len(a.arg),
                            actualEvidence=f"Parameter '{a.arg}' shadows Python built-in '{a.arg}()'.",
                            codeLine=ln_txt,
                            incorrectToken=a.arg,
                            suggestedCorrection=f"Rename '{a.arg}' (e.g. '{a.arg}_val') to keep built-in '{a.arg}()' usable.",
                            confidence=0.85,
                            confidenceLabel="moderate",
                            contextualAnalysis=f"Naming a parameter '{a.arg}' overrides Python's built-in '{a.arg}()' inside function '{stmt.name}'.",
                        ))
                walk_block(stmt.body, fn_locals, False, True, fn_lines)
                continue
            if isinstance(stmt, ast.ClassDef):
                walk_block(stmt.body, local_scope | {"self", "cls"}, False, False, {})
                continue
            if isinstance(stmt, ast.If):
                walk_block(stmt.body, local_scope, in_loop, in_func, func_assigned_lines)
                walk_block(stmt.orelse, local_scope, in_loop, in_func, func_assigned_lines)
                continue
            if isinstance(stmt, ast.With):
                for item in stmt.items:
                    if item.optional_vars:
                        for tn in ast.walk(item.optional_vars):
                            if isinstance(tn, ast.Name):
                                local_scope.add(tn.id)
                walk_block(stmt.body, local_scope, in_loop, in_func, func_assigned_lines)
                continue
            if isinstance(stmt, ast.Try):
                walk_block(stmt.body, local_scope, in_loop, in_func, func_assigned_lines)
                for h in stmt.handlers:
                    extra = {h.name} if h.name else set()
                    walk_block(h.body, local_scope | extra, in_loop, in_func, func_assigned_lines)
                walk_block(stmt.orelse, local_scope, in_loop, in_func, func_assigned_lines)
                walk_block(stmt.finalbody, local_scope, in_loop, in_func, func_assigned_lines)
                continue

            # Bare control-keyword typos (`brek`, `contin`, `retur`)
            if isinstance(stmt, ast.Expr) and isinstance(stmt.value, ast.Name):
                ident = stmt.value.id
                if ident not in known_globals and ident not in local_scope and len(ident) >= 3:
                    allowed = (["break", "continue"] if in_loop else []) + (["return"] if in_func else [])
                    best_kw = None
                    best_score = 0.0
                    for kw in allowed:
                        sim = string_similarity(ident, kw)
                        dist = damerau_levenshtein(ident.lower(), kw)
                        scope_prior = 0.32 if (in_loop and kw in LOOP_ONLY_KEYWORDS) or (in_func and kw == "return") else 0.14
                        score = min(0.99, round(sim * 0.65 + scope_prior + (0.10 if dist == 1 else 0.0), 3))
                        if dist <= 2 and score >= 0.78 and score > best_score:
                            best_score = score
                            best_kw = kw
                    if best_kw:
                        ln = stmt.lineno
                        raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                        col = stmt.value.col_offset + 1
                        end_col = getattr(stmt.value, "end_col_offset", col + len(ident) - 1) + 1
                        after_ln = raw_line[: col - 1] + best_kw + raw_line[end_col - 1 :]
                        qf = QuickFixProposal(
                            title=f"Replace '{ident}' with '{best_kw}'",
                            line=ln,
                            column=col,
                            endLine=ln,
                            endColumn=end_col,
                            beforeCode=raw_line,
                            afterCode=after_ln,
                            replacementText=best_kw,
                        )
                        diagnostics.append(UniversalDiagnostic(
                            id=f"kw-typo-{ln}-{col}",
                            errorType="Keyword Typo",
                            category="Keyword / Typographical Error",
                            severity="error",
                            priority=1,
                            source="static_analyzer",
                            line=ln,
                            column=col,
                            endLine=ln,
                            endColumn=end_col,
                            actualEvidence=f"Unresolved identifier '{ident}' inside {'loop' if in_loop else 'function'} body.",
                            codeLine=raw_line,
                            incorrectToken=ident,
                            suggestedCorrection=best_kw,
                            confidence=best_score,
                            confidenceLabel="high",
                            contextualAnalysis=f"'{ident}' is not defined anywhere and matches Python control keyword '{best_kw}'.",
                            alternatives=[SuggestionAlternative(replacement=best_kw, confidence=best_score, reason=f"Control keyword '{best_kw}'.", quickFix=qf)],
                            quickFix=qf,
                        ))
                        continue

            # Check all Load references in this statement (excluding comprehension targets)
            comp_locals: set[str] = set()
            for child in ast.walk(stmt):
                if isinstance(child, (ast.ListComp, ast.SetComp, ast.GeneratorExp, ast.DictComp)):
                    for gen in child.generators:
                        for tn in ast.walk(gen.target):
                            if isinstance(tn, ast.Name):
                                comp_locals.add(tn.id)
                elif isinstance(child, ast.Lambda):
                    for a in child.args.args:
                        comp_locals.add(a.arg)

            for child in ast.walk(stmt):
                if isinstance(child, ast.Name) and isinstance(child.ctx, ast.Load):
                    name = child.id
                    if name in BUILTIN_NAMES or name in comp_locals:
                        continue
                    ln = child.lineno
                    raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
                    col = child.col_offset + 1
                    end_col = (getattr(child, "end_col_offset", col + len(name) - 1) or (col + len(name) - 1)) + 1

                    # Case A: Defined in this scope, but LATER than this line (used before assignment)
                    assigned_ln = (
                        func_assigned_lines.get(name)
                        if in_func and name in func_assigned_lines
                        else symtab["assigned"].get(name) if name in symtab["assigned"] and not in_func else None
                    )
                    if assigned_ln is not None and assigned_ln > ln:
                        diagnostics.append(UniversalDiagnostic(
                            id=f"before-assign-{ln}-{col}",
                            errorType="UnboundLocalError" if in_func else "NameError",
                            category="Variable / Scope Error",
                            severity="error",
                            priority=2,
                            source="static_analyzer",
                            line=ln,
                            column=col,
                            endLine=ln,
                            endColumn=end_col,
                            actualEvidence=f"Variable '{name}' is referenced on line {ln} before its assignment on line {assigned_ln}.",
                            codeLine=raw_line,
                            incorrectToken=name,
                            suggestedCorrection=f"Assign '{name}' before line {ln}.",
                            confidence=0.90,
                            confidenceLabel="high",
                            contextualAnalysis=f"'{name}' is assigned later on line {assigned_ln}, so evaluating it on line {ln} fails.",
                        ))
                        continue

                    # Case B: Undefined identifier in current scope
                    visible = local_scope | symtab["all_defined"] | BUILTIN_NAMES
                    if name not in visible:
                        matches = find_closest_identifier(name, visible)
                        top = matches[0] if matches else None
                        alts: list[SuggestionAlternative] = []
                        qf = None
                        for m in matches:
                            after_ln = raw_line[: col - 1] + m["replacement"] + raw_line[end_col - 1 :]
                            mqf = QuickFixProposal(
                                title=f"Replace '{name}' with '{m['replacement']}'",
                                line=ln,
                                column=col,
                                endLine=ln,
                                endColumn=end_col,
                                beforeCode=raw_line,
                                afterCode=after_ln,
                                replacementText=m["replacement"],
                            )
                            alts.append(SuggestionAlternative(
                                replacement=m["replacement"],
                                confidence=m["confidence"],
                                reason=f"'{m['replacement']}' is defined in scope and closely matches '{name}'.",
                                quickFix=mqf,
                            ))
                        if alts:
                            qf = alts[0].quickFix
                        diagnostics.append(UniversalDiagnostic(
                            id=f"undef-var-{ln}-{col}",
                            errorType="NameError",
                            category="Name / Variable Error",
                            severity="error",
                            priority=2,
                            source="static_analyzer",
                            line=ln,
                            column=col,
                            endLine=ln,
                            endColumn=end_col,
                            actualEvidence=f"NameError: name '{name}' is not defined.",
                            codeLine=raw_line,
                            incorrectToken=name,
                            suggestedCorrection=top["replacement"] if top else f"Define '{name}' before using it.",
                            confidence=top["confidence"] if top else 0.92,
                            confidenceLabel="high" if top else "moderate",
                            contextualAnalysis=(
                                f"The identifier '{top['replacement']}' exists in scope, whereas '{name}' has not been defined."
                                if top
                                else f"'{name}' is used on line {ln} without being defined or imported in scope."
                            ),
                            alternatives=alts,
                            quickFix=qf,
                        ))

            # Update local_scope if this statement assigns module-level vars in order
            if isinstance(stmt, ast.Assign):
                for t in stmt.targets:
                    for tn in ast.walk(t):
                        if isinstance(tn, ast.Name):
                            local_scope.add(tn.id)
            elif isinstance(stmt, ast.AugAssign) and isinstance(stmt.target, ast.Name):
                local_scope.add(stmt.target.id)
            elif isinstance(stmt, ast.AnnAssign) and isinstance(stmt.target, ast.Name):
                local_scope.add(stmt.target.id)

    top_assigned = set(symtab["functions"].keys()) | set(symtab["classes"].keys()) | symtab["imports"]
    walk_block(getattr(tree, "body", []), top_assigned, False, False, {})
    return diagnostics
