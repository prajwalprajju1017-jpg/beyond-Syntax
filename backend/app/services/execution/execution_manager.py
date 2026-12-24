"""Unified multi-language execution manager combining isolated adapters and universal diagnostics."""
from __future__ import annotations

from typing import Any

from app.analyzer.analyzer_orchestrator import analyze_code_universally
from app.services.execution.adapters.c_adapter import run_c
from app.services.execution.adapters.cpp_adapter import run_cpp
from app.services.execution.adapters.java_adapter import run_java
from app.services.execution.adapters.python_adapter import run_python
from app.services.execution.language_registry import resolve_language_runtime

SUPPORTED_LANGUAGES = ("python", "javascript", "c", "cpp", "java")


def get_runtime_capabilities() -> list[dict]:
    return [resolve_language_runtime(lang).to_dict() for lang in SUPPORTED_LANGUAGES]


def execute_code(
    language: str,
    source_code: str,
    stdin: str = "",
    expected_output: str | None = None,
    problem_description: str | None = None,
) -> dict[str, Any]:
    lang = (language or "python").lower().strip()
    if len(source_code) > 25000:
        return {
            "status": "compile_error",
            "stdout": "",
            "stderr": "Source code exceeds the 25,000 character safety limit.",
            "exitCode": 1,
            "durationMs": 0,
            "languageVersion": None,
            "diagnostics": [],
            "astSummary": "Input size limit exceeded.",
        }

    if lang == "python":
        res = run_python(source_code, stdin)
    elif lang == "c":
        res = run_c(source_code, stdin)
    elif lang == "cpp":
        res = run_cpp(source_code, stdin)
    elif lang == "java":
        res = run_java(source_code, stdin)
    else:
        return {
            "status": "missing_runtime",
            "stdout": "",
            "stderr": f"Execution adapter for '{lang}' is not configured on FastAPI local runner.",
            "exitCode": 127,
            "durationMs": 0,
            "languageVersion": None,
            "diagnostics": [],
            "astSummary": f"Unsupported local runner '{lang}'.",
        }

    if res["status"] != "missing_runtime":
        universal = analyze_code_universally(
            language=lang,
            source_code=source_code,
            stderr=res.get("stderr") or "",
            stdout=res.get("stdout"),
            expected_output=expected_output,
            exec_status=res.get("status"),
            problem_description=problem_description,
        )
        res["universalReport"] = universal
        res["diagnostics"] = [
            {
                "line": d.get("line"),
                "column": d.get("column"),
                "type": d.get("errorType") or "Diagnostic",
                "message": d.get("actualEvidence") or "",
                "severity": "error" if d.get("severity") == "error" else "warning",
            }
            for d in universal.get("diagnostics", [])
        ]
    return res
