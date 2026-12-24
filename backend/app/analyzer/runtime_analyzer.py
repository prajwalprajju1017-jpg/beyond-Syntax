"""Structured Python runtime exception analyzer combining traceback and AST context."""
from __future__ import annotations

import ast
import builtins
import difflib
import re
import sys
from typing import Any

from app.analyzer.models import QuickFixProposal, SuggestionAlternative, UniversalDiagnostic
from app.analyzer.token_analyzer import COMMON_BUILTINS, find_closest_identifier

KNOWN_MODULES = set(getattr(sys, "stdlib_module_names", ())) | {
    "math", "random", "json", "re", "datetime", "collections", "itertools",
    "functools", "statistics", "string", "csv", "decimal", "fractions",
}


def _extract_last_python_location(stderr: str) -> tuple[int | None, str, str]:
    line_matches = re.findall(r'File ".*?", line (\d+)', stderr)
    line_num = int(line_matches[-1]) if line_matches else None
    lines = [l.rstrip() for l in stderr.strip().splitlines() if l.strip()]
    last_line = lines[-1] if lines else ""
    m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$", last_line)
    if m:
        return line_num, m.group(1), m.group(2) or m.group(1)
    return line_num, "RuntimeError", last_line or "Execution failed with an error."


def analyze_python_runtime_error(
    stderr: str,
    source_lines: list[str],
    tree: ast.AST | None = None,
    symtab: dict[str, Any] | None = None,
) -> list[UniversalDiagnostic]:
    if not stderr.strip():
        return []

    line_num, exc_type, exc_msg = _extract_last_python_location(stderr)
    raw_line = source_lines[line_num - 1] if line_num and 1 <= line_num <= len(source_lines) else ""
    actual_evidence = f"{exc_type}: {exc_msg}"

    col: int | None = 1 if line_num else None
    end_col: int | None = (len(raw_line) + 1) if raw_line else None
    incorrect_token: str | None = raw_line.strip() or None
    suggested: str | None = None
    confidence: float | None = None
    conf_label: str | None = None
    analysis = exc_msg
    category = "Runtime Error"
    status_badge: str | None = None
    quick_fix: QuickFixProposal | None = None
    alts: list[SuggestionAlternative] = []

    known_symbols: set[str] = set()
    if symtab:
        known_symbols = set(symtab.get("all_defined", set())) | set(dir(builtins)) | COMMON_BUILTINS

    # 1. NameError / UnboundLocalError
    if exc_type in {"NameError", "UnboundLocalError"}:
        category = "Name / Variable Error"
        nm = re.search(r"name '([^']+)' is not defined", exc_msg) or re.search(r"local variable '([^']+)'", exc_msg)
        missing_name = nm.group(1) if nm else None
        if missing_name:
            incorrect_token = missing_name
            if raw_line and missing_name in raw_line:
                m_idx = re.search(rf"\b{re.escape(missing_name)}\b", raw_line)
                if m_idx:
                    col = m_idx.start() + 1
                    end_col = m_idx.end() + 1
            matches = find_closest_identifier(missing_name, known_symbols)
            if matches:
                top = matches[0]
                suggested = top["replacement"]
                confidence = top["confidence"]
                conf_label = "high" if confidence >= 0.84 else "moderate"
                analysis = (
                    f"The variable or symbol '{top['replacement']}' is defined in scope, "
                    f"but line {line_num or '?'} references '{missing_name}', which has not been defined."
                )
                for match in matches:
                    cand_qf = None
                    if line_num and col and end_col and raw_line:
                        after_ln = raw_line[: col - 1] + match["replacement"] + raw_line[end_col - 1 :]
                        cand_qf = QuickFixProposal(
                            title=f"Replace '{missing_name}' with '{match['replacement']}'",
                            line=line_num,
                            column=col,
                            endLine=line_num,
                            endColumn=end_col,
                            beforeCode=raw_line,
                            afterCode=after_ln,
                            replacementText=match["replacement"],
                        )
                    alts.append(SuggestionAlternative(
                        replacement=match["replacement"],
                        confidence=match["confidence"],
                        reason=f"Defined identifier '{match['replacement']}' closely matches '{missing_name}'.",
                        quickFix=cand_qf,
                    ))
                quick_fix = alts[0].quickFix
            else:
                suggested = f"Define or assign '{missing_name}' before line {line_num or '?'}."
                confidence = 0.90
                conf_label = "high"
                analysis = f"'{missing_name}' does not exist in scope when line {line_num or '?'} executes."

    # 2. IndexError
    elif exc_type == "IndexError":
        category = "Array / Collection Error"
        sub_match = re.search(r"([A-Za-z_][A-Za-z0-9_]*)\[([^\]]+)\]", raw_line)
        if sub_match:
            incorrect_token = sub_match.group(0)
            col = sub_match.start() + 1
            end_col = sub_match.end() + 1
        suggested = "Use a valid zero-based index (0 to len(collection) - 1)."
        confidence = 0.95
        conf_label = "high"
        analysis = (
            "Python sequences use zero-based indexing from 0 to length - 1. "
            "The accessed index stepped outside the list bounds during execution."
        )

    # 3. KeyError
    elif exc_type == "KeyError":
        category = "Array / Collection Error"
        sub_match = re.search(r"([A-Za-z_][A-Za-z0-9_]*)\[([^\]]+)\]", raw_line)
        if sub_match:
            arr_n = sub_match.group(1)
            key_expr = sub_match.group(2)
            incorrect_token = sub_match.group(0)
            col = sub_match.start() + 1
            end_col = sub_match.end() + 1
            replacement = f"{arr_n}.get({key_expr})"
            suggested = f"Use {replacement} or check `if {key_expr} in {arr_n}:` before lookup."
            if line_num and raw_line:
                quick_fix = QuickFixProposal(
                    title=f"Safely access with {replacement}",
                    line=line_num,
                    column=col,
                    endLine=line_num,
                    endColumn=end_col,
                    beforeCode=raw_line,
                    afterCode=raw_line[: col - 1] + replacement + raw_line[end_col - 1 :],
                    replacementText=replacement,
                )
        else:
            suggested = "Check that the key exists (`in dict`) or use `.get(key, default)`."
        confidence = 0.92
        conf_label = "high"
        analysis = f"Dictionary lookup failed because key {exc_msg} is missing in the dictionary."

    # 4. TypeError
    elif exc_type == "TypeError":
        category = "Data Type / Type Error"
        if "missing" in exc_msg and "argument" in exc_msg or "positional argument" in exc_msg or "keyword argument" in exc_msg:
            category = "Function Error"
            suggested = "Match the number and names of arguments to the function definition."
        elif "unsupported operand type" in exc_msg and "+" in raw_line:
            suggested = "Convert incompatible operands to matching types (e.g. str(...) for text or int/float(...) for numbers)."
        elif "not callable" in exc_msg:
            suggested = "Verify you are not calling a non-function variable or using () instead of []."
        else:
            suggested = "Check the runtime types of values used in this operation."
        confidence = 0.90
        conf_label = "high"
        analysis = f"An operation or function call received incompatible types or arguments: {exc_msg}."

    # 5. ValueError (distinguish input format mismatch from generic ValueError)
    elif exc_type == "ValueError":
        is_input_conversion = (
            "input(" in raw_line
            and any(k in exc_msg.lower() for k in ("invalid literal", "could not convert", "not enough values"))
        )
        if is_input_conversion:
            category = "Input Handling Error"
            incorrect_token = None
            status_badge = "Valid Code · Invalid Input Format"
            suggested = (
                "1. Provide input matching the expected type in the Code Studio Input panel "
                "(e.g., an integer for int(input())). "
                "2. If multiple values are requested, supply each on its own line. "
                "3. Optionally wrap conversion in try/except ValueError."
            )
            analysis = (
                f"Your input statement is valid, but the supplied input could not be converted ({exc_msg}). "
                "Update the input format in the Code Studio input panel."
            )
            confidence = 0.96
            conf_label = "high"
        else:
            category = "Data Type / Value Error"
            suggested = "Validate input format or value range before conversion/unpacking."
            confidence = 0.90
            conf_label = "high"
            analysis = f"A function received an argument of the right type, but with an invalid value ({exc_msg})."

    # 5b. EOFError (missing/exhausted stdin in input())
    elif exc_type == "EOFError":
        category = "Input Handling Error"
        incorrect_token = None
        status_badge = "Valid Code · Stdin Missing"
        suggested = (
            "1. Provide the required input in the Code Studio input panel. "
            "2. Verify that the input format matches what the program expects. "
            "3. If multiple inputs are requested (or input is inside a loop), provide all required values on separate lines."
        )
        analysis = (
            "The program requested input, but no input (or not enough lines) was available through the execution environment (EOF reached). "
            "Your input statement is valid — this is not a syntax error."
        )
        confidence = 0.98
        conf_label = "high"

    # 6. ZeroDivisionError
    elif exc_type == "ZeroDivisionError":
        category = "Arithmetic / Runtime Error"
        div_m = re.search(r"([^\s]+\s*(?://|/|%)\s*[^\s,;)]+)", raw_line)
        if div_m:
            incorrect_token = div_m.group(1)
        suggested = "Check that the denominator is non-zero (`if divisor != 0:`) before dividing."
        confidence = 0.97
        conf_label = "high"
        analysis = "Execution attempted to divide or compute modulo by zero."

    # 7. AttributeError
    elif exc_type == "AttributeError":
        category = "Object-Oriented / Attribute Error"
        attr_m = re.search(r"has no attribute '([^']+)'", exc_msg)
        bad_attr = attr_m.group(1) if attr_m else None
        if bad_attr:
            incorrect_token = bad_attr
            if raw_line and bad_attr in raw_line:
                m_idx = re.search(rf"\.{re.escape(bad_attr)}\b", raw_line)
                if m_idx:
                    col = m_idx.start() + 2
                    end_col = m_idx.end() + 1
            if "NoneType" in exc_msg:
                suggested = "Check for `None` before accessing attributes/methods, or inspect why the variable became `None`."
                analysis = f"The object evaluated to `None` instead of its expected type, so `.{bad_attr}` does not exist."
            else:
                list_methods = {"append", "extend", "insert", "remove", "pop", "clear", "sort", "reverse", "copy", "count", "index"}
                str_methods = {"lower", "upper", "strip", "split", "join", "replace", "find", "startswith", "endswith"}
                dict_methods = {"get", "keys", "values", "items", "update", "pop"}
                pool = list_methods | str_methods | dict_methods
                close = difflib.get_close_matches(bad_attr, list(pool), n=2, cutoff=0.65)
                if close and line_num and col and end_col:
                    suggested = close[0]
                    after_ln = raw_line[: col - 1] + close[0] + raw_line[end_col - 1 :]
                    quick_fix = QuickFixProposal(
                        title=f"Replace '.{bad_attr}' with '.{close[0]}'",
                        line=line_num,
                        column=col,
                        endLine=line_num,
                        endColumn=end_col,
                        beforeCode=raw_line,
                        afterCode=after_ln,
                        replacementText=close[0],
                    )
                else:
                    suggested = f"Check spelling and object type for attribute '.{bad_attr}'."
                analysis = exc_msg
        confidence = 0.91
        conf_label = "high"

    # 8. ImportError / ModuleNotFoundError
    elif exc_type in {"ImportError", "ModuleNotFoundError"}:
        category = "Import / Module Error"
        mod_m = re.search(r"No module named '([^']+)'", exc_msg)
        bad_mod = mod_m.group(1) if mod_m else None
        if bad_mod:
            incorrect_token = bad_mod
            if raw_line and bad_mod in raw_line:
                m_idx = re.search(rf"\b{re.escape(bad_mod)}\b", raw_line)
                if m_idx:
                    col = m_idx.start() + 1
                    end_col = m_idx.end() + 1
            close_mods = difflib.get_close_matches(bad_mod, sorted(KNOWN_MODULES), n=2, cutoff=0.72)
            if close_mods and line_num and col and end_col:
                suggested = close_mods[0]
                after_ln = raw_line[: col - 1] + close_mods[0] + raw_line[end_col - 1 :]
                quick_fix = QuickFixProposal(
                    title=f"Replace module '{bad_mod}' with '{close_mods[0]}'",
                    line=line_num,
                    column=col,
                    endLine=line_num,
                    endColumn=end_col,
                    beforeCode=raw_line,
                    afterCode=after_ln,
                    replacementText=close_mods[0],
                )
            else:
                suggested = None
            analysis = (
                f"Module '{bad_mod}' could not be imported in the sandbox environment. "
                + (f"Did you mean Python standard module '{close_mods[0]}'?" if close_mods else "Check module spelling or whether third-party packages are supported.")
            )
        confidence = 0.88
        conf_label = "moderate"

    # 9. RecursionError / OverflowError / FileNotFoundError
    elif exc_type == "RecursionError":
        category = "Loop / Recursion Error"
        suggested = "Verify your recursive base case condition stops recursion cleanly."
        confidence = 0.94
        conf_label = "high"
        analysis = "A recursive function called itself until Python's maximum recursion depth limit was exceeded."
    elif exc_type == "OverflowError":
        category = "Arithmetic / Runtime Error"
        suggested = "Check for unbounded numeric growth in loops or exponentiation."
        confidence = 0.90
        conf_label = "high"
    elif exc_type == "FileNotFoundError":
        category = "File / IO Error"
        suggested = "Check file path or avoid reading missing external files inside sandbox runs."
        confidence = 0.90
        conf_label = "high"

    return [
        UniversalDiagnostic(
            id=f"runtime-{exc_type}-{line_num or 0}",
            errorType=exc_type,
            category=category,
            severity="error",
            priority=4,
            source="runtime_evidence",
            line=line_num,
            column=col,
            endLine=line_num,
            endColumn=end_col,
            actualEvidence=actual_evidence,
            codeLine=raw_line,
            incorrectToken=incorrect_token,
            suggestedCorrection=suggested,
            confidence=confidence,
            confidenceLabel=conf_label,
            contextualAnalysis=analysis,
            alternatives=alts,
            quickFix=quick_fix,
            technicalDetails=stderr.strip(),
            statusBadge=status_badge,
        )
    ]
