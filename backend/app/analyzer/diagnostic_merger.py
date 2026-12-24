"""Diagnostic deduplication, prioritization, and summary calculator."""
from __future__ import annotations

from app.analyzer.models import DiagnosticReportSummary, UniversalDiagnostic


def merge_and_summarize(diagnostics: list[UniversalDiagnostic]) -> tuple[list[UniversalDiagnostic], DiagnosticReportSummary]:
    """Deduplicate overlapping static/runtime findings at the same location,
    prioritize syntax -> compile -> static/logic -> runtime -> warnings, and summarize."""
    by_slot: dict[tuple[int | None, str], UniversalDiagnostic] = {}

    for diag in diagnostics:
        # Merge same-line NameError / IndexError / TypeError static vs confirmed runtime:
        # prefer confirmed runtime_evidence over static potential_issue unless static has a better token QuickFix
        norm_type = (
            diag.errorType
            .replace("Potential Indexing / Loop Boundary Error", "IndexError")
            .replace("Loop Boundary Skips Index 0", "LoopBoundary")
        )
        # Allow independent findings on the same line if their error types genuinely differ
        key = (diag.line, norm_type)
        existing = by_slot.get(key)
        if existing is None:
            by_slot[key] = diag
        else:
            # Keep the higher-confidence / quickFix-equipped version while preserving runtime evidence
            if existing.source == "runtime_evidence" and diag.quickFix and not existing.quickFix:
                existing.quickFix = diag.quickFix
                existing.alternatives = diag.alternatives or existing.alternatives
                existing.suggestedCorrection = diag.suggestedCorrection or existing.suggestedCorrection
            elif diag.source == "runtime_evidence" and existing.source != "runtime_evidence":
                if existing.quickFix and not diag.quickFix:
                    diag.quickFix = existing.quickFix
                    diag.alternatives = existing.alternatives or diag.alternatives
                    diag.suggestedCorrection = existing.suggestedCorrection or diag.suggestedCorrection
                by_slot[key] = diag

    ordered = sorted(
        by_slot.values(),
        key=lambda d: (d.priority, d.line if d.line is not None else 999999, d.column if d.column is not None else 0),
    )

    summary = DiagnosticReportSummary(
        totalDiagnostics=len(ordered),
        confirmedErrors=sum(1 for d in ordered if d.severity == "error"),
        potentialIssues=sum(1 for d in ordered if d.severity == "potential_issue"),
        warnings=sum(1 for d in ordered if d.severity == "warning"),
        suggestions=sum(1 for d in ordered if d.severity == "suggestion"),
    )
    return ordered, summary
