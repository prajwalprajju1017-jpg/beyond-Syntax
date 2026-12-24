"""Contextual tokenization and similarity analyzer for Python keywords and identifiers."""
from __future__ import annotations

import io
import keyword
import tokenize
from typing import Any

from app.services.python_syntax_analyzer import (
    ALL_KEYWORDS,
    damerau_levenshtein,
    string_similarity,
    _expected_keywords_from_line_tokens,
    _pick_problem_token,
    _score_keyword_candidates,
    _tokenize_lines,
)

COMMON_BUILTINS = {
    "print", "len", "range", "int", "float", "str", "list", "dict", "set",
    "tuple", "bool", "input", "sum", "min", "max", "abs", "sorted", "enumerate",
    "zip", "open", "type", "isinstance", "round", "map", "filter", "any", "all",
}


def find_closest_identifier(name: str, known_names: set[str], min_similarity: float = 0.68) -> list[dict[str, Any]]:
    """Find ranked closest defined identifiers or builtins for NameError / AttributeError suggestions."""
    scored: list[dict[str, Any]] = []
    for cand in sorted(known_names):
        if cand == name or cand.startswith("__"):
            continue
        dist = damerau_levenshtein(name.lower(), cand.lower())
        sim = string_similarity(name, cand)
        if dist == 1 or (dist <= 2 and sim >= min_similarity):
            conf = min(0.97, round(sim * 0.8 + (0.14 if dist == 1 else 0.04), 3))
            if conf >= 0.70:
                scored.append({"replacement": cand, "confidence": conf})
    scored.sort(key=lambda x: (-x["confidence"], len(x["replacement"])))
    return scored[:3]


def tokenize_source(source: str) -> dict[int, list[dict[str, Any]]]:
    return _tokenize_lines(source)


__all__ = [
    "ALL_KEYWORDS",
    "COMMON_BUILTINS",
    "damerau_levenshtein",
    "string_similarity",
    "_expected_keywords_from_line_tokens",
    "_pick_problem_token",
    "_score_keyword_candidates",
    "tokenize_source",
    "find_closest_identifier",
]
