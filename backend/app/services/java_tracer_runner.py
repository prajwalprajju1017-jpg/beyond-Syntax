"""Isolated Java JDI execution tracer wrapper for Visual Code Thinking."""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
from typing import Any

_SERVICES_DIR = Path(__file__).resolve().parent
_BACKEND_DIR = _SERVICES_DIR.parents[1]
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.services.execution.adapters.java_adapter import extract_java_class_name  # noqa: E402
from app.services.execution.language_registry import resolve_binary, resolve_language_runtime  # noqa: E402

JDI_JAVA_SRC = _SERVICES_DIR / "JavaJdiTracer.java"
JDI_CACHE_DIR = _SERVICES_DIR / ".jdi_cache"
DEFAULT_MAX_FRAMES = 300
DEFAULT_TIMEOUT_SECONDS = 4.5


def _ensure_jdi_tracer_compiled(javac_exe: str, env: dict[str, str]) -> Path | None:
    JDI_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cls_file = JDI_CACHE_DIR / "JavaJdiTracer.class"
    if cls_file.exists() and cls_file.stat().st_mtime >= JDI_JAVA_SRC.stat().st_mtime:
        return JDI_CACHE_DIR
    comp = subprocess.run(
        [javac_exe, "-encoding", "UTF-8", "-d", str(JDI_CACHE_DIR), str(JDI_JAVA_SRC)],
        capture_output=True,
        text=True,
        timeout=10,
        env=env,
        shell=False,
    )
    return JDI_CACHE_DIR if comp.returncode == 0 and cls_file.exists() else None


def run_java_trace(payload: dict[str, Any]) -> dict[str, Any]:
    code = str(payload.get("code") or "")
    stdin_text = str(payload.get("stdin") or "")[:8000]
    max_frames = max(1, min(DEFAULT_MAX_FRAMES, int(payload.get("max_frames") or DEFAULT_MAX_FRAMES)))
    timeout_sec = float(payload.get("timeout_seconds") or DEFAULT_TIMEOUT_SECONDS)

    rt = resolve_language_runtime("java")
    javac_exe = rt.executablePath
    java_exe, _ = resolve_binary("java", "JAVA_EXECUTABLE", [str(Path(javac_exe).parent)] if javac_exe else [], ["-version"])
    if not rt.available or not javac_exe or not java_exe:
        return {
            "status": "missing_runtime",
            "total_steps": 0,
            "frames": [],
            "final_output": "",
            "error": {"type": "RuntimeUnavailable", "message": rt.installGuide or "Java JDK missing.", "line": None},
            "duration_ms": 0,
            "truncated": False,
            "limit_reason": None,
            "max_frames": max_frames,
        }

    java_bin = str(Path(javac_exe).parent)
    env = {"PATH": java_bin}
    if os.name == "nt":
        for k in ("SYSTEMROOT", "TEMP", "TMP"):
            if k in os.environ:
                env[k] = os.environ[k]

    cache_dir = _ensure_jdi_tracer_compiled(javac_exe, env)
    if not cache_dir:
        return {
            "status": "runtime_error",
            "total_steps": 0,
            "frames": [],
            "final_output": "",
            "error": {"type": "TracerCompileError", "message": "Unable to compile Java JDI tracing harness.", "line": None},
            "duration_ms": 0,
            "truncated": False,
            "limit_reason": None,
            "max_frames": max_frames,
        }

    class_name = extract_java_class_name(code)
    filename = f"{class_name}.java"
    started = time.monotonic()

    with tempfile.TemporaryDirectory(prefix="bs_trace_java_", ignore_cleanup_errors=True) as tmp:
        src_path = Path(tmp) / filename
        stdin_path = Path(tmp) / "stdin.txt"
        src_path.write_text(code, encoding="utf-8")
        stdin_path.write_text(stdin_text, encoding="utf-8")

        comp = subprocess.run(
            [javac_exe, "-g", "-encoding", "UTF-8", str(src_path)],
            cwd=tmp,
            capture_output=True,
            text=True,
            timeout=8,
            env=env,
            shell=False,
        )
        if comp.returncode != 0:
            clean_err = (comp.stderr or "").replace(tmp + os.sep, "").replace(tmp + "/", "").strip()
            line_m = re.search(rf"{re.escape(filename)}:(\d+):", clean_err)
            return {
                "status": "syntax_error",
                "total_steps": 0,
                "frames": [],
                "final_output": "",
                "error": {
                    "type": "CompilationError",
                    "message": clean_err[:500] or "Java compilation failed.",
                    "line": int(line_m.group(1)) if line_m else None,
                    "column": None,
                },
                "duration_ms": int((time.monotonic() - started) * 1000),
                "truncated": False,
                "limit_reason": None,
                "max_frames": max_frames,
            }

        try:
            proc = subprocess.run(
                [
                    java_exe,
                    "-Xmx128m",
                    "-cp",
                    str(cache_dir),
                    "JavaJdiTracer",
                    tmp,
                    class_name,
                    filename,
                    str(stdin_path),
                    str(max_frames),
                    str(int(timeout_sec * 1000)),
                ],
                cwd=tmp,
                capture_output=True,
                text=True,
                timeout=timeout_sec + 3.0,
                env=env,
                shell=False,
            )
            out_txt = (proc.stdout or "").strip()
            if out_txt:
                return json.loads(out_txt)
            return {
                "status": "runtime_error",
                "total_steps": 0,
                "frames": [],
                "final_output": "",
                "error": {"type": "TracerError", "message": (proc.stderr or "Java tracer produced no output.")[:300], "line": None},
                "duration_ms": int((time.monotonic() - started) * 1000),
                "truncated": False,
                "limit_reason": None,
                "max_frames": max_frames,
            }
        except subprocess.TimeoutExpired:
            return {
                "status": "timeout",
                "total_steps": 0,
                "frames": [],
                "final_output": "",
                "error": {"type": "TimeoutError", "message": "Java execution tracing timed out.", "line": None},
                "duration_ms": int((time.monotonic() - started) * 1000),
                "truncated": True,
                "limit_reason": "Execution exceeded sandbox time limit.",
                "max_frames": max_frames,
            }


def main() -> None:
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError as exc:
        sys.stdout.write(json.dumps({
            "status": "syntax_error",
            "total_steps": 0,
            "frames": [],
            "final_output": "",
            "error": {"type": "JSONDecodeError", "message": str(exc), "line": None},
            "duration_ms": 0,
            "truncated": False,
            "limit_reason": None,
            "max_frames": DEFAULT_MAX_FRAMES,
        }))
        return
    sys.stdout.write(json.dumps(run_java_trace(payload)))
    sys.stdout.flush()


if __name__ == "__main__":
    main()
