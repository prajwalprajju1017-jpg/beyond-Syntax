"""Isolated Python execution adapter."""
from __future__ import annotations

import os
from pathlib import Path
import subprocess
import tempfile
import time
from typing import Any

from app.services.execution.language_registry import resolve_language_runtime

EXEC_TIMEOUT_SEC = 4.0
MAX_OUTPUT_CHARS = 65536


def _minimal_env() -> dict[str, str]:
    env = {
        "PYTHONIOENCODING": "utf-8",
        "PYTHONUTF8": "1",
        "PYTHONDONTWRITEBYTECODE": "1",
    }
    if os.name == "nt" and "SYSTEMROOT" in os.environ:
        env["SYSTEMROOT"] = os.environ["SYSTEMROOT"]
    return env


def run_python(source_code: str, stdin: str = "") -> dict[str, Any]:
    start = time.monotonic()
    rt = resolve_language_runtime("python")
    if not rt.available or not rt.executablePath:
        return {
            "status": "missing_runtime",
            "stdout": "",
            "stderr": rt.installGuide or "Python 3 executable not found.",
            "exitCode": 127,
            "durationMs": 0,
            "languageVersion": None,
            "diagnostics": [],
            "astSummary": "Python runtime unavailable.",
        }

    with tempfile.TemporaryDirectory(prefix="bs_py_") as tmp:
        src_path = Path(tmp) / "main.py"
        src_path.write_text(source_code, encoding="utf-8")
        try:
            proc = subprocess.run(
                [rt.executablePath, "-I", str(src_path)],
                cwd=tmp,
                input=stdin[:8000],
                capture_output=True,
                text=True,
                timeout=EXEC_TIMEOUT_SEC,
                env=_minimal_env(),
                shell=False,
            )
            stdout = (proc.stdout or "")[:MAX_OUTPUT_CHARS]
            stderr = (proc.stderr or "").replace(tmp + os.sep, "")[:MAX_OUTPUT_CHARS]
            status = "success" if proc.returncode == 0 else "runtime_error"
            return {
                "status": status,
                "stdout": stdout,
                "stderr": stderr,
                "exitCode": proc.returncode,
                "durationMs": int((time.monotonic() - start) * 1000),
                "languageVersion": rt.version,
                "diagnostics": [],
                "astSummary": f"{rt.version or 'Python 3'} executed in isolated mode.",
            }
        except subprocess.TimeoutExpired as exc:
            out = exc.stdout if isinstance(exc.stdout, str) else (exc.stdout or b"").decode("utf-8", "ignore")
            err = exc.stderr if isinstance(exc.stderr, str) else (exc.stderr or b"").decode("utf-8", "ignore")
            return {
                "status": "timeout",
                "stdout": out[:MAX_OUTPUT_CHARS],
                "stderr": err or "Execution timed out after 4 seconds (check for an infinite loop or missing input).",
                "exitCode": None,
                "durationMs": int((time.monotonic() - start) * 1000),
                "languageVersion": rt.version,
                "diagnostics": [],
                "astSummary": "Python execution timed out.",
            }
