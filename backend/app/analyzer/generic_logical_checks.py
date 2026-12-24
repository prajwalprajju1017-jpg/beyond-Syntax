"""Shared static logical checks and expected-output mismatch comparison for C, C++, Java, and JS."""
from __future__ import annotations

import re

from app.analyzer.logical_analyzer import _display_actual_for_expected, _outputs_match
from app.analyzer.models import QuickFixProposal, UniversalDiagnostic


def analyze_generic_logic(
    language: str,
    source_code: str,
    source_lines: list[str],
    actual_output: str | None = None,
    expected_output: str | None = None,
    exec_status: str | None = None,
    problem_description: str | None = None,
) -> list[UniversalDiagnostic]:
    diagnostics: list[UniversalDiagnostic] = []
    has_req = bool((expected_output and expected_output.strip()) or (problem_description and problem_description.strip()))

    # Track array declarations and zero-initialized accumulators across lines
    arr_sizes: dict[str, int] = {}
    zero_vars: dict[str, int] = {}

    for idx, line in enumerate(source_lines, start=1):
        stripped = line.strip()
        if not stripped or stripped.startswith("//") or stripped.startswith("/*") or stripped.startswith("*"):
            continue

        # Capture fixed array sizes (e.g., `int arr[5] = ...` or `int[] a = {1,2,3}` or `int a[] = {1,2,3}`)
        m_arr_n = re.search(r"\b(\w+)\s*\[(\d+)\]", line)
        if m_arr_n and ("=" in line or ";" in line):
            arr_sizes[m_arr_n.group(1)] = int(m_arr_n.group(2))
        m_arr_init = re.search(r"\b(\w+)\s*(?:\[\])?\s*=\s*\{([^}]+)\}", line)
        if m_arr_init:
            arr_sizes[m_arr_init.group(1)] = len([x for x in m_arr_init.group(2).split(",") if x.strip()])

        m_zero = re.match(r"^(?:(?:int|long|float|double|var|let)\s+)?(\w+)\s*=\s*0(?:\.0+)?\s*;", stripped)
        if m_zero:
            zero_vars[m_zero.group(1)] = idx

        # 1. Assignment inside `if (...)` / `while (...)`: `if (x = 5)` instead of `if (x == 5)`
        m_assign = re.search(r"\b(?:if|while)\s*\(([^;{}()]*?[^!<>=])=([^=][^;{}()]*)\)", line)
        if m_assign and "===" not in m_assign.group(0):
            bad_cond = m_assign.group(0)
            col = line.find(bad_cond) + 1
            eq_pos = line.find("=", col - 1)
            qf = None
            if eq_pos >= 0:
                after_ln = line[:eq_pos] + "==" + line[eq_pos + 1 :]
                qf = QuickFixProposal(
                    title="Use equality comparison '==' instead of assignment '='",
                    line=idx,
                    column=eq_pos + 1,
                    endLine=idx,
                    endColumn=eq_pos + 2,
                    beforeCode=line,
                    afterCode=after_ln,
                    replacementText="==",
                )
            diagnostics.append(
                UniversalDiagnostic(
                    id=f"generic-assign-cond-{idx}",
                    errorType="Assignment in Condition",
                    category="Logical Error",
                    severity="potential_issue",
                    priority=3,
                    source="static_analyzer",
                    line=idx,
                    column=col,
                    endLine=idx,
                    endColumn=col + len(bad_cond),
                    actualEvidence=f"Condition '{bad_cond}' uses '=' instead of '=='.",
                    codeLine=line,
                    incorrectToken=bad_cond,
                    suggestedCorrection=bad_cond.replace("=", "==", 1),
                    actualBehaviour="Assigns a value inside the condition and evaluates truthiness of the assigned value.",
                    confidence=0.88,
                    confidenceLabel="moderate",
                    contextualAnalysis=f"In {language.upper()}, '=' assigns a value inside the condition instead of comparing values with '=='.",
                    quickFix=qf,
                    statusBadge="POTENTIAL LOGICAL ISSUE",
                )
            )

        # 2. Stray semicolon immediately after `if (...) ;` or `for (...) ;`
        m_semi = re.match(r"^\s*(?:if|for|while)\s*\([^)]+\)\s*;", line)
        if m_semi:
            diagnostics.append(
                UniversalDiagnostic(
                    id=f"generic-stray-semi-{idx}",
                    errorType="Stray Semicolon on Control Statement",
                    category="Logical Error",
                    severity="potential_issue",
                    priority=3,
                    source="static_analyzer",
                    line=idx,
                    column=1,
                    endLine=idx,
                    endColumn=len(line) + 1,
                    actualEvidence=f"Control statement ends with ';' on line {idx}, making its body empty.",
                    codeLine=line,
                    incorrectToken=m_semi.group(0).strip(),
                    suggestedCorrection="Remove the trailing ';' before the '{' block.",
                    actualBehaviour="Body executes unconditionally instead of inside the control statement.",
                    confidence=0.92,
                    confidenceLabel="high",
                    contextualAnalysis="A semicolon directly after if/for/while terminates the branch or loop body prematurely.",
                    statusBadge="POTENTIAL LOGICAL ISSUE",
                )
            )

        # 3. Off-by-one loop bound `i <= length` or `i <= N` when indexing zero-based array
        m_for_le = re.search(r"\bfor\s*\([^;]*;\s*(\w+)\s*<=\s*([A-Za-z0-9_.()]+)\s*;", line)
        if m_for_le:
            ivar, bound = m_for_le.group(1), m_for_le.group(2)
            uses_zero_based = any(
                f"[{ivar}]" in source_lines[k]
                for k in range(idx - 1, min(len(source_lines), idx + 6))
            )
            is_len_expr = ".length" in bound or ".size()" in bound or "sizeof" in bound
            matched_arr_len = is_len_expr or any(sz > 0 and bound == str(sz) for sz in arr_sizes.values())
            if uses_zero_based and matched_arr_len:
                old_cmp = f"{ivar} <= {bound}"
                new_cmp = f"{ivar} < {bound}"
                col = line.find(old_cmp) + 1 if old_cmp in line else 1
                qf = (
                    QuickFixProposal(
                        title=f"Use strict '<' bound: {new_cmp}",
                        line=idx,
                        column=col,
                        endLine=idx,
                        endColumn=col + len(old_cmp),
                        beforeCode=line,
                        afterCode=line.replace(old_cmp, new_cmp, 1),
                        replacementText=new_cmp,
                    )
                    if old_cmp in line
                    else None
                )
                diagnostics.append(
                    UniversalDiagnostic(
                        id=f"generic-loop-le-{idx}",
                        errorType="Loop Boundary / Off-by-One Error",
                        category="Logical Error",
                        severity="potential_issue",
                        priority=3,
                        source="static_analyzer",
                        line=idx,
                        column=col,
                        endLine=idx,
                        endColumn=col + len(old_cmp),
                        actualEvidence=f"Loop uses '<=' against collection size '{bound}' while indexing [{ivar}].",
                        codeLine=line,
                        incorrectToken=old_cmp if old_cmp in line else stripped,
                        suggestedCorrection=new_cmp,
                        actualBehaviour=f"Loop reaches index {bound}, which is out of bounds for zero-based indices 0..({bound}-1).",
                        confidence=0.91,
                        confidenceLabel="high",
                        contextualAnalysis="Zero-based arrays in C/C++/Java end at index length - 1, so '<=' causes an out-of-bounds access on the last iteration.",
                        quickFix=qf,
                        statusBadge="POTENTIAL LOGICAL ISSUE",
                    )
                )

        # 4. Multiplicative accumulator initialized to 0 (`fact *= ...`)
        m_mult = re.match(r"^(?:\w+\s+)?(\w+)\s*\*=\s*.+;", stripped)
        if m_mult and m_mult.group(1) in zero_vars and zero_vars[m_mult.group(1)] < idx:
            vname = m_mult.group(1)
            init_ln = zero_vars[vname]
            init_raw = source_lines[init_ln - 1]
            qf = (
                QuickFixProposal(
                    title=f"Initialize '{vname} = 1' for multiplication",
                    line=init_ln,
                    column=1,
                    endLine=init_ln,
                    endColumn=len(init_raw) + 1,
                    beforeCode=init_raw,
                    afterCode=re.sub(rf"(\b{re.escape(vname)}\s*=\s*)0(\.0+)?\b", r"\g<1>1", init_raw),
                    replacementText=re.sub(rf"(\b{re.escape(vname)}\s*=\s*)0(\.0+)?\b", r"\g<1>1", init_raw),
                )
                if has_req
                else None
            )
            diagnostics.append(
                UniversalDiagnostic(
                    id=f"generic-zero-mult-{init_ln}",
                    errorType="Logical Error",
                    category="Logical Error",
                    severity="potential_issue",
                    priority=3,
                    source="static_analyzer",
                    line=init_ln,
                    column=1,
                    endLine=init_ln,
                    endColumn=len(init_raw) + 1,
                    actualEvidence=f"'{vname}' is initialized to 0 on line {init_ln} before '*=' on line {idx}.",
                    codeLine=init_raw,
                    incorrectToken=init_raw.strip(),
                    suggestedCorrection=f"Initialize {vname} = 1" if has_req else None,
                    actualBehaviour=f"Multiplying 0 repeatedly keeps '{vname}' fixed at 0.",
                    confidence=0.93,
                    confidenceLabel="high",
                    contextualAnalysis=f"A multiplicative accumulator ({vname} *= ...) must start at 1 instead of 0.",
                    quickFix=qf,
                    statusBadge="POTENTIAL LOGICAL ISSUE",
                )
            )

    if (
        exec_status in (None, "success")
        and expected_output is not None
        and expected_output.strip() != ""
        and actual_output is not None
        and not _outputs_match(actual_output, expected_output)
    ):
        shown_actual = _display_actual_for_expected(actual_output, expected_output)
        shown_expected = expected_output.strip()
        existing_logic = next((d for d in diagnostics if d.category == "Logical Error"), None)
        if existing_logic:
            existing_logic.severity = "error"
            existing_logic.priority = 2
            existing_logic.source = "runtime_evidence"
            existing_logic.actualOutput = shown_actual
            existing_logic.expectedOutput = shown_expected
            existing_logic.expectedBehaviour = (
                problem_description.strip()
                if problem_description and problem_description.strip()
                else f"Expected output {repr(shown_expected)}"
            )
            existing_logic.actualBehaviour = f"Program produced {repr(shown_actual)}."
            existing_logic.statusBadge = "CONFIRMED LOGICAL ERROR"
        else:
            diagnostics.append(
                UniversalDiagnostic(
                    id="generic-expected-mismatch",
                    errorType="Logical Error",
                    category="Logical Error",
                    severity="error",
                    priority=2,
                    source="runtime_evidence",
                    line=None,
                    column=None,
                    endLine=None,
                    endColumn=None,
                    actualEvidence=f"Actual output ({repr(shown_actual)}) does not match expected output ({repr(shown_expected)}).",
                    codeLine="",
                    incorrectToken=None,
                    suggestedCorrection="Inspect calculations, conditions, or loop bounds against the expected output.",
                    confidence=0.95,
                    confidenceLabel="high",
                    contextualAnalysis=f"The {language.upper()} program executed cleanly without runtime errors, but produced {repr(shown_actual)} instead of {repr(shown_expected)}.",
                    actualOutput=shown_actual,
                    expectedOutput=shown_expected,
                    expectedBehaviour=(
                        problem_description.strip()
                        if problem_description and problem_description.strip()
                        else f"Expected output {repr(shown_expected)}"
                    ),
                    actualBehaviour=f"Program produced {repr(shown_actual)}.",
                    statusBadge="CONFIRMED LOGICAL ERROR",
                )
            )

    return diagnostics
