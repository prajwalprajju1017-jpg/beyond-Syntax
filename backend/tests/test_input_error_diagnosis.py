"""Cross-language regression tests for Input Handling & Execution Environment diagnostics."""
from __future__ import annotations

from pathlib import Path
import sys

_BACKEND_DIR = str(Path(__file__).resolve().parents[1])
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from app.analyzer.analyzer_orchestrator import analyze_code_universally


def _first_error(res: dict) -> dict:
    errs = [d for d in res["diagnostics"] if d["severity"] == "error"]
    assert errs, f"Expected an error diagnostic, got: {res['diagnostics']}"
    return errs[0]


def test_python_eoferror_classified_as_input_handling():
    code = 'n = input("Enter a number")\nprint(n)\n'
    stderr = (
        'Traceback (most recent call last):\n'
        '  File "main.py", line 1, in <module>\n'
        '    n = input("Enter a number")\n'
        'EOFError: EOF when reading a line\n'
    )
    res = analyze_code_universally("python", code, stderr=stderr, exec_status="runtime_error")
    d = _first_error(res)
    assert d["category"] == "Input Handling Error"
    assert d["incorrectToken"] is None
    assert "input panel" in d["suggestedCorrection"].lower()
    assert res["analysisStatuses"]["syntax"]["status"] == "clean"
    assert res["analysisStatuses"]["runtime"]["status"] == "input_error"


def test_python_int_input_valueerror_classified_as_input_handling():
    code = 'n = int(input("Enter integer: "))\n'
    stderr = (
        'Traceback (most recent call last):\n'
        '  File "main.py", line 1, in <module>\n'
        '    n = int(input("Enter integer: "))\n'
        "ValueError: invalid literal for int() with base 10: 'abc'\n"
    )
    res = analyze_code_universally("python", code, stderr=stderr, exec_status="runtime_error")
    d = _first_error(res)
    assert d["category"] == "Input Handling Error"
    assert d["incorrectToken"] is None


def test_python_non_input_valueerror_not_misclassified():
    code = 'x = int("not_a_num")\n'
    stderr = (
        'Traceback (most recent call last):\n'
        '  File "main.py", line 1, in <module>\n'
        "ValueError: invalid literal for int() with base 10: 'not_a_num'\n"
    )
    res = analyze_code_universally("python", code, stderr=stderr, exec_status="runtime_error")
    d = _first_error(res)
    assert d["category"] == "Data Type / Value Error"


def test_python_loop_input_exhausted_eoferror():
    code = 'for i in range(3):\n    v = input()\n    print(v)\n'
    stderr = (
        'Traceback (most recent call last):\n'
        '  File "main.py", line 2, in <module>\n'
        'EOFError: EOF when reading a line\n'
    )
    res = analyze_code_universally("python", code, stderr=stderr, exec_status="runtime_error")
    d = _first_error(res)
    assert d["category"] == "Input Handling Error"
    assert d["incorrectToken"] is None


def test_python_no_input_program_clean():
    code = 'print("Hello World")\n'
    res = analyze_code_universally("python", code, stderr="", stdout="Hello World\n", exec_status="success")
    assert res["analysisStatuses"]["syntax"]["status"] == "clean"
    assert res["analysisStatuses"]["runtime"]["status"] == "passed"
    assert not [d for d in res["diagnostics"] if d["severity"] == "error"]


def test_java_scanner_nosuchelement_classified_as_input_handling():
    code = (
        'import java.util.Scanner;\n'
        'public class Main {\n'
        '  public static void main(String[] args) {\n'
        '    Scanner sc = new Scanner(System.in);\n'
        '    int n = sc.nextInt();\n'
        '  }\n'
        '}\n'
    )
    stderr = (
        'Exception in thread "main" java.util.NoSuchElementException\n'
        '\tat java.base/java.util.Scanner.throwFor(Scanner.java:937)\n'
        '\tat Main.main(Main.java:5)\n'
    )
    res = analyze_code_universally("java", code, stderr=stderr, exec_status="runtime_error")
    d = _first_error(res)
    assert d["category"] == "Input Handling Error"
    assert d["incorrectToken"] is None
    assert res["analysisStatuses"]["runtime"]["status"] == "input_error"


def test_java_scanner_inputmismatch_classified_as_input_handling():
    code = (
        'import java.util.Scanner;\n'
        'public class Main {\n'
        '  public static void main(String[] args) {\n'
        '    Scanner sc = new Scanner(System.in);\n'
        '    int n = sc.nextInt();\n'
        '  }\n'
        '}\n'
    )
    stderr = (
        'Exception in thread "main" java.util.InputMismatchException\n'
        '\tat Main.main(Main.java:5)\n'
    )
    res = analyze_code_universally("java", code, stderr=stderr, exec_status="runtime_error")
    d = _first_error(res)
    assert d["category"] == "Input Handling Error"
    assert d["incorrectToken"] is None


def test_java_buffered_reader_eof_null():
    code = (
        'import java.io.*;\n'
        'public class Main {\n'
        '  public static void main(String[] args) throws Exception {\n'
        '    BufferedReader br = new BufferedReader(new InputStreamReader(System.in));\n'
        '    int n = Integer.parseInt(br.readLine());\n'
        '  }\n'
        '}\n'
    )
    stderr = (
        'Exception in thread "main" java.lang.NumberFormatException: Cannot parse null string\n'
        '\tat Main.main(Main.java:5)\n'
    )
    res = analyze_code_universally("java", code, stderr=stderr, exec_status="runtime_error")
    d = _first_error(res)
    assert d["category"] == "Input Handling Error"
    assert d["incorrectToken"] is None


def test_java_unrelated_npe_stays_runtime_error():
    code = 'public class Main { public static void main(String[] a) { String s = null; s.length(); } }\n'
    stderr = 'Exception in thread "main" java.lang.NullPointerException: Cannot invoke String.length()\n\tat Main.main(Main.java:1)\n'
    res = analyze_code_universally("java", code, stderr=stderr, exec_status="runtime_error")
    d = _first_error(res)
    assert d["category"] == "Runtime Error"


def test_js_browser_prompt_classified_as_environment_error():
    code = 'const name = prompt("Enter name:");\nconsole.log(name);\n'
    stderr = 'main.js:1\nReferenceError: prompt is not defined\n    at Object.<anonymous> (main.js:1:14)\n'
    res = analyze_code_universally("javascript", code, stderr=stderr, exec_status="runtime_error")
    d = _first_error(res)
    assert d["category"] == "Execution Environment Error"
    assert d["incorrectToken"] is None
    assert "node.js" in d["contextualAnalysis"].lower()


def test_js_stdin_exhausted_typeerror():
    code = (
        "const fs = require('fs');\n"
        "const lines = fs.readFileSync(0, 'utf8').split('\\n');\n"
        "console.log(lines[2].trim());\n"
    )
    stderr = "main.js:3\nTypeError: Cannot read properties of undefined (reading 'trim')\n"
    res = analyze_code_universally("javascript", code, stderr=stderr, exec_status="runtime_error")
    d = _first_error(res)
    assert d["category"] == "Input Handling Error"
    assert d["incorrectToken"] is None


def test_c_syntax_error_stays_compilation_error():
    code = '#include <stdio.h>\nint main() { int x; scanf("%d", &x) return 0; }\n'
    stderr = "main.c:2:36: error: expected ';' before 'return'\n"
    res = analyze_code_universally("c", code, stderr=stderr, exec_status="compile_error")
    d = _first_error(res)
    assert d["category"] == "Compilation Error"


def test_cpp_istream_eof_classified_as_input_handling():
    code = '#include <iostream>\nint main() { std::cin.exceptions(std::ios::eofbit); int x; std::cin >> x; }\n'
    stderr = "terminate called after throwing an instance of 'std::ios_base::failure'\n  what(): basic_ios::clear: iostream error\n"
    res = analyze_code_universally("cpp", code, stderr=stderr, exec_status="runtime_error")
    d = _first_error(res)
    assert d["category"] == "Input Handling Error"
    assert d["incorrectToken"] is None
