"""Language-adapter execution tracing service for Visual Code Thinking."""
from __future__ import annotations

from abc import ABC, abstractmethod
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import uuid
from typing import Any

from fastapi import HTTPException, status

PYTHON_TRACER_SCRIPT = Path(__file__).resolve().parent / "python_tracer_runner.py"
GDB_TRACER_SCRIPT = Path(__file__).resolve().parent / "gdb_tracer_runner.py"
JAVA_TRACER_SCRIPT = Path(__file__).resolve().parent / "java_tracer_runner.py"
MAX_TRACE_FRAMES = 300
SUBPROCESS_TIMEOUT_SECONDS = 8.5
EXECUTION_TIMEOUT_SECONDS = 3.5
MAX_OUTPUT_BYTES = 32768
MAX_STORED_TRACES_PER_USER = 40


def _resolve_python_executable() -> str | None:
    env_override = os.environ.get("PYTHON_EXECUTABLE", "").strip()
    local_app = os.environ.get("LOCALAPPDATA", "")
    candidates = [
        env_override,
        sys.executable,
        str(Path(local_app) / "Python" / "bin" / "python.exe") if local_app else "",
        shutil.which("python3") or "",
        shutil.which("python") or "",
    ]
    for cand in candidates:
        if not cand or "WindowsApps" in cand:
            continue
        if not Path(cand).exists() and shutil.which(cand) is None:
            continue
        return cand
    return None


class TraceLanguageAdapter(ABC):
    """Base adapter interface for future multi-language execution visualizers."""

    language: str

    @abstractmethod
    def run_trace(self, code: str, stdin: str, max_frames: int) -> dict[str, Any]:
        """Run isolated execution tracing and return normalized frames."""


class PythonTraceAdapter(TraceLanguageAdapter):
    language = "python"

    def run_trace(self, code: str, stdin: str, max_frames: int) -> dict[str, Any]:
        py_exe = _resolve_python_executable()
        if not py_exe:
            return {
                "status": "missing_runtime",
                "total_steps": 0,
                "frames": [],
                "final_output": "",
                "error": {
                    "type": "RuntimeUnavailable",
                    "message": "Python 3 executable was not found on this host.",
                    "line": None,
                },
                "duration_ms": 0,
                "truncated": False,
                "limit_reason": None,
                "max_frames": max_frames,
            }

        payload = json.dumps({
            "code": code,
            "stdin": stdin[:8000],
            "max_frames": min(max_frames, MAX_TRACE_FRAMES),
            "timeout_seconds": EXECUTION_TIMEOUT_SECONDS,
            "max_output_bytes": MAX_OUTPUT_BYTES,
        })

        # Pass an empty minimal environment so student code never sees API keys or DB secrets.
        minimal_env = {
            "PYTHONIOENCODING": "utf-8",
            "PYTHONUTF8": "1",
            "PYTHONDONTWRITEBYTECODE": "1",
        }
        if os.name == "nt" and "SYSTEMROOT" in os.environ:
            minimal_env["SYSTEMROOT"] = os.environ["SYSTEMROOT"]

        try:
            proc = subprocess.run(
                [py_exe, "-I", str(PYTHON_TRACER_SCRIPT)],
                input=payload,
                capture_output=True,
                text=True,
                timeout=SUBPROCESS_TIMEOUT_SECONDS,
                env=minimal_env,
                shell=False,
            )
        except subprocess.TimeoutExpired:
            return {
                "status": "timeout",
                "total_steps": 0,
                "frames": [],
                "final_output": "",
                "error": {
                    "type": "TimeoutError",
                    "message": f"Execution exceeded the {SUBPROCESS_TIMEOUT_SECONDS:.1f}s sandbox timeout.",
                    "line": None,
                },
                "duration_ms": int(SUBPROCESS_TIMEOUT_SECONDS * 1000),
                "truncated": True,
                "limit_reason": "Execution timed out in isolated sandbox.",
                "max_frames": max_frames,
            }

        raw_out = (proc.stdout or "").strip()
        if not raw_out:
            return {
                "status": "runtime_error",
                "total_steps": 0,
                "frames": [],
                "final_output": "",
                "error": {
                    "type": "TracerProcessError",
                    "message": (proc.stderr or "Isolated tracer produced no output.").strip()[:500],
                    "line": None,
                },
                "duration_ms": 0,
                "truncated": False,
                "limit_reason": None,
                "max_frames": max_frames,
            }

        try:
            return json.loads(raw_out)
        except json.JSONDecodeError:
            return {
                "status": "runtime_error",
                "total_steps": 0,
                "frames": [],
                "final_output": "",
                "error": {
                    "type": "TracerOutputError",
                    "message": "Isolated tracer returned malformed JSON.",
                    "line": None,
                },
                "duration_ms": 0,
                "truncated": False,
                "limit_reason": None,
                "max_frames": max_frames,
            }


class SubprocessJsonTraceAdapter(TraceLanguageAdapter):
    """Shared isolated runner adapter for compiled/VM language tracers (C, C++, Java)."""

    def __init__(self, language: str, script_path: Path):
        self.language = language
        self.script_path = script_path

    def run_trace(self, code: str, stdin: str, max_frames: int) -> dict[str, Any]:
        py_exe = _resolve_python_executable()
        if not py_exe:
            return {
                "status": "missing_runtime",
                "total_steps": 0,
                "frames": [],
                "final_output": "",
                "error": {"type": "RuntimeUnavailable", "message": "Python host runner unavailable.", "line": None},
                "duration_ms": 0,
                "truncated": False,
                "limit_reason": None,
                "max_frames": max_frames,
            }
        payload = json.dumps({
            "language": self.language,
            "code": code,
            "stdin": stdin[:8000],
            "max_frames": min(max_frames, MAX_TRACE_FRAMES),
            "timeout_seconds": EXECUTION_TIMEOUT_SECONDS,
            "max_output_bytes": MAX_OUTPUT_BYTES,
        })
        safe_env = {
            k: v
            for k, v in os.environ.items()
            if k.upper() in (
                "PATH",
                "SYSTEMROOT",
                "WINDIR",
                "COMSPEC",
                "TEMP",
                "TMP",
                "LOCALAPPDATA",
                "PROGRAMFILES",
                "PROGRAMFILES(X86)",
                "JAVA_HOME",
                "GCC_EXECUTABLE",
                "GXX_EXECUTABLE",
                "GDB_EXECUTABLE",
                "JAVAC_EXECUTABLE",
                "JAVA_EXECUTABLE",
            )
        }
        safe_env["PYTHONIOENCODING"] = "utf-8"
        safe_env["PYTHONUTF8"] = "1"
        try:
            proc = subprocess.run(
                [py_exe, "-I", str(self.script_path)],
                input=payload,
                capture_output=True,
                text=True,
                timeout=12.0,
                env=safe_env,
                shell=False,
            )
            raw_out = (proc.stdout or "").strip()
            if raw_out:
                return json.loads(raw_out)
            return {
                "status": "runtime_error",
                "total_steps": 0,
                "frames": [],
                "final_output": "",
                "error": {"type": "TracerProcessError", "message": (proc.stderr or "Tracer returned empty output.")[:400], "line": None},
                "duration_ms": 0,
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
                "error": {"type": "TimeoutError", "message": f"{self.language.upper()} execution tracing timed out.", "line": None},
                "duration_ms": 8500,
                "truncated": True,
                "limit_reason": "Execution timed out in isolated sandbox.",
                "max_frames": max_frames,
            }


TRACE_ADAPTERS: dict[str, TraceLanguageAdapter] = {
    "python": PythonTraceAdapter(),
    "c": SubprocessJsonTraceAdapter("c", GDB_TRACER_SCRIPT),
    "cpp": SubprocessJsonTraceAdapter("cpp", GDB_TRACER_SCRIPT),
    "java": SubprocessJsonTraceAdapter("java", JAVA_TRACER_SCRIPT),
}

PLANNED_ADAPTERS = {"javascript"}


def generate_and_store_trace(
    sb,
    user_id: str,
    language: str,
    code: str,
    stdin: str = "",
    max_frames: int = MAX_TRACE_FRAMES,
    submission_id: str | None = None,
) -> dict[str, Any]:
    lang = language.lower().strip()
    adapter = TRACE_ADAPTERS.get(lang)
    if adapter is None:
        msg = (
            f"Visual Code Thinking currently supports Python tracing. {lang.upper()} tracing adapter is planned."
            if lang in PLANNED_ADAPTERS
            else f"Language '{language}' is not supported for execution visualization yet."
        )
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=msg)

    result = adapter.run_trace(code=code, stdin=stdin, max_frames=max_frames)
    trace_id = str(uuid.uuid4())
    frames: list[dict[str, Any]] = result.get("frames") or []
    error_obj = result.get("error")
    err_msg = error_obj.get("message") if isinstance(error_obj, dict) else None

    if sb is not None:
        trace_row = {
            "id": trace_id,
            "user_id": user_id,
            "submission_id": submission_id,
            "programming_language": lang,
            "source_code_reference": code[:25000],
            "execution_status": result.get("status", "completed"),
            "total_steps": len(frames),
            "final_output": (result.get("final_output") or "")[:MAX_OUTPUT_BYTES],
            "error_message": err_msg,
        }
        sb.table("execution_traces").insert(trace_row).execute()

        if frames:
            step_rows = []
            for f in frames[:MAX_TRACE_FRAMES]:
                step_rows.append({
                    "trace_id": trace_id,
                    "user_id": user_id,
                    "step_number": f["step"],
                    "source_line": f.get("line"),
                    "event_type": f.get("event", "line"),
                    "variable_snapshot": f.get("variables", {}),
                    "output_snapshot": (f.get("output") or "")[:8000],
                    "execution_metadata": {
                        "sourceLineText": f.get("sourceLineText", ""),
                        "changedVariables": f.get("changedVariables", []),
                        "outputDelta": f.get("outputDelta", ""),
                        "status": f.get("status", "running"),
                        "functionName": f.get("functionName", "<module>"),
                        "callStack": f.get("callStack", []),
                        "loopInfo": f.get("loopInfo"),
                        "conditionInfo": f.get("conditionInfo"),
                        "arrayAccesses": f.get("arrayAccesses", []),
                        "returnInfo": f.get("returnInfo"),
                        "exception": f.get("exception"),
                        "note": f.get("note", ""),
                    },
                })
            # Batch insert capped at 300 rows max
            sb.table("trace_steps").insert(step_rows).execute()

        # Trim oldest traces beyond retention limit
        existing = (
            sb.table("execution_traces")
            .select("id")
            .eq("user_id", user_id)
            .order("created_at", desc=True)
            .execute()
        ).data or []
        if len(existing) > MAX_STORED_TRACES_PER_USER:
            stale_ids = [r["id"] for r in existing[MAX_STORED_TRACES_PER_USER:]]
            sb.table("execution_traces").delete().in_("id", stale_ids).eq("user_id", user_id).execute()

    return {
        "trace_id": trace_id,
        "language": lang,
        "status": result.get("status", "completed"),
        "total_steps": len(frames),
        "frames": frames,
        "final_output": result.get("final_output", ""),
        "error": error_obj,
        "duration_ms": result.get("duration_ms", 0),
        "truncated": bool(result.get("truncated", False)),
        "limit_reason": result.get("limit_reason"),
        "max_frames": result.get("max_frames", MAX_TRACE_FRAMES),
    }


def get_trace_with_steps(sb, user_id: str, trace_id: str) -> dict[str, Any]:
    trace_rows = (
        sb.table("execution_traces")
        .select("*")
        .eq("id", trace_id)
        .eq("user_id", user_id)
        .limit(1)
        .execute()
    ).data or []
    if not trace_rows:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Execution trace not found.")
    trace = trace_rows[0]
    step_rows = (
        sb.table("trace_steps")
        .select("*")
        .eq("trace_id", trace_id)
        .eq("user_id", user_id)
        .order("step_number", desc=False)
        .execute()
    ).data or []
    return {"trace": trace, "steps": step_rows}
