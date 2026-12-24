"""Isolated Python execution tracer for Visual Code Thinking.

Designed to run ONLY in a dedicated child process (`python -I python_tracer_runner.py`)
with stripped environment variables, temp-directory filesystem confinement, network/system
module blocking, bounded output capture, strict wall-clock timeouts, and a capped trace
frame budget. Never import or execute this inside FastAPI/Express host memory.
"""

from __future__ import annotations

import ast
import builtins
import io
import json
import math
import os
import shutil
import sys
import tempfile
import time
import types
from typing import Any

# Scrub all host environment variables immediately in this child process
os.environ.clear()
os.environ["PYTHONIOENCODING"] = "utf-8"

try:
    import resource  # type: ignore
except ImportError:
    resource = None  # Windows does not ship POSIX resource module


STUDENT_FILENAME = "<student_code>"
DEFAULT_MAX_FRAMES = 300
DEFAULT_TIMEOUT_SECONDS = 3.0
DEFAULT_MAX_OUTPUT_BYTES = 32768
MAX_CONTAINER_ITEMS = 40
MAX_STRING_PREVIEW = 180
MAX_SNAPSHOT_JSON_BYTES = 16384

BLOCKED_MODULES = {
    "os",
    "posix",
    "nt",
    "subprocess",
    "socket",
    "_socket",
    "ssl",
    "_ssl",
    "http",
    "urllib",
    "urllib3",
    "requests",
    "httpx",
    "ftplib",
    "poplib",
    "imaplib",
    "telnetlib",
    "smtplib",
    "webbrowser",
    "ctypes",
    "multiprocessing",
    "concurrent",
    "shutil",
    "pathlib",
    "glob",
    "tempfile",
    "signal",
    "pty",
    "fcntl",
    "importlib",
}


class _TraceLimitStop(BaseException):
    def __init__(self, reason: str, status: str = "truncated"):
        super().__init__(reason)
        self.reason = reason
        self.status = status


class _BoundedStringBuffer:
    def __init__(self, max_bytes: int):
        self._buf = io.StringIO()
        self._max_bytes = max_bytes
        self._size = 0
        self.truncated = False

    def write(self, s: str) -> int:
        if not isinstance(s, str):
            s = str(s)
        if self._size >= self._max_bytes:
            self.truncated = True
            return len(s)
        remaining = self._max_bytes - self._size
        if len(s) > remaining:
            self._buf.write(s[:remaining])
            self._size += remaining
            self.truncated = True
            return len(s)
        self._buf.write(s)
        self._size += len(s)
        return len(s)

    def flush(self) -> None:
        pass

    def getvalue(self) -> str:
        text = self._buf.getvalue()
        if self.truncated:
            text += "\n... [output truncated at 32 KB sandbox limit]"
        return text

    def current_len(self) -> int:
        return self._size


class _SandboxImportBlocker:
    def find_spec(self, fullname: str, path: Any = None, target: Any = None):
        root = fullname.split(".")[0]
        if root in BLOCKED_MODULES:
            raise ImportError(f"Module '{root}' is disabled inside the Visual Code Thinking sandbox.")
        return None


def _human_type_name(val: Any) -> str:
    if val is None:
        return "NoneType"
    if isinstance(val, bool):
        return "Boolean"
    if isinstance(val, int):
        return "Integer"
    if isinstance(val, float):
        return "Float"
    if isinstance(val, str):
        return "String"
    if isinstance(val, list):
        return "List"
    if isinstance(val, tuple):
        return "Tuple"
    if isinstance(val, dict):
        return "Dictionary"
    if isinstance(val, set):
        return "Set"
    return type(val).__name__


def _safe_scalar_display(val: Any) -> str:
    if isinstance(val, str):
        preview = val if len(val) <= MAX_STRING_PREVIEW else val[:MAX_STRING_PREVIEW] + "..."
        return repr(preview)
    if isinstance(val, (int, float, bool)) or val is None:
        return repr(val)
    if isinstance(val, (list, tuple, set)):
        seq = list(val)
        suffix = ", ..." if len(seq) > 8 else ""
        inner = ", ".join(_safe_scalar_display(item) for item in seq[:8])
        if isinstance(val, tuple):
            return f"({inner}{suffix})"
        if isinstance(val, set):
            return "{" + inner + suffix + "}" if seq else "set()"
        return f"[{inner}{suffix}]"
    if isinstance(val, dict):
        items = list(val.items())[:6]
        inner = ", ".join(f"{_safe_scalar_display(k)}: {_safe_scalar_display(v)}" for k, v in items)
        suffix = ", ..." if len(val) > 6 else ""
        return "{" + inner + suffix + "}"
    if isinstance(val, (types.FunctionType, types.BuiltinFunctionType)):
        name = getattr(val, "__name__", "fn")
        return f"<function {name}()>"
    return f"<{type(val).__name__} value>"


def _serialize_value(name: str, val: Any, prev_var: dict[str, Any] | None = None) -> dict[str, Any]:
    type_name = _human_type_name(val)
    display = _safe_scalar_display(val)
    is_seq = isinstance(val, (list, tuple))
    items_payload: list[dict[str, Any]] | None = None
    json_val: Any

    if val is None or isinstance(val, (bool, int, float, str)):
        if isinstance(val, str) and len(val) > MAX_STRING_PREVIEW:
            json_val = val[:MAX_STRING_PREVIEW] + "..."
        else:
            json_val = val
    elif isinstance(val, (list, tuple)):
        seq = list(val)
        items_payload = []
        json_list = []
        for idx, elem in enumerate(seq[:MAX_CONTAINER_ITEMS]):
            elem_type = _human_type_name(elem)
            elem_disp = _safe_scalar_display(elem)
            elem_val = elem if isinstance(elem, (bool, int, float, str, type(None))) else elem_disp
            items_payload.append({
                "index": idx,
                "value": elem_val,
                "display": elem_disp,
                "type": elem_type,
            })
            json_list.append(elem_val)
        json_val = json_list
    elif isinstance(val, dict):
        json_val = {str(k): _safe_scalar_display(v) for k, v in list(val.items())[:MAX_CONTAINER_ITEMS]}
    elif isinstance(val, set):
        json_val = [_safe_scalar_display(x) for x in list(val)[:MAX_CONTAINER_ITEMS]]
    else:
        json_val = display

    changed = False
    prev_display: str | None = None
    prev_type: str | None = None
    if prev_var is None:
        changed = True
    elif prev_var.get("display") != display or prev_var.get("type") != type_name:
        changed = True
        prev_display = prev_var.get("display")
        prev_type = prev_var.get("type")

    payload: dict[str, Any] = {
        "name": name,
        "type": type_name,
        "value": json_val,
        "display": display,
        "changed": changed,
        "previousDisplay": prev_display,
        "previousType": prev_type,
    }
    if is_seq and items_payload is not None:
        payload["isSequence"] = True
        payload["items"] = items_payload
        payload["length"] = len(val)
    return payload


def _extract_user_variables(
    scope: dict[str, Any],
    initial_keys: set[str],
    prev_vars: dict[str, dict[str, Any]],
) -> tuple[dict[str, dict[str, Any]], list[str]]:
    result: dict[str, dict[str, Any]] = {}
    changed_names: list[str] = []
    for k, v in scope.items():
        if k.startswith("__") or k in initial_keys:
            continue
        if isinstance(v, (types.ModuleType, types.FunctionType, types.BuiltinFunctionType, type)):
            continue
        serialized = _serialize_value(k, v, prev_vars.get(k))
        result[k] = serialized
        if serialized["changed"]:
            changed_names.append(k)
    return result, changed_names


def _collect_stmt_lines(stmts: list[ast.stmt]) -> set[int]:
    lines: set[int] = set()
    for stmt in stmts:
        for child in ast.walk(stmt):
            ln = getattr(child, "lineno", None)
            if isinstance(ln, int):
                lines.add(ln)
    return lines


def _analyze_ast(tree: ast.AST) -> dict[str, Any]:
    for_loops: dict[int, dict[str, Any]] = {}
    while_loops: dict[int, dict[str, Any]] = {}
    conditionals: dict[int, dict[str, Any]] = {}
    subscripts: dict[int, list[dict[str, Any]]] = {}
    func_defs: dict[int, dict[str, Any]] = {}

    def visit_if(node: ast.If, branch_type: str):
        ln = node.lineno
        has_elif = len(node.orelse) == 1 and isinstance(node.orelse[0], ast.If)
        has_else = bool(node.orelse) and not has_elif
        body_lines = _collect_stmt_lines(node.body)
        conditionals[ln] = {
            "line": ln,
            "branchType": branch_type,
            "expression": ast.unparse(node.test),
            "test_ast": node.test,
            "body_lines": body_lines,
            "has_elif": has_elif,
            "has_else": has_else,
            "orelse_first_line": node.orelse[0].lineno if node.orelse else None,
        }
        if has_elif:
            visit_if(node.orelse[0], "elif")

    for node in ast.walk(tree):
        if isinstance(node, ast.For):
            for_loops[node.lineno] = {
                "line": node.lineno,
                "kind": "for",
                "target": ast.unparse(node.target),
                "expression": ast.unparse(node.iter),
                "body_lines": _collect_stmt_lines(node.body),
            }
        elif isinstance(node, ast.While):
            while_loops[node.lineno] = {
                "line": node.lineno,
                "kind": "while",
                "expression": ast.unparse(node.test),
                "test_ast": node.test,
                "body_lines": _collect_stmt_lines(node.body),
            }
        elif isinstance(node, ast.If):
            if node.lineno not in conditionals:
                visit_if(node, "if")
        elif isinstance(node, ast.FunctionDef):
            args = [a.arg for a in node.args.args]
            func_defs[node.lineno] = {
                "name": node.name,
                "params": args,
            }
        elif isinstance(node, ast.Subscript):
            ln = getattr(node, "lineno", None)
            if isinstance(ln, int):
                subscripts.setdefault(ln, []).append({
                    "target": ast.unparse(node.value),
                    "target_ast": node.value,
                    "index_ast": node.slice,
                    "index_expr": ast.unparse(node.slice),
                    "op": "write" if isinstance(node.ctx, ast.Store) else "read",
                })

    return {
        "for_loops": for_loops,
        "while_loops": while_loops,
        "conditionals": conditionals,
        "subscripts": subscripts,
        "func_defs": func_defs,
    }


def _safe_eval_pure_expr(expr: ast.AST, scope: dict[str, Any]) -> tuple[bool, Any]:
    """Evaluate a pure AST expression without calling arbitrary user functions."""
    if isinstance(expr, ast.Constant):
        return True, expr.value
    if isinstance(expr, ast.Name):
        if expr.id in scope:
            return True, scope[expr.id]
        if hasattr(builtins, expr.id) and expr.id in {"True", "False", "None"}:
            return True, getattr(builtins, expr.id)
        return False, None
    if isinstance(expr, ast.UnaryOp):
        ok, operand = _safe_eval_pure_expr(expr.operand, scope)
        if not ok:
            return False, None
        try:
            if isinstance(expr.op, ast.Not):
                return True, not operand
            if isinstance(expr.op, ast.USub):
                return True, -operand
            if isinstance(expr.op, ast.UAdd):
                return True, +operand
        except Exception:
            return False, None
    if isinstance(expr, ast.BinOp):
        ok_l, left = _safe_eval_pure_expr(expr.left, scope)
        ok_r, right = _safe_eval_pure_expr(expr.right, scope)
        if not (ok_l and ok_r):
            return False, None
        try:
            if isinstance(expr.op, ast.Add):
                return True, left + right
            if isinstance(expr.op, ast.Sub):
                return True, left - right
            if isinstance(expr.op, ast.Mult):
                return True, left * right
            if isinstance(expr.op, ast.Div):
                return True, left / right
            if isinstance(expr.op, ast.FloorDiv):
                return True, left // right
            if isinstance(expr.op, ast.Mod):
                return True, left % right
            if isinstance(expr.op, ast.Pow):
                return True, left ** right
        except Exception:
            return False, None
    if isinstance(expr, ast.BoolOp):
        vals = []
        for v in expr.values:
            ok, res = _safe_eval_pure_expr(v, scope)
            if not ok:
                return False, None
            vals.append(res)
        if isinstance(expr.op, ast.And):
            return True, all(vals)
        if isinstance(expr.op, ast.Or):
            return True, any(vals)
    if isinstance(expr, ast.Compare):
        ok, left = _safe_eval_pure_expr(expr.left, scope)
        if not ok:
            return False, None
        curr = left
        for op, comp in zip(expr.ops, expr.comparators):
            ok_r, right = _safe_eval_pure_expr(comp, scope)
            if not ok_r:
                return False, None
            try:
                if isinstance(op, ast.Eq):
                    passed = curr == right
                elif isinstance(op, ast.NotEq):
                    passed = curr != right
                elif isinstance(op, ast.Lt):
                    passed = curr < right
                elif isinstance(op, ast.LtE):
                    passed = curr <= right
                elif isinstance(op, ast.Gt):
                    passed = curr > right
                elif isinstance(op, ast.GtE):
                    passed = curr >= right
                elif isinstance(op, ast.In):
                    passed = curr in right
                elif isinstance(op, ast.NotIn):
                    passed = curr not in right
                elif isinstance(op, ast.Is):
                    passed = curr is right
                elif isinstance(op, ast.IsNot):
                    passed = curr is not right
                else:
                    return False, None
            except Exception:
                return False, None
            if not passed:
                return True, False
            curr = right
        return True, True
    if isinstance(expr, ast.Call) and isinstance(expr.func, ast.Name) and expr.func.id == "len" and len(expr.args) == 1:
        ok, arg_val = _safe_eval_pure_expr(expr.args[0], scope)
        if ok:
            try:
                return True, len(arg_val)
            except Exception:
                return False, None
    if isinstance(expr, ast.Subscript):
        ok_v, target_val = _safe_eval_pure_expr(expr.value, scope)
        ok_i, idx_val = _safe_eval_pure_expr(expr.slice, scope)
        if ok_v and ok_i:
            try:
                return True, target_val[idx_val]
            except Exception:
                return False, None
    return False, None


def _substitute_expression(expr: ast.AST, scope: dict[str, Any]) -> str:
    class _SubTransformer(ast.NodeTransformer):
        def visit_Name(self, node: ast.Name):
            if node.id in scope and not isinstance(scope[node.id], types.FunctionType):
                val = scope[node.id]
                if isinstance(val, (int, float, bool, str, type(None))):
                    return ast.Constant(value=val)
            return node

    try:
        copied = ast.fix_missing_locations(_SubTransformer().visit(ast.parse(ast.unparse(expr), mode="eval")))
        return ast.unparse(copied)
    except Exception:
        return ast.unparse(expr)


class _PendingStep:
    def __init__(
        self,
        frame_id: int,
        frame_obj: types.FrameType,
        line: int,
        function_name: str,
        output_before: str,
        condition_info: dict[str, Any] | None,
        loop_info: dict[str, Any] | None,
        array_accesses: list[dict[str, Any]],
        def_info: dict[str, Any] | None,
    ):
        self.frame_id = frame_id
        self.frame_obj = frame_obj
        self.line = line
        self.function_name = function_name
        self.output_before = output_before
        self.condition_info = condition_info
        self.loop_info = loop_info
        self.array_accesses = array_accesses
        self.def_info = def_info


class _TraceCollector:
    def __init__(
        self,
        source_lines: list[str],
        ast_info: dict[str, Any],
        initial_globals_keys: set[str],
        stdout_buf: _BoundedStringBuffer,
        max_frames: int,
        timeout_seconds: float,
    ):
        self.source_lines = source_lines
        self.ast_info = ast_info
        self.initial_globals_keys = initial_globals_keys
        self.stdout_buf = stdout_buf
        self.max_frames = max_frames
        self.timeout_seconds = timeout_seconds
        self.start_time = time.monotonic()

        self.frames: list[dict[str, Any]] = []
        self.pending_by_frame: dict[int, _PendingStep] = {}
        self.last_vars_by_frame: dict[int, dict[str, dict[str, Any]]] = {}
        self.loop_counters_by_frame: dict[int, dict[int, int]] = {}
        self.call_stack: list[dict[str, Any]] = []
        self.limit_reached = False
        self.limit_reason: str | None = None
        self.error_info: dict[str, Any] | None = None
        self.last_exception_recorded_key: tuple[int, int, str] | None = None

    def _check_limits(self):
        if time.monotonic() - self.start_time > self.timeout_seconds:
            raise _TraceLimitStop(
                f"Execution timed out after {self.timeout_seconds:.1f}s (possible infinite loop).",
                status="timeout",
            )
        if len(self.frames) >= self.max_frames:
            raise _TraceLimitStop(
                f"Stopped recording after reaching the maximum {self.max_frames}-step trace limit.",
                status="truncated",
            )

    def _build_scope(self, frame_obj: types.FrameType) -> dict[str, Any]:
        merged = dict(frame_obj.f_globals)
        merged.update(frame_obj.f_locals)
        return merged

    def _resolve_array_accesses(self, line: int, frame_obj: types.FrameType) -> list[dict[str, Any]]:
        nodes = self.ast_info["subscripts"].get(line, [])
        if not nodes:
            return []
        scope = self._build_scope(frame_obj)
        results: list[dict[str, Any]] = []
        for sub in nodes:
            ok_target, target_val = _safe_eval_pure_expr(sub["target_ast"], scope)
            ok_idx, idx_val = _safe_eval_pure_expr(sub["index_ast"], scope)
            if not ok_target or not isinstance(target_val, (list, tuple)):
                continue
            length = len(target_val)
            if ok_idx and isinstance(idx_val, int) and not isinstance(idx_val, bool):
                try:
                    elem = target_val[idx_val]
                    results.append({
                        "target": sub["target"],
                        "index": idx_val,
                        "valueDisplay": _safe_scalar_display(elem),
                        "inBounds": True,
                        "length": length,
                        "operation": sub["op"],
                        "error": None,
                    })
                except IndexError:
                    results.append({
                        "target": sub["target"],
                        "index": idx_val,
                        "valueDisplay": None,
                        "inBounds": False,
                        "length": length,
                        "operation": "error",
                        "error": f"Index {idx_val} is out of range (valid indices: 0 to {max(0, length - 1)})",
                    })
            else:
                results.append({
                    "target": sub["target"],
                    "index": sub["index_expr"],
                    "valueDisplay": None,
                    "inBounds": True,
                    "length": length,
                    "operation": sub["op"],
                    "error": None,
                })
        return results

    def _snapshot_call_stack(self) -> list[dict[str, Any]]:
        copied: list[dict[str, Any]] = []
        for entry in self.call_stack:
            copied.append({
                "functionName": entry["functionName"],
                "line": entry["line"],
                "arguments": dict(entry["arguments"]),
                "locals": entry.get("locals", {}),
                "returnValue": entry.get("returnValue"),
            })
        return copied

    def _emit_frame(
        self,
        line: int | None,
        event: str,
        function_name: str,
        variables: dict[str, dict[str, Any]],
        changed_variables: list[str],
        output_before: str = "",
        status: str = "running",
        loop_info: dict[str, Any] | None = None,
        condition_info: dict[str, Any] | None = None,
        array_accesses: list[dict[str, Any]] | None = None,
        return_info: dict[str, Any] | None = None,
        exception_info: dict[str, Any] | None = None,
        note: str = "",
    ):
        self._check_limits()
        full_output = self.stdout_buf.getvalue()
        delta = full_output[len(output_before):] if len(full_output) >= len(output_before) else ""
        src_line = (
            self.source_lines[line - 1].rstrip()
            if isinstance(line, int) and 1 <= line <= len(self.source_lines)
            else ""
        )

        # Keep call stack top synchronized with current locals
        if self.call_stack:
            self.call_stack[-1]["locals"] = variables
            if return_info:
                self.call_stack[-1]["returnValue"] = return_info.get("valueDisplay")

        frame_payload = {
            "step": len(self.frames) + 1,
            "line": line,
            "sourceLineText": src_line,
            "event": event,
            "variables": variables,
            "changedVariables": changed_variables,
            "output": full_output,
            "outputDelta": delta,
            "status": status,
            "functionName": function_name,
            "callStack": self._snapshot_call_stack(),
            "loopInfo": loop_info,
            "conditionInfo": condition_info,
            "arrayAccesses": array_accesses or [],
            "returnInfo": return_info,
            "exception": exception_info,
            "note": note,
        }

        # Guard per-frame payload size
        encoded = json.dumps(frame_payload)
        if len(encoded) > MAX_SNAPSHOT_JSON_BYTES:
            frame_payload["output"] = full_output[-2000:]
            frame_payload["note"] = (note + " [snapshot compacted]").strip()

        self.frames.append(frame_payload)

    def _flush_pending(self, frame_id: int, next_line: int | None = None):
        pending = self.pending_by_frame.pop(frame_id, None)
        if not pending:
            return
        frame_obj = pending.frame_obj
        scope = frame_obj.f_locals
        prev_vars = self.last_vars_by_frame.get(frame_id, {})
        variables, changed = _extract_user_variables(scope, self.initial_globals_keys, prev_vars)
        self.last_vars_by_frame[frame_id] = variables

        loop_info = pending.loop_info
        if loop_info and loop_info.get("kind") == "for":
            for_meta = self.ast_info["for_loops"].get(loop_info["line"])
            body_lines = for_meta.get("body_lines", set()) if for_meta else set()
            if next_line is None or next_line not in body_lines:
                completed_iters = max(0, int(loop_info.get("iteration", 1)) - 1)
                loop_info = {
                    **loop_info,
                    "iteration": completed_iters,
                    "completed": True,
                }

        note_parts: list[str] = []
        if pending.def_info:
            params_str = ", ".join(pending.def_info["params"])
            note_parts.append(f"Defined function {pending.def_info['name']}({params_str})")
        elif pending.condition_info:
            ci = pending.condition_info
            eval_word = "TRUE" if ci["evaluatedTo"] is True else "FALSE" if ci["evaluatedTo"] is False else "evaluated"
            note_parts.append(f"{ci['branchType']} {ci['expression']} -> {eval_word}")
        elif loop_info:
            li = loop_info
            if li.get("completed"):
                note_parts.append(f"Loop completed after {li['iteration']} iteration(s) ({li['expression']})")
            else:
                note_parts.append(f"Loop iteration {li['iteration']} ({li['expression']})")
        elif changed:
            updates = ", ".join(f"{name} = {variables[name]['display']}" for name in changed[:4])
            note_parts.append(f"Updated {updates}")
        else:
            note_parts.append(f"Executed line {pending.line}")

        self._emit_frame(
            line=pending.line,
            event="line",
            function_name=pending.function_name,
            variables=variables,
            changed_variables=changed,
            output_before=pending.output_before,
            status="running",
            loop_info=loop_info,
            condition_info=pending.condition_info,
            array_accesses=pending.array_accesses,
            note="; ".join(note_parts),
        )

    def trace_dispatch(self, frame_obj: types.FrameType, event: str, arg: Any):
        if frame_obj.f_code.co_filename != STUDENT_FILENAME:
            return None

        self._check_limits()
        frame_id = id(frame_obj)
        func_name = frame_obj.f_code.co_name
        lineno = frame_obj.f_lineno

        if event == "call":
            if func_name == "<module>":
                self.call_stack.append({
                    "functionName": "<module>",
                    "line": lineno,
                    "arguments": {},
                    "locals": {},
                    "returnValue": None,
                })
                self.last_vars_by_frame[frame_id] = {}
                self.loop_counters_by_frame[frame_id] = {}
                return self.trace_dispatch

            # User function called
            arg_count = frame_obj.f_code.co_argcount
            arg_names = list(frame_obj.f_code.co_varnames[:arg_count])
            formatted_args = {
                name: _safe_scalar_display(frame_obj.f_locals.get(name))
                for name in arg_names
                if name in frame_obj.f_locals
            }
            caller_line = frame_obj.f_back.f_lineno if frame_obj.f_back else lineno
            self.call_stack.append({
                "functionName": func_name,
                "line": lineno,
                "arguments": formatted_args,
                "locals": {},
                "returnValue": None,
            })
            prev_vars: dict[str, dict[str, Any]] = {}
            variables, changed = _extract_user_variables(frame_obj.f_locals, self.initial_globals_keys, prev_vars)
            self.last_vars_by_frame[frame_id] = variables
            self._emit_frame(
                line=lineno,
                event="call",
                function_name=func_name,
                variables=variables,
                changed_variables=changed,
                output_before=self.stdout_buf.getvalue(),
                status="running",
                note=f"Called {func_name}({', '.join(f'{k}={v}' for k, v in formatted_args.items())}) from line {caller_line}",
            )
            self.loop_counters_by_frame[frame_id] = {}
            return self.trace_dispatch

        if event == "line":
            # Flush the previous line inside THIS frame (it just finished running!)
            self._flush_pending(frame_id, next_line=lineno)

            scope = self._build_scope(frame_obj)
            cond_meta = self.ast_info["conditionals"].get(lineno)
            condition_info: dict[str, Any] | None = None
            if cond_meta:
                ok_eval, eval_res = _safe_eval_pure_expr(cond_meta["test_ast"], scope)
                evaluated_bool = bool(eval_res) if ok_eval else None
                executed_branch: str | None = None
                if evaluated_bool is True:
                    executed_branch = f"{cond_meta['branchType']} block"
                elif evaluated_bool is False:
                    if cond_meta["has_elif"]:
                        executed_branch = "next elif branch"
                    elif cond_meta["has_else"]:
                        executed_branch = "else block"
                    else:
                        executed_branch = "skipped"
                condition_info = {
                    "line": lineno,
                    "branchType": cond_meta["branchType"],
                    "expression": cond_meta["expression"],
                    "substitutedExpression": _substitute_expression(cond_meta["test_ast"], scope),
                    "evaluatedTo": evaluated_bool,
                    "executedBranch": executed_branch,
                }

            loop_info: dict[str, Any] | None = None
            frame_loops = self.loop_counters_by_frame.setdefault(frame_id, {})
            if lineno in self.ast_info["for_loops"]:
                f_meta = self.ast_info["for_loops"][lineno]
                count = frame_loops.get(lineno, 0) + 1
                frame_loops[lineno] = count
                loop_info = {
                    "line": lineno,
                    "kind": "for",
                    "iteration": count,
                    "target": f_meta["target"],
                    "expression": f_meta["expression"],
                    "conditionEvaluated": None,
                    "completed": False,
                }
            elif lineno in self.ast_info["while_loops"]:
                w_meta = self.ast_info["while_loops"][lineno]
                count = frame_loops.get(lineno, 0) + 1
                frame_loops[lineno] = count
                ok_w, w_res = _safe_eval_pure_expr(w_meta["test_ast"], scope)
                w_bool = bool(w_res) if ok_w else None
                loop_info = {
                    "line": lineno,
                    "kind": "while",
                    "iteration": count,
                    "target": None,
                    "expression": w_meta["expression"],
                    "conditionEvaluated": w_bool,
                    "completed": w_bool is False,
                }
                if condition_info is None:
                    condition_info = {
                        "line": lineno,
                        "branchType": "while",
                        "expression": w_meta["expression"],
                        "substitutedExpression": _substitute_expression(w_meta["test_ast"], scope),
                        "evaluatedTo": w_bool,
                        "executedBranch": "loop body" if w_bool else "exit loop",
                    }

            array_accesses = self._resolve_array_accesses(lineno, frame_obj)
            def_info = self.ast_info["func_defs"].get(lineno)

            self.pending_by_frame[frame_id] = _PendingStep(
                frame_id=frame_id,
                frame_obj=frame_obj,
                line=lineno,
                function_name=func_name,
                output_before=self.stdout_buf.getvalue(),
                condition_info=condition_info,
                loop_info=loop_info,
                array_accesses=array_accesses,
                def_info=def_info,
            )
            return self.trace_dispatch

        if event == "exception":
            exc_type, exc_val, _tb = arg
            if isinstance(exc_val, _TraceLimitStop):
                return self.trace_dispatch
            exc_name = getattr(exc_type, "__name__", str(exc_type))
            exc_msg = str(exc_val)
            exc_key = (frame_id, lineno, exc_name)
            if self.last_exception_recorded_key == exc_key:
                return self.trace_dispatch
            self.last_exception_recorded_key = exc_key

            pending = self.pending_by_frame.pop(frame_id, None)
            array_accesses = (
                pending.array_accesses
                if pending and pending.array_accesses
                else self._resolve_array_accesses(lineno, frame_obj)
            )
            prev_vars = self.last_vars_by_frame.get(frame_id, {})
            variables, changed = _extract_user_variables(frame_obj.f_locals, self.initial_globals_keys, prev_vars)
            output_before = pending.output_before if pending else self.stdout_buf.getvalue()

            self.error_info = {
                "type": exc_name,
                "message": exc_msg,
                "line": lineno,
                "column": None,
            }
            self._emit_frame(
                line=lineno,
                event="exception",
                function_name=func_name,
                variables=variables,
                changed_variables=changed,
                output_before=output_before,
                status="runtime_error",
                array_accesses=array_accesses,
                exception_info={"type": exc_name, "message": exc_msg, "line": lineno},
                note=f"{exc_name}: {exc_msg}",
            )
            return self.trace_dispatch

        if event == "return":
            # Flush pending line in this frame if returning normally (not unwinding an exception)
            if frame_id in self.pending_by_frame and self.error_info is None:
                self._flush_pending(frame_id, next_line=None)

            prev_vars = self.last_vars_by_frame.get(frame_id, {})
            variables, changed = _extract_user_variables(frame_obj.f_locals, self.initial_globals_keys, prev_vars)

            if func_name != "<module>" and self.error_info is None:
                ret_disp = _safe_scalar_display(arg)
                ret_type = _human_type_name(arg)
                self._emit_frame(
                    line=lineno,
                    event="return",
                    function_name=func_name,
                    variables=variables,
                    changed_variables=changed,
                    output_before=self.stdout_buf.getvalue(),
                    status="running",
                    return_info={
                        "functionName": func_name,
                        "valueDisplay": ret_disp,
                        "valueType": ret_type,
                    },
                    note=f"{func_name}() returned {ret_disp}",
                )

            if self.call_stack:
                self.call_stack.pop()
            self.last_vars_by_frame.pop(frame_id, None)
            self.loop_counters_by_frame.pop(frame_id, None)
            return None

        return self.trace_dispatch


def _apply_posix_limits(timeout_seconds: float):
    if resource is None:
        return
    try:
        cpu_secs = max(2, math.ceil(timeout_seconds) + 1)
        resource.setrlimit(resource.RLIMIT_CPU, (cpu_secs, cpu_secs))
        # 256 MB virtual memory cap on Linux/macOS
        mem_bytes = 256 * 1024 * 1024
        resource.setrlimit(resource.RLIMIT_AS, (mem_bytes, mem_bytes))
        resource.setrlimit(resource.RLIMIT_FSIZE, (1024 * 1024, 1024 * 1024))
    except Exception:
        pass


def execute_traced_python(payload: dict[str, Any]) -> dict[str, Any]:
    code = str(payload.get("code") or "")
    stdin_text = str(payload.get("stdin") or "")[:8000]
    max_frames = max(1, min(300, int(payload.get("max_frames") or DEFAULT_MAX_FRAMES)))
    timeout_seconds = max(0.5, min(6.0, float(payload.get("timeout_seconds") or DEFAULT_TIMEOUT_SECONDS)))
    max_output_bytes = max(1024, min(65536, int(payload.get("max_output_bytes") or DEFAULT_MAX_OUTPUT_BYTES)))

    if not code.strip():
        return {
            "status": "syntax_error",
            "total_steps": 0,
            "frames": [],
            "final_output": "",
            "error": {"type": "ValueError", "message": "Program source code is empty.", "line": 1, "column": 1},
            "duration_ms": 0,
            "truncated": False,
            "limit_reason": None,
            "max_frames": max_frames,
        }

    try:
        tree = ast.parse(code, filename=STUDENT_FILENAME)
    except SyntaxError as exc:
        return {
            "status": "syntax_error",
            "total_steps": 0,
            "frames": [],
            "final_output": "",
            "error": {
                "type": "SyntaxError",
                "message": exc.msg or str(exc),
                "line": exc.lineno,
                "column": exc.offset,
            },
            "duration_ms": 0,
            "truncated": False,
            "limit_reason": None,
            "max_frames": max_frames,
        }

    ast_info = _analyze_ast(tree)
    source_lines = code.splitlines()
    compiled = compile(tree, STUDENT_FILENAME, "exec")

    sandbox_dir = tempfile.mkdtemp(prefix="c2c-trace-")
    stdout_buf = _BoundedStringBuffer(max_output_bytes)
    stderr_buf = _BoundedStringBuffer(max_output_bytes)

    def _sandbox_open(file: Any, mode: str = "r", *args: Any, **kwargs: Any):
        raise PermissionError("Direct filesystem access is restricted in Visual Code Thinking.")

    _orig_import = builtins.__import__

    def _sandbox_import(
        name: str,
        globals: Any = None,
        locals: Any = None,
        fromlist: Any = (),
        level: int = 0,
    ):
        root = str(name).split(".")[0]
        if root in BLOCKED_MODULES or root == "sys":
            raise ImportError(
                f"Module '{root}' is disabled inside the Visual Code Thinking sandbox."
            )
        return _orig_import(name, globals, locals, fromlist, level)

    safe_builtins = dict(builtins.__dict__)
    safe_builtins["open"] = _sandbox_open
    safe_builtins["__import__"] = _sandbox_import
    for removed in ("exit", "quit", "breakpoint"):
        safe_builtins.pop(removed, None)

    student_globals: dict[str, Any] = {
        "__name__": "__main__",
        "__builtins__": safe_builtins,
    }
    initial_keys = set(student_globals.keys())

    collector = _TraceCollector(
        source_lines=source_lines,
        ast_info=ast_info,
        initial_globals_keys=initial_keys,
        stdout_buf=stdout_buf,
        max_frames=max_frames,
        timeout_seconds=timeout_seconds,
    )

    old_cwd = os.getcwd()
    old_stdin = sys.stdin
    old_stdout = sys.stdout
    old_stderr = sys.stderr
    old_rec_limit = sys.getrecursionlimit()
    blocker = _SandboxImportBlocker()
    sys.meta_path.insert(0, blocker)

    status = "completed"
    limit_reached = False
    limit_reason: str | None = None
    error_info: dict[str, Any] | None = None

    started = time.monotonic()
    try:
        os.chdir(sandbox_dir)
        _apply_posix_limits(timeout_seconds)
        sys.setrecursionlimit(80)
        sys.stdin = io.StringIO(stdin_text)
        sys.stdout = stdout_buf  # type: ignore
        sys.stderr = stderr_buf  # type: ignore
        sys.settrace(collector.trace_dispatch)
        try:
            exec(compiled, student_globals, student_globals)
        finally:
            sys.settrace(None)
    except _TraceLimitStop as stop_exc:
        limit_reached = True
        limit_reason = stop_exc.reason
        status = stop_exc.status
        error_info = {
            "type": "ExecutionLimit",
            "message": stop_exc.reason,
            "line": collector.frames[-1]["line"] if collector.frames else None,
            "column": None,
        }
    except Exception as exc:
        status = "runtime_error"
        error_info = collector.error_info or {
            "type": type(exc).__name__,
            "message": str(exc),
            "line": collector.frames[-1]["line"] if collector.frames else None,
            "column": None,
        }
    finally:
        sys.settrace(None)
        sys.stdin = old_stdin
        sys.stdout = old_stdout
        sys.stderr = old_stderr
        try:
            sys.setrecursionlimit(old_rec_limit)
        except Exception:
            pass
        if blocker in sys.meta_path:
            sys.meta_path.remove(blocker)
        try:
            os.chdir(old_cwd)
        except Exception:
            pass
        try:
            shutil.rmtree(sandbox_dir, ignore_errors=True)
        except Exception:
            pass

    duration_ms = int((time.monotonic() - started) * 1000)
    final_output = stdout_buf.getvalue()

    if collector.frames:
        if status == "completed":
            collector.frames[-1]["status"] = "completed"
        elif status == "truncated":
            collector.frames[-1]["status"] = "truncated"
        elif status == "timeout":
            collector.frames[-1]["status"] = "timeout"

    return {
        "status": status,
        "total_steps": len(collector.frames),
        "frames": collector.frames,
        "final_output": final_output,
        "error": error_info,
        "duration_ms": duration_ms,
        "truncated": limit_reached,
        "limit_reason": limit_reason,
        "max_frames": max_frames,
    }


def main() -> None:
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError as exc:
        print(json.dumps({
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

    result = execute_traced_python(payload)
    sys.stdout.write(json.dumps(result))
    sys.stdout.flush()


if __name__ == "__main__":
    main()
