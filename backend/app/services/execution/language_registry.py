"""Cross-platform compiler & runtime discovery for Python, C, C++, Java, and JavaScript."""
from __future__ import annotations

from dataclasses import asdict, dataclass
import os
from pathlib import Path
import shutil
import subprocess
import sys

IS_WIN = os.name == "nt"


@dataclass
class LanguageRuntimeInfo:
    language: str
    label: str
    available: bool
    verified: bool
    version: str | None
    executablePath: str | None
    debuggerPath: str | None = None
    installCommand: str | None = None
    installGuide: str | None = None

    def to_dict(self) -> dict:
        return asdict(self)


def _search_path_entries() -> list[str]:
    entries: list[str] = []
    seen: set[str] = set()
    for p in os.environ.get("PATH", "").split(os.pathsep):
        clean = p.strip()
        if not clean:
            continue
        k = clean.lower() if IS_WIN else clean
        if k not in seen:
            seen.add(k)
            entries.append(clean)
    return entries


def _safe_local_appdata() -> str:
    val = os.environ.get("LOCALAPPDATA", "").strip()
    if val:
        return val
    try:
        return str(Path.home() / "AppData" / "Local")
    except RuntimeError:
        return r"C:\Users\Public\AppData\Local"


def _compiler_candidate_dirs() -> list[str]:
    if not IS_WIN:
        return ["/usr/bin", "/usr/local/bin"]
    local_app = _safe_local_appdata()
    dirs = [
        r"C:\msys64\ucrt64\bin",
        r"C:\msys64\mingw64\bin",
        r"C:\mingw64\bin",
        r"C:\WinLibs\mingw64\bin",
        r"C:\TDM-GCC-64\bin",
        r"C:\ProgramData\chocolatey\bin",
    ]
    winget_base = Path(local_app) / "Microsoft" / "WinGet" / "Packages"
    if winget_base.exists():
        for pkg in winget_base.iterdir():
            if any(tok in pkg.name.lower() for tok in ("winlibs", "mingw", "gcc", "llvm")):
                for sub in ("mingw64/bin", "mingw32/bin", "ucrt64/bin", "bin"):
                    cand = pkg / sub
                    if cand.exists():
                        dirs.append(str(cand))
    return dirs


def _java_candidate_dirs() -> list[str]:
    if not IS_WIN:
        return ["/usr/bin", "/usr/local/bin"]
    local_app = _safe_local_appdata()
    prog_files = os.environ.get("ProgramFiles") or os.environ.get("PROGRAMFILES") or r"C:\Program Files"
    dirs: list[str] = []
    if os.environ.get("JAVA_HOME"):
        dirs.append(str(Path(os.environ["JAVA_HOME"]) / "bin"))
    for base in (
        Path(prog_files) / "Eclipse Adoptium",
        Path(prog_files) / "Java",
        Path(prog_files) / "Microsoft",
        Path(prog_files) / "Amazon Corretto",
        Path(local_app) / "Programs" / "Eclipse Adoptium",
    ):
        if base.exists():
            for child in base.iterdir():
                bin_dir = child / "bin"
                if bin_dir.exists():
                    dirs.append(str(bin_dir))
    return dirs


def _probe_binary(exe_path: str, version_args: list[str]) -> str | None:
    try:
        res = subprocess.run(
            [exe_path, *version_args],
            capture_output=True,
            text=True,
            timeout=3,
            shell=False,
        )
        out = (res.stdout or res.stderr or "").strip()
        if res.returncode == 0 and out and "Python was not found" not in out:
            return out.splitlines()[0].strip()
    except Exception:
        return None
    return None


def resolve_binary(
    name: str,
    env_var: str,
    extra_dirs: list[str],
    version_args: list[str] | None = None,
) -> tuple[str | None, str | None]:
    vargs = version_args or ["--version"]
    exe_name = f"{name}.exe" if IS_WIN and not name.endswith(".exe") else name
    cands: list[str] = []
    if os.environ.get(env_var):
        cands.append(os.environ[env_var].strip())
    for d in [*_search_path_entries(), *extra_dirs]:
        p = Path(d) / exe_name
        if p.exists():
            cands.append(str(p))
    if not IS_WIN:
        found = shutil.which(name)
        if found:
            cands.append(found)

    seen: set[str] = set()
    for cand in cands:
        key = cand.lower() if IS_WIN else cand
        if key in seen or "WindowsApps" in cand:
            continue
        seen.add(key)
        ver = _probe_binary(cand, vargs)
        if ver:
            return cand, ver
    return None, None


def resolve_python_executable() -> tuple[str | None, str | None]:
    local_app = os.environ.get("LOCALAPPDATA", str(Path.home() / "AppData" / "Local"))
    extra = [
        str(Path(sys.executable).parent),
        str(Path(local_app) / "Python" / "bin"),
        str(Path(local_app) / "Programs" / "Python" / "Python314"),
        str(Path(local_app) / "Programs" / "Python" / "Python313"),
    ]
    exe, ver = resolve_binary("python", "PYTHON_EXECUTABLE", extra, ["--version"])
    if exe:
        return exe, ver
    return resolve_binary("python3", "PYTHON_EXECUTABLE", extra, ["--version"])


def resolve_language_runtime(language: str) -> LanguageRuntimeInfo:
    lang = (language or "").lower().strip()
    if lang == "python":
        exe, ver = resolve_python_executable()
        return LanguageRuntimeInfo(
            language="python",
            label="Python",
            available=bool(exe),
            verified=bool(exe),
            version=ver,
            executablePath=exe,
            installCommand=None if exe else "winget install -e --id Python.Python.3.13",
            installGuide=None if exe else "Install Python 3 and ensure python.exe is on PATH.",
        )
    if lang == "javascript":
        exe, ver = resolve_binary("node", "NODE_EXECUTABLE", [r"C:\Program Files\nodejs"], ["--version"])
        return LanguageRuntimeInfo(
            language="javascript",
            label="JavaScript",
            available=bool(exe),
            verified=bool(exe),
            version=f"Node.js {ver}" if ver else None,
            executablePath=exe,
        )
    if lang == "c":
        cdirs = _compiler_candidate_dirs()
        exe, ver = resolve_binary("gcc", "GCC_EXECUTABLE", cdirs, ["--version"])
        if not exe:
            exe, ver = resolve_binary("clang", "GCC_EXECUTABLE", cdirs, ["--version"])
        gdb, _ = resolve_binary("gdb", "GDB_EXECUTABLE", cdirs, ["--version"])
        return LanguageRuntimeInfo(
            language="c",
            label="C",
            available=bool(exe),
            verified=bool(exe),
            version=ver,
            executablePath=exe,
            debuggerPath=gdb,
            installCommand=None if exe else "winget install -e --id BrechtSanders.WinLibs.POSIX.UCRT --source winget",
            installGuide=None if exe else "Install GCC via WinLibs MinGW-w64 (or MSYS2) and add its bin folder to PATH.",
        )
    if lang == "cpp":
        cdirs = _compiler_candidate_dirs()
        exe, ver = resolve_binary("g++", "GXX_EXECUTABLE", cdirs, ["--version"])
        if not exe:
            exe, ver = resolve_binary("clang++", "GXX_EXECUTABLE", cdirs, ["--version"])
        gdb, _ = resolve_binary("gdb", "GDB_EXECUTABLE", cdirs, ["--version"])
        return LanguageRuntimeInfo(
            language="cpp",
            label="C++",
            available=bool(exe),
            verified=bool(exe),
            version=ver,
            executablePath=exe,
            debuggerPath=gdb,
            installCommand=None if exe else "winget install -e --id BrechtSanders.WinLibs.POSIX.UCRT --source winget",
            installGuide=None if exe else "Install G++ via WinLibs MinGW-w64 (or MSYS2) and add its bin folder to PATH.",
        )
    if lang == "java":
        jdirs = _java_candidate_dirs()
        javac_exe, javac_ver = resolve_binary("javac", "JAVAC_EXECUTABLE", jdirs, ["-version"])
        java_exe, _ = resolve_binary("java", "JAVA_EXECUTABLE", jdirs, ["-version"])
        jdb_exe, _ = resolve_binary("jdb", "JDB_EXECUTABLE", jdirs, ["-version"])
        ok = bool(javac_exe and java_exe)
        return LanguageRuntimeInfo(
            language="java",
            label="Java",
            available=ok,
            verified=ok,
            version=javac_ver if ok else None,
            executablePath=javac_exe if ok else None,
            debuggerPath=jdb_exe,
            installCommand=None if ok else "winget install -e --id EclipseAdoptium.Temurin.21.JDK --source winget",
            installGuide=None if ok else "Install Eclipse Temurin JDK 21 (includes javac and java) and add its bin folder to PATH.",
        )
    return LanguageRuntimeInfo(
        language=lang,
        label=lang.upper(),
        available=False,
        verified=False,
        version=None,
        executablePath=None,
        installGuide=f"Language '{lang}' is not registered.",
    )
