"""Modular multi-language execution registry, adapters, and execution manager."""
from app.services.execution.execution_manager import execute_code, get_runtime_capabilities
from app.services.execution.language_registry import LanguageRuntimeInfo, resolve_language_runtime

__all__ = [
    "LanguageRuntimeInfo",
    "execute_code",
    "get_runtime_capabilities",
    "resolve_language_runtime",
]
