"""Isolated GDB/MI2 execution tracer for C and C++ Visual Code Thinking."""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import threading
import time
from typing import Any

_SERVICES_DIR = Path(__file__).resolve().parent
_BACKEND_DIR = _SERVICES_DIR.parents[1]
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.services.execution.language_registry import resolve_language_runtime  # noqa: E402

DEFAULT_MAX_FRAMES = 300
DEFAULT_TIMEOUT_SECONDS = 4.5


def _extract_user_functions(code: str) -> set[str]:
    """Find user-defined C/C++ function names so stepping enters student functions but skips stdlib."""
    names: set[str] = set()
    keywords = {"if", "for", "while", "switch", "catch", "else", "return", "sizeof", "main"}
    for m in re.finditer(r"^\s*(?:[A-Za-z_][\w:*&<>\s]+?)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\([^;{}]*\)\s*\{", code, re.M):
        fn = m.group(1)
        if fn not in keywords:
            names.add(fn)
    return names


def _parse_gdb_array_value(raw_val: str) -> tuple[bool, list[dict[str, Any]] | None, str]:
    s = raw_val.strip()
    if s.startswith("{") and s.endswith("}") and "=" not in s:
        inner = s[1:-1].strip()
        if not inner:
            return True, [], "[]"
        parts = [p.strip() for p in inner.split(",")][:40]
        items = [{"index": idx, "value": p, "display": p, "type": "element"} for idx, p in enumerate(parts)]
        return True, items, s
    m_vec = re.search(r"std::(?:__debug::)?vector.*?=\s*(\{[^}]*\})", s)
    if m_vec:
        return _parse_gdb_array_value(m_vec.group(1))
    return False, None, s[:180]


def _parse_gdb_mi_vars(mi_line: str, prev_vars: dict[str, dict[str, Any]]) -> tuple[dict[str, dict[str, Any]], list[str]]:
    vars_out: dict[str, dict[str, Any]] = {}
    changed: list[str] = []
    # Match variable entries in -stack-list-variables output: {name="x",...,value="10"}
    for m in re.finditer(r'\{name="([^"]+)"(.*?)\}(?=,|\])', mi_line):
        name = m.group(1)
        body = m.group(2)
        if name.startswith("__") or name in ("argc", "argv"):
            continue
        val_m = re.search(r'value="((?:[^"\\]|\\.)*)"', body)
        type_m = re.search(r'type="((?:[^"\\]|\\.)*)"', body)
        if not val_m:
            continue
        raw_val = val_m.group(1).replace('\\"', '"').replace("\\\\", "\\")
        var_type = type_m.group(1) if type_m else "value"
        if "<optimized out>" in raw_val:
            continue
        is_seq, items, display = _parse_gdb_array_value(raw_val)
        prev = prev_vars.get(name)
        is_changed = prev is None or prev.get("display") != display
        entry: dict[str, Any] = {
            "name": name,
            "type": var_type,
            "value": [it["display"] for it in items] if (is_seq and items is not None) else display,
            "display": display,
            "changed": is_changed,
            "previousDisplay": prev.get("display") if (prev and is_changed) else None,
            "previousType": prev.get("type") if (prev and is_changed) else None,
        }
        if is_seq and items is not None:
            entry["isSequence"] = True
            entry["items"] = items
            entry["length"] = len(items)
        vars_out[name] = entry
        if is_changed:
            changed.append(name)
    return vars_out, changed


def _parse_stack_frames(mi_line: str) -> list[dict[str, Any]]:
    frames: list[dict[str, Any]] = []
    for m in re.finditer(r'frame=\{([^}]+)\}', mi_line):
        body = m.group(1)
        func_m = re.search(r'func="([^"]+)"', body)
        line_m = re.search(r'line="(\d+)"', body)
        frames.append({
            "function": func_m.group(1) if func_m else "main",
            "line": int(line_m.group(1)) if line_m else None,
            "localsCount": 0,
        })
    return frames[:12]


def run_gdb_trace(payload: dict[str, Any]) -> dict[str, Any]:
    lang = str(payload.get("language") or "c").lower().strip()
    code = str(payload.get("code") or "")
    stdin_text = str(payload.get("stdin") or "")[:8000]
    max_frames = max(1, min(DEFAULT_MAX_FRAMES, int(payload.get("max_frames") or DEFAULT_MAX_FRAMES)))
    timeout_sec = float(payload.get("timeout_seconds") or DEFAULT_TIMEOUT_SECONDS)

    rt = resolve_language_runtime(lang)
    if not rt.available or not rt.executablePath:
        return {
            "status": "missing_runtime",
            "total_steps": 0,
            "frames": [],
            "final_output": "",
            "error": {"type": "RuntimeUnavailable", "message": rt.installGuide or f"{lang.upper()} compiler missing.", "line": None},
            "duration_ms": 0,
            "truncated": False,
            "limit_reason": None,
            "max_frames": max_frames,
        }
    if not rt.debuggerPath:
        return {
            "status": "runtime_error",
            "total_steps": 0,
            "frames": [],
            "final_output": "",
            "error": {"type": "DebuggerUnavailable", "message": f"GDB debugger was not found alongside {lang.upper()} compiler.", "line": None},
            "duration_ms": 0,
            "truncated": False,
            "limit_reason": None,
            "max_frames": max_frames,
        }

    is_cpp = lang == "cpp"
    filename = "main.cpp" if is_cpp else "main.c"
    std_flag = "-std=c++20" if is_cpp else "-std=c17"
    compiler_bin = str(Path(rt.executablePath).parent)
    env = {"PATH": compiler_bin}
    if os.name == "nt":
        for k in ("SYSTEMROOT", "TEMP", "TMP"):
            if k in os.environ:
                env[k] = os.environ[k]

    started = time.monotonic()
    with tempfile.TemporaryDirectory(prefix=f"bs_trace_{lang}_", ignore_cleanup_errors=True) as tmp:
        src_path = Path(tmp) / filename
        io_helper_path = Path(tmp) / "c2c_io_helper.c"
        io_obj_path = Path(tmp) / "c2c_io_helper.o"
        bin_path = Path(tmp) / ("program.exe" if os.name == "nt" else "program")
        stdin_path = Path(tmp) / "stdin.txt"
        stdout_path = Path(tmp) / "stdout.txt"
        stderr_path = Path(tmp) / "stderr.txt"

        src_path.write_text(code, encoding="utf-8")
        stdin_path.write_text(stdin_text, encoding="utf-8")
        stdout_path.write_text("", encoding="utf-8")
        stderr_path.write_text("", encoding="utf-8")

        in_esc = str(stdin_path).replace("\\", "/")
        out_esc = str(stdout_path).replace("\\", "/")
        err_esc = str(stderr_path).replace("\\", "/")
        io_helper_path.write_text(
            "#include <stdio.h>\n"
            "__attribute__((constructor)) static void __c2c_io_init(void) {\n"
            f'  freopen("{in_esc}", "r", stdin);\n'
            f'  freopen("{out_esc}", "w", stdout);\n'
            f'  freopen("{err_esc}", "w", stderr);\n'
            "  setvbuf(stdout, NULL, _IONBF, 0);\n"
            "  setvbuf(stderr, NULL, _IONBF, 0);\n"
            "}\n",
            encoding="utf-8",
        )

        gcc_path = Path(compiler_bin) / ("gcc.exe" if os.name == "nt" else "gcc")
        comp_io = subprocess.run(
            [str(gcc_path), "-c", str(io_helper_path), "-o", str(io_obj_path)],
            cwd=tmp,
            capture_output=True,
            text=True,
            timeout=6,
            env=env,
            shell=False,
        )
        extra_objs = [str(io_obj_path)] if comp_io.returncode == 0 else []

        comp = subprocess.run(
            [rt.executablePath, std_flag, "-g", "-O0", str(src_path), *extra_objs, "-o", str(bin_path)],
            cwd=tmp,
            capture_output=True,
            text=True,
            timeout=8,
            env=env,
            shell=False,
        )
        if comp.returncode != 0:
            clean_err = (comp.stderr or "").replace(tmp + os.sep, "").replace(tmp + "/", "").strip()
            line_m = re.search(rf"{re.escape(filename)}:(\d+):(\d+):", clean_err)
            return {
                "status": "syntax_error",
                "total_steps": 0,
                "frames": [],
                "final_output": "",
                "error": {
                    "type": "CompilationError",
                    "message": clean_err[:500] or "Compilation failed.",
                    "line": int(line_m.group(1)) if line_m else None,
                    "column": int(line_m.group(2)) if line_m else None,
                },
                "duration_ms": int((time.monotonic() - started) * 1000),
                "truncated": False,
                "limit_reason": None,
                "max_frames": max_frames,
            }

        source_lines = code.splitlines()
        user_funcs = _extract_user_functions(code)

        proc = subprocess.Popen(
            [rt.debuggerPath, "--interpreter=mi2", "-q", "-nx", str(bin_path)],
            cwd=tmp,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
            shell=False,
        )

        # Watchdog timer so blocked target stdin/infinite loops never hang the tracer process
        timed_out_flag = [False]
        def _kill_proc():
            timed_out_flag[0] = True
            try:
                proc.kill()
            except Exception:
                pass

        watchdog = threading.Timer(timeout_sec + 2.5, _kill_proc)
        watchdog.daemon = True
        watchdog.start()

        def read_sync(wait_sec: float = 2.0) -> list[str]:
            lines: list[str] = []
            deadline = time.monotonic() + wait_sec
            while time.monotonic() < deadline and proc.stdout is not None:
                ln = proc.stdout.readline()
                if not ln:
                    break
                s = ln.rstrip("\r\n")
                if s.strip() == "(gdb)":
                    return lines
                lines.append(s)
            return lines

        def read_async_stopped(wait_sec: float = 3.0) -> list[str]:
            lines: list[str] = []
            saw_stopped = False
            deadline = time.monotonic() + wait_sec
            while time.monotonic() < deadline and proc.stdout is not None:
                ln = proc.stdout.readline()
                if not ln:
                    break
                s = ln.rstrip("\r\n")
                lines.append(s)
                if s.startswith("*stopped"):
                    saw_stopped = True
                elif s.strip() == "(gdb)" and saw_stopped:
                    return lines
                elif s.startswith("^error"):
                    return lines
            return lines

        def cmd_sync(c: str, wait_sec: float = 2.0) -> list[str]:
            if proc.stdin is None:
                return []
            proc.stdin.write(c + "\n")
            proc.stdin.flush()
            return read_sync(wait_sec)

        def cmd_exec(c: str, wait_sec: float = 3.0) -> list[str]:
            if proc.stdin is None:
                return []
            proc.stdin.write(c + "\n")
            proc.stdin.flush()
            return read_async_stopped(wait_sec)

        frames: list[dict[str, Any]] = []
        status = "completed"
        truncated = False
        limit_reason: str | None = None
        error_info: dict[str, Any] | None = None
        prev_vars: dict[str, dict[str, Any]] = {}
        prev_output = ""
        loop_counts: dict[int, int] = {}

        try:
            read_sync(2.0)
            cmd_sync("-gdb-set pagination off")
            cmd_sync("-gdb-set print elements 40")
            cmd_sync("-gdb-set print null-stop on")
            cmd_sync("-break-insert main")
            stop_lines = cmd_exec("-exec-run", wait_sec=3.5)

            deadline = time.monotonic() + timeout_sec
            while True:
                joined = "\n".join(stop_lines)
                if timed_out_flag[0] or time.monotonic() > deadline:
                    status = "timeout"
                    truncated = True
                    limit_reason = f"Execution tracing exceeded {timeout_sec:.1f}s timeout limit."
                    break
                if '*stopped,reason="exited-normally"' in joined or '*stopped,reason="exited"' in joined:
                    break
                if '*stopped,reason="signal-received"' in joined:
                    status = "runtime_error"
                    sig_m = re.search(r'signal-meaning="([^"]+)"', joined)
                    line_m = re.search(r'line="(\d+)"', joined)
                    error_info = {
                        "type": "RuntimeSignal",
                        "message": sig_m.group(1) if sig_m else "Program terminated with signal",
                        "line": int(line_m.group(1)) if line_m else (frames[-1]["line"] if frames else None),
                    }
                    break
                if not joined.strip():
                    break

                file_m = re.search(r'fullname="([^"]+)"', joined) or re.search(r'file="([^"]+)"', joined)
                # Extract line & func inside the outer frame={...} block (args=[...] can contain nested braces)
                frame_pos = joined.find("frame={")
                frame_slice = joined[frame_pos:] if frame_pos >= 0 else joined
                line_m = re.search(r'line="(\d+)"', frame_slice)
                func_m = re.search(r'func="([^"]+)"', frame_slice)

                cur_file = (file_m.group(1) if file_m else "").replace("\\", "/")
                cur_line = int(line_m.group(1)) if line_m else None
                cur_func = func_m.group(1) if func_m else "main"

                in_student_file = cur_file.endswith("/" + filename) or cur_file == filename
                if not in_student_file:
                    stop_lines = cmd_exec("-exec-finish", wait_sec=2.0)
                    continue

                if len(frames) >= max_frames:
                    status = "truncated"
                    truncated = True
                    limit_reason = f"Maximum trace limit of {max_frames} steps reached."
                    break

                vars_resp = "\n".join(cmd_sync("-stack-list-variables --all-values", wait_sec=1.5))
                frames_resp = "\n".join(cmd_sync("-stack-list-frames 0 10", wait_sec=1.5))
                vars_map, changed_vars = _parse_gdb_mi_vars(vars_resp, prev_vars)
                call_stack = _parse_stack_frames(frames_resp) or [{"function": cur_func, "line": cur_line, "localsCount": len(vars_map)}]
                for cs in call_stack:
                    cs["localsCount"] = len(vars_map) if cs["function"] == cur_func else cs.get("localsCount", 0)

                cur_output = stdout_path.read_text(encoding="utf-8", errors="replace")[:32768]
                output_delta = cur_output[len(prev_output):] if len(cur_output) >= len(prev_output) else ""
                src_text = source_lines[cur_line - 1] if (cur_line and 1 <= cur_line <= len(source_lines)) else ""
                stripped_src = src_text.strip()

                loop_info = None
                if stripped_src.startswith(("for ", "for(", "while ", "while(")) and cur_line:
                    loop_counts[cur_line] = loop_counts.get(cur_line, 0) + 1
                    loop_info = {
                        "line": cur_line,
                        "loopType": "while" if stripped_src.startswith("while") else "for",
                        "iteration": loop_counts[cur_line],
                        "target": None,
                        "targetValue": None,
                    }

                frames.append({
                    "step": len(frames) + 1,
                    "line": cur_line,
                    "event": "line",
                    "variables": vars_map,
                    "changedVariables": changed_vars,
                    "output": cur_output,
                    "outputDelta": output_delta,
                    "status": "running",
                    "functionName": cur_func,
                    "callStack": call_stack,
                    "loopInfo": loop_info,
                    "conditionInfo": None,
                    "arrayAccesses": [],
                    "returnInfo": None,
                    "exception": None,
                    "sourceLineText": src_text,
                    "note": f"Line {cur_line}: {stripped_src[:80]}" if cur_line else "",
                })
                prev_vars = vars_map
                prev_output = cur_output

                # Step into calls ONLY if line invokes a user-defined function; otherwise next over stdlib
                calls_user_fn = any(re.search(rf"\b{re.escape(fn)}\s*\(", src_text) for fn in user_funcs)
                stop_lines = cmd_exec("-exec-step" if calls_user_fn else "-exec-next", wait_sec=2.0)
        finally:
            watchdog.cancel()
            try:
                if proc.stdin:
                    proc.stdin.write("-gdb-exit\n")
                    proc.stdin.flush()
                    proc.stdin.close()
                proc.wait(timeout=1.0)
            except Exception:
                pass
            try:
                proc.kill()
                proc.wait(timeout=1.0)
            except Exception:
                pass

        final_output = stdout_path.read_text(encoding="utf-8", errors="replace")[:32768]
        final_err = stderr_path.read_text(encoding="utf-8", errors="replace").strip()
        if frames:
            frames[-1]["status"] = "completed" if status == "completed" else status
            frames[-1]["output"] = final_output
        if status == "runtime_error" and error_info and final_err:
            error_info["message"] = f"{error_info['message']} ({final_err[:200]})"

        return {
            "status": status,
            "total_steps": len(frames),
            "frames": frames,
            "final_output": final_output,
            "error": error_info,
            "duration_ms": int((time.monotonic() - started) * 1000),
            "truncated": truncated,
            "limit_reason": limit_reason,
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
    sys.stdout.write(json.dumps(run_gdb_trace(payload)))
    sys.stdout.flush()


if __name__ == "__main__":
    main()
