"""Isolated C++ (G++ / Clang++) compiler and runtime execution adapter."""
from __future__ import annotations

from typing import Any

from app.services.execution.adapters.c_adapter import run_compiled_c_family


def run_cpp(source_code: str, stdin: str = "", enable_sanitizers: bool = False) -> dict[str, Any]:
    return run_compiled_c_family("cpp", source_code, stdin, enable_sanitizers=enable_sanitizers)
