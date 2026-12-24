"""Language adapters for Universal Intelligent Error Detection."""
from app.language_adapters.c_adapter import analyze_c
from app.language_adapters.cpp_adapter import analyze_cpp
from app.language_adapters.java_adapter import analyze_java
from app.language_adapters.javascript_adapter import analyze_javascript
from app.language_adapters.python_adapter import analyze_python

__all__ = [
    "analyze_python",
    "analyze_c",
    "analyze_cpp",
    "analyze_java",
    "analyze_javascript",
]
