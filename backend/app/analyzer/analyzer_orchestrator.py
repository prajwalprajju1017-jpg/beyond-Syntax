"""Central orchestrator for the Universal Intelligent Error Detection Engine."""
from __future__ import annotations

import json
from pathlib import Path
import sys
from typing import Any

# Ensure backend root is importable when invoked via `python -I analyzer_orchestrator.py`
_BACKEND_DIR = str(Path(__file__).resolve().parents[2])
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from app.analyzer.diagnostic_merger import merge_and_summarize
from app.language_adapters import (
    analyze_c,
    analyze_cpp,
    analyze_java,
    analyze_javascript,
    analyze_python,
)

ADAPTERS = {
    "python": analyze_python,
    "c": analyze_c,
    "cpp": analyze_cpp,
    "java": analyze_java,
    "javascript": analyze_javascript,
}


def compute_analysis_statuses(
    diagnostics: list[dict[str, Any]],
    exec_status: str | None,
    has_requirements: bool,
) -> dict[str, Any]:
    syntax_errs = [
        d for d in diagnostics
        if d.get("severity") == "error" and d.get("category") in {"Syntax Error", "Indentation Error", "Compilation Error", "Keyword Typo"}
    ]
    syntax_status = {
        "status": "error" if syntax_errs else "clean",
        "label": "Syntax Error" if syntax_errs else "Syntax Analysis: Clean",
    }

    input_errs = [
        d for d in diagnostics
        if d.get("category") in {"Input Handling Error", "Execution Environment Error", "MISSING_STANDARD_INPUT"}
    ]
    if exec_status is None:
        runtime_status = {"status": "not_run", "label": "Runtime Analysis: Not Run"}
    elif exec_status == "success":
        runtime_status = {"status": "passed", "label": "Runtime Analysis: Executed cleanly"}
    elif exec_status == "timeout":
        runtime_status = {"status": "timeout", "label": "Runtime Analysis: Timed Out"}
    elif exec_status == "missing_runtime":
        runtime_status = {"status": "missing_runtime", "label": "Runtime Analysis: Runtime Missing"}
    elif input_errs:
        runtime_status = {"status": "input_error", "label": "Runtime Analysis: Input Required (stdin)"}
    else:
        runtime_status = {"status": "error", "label": "Runtime Analysis: Error"}

    confirmed_logic = [
        d for d in diagnostics if d.get("severity") == "error" and d.get("category") == "Logical Error"
    ]
    potential_logic = [
        d for d in diagnostics
        if d.get("severity") == "potential_issue"
        and (d.get("category") == "Logical Error" or "Loop" in str(d.get("category", "")))
    ]

    if confirmed_logic:
        logical_status = {
            "status": "confirmed_error",
            "label": "CONFIRMED LOGICAL ERROR",
            "reason": f"{len(confirmed_logic)} confirmed logical mismatch(es) against expected behaviour.",
        }
    elif potential_logic:
        logical_status = {
            "status": "potential_issue",
            "label": "POTENTIAL LOGICAL ISSUE",
            "reason": f"{len(potential_logic)} suspicious logical pattern(s) found statically.",
        }
    elif has_requirements and exec_status == "success":
        logical_status = {
            "status": "verified",
            "label": "Logical Analysis: Verified",
            "reason": "Output matched provided expected behaviour / test criteria with no suspicious logic.",
        }
    else:
        logical_status = {
            "status": "not_verified",
            "label": "LOGICAL ANALYSIS NOT VERIFIED",
            "reason": "Supply expected behaviour or test cases to verify program logic.",
        }

    return {
        "syntax": syntax_status,
        "runtime": runtime_status,
        "logical": logical_status,
    }


def analyze_code_universally(
    language: str,
    source_code: str,
    stderr: str = "",
    stdout: str | None = None,
    expected_output: str | None = None,
    exec_status: str | None = None,
    problem_description: str | None = None,
) -> dict[str, Any]:
    lang = (language or "python").lower().strip()
    has_req = bool((expected_output and expected_output.strip()) or (problem_description and problem_description.strip()))
    adapter = ADAPTERS.get(lang)
    if adapter is None:
        return {
            "language": lang,
            "valid": True,
            "summary": {
                "totalDiagnostics": 0,
                "confirmedErrors": 0,
                "potentialIssues": 0,
                "warnings": 0,
                "suggestions": 0,
            },
            "analysisStatuses": compute_analysis_statuses([], exec_status, has_req),
            "diagnostics": [],
            "astSummary": f"No diagnostic adapter registered for '{lang}'.",
        }

    kwargs: dict[str, Any] = {
        "source_code": source_code,
        "stderr": stderr,
        "stdout": stdout,
        "expected_output": expected_output,
        "exec_status": exec_status,
    }
    if lang in ("python", "c", "cpp", "java"):
        kwargs["problem_description"] = problem_description
    raw_diags, ast_summary = adapter(**kwargs)
    merged, summary = merge_and_summarize(raw_diags)
    diag_dicts = [d.to_dict() for d in merged]
    return {
        "language": lang,
        "valid": summary.confirmedErrors == 0,
        "summary": summary.to_dict(),
        "analysisStatuses": compute_analysis_statuses(diag_dicts, exec_status, has_req),
        "diagnostics": diag_dicts,
        "astSummary": ast_summary,
    }


def main() -> None:
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError:
        payload = {}
    res = analyze_code_universally(
        language=str(payload.get("language") or "python"),
        source_code=str(payload.get("sourceCode") or payload.get("code") or ""),
        stderr=str(payload.get("stderr") or ""),
        stdout=payload.get("stdout"),
        expected_output=payload.get("expectedOutput"),
        exec_status=payload.get("execStatus"),
        problem_description=payload.get("problemDescription"),
    )
    sys.stdout.write(json.dumps(res))
    sys.stdout.flush()


if __name__ == "__main__":
    main()
