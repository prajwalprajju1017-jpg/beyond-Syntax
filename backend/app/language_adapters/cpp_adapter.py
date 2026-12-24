"""C++ language diagnostic adapter using real G++ compiler/sanitizer evidence."""
from __future__ import annotations

from app.analyzer.compiler_analyzer import analyze_c_cpp_compiler_output
from app.analyzer.generic_logical_checks import analyze_generic_logic
from app.analyzer.models import UniversalDiagnostic


def analyze_cpp(
    source_code: str,
    stderr: str = "",
    stdout: str | None = None,
    expected_output: str | None = None,
    exec_status: str | None = None,
    problem_description: str | None = None,
) -> tuple[list[UniversalDiagnostic], str]:
    lines = source_code.splitlines()
    diags = analyze_c_cpp_compiler_output("cpp", stderr, lines) if stderr.strip() else []
    if not any(d.severity == "error" for d in diags):
        diags.extend(analyze_generic_logic("cpp", source_code, lines, stdout, expected_output, exec_status, problem_description))
    return diags, f"C++ analyzer ({len(diags)} finding(s))"
