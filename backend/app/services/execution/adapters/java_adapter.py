"""Isolated Java (javac + JVM) compiler and runtime execution adapter."""
from __future__ import annotations

import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
from typing import Any

from app.services.execution.language_registry import resolve_binary, resolve_language_runtime

COMPILE_TIMEOUT_SEC = 8.0
EXEC_TIMEOUT_SEC = 4.0
MAX_OUTPUT_CHARS = 65536


def extract_java_class_name(source_code: str) -> str:
    m_pub = re.search(r"\bpublic\s+class\s+([A-Za-z_][A-Za-z0-9_]*)", source_code)
    if m_pub:
        return m_pub.group(1)
    m_any = re.search(r"\bclass\s+([A-Za-z_][A-Za-z0-9_]*)", source_code)
    if m_any:
        return m_any.group(1)
    return "Main"


def run_java(source_code: str, stdin: str = "") -> dict[str, Any]:
    start = time.monotonic()
    rt = resolve_language_runtime("java")
    javac_exe = rt.executablePath
    java_exe, _ = resolve_binary("java", "JAVA_EXECUTABLE", [str(Path(javac_exe).parent)] if javac_exe else [], ["-version"])
    if not rt.available or not javac_exe or not java_exe:
        return {
            "status": "missing_runtime",
            "stdout": "",
            "stderr": rt.installGuide or "Java JDK (javac and java) not found.",
            "exitCode": 127,
            "durationMs": 0,
            "languageVersion": None,
            "diagnostics": [],
            "astSummary": "Java JDK unavailable on host.",
        }

    class_name = extract_java_class_name(source_code)
    filename = f"{class_name}.java"
    java_bin = str(Path(javac_exe).parent)
    env = {"PATH": java_bin}
    if os.name == "nt":
        for key in ("SYSTEMROOT", "TEMP", "TMP"):
            if key in os.environ:
                env[key] = os.environ[key]

    with tempfile.TemporaryDirectory(prefix="bs_java_") as tmp:
        src_path = Path(tmp) / filename
        src_path.write_text(source_code, encoding="utf-8")

        try:
            comp = subprocess.run(
                [javac_exe, "-g", "-encoding", "UTF-8", str(src_path)],
                cwd=tmp,
                capture_output=True,
                text=True,
                timeout=COMPILE_TIMEOUT_SEC,
                env=env,
                shell=False,
            )
        except subprocess.TimeoutExpired:
            return {
                "status": "compile_error",
                "stdout": "",
                "stderr": "Java compilation timed out after 8 seconds.",
                "exitCode": 1,
                "durationMs": int((time.monotonic() - start) * 1000),
                "languageVersion": rt.version,
                "diagnostics": [],
                "astSummary": "Java compilation timed out.",
            }

        compile_err = (comp.stderr or "").replace(tmp + os.sep, "").replace(tmp + "/", "")[:MAX_OUTPUT_CHARS]
        if comp.returncode != 0:
            return {
                "status": "compile_error",
                "stdout": (comp.stdout or "")[:MAX_OUTPUT_CHARS],
                "stderr": compile_err or "Java compilation failed.",
                "exitCode": comp.returncode,
                "durationMs": int((time.monotonic() - start) * 1000),
                "languageVersion": rt.version,
                "diagnostics": [],
                "astSummary": f"{rt.version or 'javac'} reported compilation error(s).",
            }

        try:
            run_proc = subprocess.run(
                [java_exe, "-Xmx128m", "-cp", tmp, class_name],
                cwd=tmp,
                input=stdin[:8000],
                capture_output=True,
                text=True,
                timeout=EXEC_TIMEOUT_SEC,
                env=env,
                shell=False,
            )
            stdout = (run_proc.stdout or "")[:MAX_OUTPUT_CHARS]
            exec_err = (run_proc.stderr or "").replace(tmp + os.sep, "")[:MAX_OUTPUT_CHARS]
            if run_proc.returncode != 0:
                return {
                    "status": "runtime_error",
                    "stdout": stdout,
                    "stderr": exec_err or f"Java program exited with code {run_proc.returncode}.",
                    "exitCode": run_proc.returncode,
                    "durationMs": int((time.monotonic() - start) * 1000),
                    "languageVersion": rt.version,
                    "diagnostics": [],
                    "astSummary": f"Compiled cleanly; Java runtime exception (exit {run_proc.returncode}).",
                }
            return {
                "status": "success",
                "stdout": stdout,
                "stderr": compile_err or exec_err,
                "exitCode": 0,
                "durationMs": int((time.monotonic() - start) * 1000),
                "languageVersion": rt.version,
                "diagnostics": [],
                "astSummary": f"{rt.version or 'OpenJDK'} compiled and executed cleanly.",
            }
        except subprocess.TimeoutExpired as exc:
            out = exc.stdout if isinstance(exc.stdout, str) else (exc.stdout or b"").decode("utf-8", "ignore")
            err = exc.stderr if isinstance(exc.stderr, str) else (exc.stderr or b"").decode("utf-8", "ignore")
            return {
                "status": "timeout",
                "stdout": out[:MAX_OUTPUT_CHARS],
                "stderr": err or "Java execution timed out after 4 seconds (check for an infinite loop or missing input).",
                "exitCode": None,
                "durationMs": int((time.monotonic() - start) * 1000),
                "languageVersion": rt.version,
                "diagnostics": [],
                "astSummary": "Compiled cleanly; Java execution timed out.",
            }
