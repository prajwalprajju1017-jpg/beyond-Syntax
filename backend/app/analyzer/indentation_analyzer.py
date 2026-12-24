"""Python IndentationError and TabError analyzer."""
from __future__ import annotations

from app.analyzer.models import QuickFixProposal, SuggestionAlternative, UniversalDiagnostic


def analyze_indentation_error(
    exc: IndentationError,
    source_lines: list[str],
    raw_traceback: str = "",
) -> UniversalDiagnostic:
    line_num = exc.lineno or 1
    col = exc.offset or 1
    raw_line = source_lines[line_num - 1] if 1 <= line_num <= len(source_lines) else ""
    msg = exc.msg or "invalid indentation"

    is_tab_err = isinstance(exc, TabError) or "tab" in msg.lower()
    err_type = "TabError" if is_tab_err else "IndentationError"

    quick_fix: QuickFixProposal | None = None
    suggested_text = "Check indentation alignment (use 4 spaces per block level)."
    analysis = (
        "Python uses consistent leading whitespace to define code blocks. "
        "This line breaks the expected block indentation."
    )

    if "expected an indented block" in msg:
        leading = len(raw_line) - len(raw_line.lstrip(" \t"))
        # Calculate expected indent based on previous non-empty header line
        prev_indent = 0
        for idx in range(line_num - 2, -1, -1):
            prev_raw = source_lines[idx]
            if prev_raw.strip() and not prev_raw.lstrip().startswith("#"):
                prev_indent = len(prev_raw) - len(prev_raw.lstrip(" "))
                break
        target_spaces = " " * (prev_indent + 4)
        after_line = target_spaces + raw_line.lstrip(" \t")
        suggested_text = f"Indent line {line_num} by {prev_indent + 4} spaces inside its parent block."
        analysis = (
            "A compound statement ending with ':' (such as if, for, while, or def) "
            "requires its body statement on the next line to be indented."
        )
        quick_fix = QuickFixProposal(
            title=f"Indent Line {line_num}",
            line=line_num,
            column=1,
            endLine=line_num,
            endColumn=len(raw_line) + 1,
            beforeCode=raw_line,
            afterCode=after_line,
            replacementText=after_line,
        )
    elif "unexpected indent" in msg:
        target_spaces = ""
        for idx in range(line_num - 2, -1, -1):
            prev_raw = source_lines[idx]
            if prev_raw.strip() and not prev_raw.lstrip().startswith("#"):
                target_spaces = " " * (len(prev_raw) - len(prev_raw.lstrip(" ")))
                break
        after_line = target_spaces + raw_line.lstrip(" \t")
        suggested_text = "Remove extra leading spaces so alignment matches the current block."
        analysis = "This line has extra leading spaces without an opening ':' block header above it."
        quick_fix = QuickFixProposal(
            title=f"Align indentation on Line {line_num}",
            line=line_num,
            column=1,
            endLine=line_num,
            endColumn=len(raw_line) + 1,
            beforeCode=raw_line,
            afterCode=after_line,
            replacementText=after_line,
        )
    elif is_tab_err:
        after_line = raw_line.replace("\t", "    ")
        suggested_text = "Convert tabs to 4 spaces consistently."
        analysis = "Mixing Tab characters and spaces confuses Python's block indentation tracker."
        quick_fix = QuickFixProposal(
            title="Convert tabs to 4 spaces",
            line=line_num,
            column=1,
            endLine=line_num,
            endColumn=len(raw_line) + 1,
            beforeCode=raw_line,
            afterCode=after_line,
            replacementText=after_line,
        )

    alts = (
        [
            SuggestionAlternative(
                replacement=quick_fix.afterCode,
                confidence=0.92,
                reason=suggested_text,
                quickFix=quick_fix,
            )
        ]
        if quick_fix
        else []
    )

    return UniversalDiagnostic(
        id=f"indent-{line_num}-{col}",
        errorType=err_type,
        category="Indentation Error",
        severity="error",
        priority=1,
        source="python_parser",
        line=line_num,
        column=col,
        endLine=line_num,
        endColumn=len(raw_line) + 1,
        actualEvidence=f"{err_type}: {msg}",
        codeLine=raw_line,
        incorrectToken=raw_line.strip() or "(leading whitespace)",
        suggestedCorrection=suggested_text,
        confidence=0.94 if quick_fix else 0.78,
        confidenceLabel="high" if quick_fix else "moderate",
        contextualAnalysis=analysis,
        alternatives=alts,
        quickFix=quick_fix,
        technicalDetails=raw_traceback or f"{err_type} on line {line_num}, col {col}: {msg}",
    )
