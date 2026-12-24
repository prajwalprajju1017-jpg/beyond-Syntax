"""Python SyntaxError, keyword typo, bracket/quote, and structural analyzer."""
from __future__ import annotations

import ast
import re
from typing import Any

from app.analyzer.models import QuickFixProposal, SuggestionAlternative, UniversalDiagnostic
from app.analyzer.token_analyzer import (
    _pick_problem_token,
    tokenize_source,
)
from app.services.python_syntax_analyzer import (
    BLOCK_HEADER_KEYWORDS,
    _check_missing_colon,
    _previous_nonempty_line,
)


def _check_unbalanced_brackets(source: str, source_lines: list[str]) -> UniversalDiagnostic | None:
    pairs = {"(": ")", "[": "]", "{": "}"}
    closing = {")": "(", "]": "[", "}": "{"}
    stack: list[tuple[str, int, int]] = []
    in_str: str | None = None
    escaped = False

    for line_idx, raw_line in enumerate(source_lines, start=1):
        i = 0
        while i < len(raw_line):
            ch = raw_line[i]
            if in_str:
                if escaped:
                    escaped = False
                elif ch == "\\":
                    escaped = True
                elif ch == in_str:
                    in_str = None
                i += 1
                continue
            if ch == "#":
                break
            if ch in ("'", '"'):
                in_str = ch
            elif ch in pairs:
                stack.append((ch, line_idx, i + 1))
            elif ch in closing:
                if not stack or stack[-1][0] != closing[ch]:
                    return UniversalDiagnostic(
                        id=f"bracket-mismatch-{line_idx}-{i+1}",
                        errorType="SyntaxError",
                        category="Syntax Error",
                        severity="error",
                        priority=1,
                        source="python_parser",
                        line=line_idx,
                        column=i + 1,
                        endLine=line_idx,
                        endColumn=i + 2,
                        actualEvidence=f"Unmatched closing '{ch}' at line {line_idx}, column {i + 1}.",
                        codeLine=raw_line,
                        incorrectToken=ch,
                        suggestedCorrection=f"Remove extra '{ch}' or add matching '{closing[ch]}' earlier.",
                        confidence=0.95,
                        confidenceLabel="high",
                        contextualAnalysis=f"Found closing '{ch}' without a matching opening '{closing[ch]}'.",
                        quickFix=None,
                    )
                stack.pop()
            i += 1

    if stack:
        ch, ln, col = stack[-1]
        needed = pairs[ch]
        raw_line = source_lines[ln - 1]
        end_col = len(raw_line.rstrip()) + 1
        qf = QuickFixProposal(
            title=f"Close '{ch}' with '{needed}' on Line {ln}",
            line=ln,
            column=end_col,
            endLine=ln,
            endColumn=end_col,
            beforeCode=raw_line.rstrip(),
            afterCode=raw_line.rstrip() + needed,
            replacementText=needed,
        )
        return UniversalDiagnostic(
            id=f"bracket-unclosed-{ln}-{col}",
            errorType="SyntaxError",
            category="Syntax Error",
            severity="error",
            priority=1,
            source="python_parser",
            line=ln,
            column=col,
            endLine=ln,
            endColumn=col + 1,
            actualEvidence=f"SyntaxError: '{ch}' was never closed.",
            codeLine=raw_line,
            incorrectToken=ch,
            suggestedCorrection=f"Add closing '{needed}' to match '{ch}'.",
            confidence=0.95,
            confidenceLabel="high",
            contextualAnalysis=f"An opening '{ch}' on line {ln} was left unclosed before the end of the block/file.",
            alternatives=[SuggestionAlternative(replacement=needed, confidence=0.95, reason=f"Append closing '{needed}'.", quickFix=qf)],
            quickFix=qf,
        )
    return None


def analyze_syntax_error(
    exc: SyntaxError,
    source_code: str,
    source_lines: list[str],
    raw_traceback: str = "",
) -> UniversalDiagnostic:
    line_num = exc.lineno or 1
    err_col = exc.offset or 1
    raw_line = source_lines[line_num - 1] if 1 <= line_num <= len(source_lines) else ""
    msg = exc.msg or "invalid syntax"
    tokens_by_line = tokenize_source(source_code)
    line_tokens = tokens_by_line.get(line_num, [])

    # 1. Missing colon (`if age >= 18`, `for i in range(5)`)
    colon_fix = _check_missing_colon(line_tokens, raw_line)
    if ("expected ':'" in msg or colon_fix is not None) and colon_fix is not None:
        col = colon_fix["insertAtCol"]
        qf = QuickFixProposal(
            title=f"Add ':' at end of Line {line_num}",
            line=line_num,
            column=col,
            endLine=line_num,
            endColumn=col,
            beforeCode=raw_line.rstrip(),
            afterCode=raw_line.rstrip() + ":",
            replacementText=":",
        )
        return UniversalDiagnostic(
            id=f"syntax-colon-{line_num}-{col}",
            errorType="SyntaxError",
            category="Syntax Error",
            severity="error",
            priority=1,
            source="python_parser",
            line=line_num,
            column=col,
            endLine=line_num,
            endColumn=col,
            actualEvidence=f"SyntaxError: {msg}",
            codeLine=raw_line,
            incorrectToken=colon_fix["incorrectToken"],
            suggestedCorrection=":",
            confidence=0.96,
            confidenceLabel="high",
            contextualAnalysis=colon_fix["explanation"],
            alternatives=[SuggestionAlternative(replacement=":", confidence=0.96, reason="Add trailing ':' to open the indented block.", quickFix=qf)],
            quickFix=qf,
            technicalDetails=raw_traceback or f"SyntaxError line {line_num}, col {col}: {msg}",
        )

    # 2. Assignment '=' inside condition (`if age = 18:`)
    if "Maybe you meant '=='" in msg or (
        line_tokens and line_tokens[0]["string"] in {"if", "elif", "while"} and any(t["string"] == "=" for t in line_tokens)
    ):
        eq_tok = next((t for t in line_tokens if t["string"] == "="), None)
        if eq_tok:
            before_ln = raw_line
            after_ln = raw_line[: eq_tok["col"] - 1] + "==" + raw_line[eq_tok["endCol"] - 1 :]
            qf = QuickFixProposal(
                title="Replace '=' with '=='",
                line=line_num,
                column=eq_tok["col"],
                endLine=line_num,
                endColumn=eq_tok["endCol"],
                beforeCode=before_ln,
                afterCode=after_ln,
                replacementText="==",
            )
            return UniversalDiagnostic(
                id=f"syntax-eq-{line_num}-{eq_tok['col']}",
                errorType="SyntaxError",
                category="Syntax Error",
                severity="error",
                priority=1,
                source="python_parser",
                line=line_num,
                column=eq_tok["col"],
                endLine=line_num,
                endColumn=eq_tok["endCol"],
                actualEvidence=f"SyntaxError: {msg}",
                codeLine=raw_line,
                incorrectToken="=",
                suggestedCorrection="==",
                confidence=0.95,
                confidenceLabel="high",
                contextualAnalysis="Single '=' assigns a value; conditions use '==' to compare equality.",
                alternatives=[SuggestionAlternative(replacement="==", confidence=0.95, reason="Use '==' equality comparison.", quickFix=qf)],
                quickFix=qf,
                technicalDetails=raw_traceback or msg,
            )

    # 3. Unterminated string literal
    if "unterminated string" in msg.lower() or "eol while scanning" in msg.lower():
        quote_match = re.search(r"(['\"])", raw_line)
        q_char = quote_match.group(1) if quote_match else '"'
        end_col = len(raw_line.rstrip()) + 1
        qf = QuickFixProposal(
            title=f"Close string literal with {q_char}",
            line=line_num,
            column=end_col,
            endLine=line_num,
            endColumn=end_col,
            beforeCode=raw_line.rstrip(),
            afterCode=raw_line.rstrip() + q_char,
            replacementText=q_char,
        )
        return UniversalDiagnostic(
            id=f"syntax-str-{line_num}-{err_col}",
            errorType="SyntaxError",
            category="Syntax Error",
            severity="error",
            priority=1,
            source="python_parser",
            line=line_num,
            column=err_col,
            endLine=line_num,
            endColumn=end_col,
            actualEvidence=f"SyntaxError: {msg}",
            codeLine=raw_line,
            incorrectToken=raw_line.strip(),
            suggestedCorrection=f"Add closing quote {q_char} at end of string.",
            confidence=0.92,
            confidenceLabel="high",
            contextualAnalysis=f"A string started with {q_char} on line {line_num} was never closed before the end of the line.",
            alternatives=[SuggestionAlternative(replacement=q_char, confidence=0.92, reason="Close the unclosed string literal.", quickFix=qf)],
            quickFix=qf,
            technicalDetails=raw_traceback or msg,
        )

    # 4. Unclosed bracket/parenthesis (`was never closed` or `unexpected EOF`)
    if "was never closed" in msg or "unexpected eof" in msg.lower() or "unmatched" in msg.lower():
        bracket_diag = _check_unbalanced_brackets(source_code, source_lines)
        if bracket_diag is not None:
            bracket_diag.actualEvidence = f"SyntaxError: {msg}"
            bracket_diag.technicalDetails = raw_traceback or msg
            return bracket_diag

    # 5. Misspelled keyword via contextual token analysis
    prob_tok, candidates = _pick_problem_token(line_tokens, err_col, source_lines, line_num)
    if not candidates and line_num > 1:
        prev_ln, _ = _previous_nonempty_line(source_lines, line_num)
        if prev_ln:
            prev_tokens = tokens_by_line.get(prev_ln, [])
            p_tok, p_cands = _pick_problem_token(prev_tokens, 1, source_lines, prev_ln)
            if p_cands and p_cands[0]["confidence"] >= 0.74:
                prob_tok = p_tok
                candidates = p_cands
                line_num = prev_ln
                raw_line = source_lines[prev_ln - 1]

    top = candidates[0] if candidates else None
    tok_col = prob_tok["col"] if prob_tok else err_col
    tok_end_col = prob_tok["endCol"] if prob_tok else min(len(raw_line) + 1, err_col + 1)
    tok_str = prob_tok["string"] if prob_tok else (raw_line.strip()[:40] or "Not available")

    alts: list[SuggestionAlternative] = []
    for c in candidates:
        cand_qf = None
        if prob_tok:
            after_ln = raw_line[: tok_col - 1] + c["replacement"] + raw_line[tok_end_col - 1 :]
            cand_qf = QuickFixProposal(
                title=f"Replace '{tok_str}' with '{c['replacement']}'",
                line=line_num,
                column=tok_col,
                endLine=line_num,
                endColumn=tok_end_col,
                beforeCode=raw_line,
                afterCode=after_ln,
                replacementText=c["replacement"],
            )
        alts.append(
            SuggestionAlternative(
                replacement=c["replacement"],
                confidence=c["confidence"],
                reason=c["reason"],
                quickFix=cand_qf,
            )
        )

    qf = alts[0].quickFix if alts else None
    conf = top["confidence"] if top else None
    conf_label = ("high" if conf >= 0.82 else "moderate" if conf >= 0.68 else "uncertain") if conf is not None else None
    explanation = (
        f"'{tok_str}' is not a valid Python keyword here. {top['reason']}"
        if top
        else f"Python's parser failed at line {line_num}, column {err_col}: {msg}."
    )

    return UniversalDiagnostic(
        id=f"syntax-{line_num}-{tok_col}",
        errorType="SyntaxError",
        category="Keyword Typo" if top else "Syntax Error",
        severity="error",
        priority=1,
        source="python_parser",
        line=line_num,
        column=tok_col,
        endLine=line_num,
        endColumn=tok_end_col,
        actualEvidence=f"SyntaxError: {msg}",
        codeLine=raw_line,
        incorrectToken=tok_str,
        suggestedCorrection=top["replacement"] if top else None,
        confidence=conf,
        confidenceLabel=conf_label,
        contextualAnalysis=explanation,
        alternatives=alts,
        quickFix=qf,
        technicalDetails=raw_traceback or f"SyntaxError line {line_num}, col {tok_col}: {msg}",
    )
