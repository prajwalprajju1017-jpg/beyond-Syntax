"""Contextual Python syntax error & misspelled-keyword detection engine.

Combines Python's real parser (`ast.parse`), `tokenize`, `keyword.kwlist`,
Damerau-Levenshtein similarity, and local syntactic context to pinpoint exact
problematic tokens, distinguish parser errors from contextual suggestions, and
propose safe single-token fixes without treating arbitrary identifiers as typos.
"""

from __future__ import annotations

import ast
import io
import json
import keyword
import sys
import tokenize
from typing import Any

ALL_KEYWORDS = sorted(set(keyword.kwlist) - {"None", "True", "False"})

LOOP_KEYWORDS = {"for", "while"}
CONDITIONAL_START_KEYWORDS = {"if", "elif", "while", "with", "for", "try", "except", "finally", "else"}
BLOCK_HEADER_KEYWORDS = {"if", "elif", "else", "for", "while", "def", "class", "try", "except", "finally", "with"}
SIMPLE_STMT_KEYWORDS = {"return", "import", "from", "raise", "assert", "del", "global", "nonlocal", "pass", "break", "continue"}
LOOP_ONLY_KEYWORDS = {"break", "continue"}


def damerau_levenshtein(a: str, b: str) -> int:
    la, lb = len(a), len(b)
    dp = [[0] * (lb + 1) for _ in range(la + 1)]
    for i in range(la + 1):
        dp[i][0] = i
    for j in range(lb + 1):
        dp[0][j] = j
    for i in range(1, la + 1):
        for j in range(1, lb + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            dp[i][j] = min(
                dp[i - 1][j] + 1,
                dp[i][j - 1] + 1,
                dp[i - 1][j - 1] + cost,
            )
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                dp[i][j] = min(dp[i][j], dp[i - 2][j - 2] + 1)
    return dp[la][lb]


def string_similarity(token: str, candidate: str) -> float:
    t = token.lower()
    c = candidate.lower()
    if t == c:
        return 1.0
    dist = damerau_levenshtein(t, c)
    max_len = max(len(t), len(c), 1)
    base = 1.0 - (dist / max_len)
    # Prefix bonus helps abbreviations like 'fr' -> 'for', 'whil' -> 'while', 'contin' -> 'continue'
    prefix = 0
    for ch1, ch2 in zip(t, c):
        if ch1 == ch2:
            prefix += 1
        else:
            break
    prefix_bonus = 0.14 * (prefix / max(len(c), 1))
    # Subsequence order bonus (all chars of short typo appear in order inside keyword)
    it = iter(c)
    is_subseq = len(t) >= 2 and all(ch in it for ch in t)
    subseq_bonus = 0.10 if is_subseq else 0.0
    return min(0.99, base + prefix_bonus + subseq_bonus)


def _tokenize_lines(src: str) -> dict[int, list[dict[str, Any]]]:
    """Tokenize source tolerantly line-by-line so partial/broken files still yield tokens."""
    by_line: dict[int, list[dict[str, Any]]] = {}
    try:
        toks = tokenize.generate_tokens(io.StringIO(src).readline)
        for tok in toks:
            if tok.type in (
                tokenize.NL,
                tokenize.NEWLINE,
                tokenize.INDENT,
                tokenize.DEDENT,
                tokenize.ENDMARKER,
                tokenize.COMMENT,
            ):
                continue
            if not tok.string:
                continue
            ln = tok.start[0]
            by_line.setdefault(ln, []).append({
                "type": tok.type,
                "string": tok.string,
                "line": ln,
                "col": tok.start[1] + 1,      # 1-based column
                "endLine": tok.end[0],
                "endCol": tok.end[1] + 1,     # 1-based exclusive end column
            })
    except (tokenize.TokenError, IndentationError):
        # Fallback: tokenize each line independently if unclosed string/bracket stopped full stream
        for idx, raw_line in enumerate(src.splitlines(), start=1):
            if idx in by_line:
                continue
            try:
                for tok in tokenize.generate_tokens(io.StringIO(raw_line).readline):
                    if tok.type in (tokenize.NL, tokenize.NEWLINE, tokenize.ENDMARKER, tokenize.COMMENT):
                        continue
                    if not tok.string:
                        continue
                    by_line.setdefault(idx, []).append({
                        "type": tok.type,
                        "string": tok.string,
                        "line": idx,
                        "col": tok.start[1] + 1,
                        "endLine": idx,
                        "endCol": tok.end[1] + 1,
                    })
            except Exception:
                pass
    return by_line


def _previous_nonempty_line(lines: list[str], line_num: int) -> tuple[int | None, str]:
    idx = line_num - 2
    while idx >= 0:
        stripped = lines[idx].strip()
        if stripped and not stripped.startswith("#"):
            return idx + 1, lines[idx]
        idx -= 1
    return None, ""


def _previous_same_or_outer_block_keyword(lines: list[str], line_num: int) -> str | None:
    if line_num < 1 or line_num > len(lines):
        return None
    curr = lines[line_num - 1]
    curr_indent = len(curr) - len(curr.lstrip(" \t"))
    for idx in range(line_num - 2, -1, -1):
        raw = lines[idx]
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"):
            continue
        indent = len(raw) - len(raw.lstrip(" \t"))
        if indent <= curr_indent:
            first_word = stripped.split("(")[0].split(":")[0].split()[0]
            return first_word
    return None


def _expected_keywords_from_line_tokens(
    tokens: list[dict[str, Any]],
    lines: list[str],
    line_num: int,
) -> dict[str, tuple[float, str]]:
    """Return mapping of keyword -> (contextual_prior_weight, structural_reason)."""
    priors: dict[str, tuple[float, str]] = {}
    if not tokens:
        return priors

    first = tokens[0]
    if first["type"] != tokenize.NAME or keyword.iskeyword(first["string"]):
        # Check infix missing keywords (e.g. `for i im range(5):`)
        for idx, tok in enumerate(tokens[1:], start=1):
            if tok["type"] == tokenize.NAME and not keyword.iskeyword(tok["string"]):
                if idx == 2 and tokens[0]["string"] == "for" and tokens[-1]["string"] == ":":
                    priors["in"] = (0.35, "Expected 'in' between loop variable and iterable in for-loop.")
        return priors

    strings = [t["string"] for t in tokens]
    has_colon = strings[-1] == ":"

    # Pattern 1: `<tok> <NAME> in <expr>:` -> 'for'
    if "in" in strings[1:] and has_colon:
        in_pos = strings.index("in")
        if in_pos >= 2:
            priors["for"] = (0.38, "Found '<name> in ...:' loop header pattern expecting 'for'.")

    # Pattern 2: `<tok> <NAME>(...):` -> 'def' or 'class'
    if has_colon and len(tokens) >= 4 and tokens[1]["type"] == tokenize.NAME and strings[2] == "(":
        priors["def"] = (0.38, "Found '<name>(...):' function definition pattern expecting 'def'.")
        priors["class"] = (0.28, "Found '<name>(bases):' class definition pattern expecting 'class'.")

    # Pattern 3: `<tok> <CapitalizedName>:` -> 'class'
    if has_colon and len(tokens) == 3 and tokens[1]["type"] == tokenize.NAME:
        if tokens[1]["string"][:1].isupper():
            priors["class"] = (0.38, "Found capitalized header '<Name>:' expecting 'class'.")
        priors["def"] = max(priors.get("def", (0.0, ""))[0], 0.14), "Header pattern with identifier before ':'."

    # Pattern 4: `<tok>:` alone on line -> 'else', 'try', 'finally'
    if len(tokens) == 2 and has_colon:
        prev_block = _previous_same_or_outer_block_keyword(lines, line_num)
        if prev_block in {"if", "elif", "for", "while", "try", "except"}:
            priors["else"] = (0.42, f"Follows '{prev_block}' block and ends with ':', strongly expecting 'else'.")
            priors["finally"] = (0.28, "Follows 'try'/'except' block and ends with ':' expecting 'finally'.")
        else:
            priors["else"] = (0.34, "Standalone '<keyword>:' branch header expecting 'else'.")
            priors["try"] = (0.28, "Standalone '<keyword>:' header expecting 'try'.")
            priors["finally"] = (0.24, "Standalone '<keyword>:' header expecting 'finally'.")

    # Pattern 5: `<tok> <condition/expr>:` -> 'while', 'if', 'elif', 'with', 'except'
    if has_colon and len(tokens) >= 3 and "in" not in strings[1:]:
        prev_block = _previous_same_or_outer_block_keyword(lines, line_num)
        priors["while"] = max(priors.get("while", (0.0, ""))[0], 0.30), "Condition ending with ':' matches 'while <condition>:'."
        priors["if"] = max(priors.get("if", (0.0, ""))[0], 0.28), "Condition ending with ':' matches 'if <condition>:'."
        if prev_block in {"if", "elif"}:
            priors["elif"] = (0.36, f"Follows '{prev_block}' block with condition ending in ':' expecting 'elif'.")
        else:
            priors["elif"] = (0.22, "Condition ending with ':' matches 'elif <condition>:' branch.")
        if "as" in strings[1:]:
            priors["with"] = (0.36, "Found 'as' before ':' matching 'with <ctx> as <var>:'.")
            priors["except"] = (0.32, "Found 'as' before ':' matching 'except <Err> as <e>:'.")

    # Pattern 6: `<tok> <module/value>` without ':' -> 'import', 'from', 'return', 'raise', 'del', 'yield'
    if not has_colon and len(tokens) >= 2 and strings[1] not in {"=", "+=", "-=", "*=", "/=", "(", ".", "["}:
        if "import" in strings[1:]:
            priors["from"] = (0.38, "Found '... import ...' expecting 'from'.")
        else:
            priors["import"] = (0.32, "Found '<keyword> <module>' statement without '=' expecting 'import'.")
            priors["return"] = (0.30, "Found '<keyword> <value>' statement inside block expecting 'return'.")
            priors["raise"] = (0.22, "Found '<keyword> <expr>' statement expecting 'raise'.")
            priors["assert"] = (0.20, "Found '<keyword> <expr>' statement expecting 'assert'.")
            priors["del"] = (0.18, "Found '<keyword> <target>' statement expecting 'del'.")

    return priors


def _score_keyword_candidates(
    typo_tok: dict[str, Any],
    tokens: list[dict[str, Any]],
    lines: list[str],
    line_num: int,
    allowed_keywords: list[str] | None = None,
) -> list[dict[str, Any]]:
    raw = typo_tok["string"]
    if len(raw) < 2 or keyword.iskeyword(raw):
        return []

    priors = _expected_keywords_from_line_tokens(tokens, lines, line_num)
    candidates = allowed_keywords or ALL_KEYWORDS
    scored: list[dict[str, Any]] = []

    for kw in candidates:
        sim = string_similarity(raw, kw)
        dist = damerau_levenshtein(raw.lower(), kw.lower())
        prior, reason = priors.get(kw, (0.0, f"Matches Python keyword '{kw}' syntax pattern."))

        # Require reasonable character similarity OR very short typo with strong contextual match
        if dist > max(2, len(kw) // 2) and sim < 0.62:
            continue
        if len(raw) == 2 and dist > 1 and prior < 0.25:
            continue
        if sim < 0.48:
            continue

        # Combine similarity (65%) + contextual expectation (35%)
        score = min(0.99, round(sim * 0.65 + (prior if prior > 0 else 0.0) + (0.10 if dist == 1 else 0.0), 3))
        if score >= 0.62:
            scored.append({
                "replacement": kw,
                "confidence": score,
                "reason": reason,
            })

    scored.sort(key=lambda item: (-item["confidence"], len(item["replacement"])))
    return scored[:3]


def _pick_problem_token(
    tokens: list[dict[str, Any]],
    err_col: int,
    lines: list[str],
    line_num: int,
) -> tuple[dict[str, Any] | None, list[dict[str, Any]]]:
    """Identify which token on the error line is actually misspelled using syntax context."""
    if not tokens:
        return None, []

    first = tokens[0]
    # Check statement-start non-keyword identifier first when structural context screams keyword typo
    if first["type"] == tokenize.NAME and not keyword.iskeyword(first["string"]):
        first_cands = _score_keyword_candidates(first, tokens, lines, line_num)
        if first_cands and first_cands[0]["confidence"] >= 0.72:
            return first, first_cands

    # Check any token overlapping or immediately preceding parser offset
    nearest_tok: dict[str, Any] | None = None
    best_cands: list[dict[str, Any]] = []
    for tok in tokens:
        if tok["col"] <= err_col <= tok["endCol"]:
            nearest_tok = tok
            if tok["type"] == tokenize.NAME and not keyword.iskeyword(tok["string"]):
                cands = _score_keyword_candidates(tok, tokens, lines, line_num)
                if cands and cands[0]["confidence"] >= 0.74:
                    return tok, cands

    # Check other tokens on that line (e.g. parser pointed to 'in' after 'for i')
    for tok in tokens:
        if tok["type"] == tokenize.NAME and not keyword.iskeyword(tok["string"]):
            cands = _score_keyword_candidates(tok, tokens, lines, line_num)
            if cands and cands[0]["confidence"] >= 0.78:
                return tok, cands

    if nearest_tok is None:
        # Closest token on line before offset
        before = [t for t in tokens if t["col"] <= err_col]
        nearest_tok = before[-1] if before else tokens[-1]

    return nearest_tok, best_cands


def _check_missing_colon(tokens: list[dict[str, Any]], raw_line: str) -> dict[str, Any] | None:
    if not tokens:
        return None
    first = tokens[0]
    if first["type"] == tokenize.NAME and first["string"] in BLOCK_HEADER_KEYWORDS:
        if tokens[-1]["string"] != ":":
            stripped_len = len(raw_line.rstrip())
            last_tok = tokens[-1]
            return {
                "category": "Structural Syntax",
                "incorrectToken": raw_line.rstrip(),
                "tokenCol": last_tok["endCol"],
                "tokenEndCol": last_tok["endCol"],
                "suggestedCorrection": ":",
                "confidence": 0.96,
                "explanation": (
                    f"The '{first['string']}' header at the end of the line is missing a colon ':' "
                    f"to start its indented block."
                ),
                "isInsertion": True,
                "insertAtCol": stripped_len + 1,
            }
    return None


def _check_standalone_control_typos(tree: ast.AST, src_lines: list[str]) -> list[dict[str, Any]]:
    """Detect syntactically valid bare names inside loops/functions that are clear keyword typos
    (e.g. `brek` or `contin` inside a loop, `retur` inside a def).
    Never flags names assigned/defined/imported anywhere in the file!"""
    assigned_or_defined: set[str] = set(dir(__builtins__)) if isinstance(__builtins__, dict) else set(dir(__builtins__))
    for node in ast.walk(tree):
        if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store):
            assigned_or_defined.add(node.id)
        elif isinstance(node, ast.FunctionDef):
            assigned_or_defined.add(node.name)
            for arg in node.args.args + node.args.kwonlyargs:
                assigned_or_defined.add(arg.arg)
        elif isinstance(node, ast.ClassDef):
            assigned_or_defined.add(node.name)
        elif isinstance(node, ast.alias):
            assigned_or_defined.add(node.asname or node.name.split(".")[0])

    issues: list[dict[str, Any]] = []

    def walk_body(stmts: list[ast.stmt], in_loop: bool, in_func: bool):
        for stmt in stmts:
            if isinstance(stmt, (ast.For, ast.AsyncFor, ast.While)):
                walk_body(stmt.body, True, in_func)
                walk_body(stmt.orelse, in_loop, in_func)
            elif isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef)):
                walk_body(stmt.body, False, True)
            elif isinstance(stmt, ast.If):
                walk_body(stmt.body, in_loop, in_func)
                walk_body(stmt.orelse, in_loop, in_func)
            elif isinstance(stmt, ast.With):
                walk_body(stmt.body, in_loop, in_func)
            elif isinstance(stmt, ast.Try):
                walk_body(stmt.body, in_loop, in_func)
                for h in stmt.handlers:
                    walk_body(h.body, in_loop, in_func)
                walk_body(stmt.orelse, in_loop, in_func)
                walk_body(stmt.finalbody, in_loop, in_func)
            elif isinstance(stmt, ast.Expr) and isinstance(stmt.value, ast.Name):
                name_node = stmt.value
                ident = name_node.id
                if ident in assigned_or_defined or len(ident) < 3:
                    continue
                allowed: list[str] = []
                if in_loop:
                    allowed.extend(["break", "continue"])
                if in_func:
                    allowed.append("return")
                allowed.append("pass")

                scored: list[dict[str, Any]] = []
                for kw in allowed:
                    sim = string_similarity(ident, kw)
                    dist = damerau_levenshtein(ident.lower(), kw)
                    if dist > 2 and sim < 0.72:
                        continue
                    # Loop/function scope provides contextual expectation only for matching control keywords
                    scope_prior = (
                        0.32
                        if (in_loop and kw in LOOP_ONLY_KEYWORDS) or (in_func and kw == "return")
                        else 0.14
                    )
                    score = min(0.99, round(sim * 0.65 + scope_prior + (0.10 if dist == 1 else 0.0), 3))
                    if score >= 0.78:
                        reason = (
                            f"Appears as a standalone statement inside a loop body where '{kw}' controls iteration."
                            if kw in LOOP_ONLY_KEYWORDS
                            else f"Appears as a standalone statement inside a function body where '{kw}' exits."
                        )
                        scored.append({
                            "replacement": kw,
                            "confidence": score,
                            "reason": reason,
                        })
                scored.sort(key=lambda item: (-item["confidence"], len(item["replacement"])))
                # Strict threshold so arbitrary unknown variables (e.g. `foo`, `result`) are NOT flagged!
                if scored and scored[0]["confidence"] >= 0.78:
                    top = scored[0]
                    raw_line = src_lines[stmt.lineno - 1] if 1 <= stmt.lineno <= len(src_lines) else ""
                    start_col = name_node.col_offset + 1
                    end_col = (name_node.end_col_offset + 1) if getattr(name_node, "end_col_offset", None) else start_col + len(ident)
                    issues.append({
                        "id": f"kw-{stmt.lineno}-{start_col}",
                        "category": "Keyword Typo",
                        "source": "contextual_analyzer",
                        "line": stmt.lineno,
                        "column": start_col,
                        "endLine": stmt.lineno,
                        "endColumn": end_col,
                        "parserMessage": f"Standalone undefined identifier '{ident}' in {'loop' if in_loop else 'function' if in_func else 'block'} body.",
                        "codeLine": raw_line,
                        "incorrectToken": ident,
                        "suggestedCorrection": top["replacement"],
                        "confidence": top["confidence"],
                        "confidenceLabel": "high" if top["confidence"] >= 0.84 else "moderate",
                        "explanation": (
                            f"'{ident}' is not defined anywhere in your program and appears as a standalone "
                            f"statement where '{top['replacement']}' is valid Python syntax."
                        ),
                        "alternatives": scored,
                        "hasQuickFix": True,
                    })

    walk_body(getattr(tree, "body", []), False, False)
    return issues


def analyze_python_syntax(source_code: str) -> dict[str, Any]:
    lines = source_code.splitlines()
    tokens_by_line = _tokenize_lines(source_code)

    if not source_code.strip():
        return {"valid": True, "issues": [], "astSummary": "Empty file"}

    try:
        tree = ast.parse(source_code, filename="main.py")
        standalone_issues = _check_standalone_control_typos(tree, lines)
        nodes = [type(n).__name__ for n in ast.walk(tree)]
        loops = sum(1 for n in ast.walk(tree) if isinstance(n, (ast.For, ast.While)))
        conditionals = sum(1 for n in ast.walk(tree) if isinstance(n, ast.If))
        subscripts = sum(1 for n in ast.walk(tree) if isinstance(n, ast.Subscript))
        funcs = [n.name for n in ast.walk(tree) if isinstance(n, ast.FunctionDef)]
        summary_parts = [
            f"AST parsed cleanly ({len(nodes)} nodes)",
            f"loops={loops}",
            f"conditionals={conditionals}",
            f"subscripts={subscripts}",
        ]
        if funcs:
            summary_parts.append("functions=" + ",".join(funcs[:6]))
        return {
            "valid": len(standalone_issues) == 0,
            "issues": standalone_issues,
            "astSummary": "; ".join(summary_parts),
        }

    except SyntaxError as exc:
        line_num = exc.lineno or 1
        err_col = exc.offset or 1
        raw_line = lines[line_num - 1] if 1 <= line_num <= len(lines) else ""
        msg = exc.msg or "invalid syntax"
        is_indent = isinstance(exc, (IndentationError, TabError))
        category = "Indentation Error" if is_indent else "Syntax Error"
        line_tokens = tokens_by_line.get(line_num, [])

        # Check 1: Missing colon on block header (e.g. `for i in range(5)`)
        colon_fix = _check_missing_colon(line_tokens, raw_line)
        if not is_indent and ("expected ':'" in msg or colon_fix is not None) and colon_fix is not None:
            col = colon_fix["insertAtCol"]
            return {
                "valid": False,
                "issues": [{
                    "id": f"syntax-{line_num}-{col}",
                    "category": "Syntax Error",
                    "source": "python_parser",
                    "line": line_num,
                    "column": col,
                    "endLine": line_num,
                    "endColumn": col,
                    "parserMessage": msg,
                    "codeLine": raw_line,
                    "incorrectToken": colon_fix["incorrectToken"],
                    "suggestedCorrection": colon_fix["suggestedCorrection"],
                    "confidence": colon_fix["confidence"],
                    "confidenceLabel": "high",
                    "explanation": colon_fix["explanation"],
                    "alternatives": [{
                        "replacement": ":",
                        "confidence": colon_fix["confidence"],
                        "reason": "Python requires ':' at the end of compound statement headers.",
                    }],
                    "hasQuickFix": True,
                }],
                "astSummary": f"SyntaxError at line {line_num}: {msg}",
            }

        # Check 2: `=` instead of `==` in conditional header (e.g. `if x = 5:`)
        if "Maybe you meant '=='" in msg or (
            line_tokens
            and line_tokens[0]["string"] in {"if", "elif", "while"}
            and any(t["string"] == "=" for t in line_tokens)
        ):
            eq_tok = next((t for t in line_tokens if t["string"] == "="), None)
            if eq_tok:
                return {
                    "valid": False,
                    "issues": [{
                        "id": f"syntax-{line_num}-{eq_tok['col']}",
                        "category": "Syntax Error",
                        "source": "python_parser",
                        "line": line_num,
                        "column": eq_tok["col"],
                        "endLine": line_num,
                        "endColumn": eq_tok["endCol"],
                        "parserMessage": msg,
                        "codeLine": raw_line,
                        "incorrectToken": "=",
                        "suggestedCorrection": "==",
                        "confidence": 0.95,
                        "confidenceLabel": "high",
                        "explanation": "Single '=' is assignment; Python conditions require '==' to test equality.",
                        "alternatives": [{
                            "replacement": "==",
                            "confidence": 0.95,
                            "reason": "Replace assignment '=' with equality comparison '=='.",
                        }],
                        "hasQuickFix": True,
                    }],
                    "astSummary": f"SyntaxError at line {line_num}: {msg}",
                }

        # Check 3: Contextual misspelled keyword detection
        prob_tok, candidates = _pick_problem_token(line_tokens, err_col, lines, line_num)
        if not candidates and line_num > 1 and not is_indent:
            # Sometimes parser reports SyntaxError on the NEXT line if the typo was on the previous line
            prev_ln, _ = _previous_nonempty_line(lines, line_num)
            if prev_ln:
                prev_tokens = tokens_by_line.get(prev_ln, [])
                p_tok, p_cands = _pick_problem_token(prev_tokens, 1, lines, prev_ln)
                if p_cands and p_cands[0]["confidence"] >= 0.74:
                    prob_tok = p_tok
                    candidates = p_cands
                    line_num = prev_ln
                    raw_line = lines[prev_ln - 1]

        top = candidates[0] if candidates else None
        tok_col = prob_tok["col"] if prob_tok else err_col
        tok_end_col = prob_tok["endCol"] if prob_tok else min(len(raw_line) + 1, err_col + 1)
        tok_str = prob_tok["string"] if prob_tok else raw_line.strip()[:40]

        conf = top["confidence"] if top else 0.0
        if conf >= 0.82:
            conf_label = "high"
        elif conf >= 0.68:
            conf_label = "moderate"
        else:
            conf_label = "uncertain"

        if top:
            explanation = (
                f"'{tok_str}' is not a valid Python keyword here. {top['reason']}"
            )
            if len(candidates) > 1 and (candidates[0]["confidence"] - candidates[1]["confidence"]) <= 0.12:
                explanation += (
                    f" Other possible corrections: {', '.join(c['replacement'] for c in candidates[1:])}."
                )
        else:
            explanation = f"Python parser reported {category} on line {line_num}, column {err_col}: {msg}."

        return {
            "valid": False,
            "issues": [{
                "id": f"syntax-{line_num}-{tok_col}",
                "category": category,
                "source": "python_parser",
                "line": line_num,
                "column": tok_col,
                "endLine": line_num,
                "endColumn": tok_end_col,
                "parserMessage": msg,
                "codeLine": raw_line,
                "incorrectToken": tok_str,
                "suggestedCorrection": top["replacement"] if top else None,
                "confidence": conf,
                "confidenceLabel": conf_label,
                "explanation": explanation,
                "alternatives": candidates,
                "hasQuickFix": bool(top and prob_tok),
            }],
            "astSummary": f"{type(exc).__name__} at line {line_num}: {msg}",
        }


def main() -> None:
    raw = sys.stdin.read()
    try:
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError:
        payload = {"code": ""}
    res = analyze_python_syntax(str(payload.get("code") or ""))
    sys.stdout.write(json.dumps(res))
    sys.stdout.flush()


if __name__ == "__main__":
    main()
