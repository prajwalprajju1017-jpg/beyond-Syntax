"""Shared data structures for the Universal Intelligent Error Detection Engine."""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any


@dataclass
class QuickFixProposal:
    title: str
    line: int
    column: int
    endLine: int
    endColumn: int
    beforeCode: str
    afterCode: str
    replacementText: str

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class SuggestionAlternative:
    replacement: str
    confidence: float
    reason: str
    quickFix: QuickFixProposal | None = None

    def to_dict(self) -> dict[str, Any]:
        d = {
            "replacement": self.replacement,
            "confidence": self.confidence,
            "reason": self.reason,
        }
        if self.quickFix is not None:
            d["quickFix"] = self.quickFix.to_dict()
        return d


@dataclass
class UniversalDiagnostic:
    id: str
    errorType: str
    category: str
    severity: str  # "error" | "potential_issue" | "warning" | "suggestion"
    priority: int  # 1 Syntax/Indent -> 2 Compile -> 3 Static/Logic -> 4 Runtime -> 5 Warnings
    source: str  # "python_parser" | "static_analyzer" | "runtime_evidence" | "compiler_evidence" | "security_quality"
    line: int | None
    column: int | None
    endLine: int | None
    endColumn: int | None
    actualEvidence: str
    codeLine: str
    incorrectToken: str | None
    suggestedCorrection: str | None
    confidence: float | None
    confidenceLabel: str | None
    contextualAnalysis: str
    alternatives: list[SuggestionAlternative] = field(default_factory=list)
    quickFix: QuickFixProposal | None = None
    technicalDetails: str = ""
    actualOutput: str | None = None
    expectedOutput: str | None = None
    actualBehaviour: str | None = None
    expectedBehaviour: str | None = None
    statusBadge: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "errorType": self.errorType,
            "category": self.category,
            "severity": self.severity,
            "priority": self.priority,
            "source": self.source,
            "line": self.line,
            "column": self.column,
            "endLine": self.endLine,
            "endColumn": self.endColumn,
            "actualEvidence": self.actualEvidence,
            "codeLine": self.codeLine,
            "incorrectToken": self.incorrectToken,
            "suggestedCorrection": self.suggestedCorrection,
            "confidence": self.confidence,
            "confidenceLabel": self.confidenceLabel,
            "contextualAnalysis": self.contextualAnalysis,
            "alternatives": [a.to_dict() for a in self.alternatives],
            "quickFix": self.quickFix.to_dict() if self.quickFix else None,
            "technicalDetails": self.technicalDetails,
            "actualOutput": self.actualOutput,
            "expectedOutput": self.expectedOutput,
            "actualBehaviour": self.actualBehaviour,
            "expectedBehaviour": self.expectedBehaviour,
            "statusBadge": self.statusBadge,
        }


@dataclass
class DiagnosticReportSummary:
    totalDiagnostics: int = 0
    confirmedErrors: int = 0
    potentialIssues: int = 0
    warnings: int = 0
    suggestions: int = 0

    def to_dict(self) -> dict[str, int]:
        return asdict(self)
