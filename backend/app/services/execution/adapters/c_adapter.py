"""Isolated C (GCC / Clang) compiler and runtime execution adapter."""
from __future__ import annotations

import os
from pathlib import Path
import subprocess
import tempfile
import time
from typing import Any

from app.services.execution.language_registry import resolve_language_runtime

COMPILE_TIMEOUT_SEC = 8.0
EXEC_TIMEOUT_SEC = 4.0
MAX_OUTPUT_CHARS = 65536


def _isolated_compiler_env(bin_dir: str) -> dict[str, str]:
    env = {"PATH": bin_dir}
    if os.name == "nt":
        for key in ("SYSTEMROOT", "TEMP", "TMP"):
            if key in os.environ:
                env[key] = os.environ[key]
    return env


def run_compiled_c_family(
    language: str,
    source_code: str,
    stdin: str = "",
    enable_sanitizers: bool = False,
) -> dict[str, Any]:
    """Shared isolated compile-and-run helper for C and C++ adapters."""
    start = time.monotonic()
    rt = resolve_language_runtime(language)
    if not rt.available or not rt.executablePath:
        return {
            "status": "missing_runtime",
            "stdout": "",
            "stderr": rt.installGuide or f"{language.upper()} compiler not found.",
            "exitCode": 127,
            "durationMs": 0,
            "languageVersion": None,
            "diagnostics": [],
            "astSummary": f"{language.upper()} compiler unavailable on host.",
        }

    is_cpp = language == "cpp"
    filename = "main.cpp" if is_cpp else "main.c"
    std_flag = "-std=c++20" if is_cpp else "-std=c17"
    compiler_bin = str(Path(rt.executablePath).parent)
    env = _isolated_compiler_env(compiler_bin)

    with tempfile.TemporaryDirectory(prefix=f"bs_{language}_") as tmp:
        src_path = Path(tmp) / filename
        bin_path = Path(tmp) / ("program.exe" if os.name == "nt" else "program")
        src_path.write_text(source_code, encoding="utf-8")

        base_flags = [std_flag, "-g", "-O0", "-Wall", "-Wextra", str(src_path), "-o", str(bin_path)]
        if enable_sanitizers:
            flags = [std_flag, "-g", "-O0", "-Wall", "-Wextra", "-fsanitize=address,undefined", str(src_path), "-o", str(bin_path)]
        else:
            flags = base_flags

        try:
            comp = subprocess.run(
                [rt.executablePath, *flags],
                cwd=tmp,
                capture_output=True,
                text=True,
                timeout=COMPILE_TIMEOUT_SEC,
                env=env,
                shell=False,
            )
            if enable_sanitizers and comp.returncode != 0 and ("libasan" in (comp.stderr or "") or "cannot find -lasan" in (comp.stderr or "") or "unrecognized" in (comp.stderr or "")):
                comp = subprocess.run(
                    [rt.executablePath, *base_flags],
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
                "stderr": "Compilation timed out after 8 seconds.",
                "exitCode": 1,
                "durationMs": int((time.monotonic() - start) * 1000),
                "languageVersion": rt.version,
                "diagnostics": [],
                "astSummary": f"{language.upper()} compilation timed out.",
            }

        compile_err = (comp.stderr or "").replace(tmp + os.sep, "").replace(tmp + "/", "")[:MAX_OUTPUT_CHARS]
        if comp.returncode != 0:
            return {
                "status": "compile_error",
                "stdout": (comp.stdout or "")[:MAX_OUTPUT_CHARS],
                "stderr": compile_err or "Compilation failed.",
                "exitCode": comp.returncode,
                "durationMs": int((time.monotonic() - start) * 1000),
                "languageVersion": rt.version,
                "diagnostics": [],
                "astSummary": f"{rt.version or language.upper()} reported compilation error(s).",
            }

        try:
            run_proc = subprocess.run(
                [str(bin_path)],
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
                code_hex = f"0x{(run_proc.returncode & 0xFFFFFFFF):08X}" if run_proc.returncode < 0 or run_proc.returncode > 255 else str(run_proc.returncode)
                fallback_msg = (
                    f"Process terminated abnormally with exit code {code_hex} (possible invalid memory access, segmentation fault, or division by zero)."
                )
                return {
                    "status": "runtime_error",
                    "stdout": stdout,
                    "stderr": exec_err or fallback_msg,
                    "exitCode": run_proc.returncode,
                    "durationMs": int((time.monotonic() - start) * 1000),
                    "languageVersion": rt.version,
                    "diagnostics": [],
                    "astSummary": f"Compiled cleanly; runtime termination ({code_hex}).",
                }
            return {
                "status": "success",
                "stdout": stdout,
                "stderr": compile_err or exec_err,
                "exitCode": 0,
                "durationMs": int((time.monotonic() - start) * 1000),
                "languageVersion": rt.version,
                "diagnostics": [],
                "astSummary": f"{rt.version or language.upper()} compiled and executed cleanly.",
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
                "astSummary": "Compiled cleanly; execution timed out.",
            }


def run_c(source_code: str, stdin: str = "", enable_sanitizers: bool = False) -> dict[str, Any]:
    return run_compiled_c_family("c", source_code, stdin, enable_sanitizers=enable_sanitizers)
