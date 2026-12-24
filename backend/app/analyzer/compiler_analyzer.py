"""Compiler and runtime diagnostic parser for C, C++, Java, and JavaScript."""
from __future__ import annotations

import re

from app.analyzer.models import QuickFixProposal, SuggestionAlternative, UniversalDiagnostic


def _c_cpp_missing_header_fix(msg: str, language: str, source_lines: list[str]) -> tuple[str | None, QuickFixProposal | None]:
    need_header: str | None = None
    lower = msg.lower()
    if any(fn in lower for fn in ("'printf'", "'scanf'", "'fgets'", "'fprintf'", "declaration of function 'printf'", "declaration of function 'scanf'")):
        need_header = "<stdio.h>"
    elif any(fn in lower for fn in ("'malloc'", "'free'", "'atoi'", "'exit'", "'abs'")):
        need_header = "<stdlib.h>"
    elif any(fn in lower for fn in ("'strlen'", "'strcpy'", "'strcmp'", "'memset'")):
        need_header = "<string.h>"
    elif language == "cpp" and any(sym in lower for sym in ("'cout'", "'cin'", "'endl'")):
        need_header = "<iostream>"
    elif language == "cpp" and "'vector'" in lower:
        need_header = "<vector>"
    elif language == "cpp" and "'string'" in lower:
        need_header = "<string>"

    if not need_header:
        return None, None
    first_line = source_lines[0] if source_lines else ""
    if any(need_header in l for l in source_lines[:10]):
        return None, None
    include_stmt = f"#include {need_header}"
    qf = QuickFixProposal(
        title=f"Add {include_stmt} at top of file",
        line=1,
        column=1,
        endLine=1,
        endColumn=1,
        beforeCode=first_line,
        afterCode=f"{include_stmt}\n{first_line}" if first_line else include_stmt,
        replacementText=f"{include_stmt}\n",
    )
    return f"Add `{include_stmt}` at the top of your {language.upper()} file.", qf


def analyze_c_cpp_compiler_output(
    language: str,
    stderr: str,
    source_lines: list[str],
) -> list[UniversalDiagnostic]:
    diagnostics: list[UniversalDiagnostic] = []
    filename = "main.c" if language == "c" else "main.cpp"
    pattern = re.compile(rf"(?:^|[/\\]){re.escape(filename)}:(\d+):(\d+):\s*(fatal error|error|warning|note):\s*(.+)", re.M)

    # Detect C++ stream input failure / EOF exceptions (e.g. cin.exceptions / std::ios_base::failure)
    if language == "cpp" and any(k in stderr for k in ("std::ios_base::failure", "basic_istream", "eofbit", "failbit")):
        err_line_m = re.search(rf"{re.escape(filename)}:(\d+)", stderr)
        ln = int(err_line_m.group(1)) if err_line_m else None
        raw_line = source_lines[ln - 1] if ln and 1 <= ln <= len(source_lines) else ""
        diagnostics.append(UniversalDiagnostic(
            id=f"cpp-input-{ln or 0}",
            errorType="Input Handling Error",
            category="Input Handling Error",
            severity="error",
            priority=3,
            source="runtime_evidence",
            line=ln,
            column=1 if ln else None,
            endLine=ln,
            endColumn=(len(raw_line) + 1) if raw_line else None,
            actualEvidence=stderr.strip().splitlines()[0][:240],
            codeLine=raw_line,
            incorrectToken=None,
            suggestedCorrection=(
                "1. Provide the required input in the Code Studio input panel. "
                "2. Verify that the input format matches your cin/getline types. "
                "3. For multiple inputs, provide all required values separated by spaces or new lines."
            ),
            confidence=0.95,
            confidenceLabel="high",
            contextualAnalysis=(
                "The C++ input stream reached EOF or failed to parse the provided stdin. "
                "Your input statement is valid — this is not a syntax error."
            ),
            technicalDetails=stderr.strip(),
            statusBadge="Valid Code · Stdin Missing / Invalid",
        ))
        return diagnostics

    # Detect AddressSanitizer / UBSan / Windows access violation / SIGSEGV / C++ exceptions
    if (
        "AddressSanitizer" in stderr
        or "UndefinedBehaviorSanitizer" in stderr
        or "Segmentation fault" in stderr
        or "SIGSEGV" in stderr
        or "0xC0000005" in stderr
        or "0xC0000094" in stderr
        or "std::out_of_range" in stderr
        or "terminate called after throwing" in stderr
    ):
        asan_line = re.search(rf"{re.escape(filename)}:(\d+)", stderr)
        ln = int(asan_line.group(1)) if asan_line else None
        raw_line = source_lines[ln - 1] if ln and 1 <= ln <= len(source_lines) else ""
        is_div_zero = "0xC0000094" in stderr or "division by zero" in stderr.lower()
        is_oor = "std::out_of_range" in stderr or "out_of_bounds" in stderr.lower() or "buffer-overflow" in stderr.lower()
        err_type = (
            "Arithmetic / Division Error"
            if is_div_zero
            else "Memory / Pointer Error"
        )
        diagnostics.append(UniversalDiagnostic(
            id=f"mem-{language}-{ln or 0}",
            errorType=err_type,
            category="Runtime Error" if is_div_zero else "Memory / Pointer Error",
            severity="error",
            priority=2 if (is_div_zero or is_oor) else 4,
            source="compiler_evidence",
            line=ln,
            column=1 if ln else None,
            endLine=ln,
            endColumn=(len(raw_line) + 1) if raw_line else None,
            actualEvidence=stderr.strip().splitlines()[0][:240],
            codeLine=raw_line,
            incorrectToken=raw_line.strip() or None,
            suggestedCorrection=(
                "Ensure the divisor is non-zero before dividing."
                if is_div_zero
                else "Verify array/vector indices stay within 0..(size - 1) and pointers are non-NULL."
            ),
            confidence=0.92,
            confidenceLabel="high",
            contextualAnalysis=(
                "Integer division by zero raised a hardware arithmetic exception."
                if is_div_zero
                else "Runtime memory/bounds violation detected during compiled execution."
            ),
            technicalDetails=stderr.strip(),
        ))

    seen_keys: set[tuple[int, int, str]] = set()
    for match in pattern.finditer(stderr):
        ln = int(match.group(1))
        col = int(match.group(2))
        sev_raw = match.group(3).lower()
        if sev_raw == "note":
            continue
        msg = match.group(4).strip()
        key = (ln, col, msg[:60])
        if key in seen_keys:
            continue
        seen_keys.add(key)

        raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
        severity = "warning" if sev_raw == "warning" else "error"
        priority = 5 if severity == "warning" else 2
        category = "Compilation Error"
        err_type = "CompilerWarning" if severity == "warning" else "Compilation Error"
        suggested: str | None = None
        quick_fix: QuickFixProposal | None = None
        analysis = msg

        if "expected ';'" in msg or "expected ';' before" in msg or "expected ',' or ';'" in msg:
            category = "Compilation Error"
            err_type = "Compilation Error"
            target_ln = ln
            if ln > 1 and raw_line.strip() and not source_lines[ln - 2].rstrip().endswith((";", "{", "}", ":")):
                prev_raw = source_lines[ln - 2]
                if prev_raw.strip() and not prev_raw.lstrip().startswith(("#", "//")):
                    target_ln = ln - 1
            target_raw = source_lines[target_ln - 1] if 1 <= target_ln <= len(source_lines) else raw_line
            ins_col = len(target_raw.rstrip()) + 1
            suggested = f"Add ';' at the end of line {target_ln}."
            analysis = f"Statements and variable declarations in {language.upper()} must terminate with a semicolon ';'."
            quick_fix = QuickFixProposal(
                title=f"Insert ';' at end of Line {target_ln}",
                line=target_ln,
                column=ins_col,
                endLine=target_ln,
                endColumn=ins_col,
                beforeCode=target_raw.rstrip(),
                afterCode=target_raw.rstrip() + ";",
                replacementText=";",
            )
            ln = target_ln
            col = ins_col
            raw_line = target_raw
        elif "expected ')'" in msg or "expected '}'" in msg or "expected ']' " in msg or "at end of input" in msg:
            category = "Syntax Error"
            err_type = "Syntax Error"
            suggested = "Match every opening '(', '[', '{' with its corresponding closing delimiter."
            analysis = f"{language.upper()} parser encountered an unclosed parenthesis, bracket, or brace."
        elif "incompatible" in msg.lower() or "invalid conversion" in msg.lower() or "cannot convert" in msg.lower():
            category = "Type Error"
            err_type = "Type Mismatch"
            suggested = "Ensure assigned/passed expression types match the declared variable or parameter type."
            analysis = f"The {language.upper()} compiler detected incompatible data types: {msg}"
        elif "too few arguments" in msg.lower() or "too many arguments" in msg.lower() or "no matching function" in msg.lower():
            category = "Function Error"
            err_type = "Function Argument Error"
            suggested = "Check the function signature parameter count and types."
            analysis = f"The call site does not match any declared function overload/signature: {msg}"
        elif "was not declared" in msg or "undeclared" in msg or "implicit declaration" in msg:
            hdr_sug, hdr_qf = _c_cpp_missing_header_fix(msg, language, source_lines)
            if hdr_sug:
                category = "Import / Header Error"
                suggested = hdr_sug
                quick_fix = hdr_qf
                analysis = f"Missing standard header include for identifier on line {ln}."
            else:
                suggested = "Declare the variable/function with its type before use or check spelling."
                analysis = f"The {language.upper()} compiler could not find a prior declaration for this identifier."
        elif "No such file or directory" in msg:
            category = "Import / Header Error"
            suggested = "Check the #include header file name and angle brackets/quotes."

        diagnostics.append(UniversalDiagnostic(
            id=f"cc-{ln}-{col}-{len(diagnostics)}",
            errorType=err_type,
            category=category,
            severity=severity,
            priority=priority,
            source="compiler_evidence",
            line=ln,
            column=col,
            endLine=ln,
            endColumn=max(col + 1, len(raw_line) + 1),
            actualEvidence=f"{filename}:{ln}:{col}: {sev_raw}: {msg}",
            codeLine=raw_line,
            incorrectToken=raw_line.strip() or None,
            suggestedCorrection=suggested,
            confidence=0.94 if quick_fix else 0.88,
            confidenceLabel="high" if quick_fix else "moderate",
            contextualAnalysis=analysis,
            alternatives=([SuggestionAlternative(replacement=quick_fix.replacementText, confidence=0.94, reason=quick_fix.title, quickFix=quick_fix)] if quick_fix else []),
            quickFix=quick_fix,
            technicalDetails=stderr.strip(),
        ))

    if not diagnostics and stderr.strip():
        diagnostics.append(UniversalDiagnostic(
            id=f"cc-generic-{language}",
            errorType="Compilation / Runtime Error",
            category="Compilation Error",
            severity="error",
            priority=2,
            source="compiler_evidence",
            line=None,
            column=None,
            endLine=None,
            endColumn=None,
            actualEvidence=stderr.strip().splitlines()[0][:240],
            codeLine="",
            incorrectToken=None,
            suggestedCorrection="Inspect compiler output details below.",
            confidence=None,
            confidenceLabel=None,
            contextualAnalysis=stderr.strip()[:300],
            technicalDetails=stderr.strip(),
        ))
    return diagnostics


def analyze_java_output(stderr: str, source_lines: list[str]) -> list[UniversalDiagnostic]:
    diagnostics: list[UniversalDiagnostic] = []
    # Match any <File>.java:line: error|warning: msg
    regex = re.compile(r"([A-Za-z_][A-Za-z0-9_]*\.java):(\d+):\s*(error|warning):\s*(.+)", re.I)
    seen: set[tuple[int, str]] = set()
    for m in regex.finditer(stderr):
        fname = m.group(1)
        ln = int(m.group(2))
        sev_raw = m.group(3).lower()
        msg = m.group(4).strip()
        if (ln, msg[:60]) in seen:
            continue
        seen.add((ln, msg[:60]))

        raw_line = source_lines[ln - 1] if 1 <= ln <= len(source_lines) else ""
        qf = None
        suggested = None
        category = "Compilation Error"
        err_type = "CompilerWarning" if sev_raw == "warning" else "Compilation Error"
        analysis = msg

        if "';' expected" in msg:
            category = "Compilation Error"
            err_type = "Compilation Error"
            ins_col = len(raw_line.rstrip()) + 1
            suggested = f"Add missing ';' at end of line {ln}."
            analysis = "Java statements and declarations must end with a semicolon ';'."
            qf = QuickFixProposal(
                title=f"Insert ';' on Line {ln}",
                line=ln,
                column=ins_col,
                endLine=ln,
                endColumn=ins_col,
                beforeCode=raw_line.rstrip(),
                afterCode=raw_line.rstrip() + ";",
                replacementText=";",
            )
        elif "cannot find symbol" in msg.lower():
            suggested = "Declare the variable/method, check capitalization, or add any missing `import`."
            analysis = "javac could not resolve a variable, method, or class symbol on this line."
        elif "incompatible types" in msg.lower():
            category = "Type Error"
            err_type = "Type Mismatch"
            suggested = "Ensure both sides share compatible Java types or cast explicitly."
        elif "missing return statement" in msg.lower():
            category = "Function Error"
            err_type = "Missing Return Statement"
            suggested = "Add a return statement covering all execution paths in non-void methods."
        elif "reached end of file while parsing" in msg.lower() or "'}' expected" in msg.lower() or "')' expected" in msg.lower():
            category = "Syntax Error"
            err_type = "Syntax Error"
            suggested = "Close any unclosed '{' braces or '(' parentheses."

        diagnostics.append(UniversalDiagnostic(
            id=f"java-{ln}-{len(diagnostics)}",
            errorType=err_type,
            category=category,
            severity="warning" if sev_raw == "warning" else "error",
            priority=5 if sev_raw == "warning" else 2,
            source="compiler_evidence",
            line=ln,
            column=1,
            endLine=ln,
            endColumn=len(raw_line) + 1,
            actualEvidence=f"{fname}:{ln}: {msg}",
            codeLine=raw_line,
            incorrectToken=raw_line.strip() or None,
            suggestedCorrection=suggested or "Review Java syntax and types on this line.",
            confidence=0.92 if qf else 0.85,
            confidenceLabel="high" if qf else "moderate",
            contextualAnalysis=analysis,
            quickFix=qf,
            technicalDetails=stderr.strip(),
        ))

    if not diagnostics and stderr.strip():
        rt_line = re.search(r"\([A-Za-z_][A-Za-z0-9_]*\.java:(\d+)\)", stderr)
        ln = int(rt_line.group(1)) if rt_line else None
        raw_line = source_lines[ln - 1] if ln and 1 <= ln <= len(source_lines) else ""
        first_line = stderr.strip().splitlines()[0]
        exc_name = first_line.split(":")[0].strip() if ":" in first_line else first_line
        if "in thread" in exc_name and ":" in first_line:
            # e.g. `Exception in thread "main" java.lang.NullPointerException: ...`
            after_q = first_line.split('"', 2)[-1].strip()
            exc_name = after_q.split(":")[0].strip() if ":" in after_q else after_q
        short_exc = exc_name.split(".")[-1] if "." in exc_name else exc_name

        category = "Runtime Error"
        suggested = "Inspect the exception trace and variable states before the failing line."
        analysis = first_line
        incorrect_token: str | None = raw_line.strip() or None
        status_badge: str | None = None
        has_scanner = any("Scanner" in l for l in source_lines)
        has_reader = any("readLine(" in l or "BufferedReader" in l for l in source_lines)

        if "NoSuchElementException" in short_exc and has_scanner:
            category = "Input Handling Error"
            short_exc = "Input Handling Error (NoSuchElementException)"
            incorrect_token = None
            status_badge = "Valid Code · Stdin Missing"
            suggested = (
                "1. Provide the required input in the Code Studio input panel. "
                "2. Verify that the input format matches Scanner expectations. "
                "3. If multiple inputs are requested, provide all required values on separate lines."
            )
            analysis = (
                "The program requested input via Scanner, but no input (or not enough values) was available "
                "through the execution environment. Your input statement is valid — this is not a syntax error."
            )
        elif "InputMismatchException" in short_exc and has_scanner:
            category = "Input Handling Error"
            short_exc = "Input Handling Error (InputMismatchException)"
            incorrect_token = None
            status_badge = "Valid Code · Invalid Input Format"
            suggested = (
                "1. Check the input value in the Code Studio input panel. "
                "2. Make sure it matches the type requested (e.g., integer for nextInt(), decimal for nextDouble()). "
                "3. Provide multiple values separated by spaces or new lines."
            )
            analysis = (
                "Scanner read input that did not match the expected data type. "
                "Your Java code syntax is valid — update the input format."
            )
        elif has_reader and (
            ("NumberFormatException" in short_exc and "null" in first_line.lower())
            or ("NullPointerException" in short_exc and "null" in first_line.lower())
        ):
            category = "Input Handling Error"
            short_exc = "Input Handling Error (EOF from readLine)"
            incorrect_token = None
            status_badge = "Valid Code · Stdin Missing"
            suggested = (
                "1. Provide the required input lines in the Code Studio input panel. "
                "2. Guard against EOF with `if (line == null) return;` before parsing or calling methods on the line."
            )
            analysis = (
                "BufferedReader.readLine() returned `null` because standard input was empty or reached EOF. "
                "Your input statement is valid — this is not a syntax error."
            )
        elif "NullPointerException" in short_exc:
            suggested = "Initialize the object reference (non-null) before accessing its fields or methods."
            analysis = "Java threw NullPointerException because an object/array variable evaluated to null."
        elif "ArrayIndexOutOfBoundsException" in short_exc or "StringIndexOutOfBoundsException" in short_exc:
            category = "Collection Error"
            suggested = "Keep array/string indices strictly between 0 and length - 1."
            analysis = "Index access exceeded valid Java bounds (`0 <= index < length`)."
        elif "ArithmeticException" in short_exc:
            suggested = "Check that the divisor is non-zero before performing '/' or '%'."
        elif "NumberFormatException" in short_exc:
            category = "Type Error"
            suggested = "Ensure input strings contain valid numeric digits before parsing."

        diagnostics.append(UniversalDiagnostic(
            id=f"java-rt-{ln or 0}",
            errorType=short_exc or "JavaRuntimeError",
            category=category,
            severity="error",
            priority=3 if category == "Input Handling Error" else 2,
            source="runtime_evidence",
            line=ln,
            column=1 if ln else None,
            endLine=ln,
            endColumn=(len(raw_line) + 1) if raw_line else None,
            actualEvidence=first_line[:240],
            codeLine=raw_line,
            incorrectToken=incorrect_token,
            suggestedCorrection=suggested,
            confidence=0.95 if category == "Input Handling Error" else 0.91,
            confidenceLabel="high",
            contextualAnalysis=analysis,
            technicalDetails=stderr.strip(),
            statusBadge=status_badge,
        ))
    return diagnostics


def analyze_javascript_output(stderr: str, source_lines: list[str]) -> list[UniversalDiagnostic]:
    if not stderr.strip():
        return []
    line_m = re.search(r"main\.js:(\d+)(?::(\d+))?", stderr)
    ln = int(line_m.group(1)) if line_m else None
    col = int(line_m.group(2)) if (line_m and line_m.group(2)) else (1 if ln else None)
    raw_line = source_lines[ln - 1] if ln and 1 <= ln <= len(source_lines) else ""
    err_line = next(
        (l.strip() for l in stderr.splitlines() if re.match(r"^(SyntaxError|ReferenceError|TypeError|RangeError|Error):", l.strip())),
        stderr.strip().splitlines()[0],
    )
    err_type = err_line.split(":")[0].strip() if ":" in err_line else "RuntimeError"
    category = "Syntax Error" if err_type == "SyntaxError" else "Runtime Error"
    incorrect_token: str | None = raw_line.strip() or None
    suggested: str | None = "Verify property existence or syntax near the reported line." if err_type == "TypeError" else None
    analysis = err_line
    confidence = 0.88
    conf_label = "moderate"
    status_badge: str | None = None

    uses_stdin = any(k in l for l in source_lines for k in ("readFileSync(0", "readline", "process.stdin"))
    if err_type == "ReferenceError" and re.search(r"\b(prompt|alert|confirm)\s+is not defined\b", err_line):
        api_name = re.search(r"\b(prompt|alert|confirm)\b", err_line).group(1)  # type: ignore[union-attr]
        category = "Execution Environment Error"
        err_type = f"Browser-Only API ({api_name})"
        incorrect_token = None
        status_badge = "Environment Difference · Node.js"
        suggested = (
            "1. The sandbox runs JavaScript in Node.js (where browser `prompt()`/`alert()`/`confirm()` do not exist). "
            "2. Read stdin using `const input = require('fs').readFileSync(0, 'utf8').trim();` and pass values in the Code Studio Input panel."
        )
        analysis = (
            f"`{api_name}()` is a browser-only API and is unavailable in the server-side Node.js execution environment. "
            "This is an execution environment limitation, not a JavaScript syntax error."
        )
        confidence = 0.96
        conf_label = "high"
    elif uses_stdin and (
        any(k in stderr for k in ("EAGAIN", "EOF", "ERR_INVALID_ARG_TYPE"))
        or (err_type == "TypeError" and ("undefined" in err_line or "null" in err_line))
    ):
        category = "Input Handling Error"
        err_type = f"Input Handling Error ({err_type})"
        incorrect_token = None
        status_badge = "Valid Code · Stdin Missing / Exhausted"
        suggested = (
            "1. Provide the required input in the Code Studio input panel. "
            "2. If multiple lines are expected, supply each value on its own line. "
            "3. Guard against empty lines before calling `.trim()` or `.split()`."
        )
        analysis = (
            "The program tried to read from standard input, but stdin was empty or exhausted before enough values were read. "
            "Your input handling syntax is valid."
        )
        confidence = 0.92
        conf_label = "high"

    return [
        UniversalDiagnostic(
            id=f"js-{err_type}-{ln or 0}",
            errorType=err_type,
            category=category,
            severity="error",
            priority=1 if err_type == "SyntaxError" else (3 if category in ("Input Handling Error", "Execution Environment Error") else 4),
            source="runtime_evidence" if category in ("Input Handling Error", "Execution Environment Error") else "compiler_evidence",
            line=ln,
            column=col,
            endLine=ln,
            endColumn=(len(raw_line) + 1) if raw_line else None,
            actualEvidence=err_line,
            codeLine=raw_line,
            incorrectToken=incorrect_token,
            suggestedCorrection=suggested,
            confidence=confidence,
            confidenceLabel=conf_label,
            contextualAnalysis=analysis,
            technicalDetails=stderr.strip(),
            statusBadge=status_badge,
        )
    ]
