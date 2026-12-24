"""JavaScript language diagnostic adapter using Node.js syntax/runtime output."""
from __future__ import annotations

from app.analyzer.compiler_analyzer import analyze_javascript_output
from app.analyzer.generic_logical_checks import analyze_generic_logic
from app.analyzer.models import UniversalDiagnostic


def analyze_javascript(
    source_code: str,
    stderr: str = "",
    stdout: str | None = None,
    expected_output: str | None = None,
    exec_status: str | None = None,
) -> tuple[list[UniversalDiagnostic], str]:
    lines = source_code.splitlines()
    diags = analyze_javascript_output(stderr, lines) if stderr.strip() else []
    if not any(d.severity == "error" for d in diags):
        diags.extend(analyze_generic_logic("javascript", source_code, lines, stdout, expected_output, exec_status))
    return diags, f"JavaScript analyzer ({len(diags)} finding(s))"
