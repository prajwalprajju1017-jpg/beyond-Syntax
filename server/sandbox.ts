import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import type {
  ProgrammingLanguage,
  RuntimeStatusInfo,
  StaticDiagnostic,
  SyntaxCheckResult,
  UniversalAnalysisResult,
} from '../src/types.ts';

const MAX_OUTPUT_BYTES = 64 * 1024;
const EXEC_TIMEOUT_MS = 4000;
const COMPILE_TIMEOUT_MS = 8000;

interface SpawnResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  signal: NodeJS.Signals | null;
}

interface ResolvedTool {
  executable: string;
  version: string;
}

const isWin = process.platform === 'win32';

function readWindowsRegistryPath(hive: 'HKCU\\Environment' | 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'): string[] {
  if (!isWin) return [];
  try {
    const out = execFileSync('reg.exe', ['query', hive, '/v', 'Path'], {
      encoding: 'utf8',
      timeout: 2000,
      windowsHide: true,
    });
    const match = out.match(/Path\s+REG_(?:EXPAND_)?SZ\s+(.+)/i);
    if (!match?.[1]) return [];
    return match[1]
      .trim()
      .split(';')
      .map((entry) =>
        entry.replace(/%([^%]+)%/g, (_m, varName: string) => process.env[varName] || `%${varName}%`)
      )
      .filter((entry) => entry && !entry.includes('%'));
  } catch {
    return [];
  }
}

function getSearchPathEntries(): string[] {
  const combined: string[] = [];
  const seen = new Set<string>();
  const add = (entry: string) => {
    const clean = entry.trim();
    if (!clean) return;
    const key = isWin ? clean.toLowerCase() : clean;
    if (!seen.has(key)) {
      seen.add(key);
      combined.push(clean);
    }
  };

  if (isWin) {
    readWindowsRegistryPath('HKCU\\Environment').forEach(add);
    readWindowsRegistryPath('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment').forEach(add);
  }
  (process.env.PATH || '').split(path.delimiter).forEach(add);
  return combined;
}

function isWindowsStoreStub(filePath: string): boolean {
  if (!isWin) return false;
  return /\\Microsoft\\WindowsApps\\python/i.test(filePath);
}

function probeExecutable(
  executable: string,
  versionArgs: string[] = ['--version']
): ResolvedTool | null {
  try {
    const res = spawnSync(executable, versionArgs, {
      encoding: 'utf8',
      timeout: 3000,
      shell: false,
      windowsHide: true,
    });
    if (res.error) return null;
    const combined = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
    if (!combined) return null;
    if (/Python was not found|Microsoft Store/i.test(combined)) return null;
    if (res.status !== 0) return null;
    const firstLine = combined.split(/\r?\n/)[0]?.trim() || combined;
    return { executable, version: firstLine };
  } catch {
    return null;
  }
}

function globSubdirs(baseDir: string, patternPrefix: string, subPath: string): string[] {
  const results: string[] = [];
  try {
    if (!fs.existsSync(baseDir)) return results;
    for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.toLowerCase().startsWith(patternPrefix.toLowerCase())) {
        const candidate = path.join(baseDir, entry.name, subPath);
        if (fs.existsSync(candidate)) results.push(candidate);
      }
    }
  } catch {
    // Ignore inaccessible directories
  }
  return results;
}

export function resolvePythonExecutable(): ResolvedTool | null {
  const candidates: string[] = [];
  const envOverride = process.env.PYTHON_EXECUTABLE?.trim();
  if (envOverride) candidates.push(envOverride);

  if (isWin) {
    const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const progFiles = process.env.ProgramFiles || 'C:\\Program Files';

    // Real Python installations first
    candidates.push(path.join(localApp, 'Python', 'bin', 'python.exe'));
    candidates.push(...globSubdirs(path.join(localApp, 'Python'), 'pythoncore-', 'python.exe'));
    candidates.push(...globSubdirs(path.join(localApp, 'Programs', 'Python'), 'Python3', 'python.exe'));
    candidates.push(...globSubdirs('C:\\', 'Python3', 'python.exe'));
    candidates.push(...globSubdirs(progFiles, 'Python3', 'python.exe'));

    for (const dir of getSearchPathEntries()) {
      for (const name of ['python.exe', 'python3.exe']) {
        const p = path.join(dir, name);
        if (!isWindowsStoreStub(p) && fs.existsSync(p)) {
          candidates.push(p);
        }
      }
    }

    const pyLauncher = path.join(localApp, 'Programs', 'Python', 'Launcher', 'py.exe');
    if (fs.existsSync(pyLauncher)) {
      candidates.push(pyLauncher);
    }
  } else {
    candidates.push('python3', 'python');
    for (const dir of getSearchPathEntries()) {
      for (const name of ['python3', 'python']) {
        const p = path.join(dir, name);
        if (fs.existsSync(p)) candidates.push(p);
      }
    }
  }

  const tried = new Set<string>();
  for (const cand of candidates) {
    const key = isWin ? cand.toLowerCase() : cand;
    if (tried.has(key) || isWindowsStoreStub(cand)) continue;
    tried.add(key);
    const probed = probeExecutable(cand, ['--version']);
    if (probed) return probed;
  }
  return null;
}

function resolveBinary(
  binaryName: string,
  envOverrideVar: string,
  extraCandidateDirs: string[],
  versionArgs: string[] = ['--version']
): ResolvedTool | null {
  const candidates: string[] = [];
  const envOverride = process.env[envOverrideVar]?.trim();
  if (envOverride) candidates.push(envOverride);

  const exeName = isWin ? `${binaryName}.exe` : binaryName;

  for (const dir of getSearchPathEntries()) {
    const p = path.join(dir, exeName);
    if (fs.existsSync(p)) candidates.push(p);
  }
  for (const dir of extraCandidateDirs) {
    const p = path.join(dir, exeName);
    if (fs.existsSync(p)) candidates.push(p);
  }
  if (!isWin) candidates.push(binaryName);

  const tried = new Set<string>();
  for (const cand of candidates) {
    const key = isWin ? cand.toLowerCase() : cand;
    if (tried.has(key)) continue;
    tried.add(key);
    const probed = probeExecutable(cand, versionArgs);
    if (probed) return probed;
  }
  return null;
}

function getCompilerCandidateDirs(): string[] {
  if (!isWin) return ['/usr/bin', '/usr/local/bin'];
  const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const dirs = [
    'C:\\msys64\\ucrt64\\bin',
    'C:\\msys64\\mingw64\\bin',
    'C:\\mingw64\\bin',
    'C:\\WinLibs\\mingw64\\bin',
    'C:\\TDM-GCC-64\\bin',
    'C:\\ProgramData\\chocolatey\\bin',
  ];
  const wingetBase = path.join(localApp, 'Microsoft', 'WinGet', 'Packages');
  try {
    if (fs.existsSync(wingetBase)) {
      for (const pkg of fs.readdirSync(wingetBase)) {
        if (/WinLibs|MinGW|GCC/i.test(pkg)) {
          for (const sub of ['mingw64\\bin', 'mingw32\\bin', 'ucrt64\\bin']) {
            const p = path.join(wingetBase, pkg, sub);
            if (fs.existsSync(p)) dirs.push(p);
          }
        }
      }
    }
  } catch {
    // Ignore
  }
  return dirs;
}

function getJavaCandidateDirs(): string[] {
  if (!isWin) return ['/usr/bin', '/usr/local/bin'];
  const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const progFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const dirs: string[] = [];
  if (process.env.JAVA_HOME) {
    dirs.push(path.join(process.env.JAVA_HOME, 'bin'));
  }
  for (const vendorDir of [
    path.join(progFiles, 'Eclipse Adoptium'),
    path.join(progFiles, 'Java'),
    path.join(progFiles, 'Microsoft'),
    path.join(progFiles, 'Amazon Corretto'),
    path.join(localApp, 'Programs', 'Eclipse Adoptium'),
  ]) {
    dirs.push(...globSubdirs(vendorDir, 'jdk', 'bin'));
  }
  return dirs;
}

export function resolveGccExecutable(): ResolvedTool | null {
  return resolveBinary('gcc', 'GCC_EXECUTABLE', getCompilerCandidateDirs(), ['--version']);
}

export function resolveGxxExecutable(): ResolvedTool | null {
  return resolveBinary('g++', 'GXX_EXECUTABLE', getCompilerCandidateDirs(), ['--version']);
}

export function resolveJavacExecutable(): ResolvedTool | null {
  return resolveBinary('javac', 'JAVAC_EXECUTABLE', getJavaCandidateDirs(), ['-version']);
}

export function resolveJavaExecutable(): ResolvedTool | null {
  return resolveBinary('java', 'JAVA_EXECUTABLE', getJavaCandidateDirs(), ['-version']);
}

const RUNTIME_CACHE_TTL_MS = 60_000;
let runtimeCapabilitiesCache: { data: RuntimeStatusInfo[]; expiresAt: number } | null = null;

export function getRuntimeCapabilities(forceRefresh = false): RuntimeStatusInfo[] {
  const now = Date.now();
  if (!forceRefresh && runtimeCapabilitiesCache && runtimeCapabilitiesCache.expiresAt > now) {
    return runtimeCapabilitiesCache.data;
  }

  const py = resolvePythonExecutable();
  const nodeProbe = probeExecutable(process.execPath, ['--version']);
  const gcc = resolveGccExecutable();
  const gxx = resolveGxxExecutable();
  const javac = resolveJavacExecutable();
  const java = resolveJavaExecutable();
  const javaReady = Boolean(javac && java);

  const result: RuntimeStatusInfo[] = [
    {
      language: 'python',
      label: 'Python',
      available: Boolean(py),
      verified: Boolean(py),
      version: py?.version || null,
      executablePath: py?.executable || null,
      installCommand: py ? null : 'winget install -e --id Python.Python.3.13 --source winget',
      installGuide: py
        ? null
        : 'Install Python 3 and ensure python.exe is ahead of WindowsApps in PATH (or disable the App Execution Alias in Settings > Apps > Advanced app settings > App execution aliases).',
    },
    {
      language: 'javascript',
      label: 'JavaScript',
      available: Boolean(nodeProbe),
      verified: Boolean(nodeProbe),
      version: nodeProbe ? `Node.js ${nodeProbe.version}` : null,
      executablePath: process.execPath,
      installCommand: null,
      installGuide: null,
    },
    {
      language: 'c',
      label: 'C',
      available: Boolean(gcc),
      verified: Boolean(gcc),
      version: gcc?.version || null,
      executablePath: gcc?.executable || null,
      installCommand: gcc ? null : 'winget install -e --id BrechtSanders.WinLibs.POSIX.UCRT --source winget',
      installGuide: gcc
        ? null
        : 'Install GCC via WinLibs MinGW-w64 (or MSYS2) and add its bin folder to PATH to compile C programs.',
    },
    {
      language: 'cpp',
      label: 'C++',
      available: Boolean(gxx),
      verified: Boolean(gxx),
      version: gxx?.version || null,
      executablePath: gxx?.executable || null,
      installCommand: gxx ? null : 'winget install -e --id BrechtSanders.WinLibs.POSIX.UCRT --source winget',
      installGuide: gxx
        ? null
        : 'Install G++ via WinLibs MinGW-w64 (or MSYS2) and add its bin folder to PATH to compile C++ programs.',
    },
    {
      language: 'java',
      label: 'Java',
      available: javaReady,
      verified: javaReady,
      version: javac?.version || java?.version || null,
      executablePath: javac?.executable || null,
      installCommand: javaReady ? null : 'winget install -e --id EclipseAdoptium.Temurin.21.JDK --source winget',
      installGuide: javaReady
        ? null
        : 'Install Eclipse Temurin JDK 21 (includes javac and java) and add its bin folder to PATH.',
    },
  ];
  runtimeCapabilitiesCache = {
    data: result,
    expiresAt: now + RUNTIME_CACHE_TTL_MS,
  };
  return result;
}

function buildSandboxEnv(cwd: string, extraBinDir?: string | null): NodeJS.ProcessEnv {
  if (isWin) {
    const mergedPath = [
      ...(extraBinDir ? [extraBinDir] : []),
      ...getSearchPathEntries().filter((p) => !/\\Microsoft\\WindowsApps$/i.test(p)),
    ].join(';');

    return {
      PATH: mergedPath,
      SystemRoot: process.env.SystemRoot || 'C:\\Windows',
      WINDIR: process.env.WINDIR || 'C:\\Windows',
      LOCALAPPDATA: process.env.LOCALAPPDATA || '',
      PATHEXT: process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD',
      ComSpec: process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe',
      HOME: cwd,
      USERPROFILE: cwd,
      TEMP: cwd,
      TMP: cwd,
      TMPDIR: cwd,
      PYTHONDONTWRITEBYTECODE: '1',
      PYTHONNOUSERSITE: '1',
      PYTHONUTF8: '1',
      PYTHONIOENCODING: 'utf-8',
    };
  }

  const basePath = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
  return {
    PATH: extraBinDir ? `${extraBinDir}:${basePath}` : basePath,
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    HOME: cwd,
    TMPDIR: cwd,
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONNOUSERSITE: '1',
  };
}

function killProcessTree(child: ReturnType<typeof spawn>) {
  if (isWin && child.pid) {
    try {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
        timeout: 2000,
      });
      return;
    } catch {
      // Fallback to child.kill below
    }
  }
  try {
    child.kill('SIGKILL');
  } catch {
    // Ignore already exited process
  }
}

function runIsolatedProcess(
  command: string,
  args: string[],
  cwd: string,
  stdin: string,
  timeoutMs: number,
  extraBinDir?: string | null
): Promise<SpawnResult> {
  return new Promise((resolve) => {
    const cleanEnv = buildSandboxEnv(cwd, extraBinDir);

    const child = spawn(command, args, {
      cwd,
      env: cleanEnv,
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let outBytes = 0;
    let errBytes = 0;
    let timedOut = false;
    let settled = false;

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(child);
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      if (outBytes < MAX_OUTPUT_BYTES) {
        const remaining = MAX_OUTPUT_BYTES - outBytes;
        const slice = chunk.subarray(0, remaining);
        stdout += slice.toString('utf8');
        outBytes += slice.length;
        if (chunk.length > remaining) {
          stdout += '\n...[output truncated at 64KB limit]';
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (errBytes < MAX_OUTPUT_BYTES) {
        const remaining = MAX_OUTPUT_BYTES - errBytes;
        const slice = chunk.subarray(0, remaining);
        stderr += slice.toString('utf8');
        errBytes += slice.length;
        if (chunk.length > remaining) {
          stderr += '\n...[error output truncated at 64KB limit]';
        }
      }
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        stdout,
        stderr: stderr || err.message,
        exitCode: 1,
        timedOut,
        signal: null,
      });
    });

    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        stdout,
        stderr,
        exitCode: code,
        timedOut,
        signal,
      });
    });

    if (stdin) {
      child.stdin.write(stdin);
    }
    child.stdin.end();
  });
}

const PYTHON_AST_ANALYZER = `
import ast, json, sys

path = sys.argv[1]
with open(path, 'r', encoding='utf-8') as f:
    src = f.read()

result = {
    "diagnostics": [],
    "summary": ""
}

try:
    tree = ast.parse(src, filename="main.py")
    nodes = [type(n).__name__ for n in ast.walk(tree)]
    loops = sum(1 for n in ast.walk(tree) if isinstance(n, (ast.For, ast.While)))
    funcs = [n.name for n in ast.walk(tree) if isinstance(n, ast.FunctionDef)]
    subscripts = sum(1 for n in ast.walk(tree) if isinstance(n, ast.Subscript))
    conditionals = sum(1 for n in ast.walk(tree) if isinstance(n, ast.If))
    calls = []
    for n in ast.walk(tree):
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Name):
            calls.append(n.func.id)
    summary_parts = [
        f"AST parsed cleanly ({len(nodes)} nodes)",
        f"loops={loops}",
        f"conditionals={conditionals}",
        f"subscripts={subscripts}",
    ]
    if funcs:
        summary_parts.append("functions=" + ",".join(funcs[:6]))
    if calls:
        summary_parts.append("calls=" + ",".join(sorted(set(calls))[:8]))
    result["summary"] = "; ".join(summary_parts)

    for n in ast.walk(tree):
        if isinstance(n, ast.Compare):
            for op in n.ops:
                if isinstance(op, ast.Eq) and isinstance(n.left, ast.Constant) and n.left.value is None:
                    result["diagnostics"].append({
                        "line": n.lineno,
                        "column": n.col_offset + 1,
                        "type": "StyleHint",
                        "message": "Comparing with None using ==; 'is None' is idiomatic in Python.",
                        "severity": "info"
                    })
except SyntaxError as e:
    result["diagnostics"].append({
        "line": e.lineno,
        "column": e.offset,
        "type": "SyntaxError",
        "message": e.msg or "Invalid Python syntax",
        "severity": "error"
    })
    result["summary"] = f"SyntaxError at line {e.lineno}: {e.msg}"

print(json.dumps(result))
`;

function parsePythonTraceback(stderr: string): StaticDiagnostic[] {
  const diagnostics: StaticDiagnostic[] = [];
  const lineMatch = stderr.match(/File ".*?", line (\d+)/g);
  const lastLine = lineMatch ? lineMatch[lineMatch.length - 1] : null;
  const lineNumMatch = lastLine ? lastLine.match(/line (\d+)/) : null;
  const line = lineNumMatch ? Number(lineNumMatch[1]) : null;

  const lines = stderr.trim().split('\n').filter(Boolean);
  const lastErrLine = lines[lines.length - 1] || '';
  const errMatch = lastErrLine.match(/^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/);
  if (errMatch) {
    diagnostics.push({
      line,
      column: null,
      type: errMatch[1],
      message: errMatch[2] || errMatch[1],
      severity: 'error',
    });
  } else if (stderr.trim()) {
    diagnostics.push({
      line,
      column: null,
      type: 'RuntimeError',
      message: lastErrLine.slice(0, 220),
      severity: 'error',
    });
  }
  return diagnostics;
}

function parseJsError(stderr: string): StaticDiagnostic[] {
  const diagnostics: StaticDiagnostic[] = [];
  const lines = stderr.split('\n');
  let line: number | null = null;
  for (const l of lines) {
    const m = l.match(/main\.js:(\d+)(?::(\d+))?/);
    if (m) {
      line = Number(m[1]);
      break;
    }
  }
  const errLine = lines.find((l) =>
    /^(SyntaxError|ReferenceError|TypeError|RangeError|Error):/.test(l.trim())
  );
  if (errLine) {
    const parts = errLine.trim().split(':');
    diagnostics.push({
      line,
      column: null,
      type: parts[0],
      message: parts.slice(1).join(':').trim() || errLine.trim(),
      severity: 'error',
    });
  } else if (stderr.trim()) {
    diagnostics.push({
      line,
      column: null,
      type: 'RuntimeError',
      message: stderr.trim().split('\n')[0].slice(0, 220),
      severity: 'error',
    });
  }
  return diagnostics;
}

function parseGccDiagnostics(stderr: string, filename: string): StaticDiagnostic[] {
  const diagnostics: StaticDiagnostic[] = [];
  const regex = new RegExp(
    `${filename.replace('.', '\\.')}:(\\d+):(\\d+):\\s*(fatal error|error|warning|note):\\s*(.+)`
  );
  for (const line of stderr.split('\n')) {
    const m = line.match(regex);
    if (m) {
      const sev =
        m[3] === 'warning' ? 'warning' : m[3] === 'note' ? 'info' : 'error';
      diagnostics.push({
        line: Number(m[1]),
        column: Number(m[2]),
        type: m[3] === 'warning' ? 'CompilerWarning' : 'CompilerError',
        message: m[4].trim(),
        severity: sev,
      });
    }
  }
  return diagnostics;
}

function parseJavaDiagnostics(stderr: string, filename: string): StaticDiagnostic[] {
  const diagnostics: StaticDiagnostic[] = [];
  const escaped = filename.replace('.', '\\.');
  const regex = new RegExp(`${escaped}:(\\d+):\\s*(error|warning):\\s*(.+)`, 'i');
  for (const line of stderr.split(/\r?\n/)) {
    const m = line.match(regex);
    if (m) {
      const sev = m[2].toLowerCase() === 'warning' ? 'warning' : 'error';
      diagnostics.push({
        line: Number(m[1]),
        column: null,
        type: sev === 'warning' ? 'CompilerWarning' : 'CompilerError',
        message: m[3].trim(),
        severity: sev,
      });
    }
  }
  if (diagnostics.length === 0 && stderr.trim()) {
    const runtimeLine = stderr.match(new RegExp(`\\(${escaped}:(\\d+)\\)`));
    diagnostics.push({
      line: runtimeLine ? Number(runtimeLine[1]) : null,
      column: null,
      type: 'JavaError',
      message: stderr.trim().split(/\r?\n/)[0].slice(0, 220),
      severity: 'error',
    });
  }
  return diagnostics;
}

export interface AstTreeNode {
  id: string;
  parentId: string | null;
  type: string;
  kind: 'module' | 'definition' | 'control' | 'statement' | 'expression' | 'symbol';
  label: string;
  depth: number;
  line: number | null;
  endLine: number | null;
  column: number | null;
  endColumn: number | null;
  codeLine: string;
  childCount: number;
}

export interface AstTreeResult {
  valid: boolean;
  error: string | null;
  nodes: AstTreeNode[];
  edges: { from: string; to: string }[];
  totalAstNodes: number;
}

export async function extractPythonAstTree(sourceCode: string): Promise<AstTreeResult> {
  const py = resolvePythonExecutable();
  if (!py) {
    return {
      valid: false,
      error: 'Python runtime is required to parse the AST tree.',
      nodes: [],
      edges: [],
      totalAstNodes: 0,
    };
  }
  const scriptPath = path.resolve(
    process.cwd(),
    'backend',
    'app',
    'services',
    'python_ast_tree.py'
  );
  if (!fs.existsSync(scriptPath)) {
    return {
      valid: false,
      error: 'AST extractor script not found.',
      nodes: [],
      edges: [],
      totalAstNodes: 0,
    };
  }

  return new Promise((resolve) => {
    const child = spawn(py.executable, [scriptPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve({
        valid: false,
        error: 'AST extraction timed out.',
        nodes: [],
        edges: [],
        totalAstNodes: 0,
      });
    }, 5000);

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve({
        valid: false,
        error: 'Failed to launch Python AST extractor.',
        nodes: [],
        edges: [],
        totalAstNodes: 0,
      });
    });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(stdout) as AstTreeResult);
      } catch {
        resolve({
          valid: false,
          error: stderr.trim() || 'Unable to parse AST response.',
          nodes: [],
          edges: [],
          totalAstNodes: 0,
        });
      }
    });
    child.stdin.write(JSON.stringify({ code: sourceCode.slice(0, 25000) }));
    child.stdin.end();
  });
}

export async function analyzePythonSyntaxInSandbox(
  sourceCode: string
): Promise<SyntaxCheckResult> {
  if (!sourceCode.trim()) {
    return { valid: true, issues: [], astSummary: 'Empty source' };
  }
  const py = resolvePythonExecutable();
  if (!py) {
    return {
      valid: false,
      issues: [],
      astSummary: 'Python 3 runtime not detected on host.',
    };
  }
  const analyzerScript = path.resolve(
    process.cwd(),
    'backend',
    'app',
    'services',
    'python_syntax_analyzer.py'
  );
  if (!fs.existsSync(analyzerScript)) {
    return { valid: true, issues: [], astSummary: 'Syntax analyzer unavailable.' };
  }

  const isolatedEnv: Record<string, string> = {
    PYTHONIOENCODING: 'utf-8',
    PYTHONUTF8: '1',
    PYTHONDONTWRITEBYTECODE: '1',
  };
  if (isWin && process.env.SYSTEMROOT) {
    isolatedEnv.SYSTEMROOT = process.env.SYSTEMROOT;
  }

  const isLauncher = /\\py\.exe$/i.test(py.executable);
  const args = isLauncher ? ['-3', '-I', analyzerScript] : ['-I', analyzerScript];

  return await new Promise((resolve) => {
    const child = spawn(py.executable, args, {
      cwd: os.tmpdir(),
      env: isolatedEnv,
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore
      }
      resolve({ valid: true, issues: [], astSummary: 'Syntax check timed out.' });
    }, 2500);

    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      if (out.length < 256 * 1024) out += chunk;
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve({ valid: true, issues: [], astSummary: 'Syntax analyzer error.' });
    });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(out.trim()) as SyntaxCheckResult);
      } catch {
        resolve({ valid: true, issues: [], astSummary: 'Malformed analyzer response.' });
      }
    });
    child.stdin?.write(JSON.stringify({ code: sourceCode.slice(0, 25000) }));
    child.stdin?.end();
  });
}

export async function analyzeCodeUniversallyInSandbox(params: {
  language: ProgrammingLanguage;
  sourceCode: string;
  stderr?: string;
  stdout?: string | null;
  expectedOutput?: string | null;
  execStatus?: string | null;
  problemDescription?: string | null;
}): Promise<UniversalAnalysisResult> {
  const emptySummary = {
    totalDiagnostics: 0,
    confirmedErrors: 0,
    potentialIssues: 0,
    warnings: 0,
    suggestions: 0,
  };
  if (!params.sourceCode.trim()) {
    return {
      language: params.language,
      valid: true,
      summary: emptySummary,
      diagnostics: [],
      astSummary: 'Empty source file',
    };
  }
  const py = resolvePythonExecutable();
  if (!py) {
    return {
      language: params.language,
      valid: true,
      summary: emptySummary,
      diagnostics: [],
      astSummary: 'Python analyzer host unavailable',
    };
  }
  const orchestrator = path.resolve(
    process.cwd(),
    'backend',
    'app',
    'analyzer',
    'analyzer_orchestrator.py'
  );
  if (!fs.existsSync(orchestrator)) {
    return {
      language: params.language,
      valid: true,
      summary: emptySummary,
      diagnostics: [],
      astSummary: 'Analyzer orchestrator missing',
    };
  }

  const isolatedEnv: Record<string, string> = {
    PYTHONIOENCODING: 'utf-8',
    PYTHONUTF8: '1',
    PYTHONDONTWRITEBYTECODE: '1',
  };
  if (isWin && process.env.SYSTEMROOT) {
    isolatedEnv.SYSTEMROOT = process.env.SYSTEMROOT;
  }
  const isLauncher = /\\py\.exe$/i.test(py.executable);
  const args = isLauncher ? ['-3', '-I', orchestrator] : ['-I', orchestrator];

  return await new Promise((resolve) => {
    const child = spawn(py.executable, args, {
      cwd: os.tmpdir(),
      env: isolatedEnv,
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore
      }
      resolve({
        language: params.language,
        valid: true,
        summary: emptySummary,
        diagnostics: [],
        astSummary: 'Universal analysis timed out.',
      });
    }, 3000);

    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      if (out.length < 512 * 1024) out += chunk;
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve({
        language: params.language,
        valid: true,
        summary: emptySummary,
        diagnostics: [],
        astSummary: 'Universal analyzer spawn error.',
      });
    });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(out.trim()) as UniversalAnalysisResult);
      } catch {
        resolve({
          language: params.language,
          valid: true,
          summary: emptySummary,
          diagnostics: [],
          astSummary: 'Universal analyzer parse fallback.',
        });
      }
    });
    child.stdin?.write(
      JSON.stringify({
        language: params.language,
        sourceCode: params.sourceCode.slice(0, 25000),
        stderr: params.stderr || '',
        stdout: params.stdout ?? null,
        expectedOutput: params.expectedOutput ?? null,
        execStatus: params.execStatus ?? null,
        problemDescription: params.problemDescription ?? null,
      })
    );
    child.stdin?.end();
  });
}

export function outputsMatchExpected(actual: string, expected: string): boolean {
  const normActual = actual
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .join('\n');
  const normExpected = expected
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .join('\n');
  if (normActual === normExpected) return true;
  if (
    !normActual.includes('\n') &&
    !normExpected.includes('\n') &&
    !normExpected.includes(':') &&
    normActual.includes(':')
  ) {
    const trailing = normActual.split(':').pop()?.trim() || '';
    if (trailing === normExpected) return true;
  }
  if (!normExpected.includes(':')) {
    const trailingVal = Number((normActual.split(':').pop() || '').trim());
    const expVal = Number(normExpected);
    if (
      normActual.trim() !== '' &&
      normExpected !== '' &&
      !Number.isNaN(trailingVal) &&
      !Number.isNaN(expVal) &&
      Math.abs(trailingVal - expVal) < 1e-6
    ) {
      return true;
    }
  }
  return false;
}

export async function executeInSandbox(
  language: ProgrammingLanguage,
  sourceCode: string,
  stdin = '',
  expectedOutput: string | null = null,
  problemDescription: string | null = null
): Promise<{
  status: 'success' | 'compile_error' | 'runtime_error' | 'timeout' | 'missing_runtime';
  stdout: string;
  stderr: string;
  exitCode: number | null;
  durationMs: number;
  diagnostics: StaticDiagnostic[];
  astSummary: string;
  syntaxIssues?: SyntaxCheckResult['issues'];
  universalReport?: UniversalAnalysisResult;
}> {
  const result = await _executeInSandboxCore(language, sourceCode, stdin);
  if (result.status !== 'missing_runtime') {
    result.universalReport = await analyzeCodeUniversallyInSandbox({
      language,
      sourceCode,
      stderr: result.stderr,
      stdout: result.stdout,
      expectedOutput,
      execStatus: result.status,
      problemDescription,
    });
  }
  return result;
}

async function _executeInSandboxCore(
  language: ProgrammingLanguage,
  sourceCode: string,
  stdin = ''
): Promise<{
  status: 'success' | 'compile_error' | 'runtime_error' | 'timeout' | 'missing_runtime';
  stdout: string;
  stderr: string;
  exitCode: number | null;
  durationMs: number;
  diagnostics: StaticDiagnostic[];
  astSummary: string;
  syntaxIssues?: SyntaxCheckResult['issues'];
  universalReport?: UniversalAnalysisResult;
}> {
  if (sourceCode.length > 25000) {
    return {
      status: 'compile_error',
      stdout: '',
      stderr: 'Source code exceeds 25,000 character safety limit.',
      exitCode: 1,
      durationMs: 0,
      diagnostics: [
        {
          line: null,
          column: null,
          type: 'ValidationError',
          message: 'Source code exceeds maximum allowed length.',
          severity: 'error',
        },
      ],
      astSummary: 'Validation rejected oversized input.',
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c2c-exec-'));
  const startTime = Date.now();

  try {
    if (language === 'python') {
      const resolvedPy = resolvePythonExecutable();
      if (!resolvedPy) {
        const msg =
          'Python 3 runtime was not found on this system. Install Python 3 (e.g. winget install -e --id Python.Python.3.13) or configure PYTHON_EXECUTABLE in .env.';
        return {
          status: 'missing_runtime',
          stdout: '',
          stderr: msg,
          exitCode: 127,
          durationMs: Date.now() - startTime,
          diagnostics: [
            {
              line: null,
              column: null,
              type: 'RuntimeMissing',
              message: msg,
              severity: 'error',
            },
          ],
          astSummary: 'Python runtime unavailable on host.',
        };
      }

      const pythonCmd = resolvedPy.executable;
      const pyBinDir = path.dirname(pythonCmd);
      const isLauncher = /\\py\.exe$/i.test(pythonCmd);
      const baseFlags = isLauncher ? ['-3', '-I'] : ['-I'];

      const mainPath = path.join(tmpDir, 'main.py');
      const astPath = path.join(tmpDir, '_ast_check.py');
      fs.writeFileSync(mainPath, sourceCode, 'utf8');
      fs.writeFileSync(astPath, PYTHON_AST_ANALYZER, 'utf8');

      const astRes = await runIsolatedProcess(
        pythonCmd,
        [...baseFlags, astPath, mainPath],
        tmpDir,
        '',
        2500,
        pyBinDir
      );

      let diagnostics: StaticDiagnostic[] = [];
      let astSummary = `${resolvedPy.version} AST inspection unavailable`;
      try {
        const parsed = JSON.parse(astRes.stdout.trim()) as {
          diagnostics: StaticDiagnostic[];
          summary: string;
        };
        diagnostics = parsed.diagnostics || [];
        astSummary = parsed.summary
          ? `${resolvedPy.version} · ${parsed.summary}`
          : astSummary;
      } catch {
        // Fallback if AST script output was malformed
      }

      const hasSyntaxError = diagnostics.some((d) => d.severity === 'error');
      if (hasSyntaxError) {
        const [syntaxCheck, intelligentSyntax] = await Promise.all([
          runIsolatedProcess(
            pythonCmd,
            [...baseFlags, '-m', 'py_compile', mainPath],
            tmpDir,
            '',
            2500,
            pyBinDir
          ),
          analyzePythonSyntaxInSandbox(sourceCode),
        ]);
        return {
          status: 'compile_error',
          stdout: '',
          stderr: syntaxCheck.stderr.replaceAll(tmpDir + path.sep, ''),
          exitCode: 1,
          durationMs: Date.now() - startTime,
          diagnostics,
          astSummary,
          syntaxIssues: intelligentSyntax.issues,
        };
      }

      const execRes = await runIsolatedProcess(
        pythonCmd,
        [...baseFlags, mainPath],
        tmpDir,
        stdin,
        EXEC_TIMEOUT_MS,
        pyBinDir
      );

      const cleanedErr = execRes.stderr.replaceAll(tmpDir + path.sep, '');
      if (execRes.timedOut) {
        return {
          status: 'timeout',
          stdout: execRes.stdout,
          stderr:
            cleanedErr ||
            'Execution timed out after 4 seconds (check for an infinite loop or waiting for missing input).',
          exitCode: execRes.exitCode,
          durationMs: Date.now() - startTime,
          diagnostics: [
            ...diagnostics,
            {
              line: null,
              column: null,
              type: 'TimeoutError',
              message: 'Execution exceeded the 4-second sandbox limit.',
              severity: 'error',
            },
          ],
          astSummary,
        };
      }

      if (execRes.exitCode !== 0) {
        const runtimeDiags = parsePythonTraceback(cleanedErr);
        return {
          status: 'runtime_error',
          stdout: execRes.stdout,
          stderr: cleanedErr,
          exitCode: execRes.exitCode,
          durationMs: Date.now() - startTime,
          diagnostics: [...diagnostics, ...runtimeDiags],
          astSummary,
        };
      }

      return {
        status: 'success',
        stdout: execRes.stdout,
        stderr: cleanedErr,
        exitCode: 0,
        durationMs: Date.now() - startTime,
        diagnostics,
        astSummary,
      };
    }

    if (language === 'javascript') {
      const mainPath = path.join(tmpDir, 'main.js');
      fs.writeFileSync(mainPath, sourceCode, 'utf8');

      const checkRes = await runIsolatedProcess(
        process.execPath,
        ['--check', mainPath],
        tmpDir,
        '',
        2500
      );

      if (checkRes.exitCode !== 0) {
        const cleanedErr = checkRes.stderr.replaceAll(tmpDir + path.sep, '');
        return {
          status: 'compile_error',
          stdout: '',
          stderr: cleanedErr,
          exitCode: checkRes.exitCode,
          durationMs: Date.now() - startTime,
          diagnostics: parseJsError(cleanedErr),
          astSummary: 'Node.js syntax check failed before execution.',
        };
      }

      const execRes = await runIsolatedProcess(
        process.execPath,
        ['--max-old-space-size=128', mainPath],
        tmpDir,
        stdin,
        EXEC_TIMEOUT_MS
      );

      const cleanedErr = execRes.stderr.replaceAll(tmpDir + path.sep, '');
      if (execRes.timedOut) {
        return {
          status: 'timeout',
          stdout: execRes.stdout,
          stderr:
            cleanedErr ||
            'Execution timed out after 4 seconds (check for an infinite loop).',
          exitCode: execRes.exitCode,
          durationMs: Date.now() - startTime,
          diagnostics: [
            {
              line: null,
              column: null,
              type: 'TimeoutError',
              message: 'Execution exceeded the 4-second sandbox limit.',
              severity: 'error',
            },
          ],
          astSummary: 'Node.js syntax valid; execution timed out.',
        };
      }

      if (execRes.exitCode !== 0) {
        return {
          status: 'runtime_error',
          stdout: execRes.stdout,
          stderr: cleanedErr,
          exitCode: execRes.exitCode,
          durationMs: Date.now() - startTime,
          diagnostics: parseJsError(cleanedErr),
          astSummary: 'Node.js syntax valid; runtime exception raised.',
        };
      }

      return {
        status: 'success',
        stdout: execRes.stdout,
        stderr: cleanedErr,
        exitCode: 0,
        durationMs: Date.now() - startTime,
        diagnostics: [],
        astSummary: `Node.js ${process.version} executed cleanly.`,
      };
    }

    if (language === 'java') {
      const javac = resolveJavacExecutable();
      const java = resolveJavaExecutable();
      if (!javac || !java) {
        const msg =
          'Java JDK (javac and java) was not found on PATH. Install Eclipse Temurin JDK 21 (e.g. winget install -e --id EclipseAdoptium.Temurin.21.JDK --source winget) to compile and run Java code.';
        return {
          status: 'missing_runtime',
          stdout: '',
          stderr: msg,
          exitCode: 127,
          durationMs: Date.now() - startTime,
          diagnostics: [
            {
              line: null,
              column: null,
              type: 'RuntimeMissing',
              message: msg,
              severity: 'error',
            },
          ],
          astSummary: 'Java JDK (javac/java) unavailable on host.',
        };
      }

      const publicClassMatch =
        sourceCode.match(/\bpublic\s+class\s+([A-Za-z_][A-Za-z0-9_]*)/) ||
        sourceCode.match(/\bclass\s+([A-Za-z_][A-Za-z0-9_]*)/);
      const className = publicClassMatch?.[1] || 'Main';
      const filename = `${className}.java`;
      const srcPath = path.join(tmpDir, filename);
      fs.writeFileSync(srcPath, sourceCode, 'utf8');

      const javaBinDir = path.dirname(javac.executable);
      const compileRes = await runIsolatedProcess(
        javac.executable,
        ['-encoding', 'UTF-8', srcPath],
        tmpDir,
        '',
        COMPILE_TIMEOUT_MS,
        javaBinDir
      );

      const compileErr = compileRes.stderr.replaceAll(tmpDir + path.sep, '');
      const compileDiags = parseJavaDiagnostics(compileErr, filename);

      if (compileRes.exitCode !== 0 || compileRes.timedOut) {
        return {
          status: 'compile_error',
          stdout: compileRes.stdout,
          stderr: compileErr || (compileRes.timedOut ? 'Java compilation timed out.' : 'Compilation failed.'),
          exitCode: compileRes.exitCode,
          durationMs: Date.now() - startTime,
          diagnostics: compileDiags,
          astSummary: `javac reported compilation error(s).`,
        };
      }

      const execRes = await runIsolatedProcess(
        java.executable,
        ['-Xmx128m', '-cp', tmpDir, className],
        tmpDir,
        stdin,
        EXEC_TIMEOUT_MS,
        path.dirname(java.executable)
      );

      const execErr = execRes.stderr.replaceAll(tmpDir + path.sep, '');
      if (execRes.timedOut) {
        return {
          status: 'timeout',
          stdout: execRes.stdout,
          stderr:
            execErr ||
            'Execution timed out after 4 seconds (check for an infinite loop or missing input).',
          exitCode: execRes.exitCode,
          durationMs: Date.now() - startTime,
          diagnostics: [
            {
              line: null,
              column: null,
              type: 'TimeoutError',
              message: 'Java program exceeded the 4-second sandbox runtime limit.',
              severity: 'error',
            },
          ],
          astSummary: 'Compiled cleanly; execution timed out.',
        };
      }

      if (execRes.exitCode !== 0) {
        return {
          status: 'runtime_error',
          stdout: execRes.stdout,
          stderr: execErr || `Java program exited with code ${execRes.exitCode}.`,
          exitCode: execRes.exitCode,
          durationMs: Date.now() - startTime,
          diagnostics: parseJavaDiagnostics(execErr, filename),
          astSummary: `Compiled cleanly; Java runtime exception (exit ${execRes.exitCode}).`,
        };
      }

      return {
        status: 'success',
        stdout: execRes.stdout,
        stderr: execErr,
        exitCode: 0,
        durationMs: Date.now() - startTime,
        diagnostics: [],
        astSummary: `${javac.version} compiled and executed cleanly.`,
      };
    }

    // C or C++
    const isCpp = language === 'cpp';
    const filename = isCpp ? 'main.cpp' : 'main.c';
    const resolvedCompiler = isCpp ? resolveGxxExecutable() : resolveGccExecutable();
    const compilerLabel = isCpp ? 'G++' : 'GCC';

    if (!resolvedCompiler) {
      const msg = `${compilerLabel} compiler was not found on PATH. Install MinGW-w64 / WinLibs (e.g. winget install -e --id BrechtSanders.WinLibs.POSIX.UCRT --source winget) to compile ${
        isCpp ? 'C++' : 'C'
      } code.`;
      return {
        status: 'missing_runtime',
        stdout: '',
        stderr: msg,
        exitCode: 127,
        durationMs: Date.now() - startTime,
        diagnostics: [
          {
            line: null,
            column: null,
            type: 'RuntimeMissing',
            message: msg,
            severity: 'error',
          },
        ],
        astSummary: `${compilerLabel} compiler unavailable on host.`,
      };
    }

    const stdFlag = isCpp ? '-std=c++20' : '-std=c17';
    const srcPath = path.join(tmpDir, filename);
    const binPath = path.join(tmpDir, isWin ? 'program.exe' : 'program');
    fs.writeFileSync(srcPath, sourceCode, 'utf8');

    const compilerBinDir = path.dirname(resolvedCompiler.executable);
    const compileRes = await runIsolatedProcess(
      resolvedCompiler.executable,
      [stdFlag, '-Wall', '-Wextra', srcPath, '-o', binPath],
      tmpDir,
      '',
      COMPILE_TIMEOUT_MS,
      compilerBinDir
    );

    const compileErr = compileRes.stderr.replaceAll(tmpDir + path.sep, '');
    const compileDiags = parseGccDiagnostics(compileErr, filename);

    if (compileRes.exitCode !== 0 || compileRes.timedOut) {
      return {
        status: 'compile_error',
        stdout: compileRes.stdout,
        stderr:
          compileErr || (compileRes.timedOut ? 'Compilation timed out.' : 'Compilation failed.'),
        exitCode: compileRes.exitCode,
        durationMs: Date.now() - startTime,
        diagnostics: compileDiags,
        astSummary: `${compilerLabel} compiler reported ${compileDiags.filter((d) => d.severity === 'error').length} error(s).`,
      };
    }

    const execRes = await runIsolatedProcess(
      binPath,
      [],
      tmpDir,
      stdin,
      EXEC_TIMEOUT_MS,
      compilerBinDir
    );

    const execErr = execRes.stderr.replaceAll(tmpDir + path.sep, '');
    if (execRes.timedOut) {
      return {
        status: 'timeout',
        stdout: execRes.stdout,
        stderr:
          execErr ||
          'Execution timed out after 4 seconds (check for an infinite loop or missing input).',
        exitCode: execRes.exitCode,
        durationMs: Date.now() - startTime,
        diagnostics: [
          ...compileDiags,
          {
            line: null,
            column: null,
            type: 'TimeoutError',
            message: 'Program exceeded 4-second sandbox runtime limit.',
            severity: 'error',
          },
        ],
        astSummary: `Compiled cleanly; execution timed out.`,
      };
    }

    if (execRes.exitCode !== 0 || execRes.signal) {
      const signalMsg = execRes.signal
        ? `Process terminated by signal ${execRes.signal} (possible invalid memory access or division by zero).`
        : `Program exited with non-zero code ${execRes.exitCode}.`;
      return {
        status: 'runtime_error',
        stdout: execRes.stdout,
        stderr: execErr || signalMsg,
        exitCode: execRes.exitCode,
        durationMs: Date.now() - startTime,
        diagnostics: [
          ...compileDiags,
          {
            line: null,
            column: null,
            type: execRes.signal || 'RuntimeError',
            message: signalMsg,
            severity: 'error',
          },
        ],
        astSummary: `Compiled cleanly; runtime termination (${execRes.signal || execRes.exitCode}).`,
      };
    }

    return {
      status: 'success',
      stdout: execRes.stdout,
      stderr: compileErr || execErr,
      exitCode: 0,
      durationMs: Date.now() - startTime,
      diagnostics: compileDiags,
      astSummary: `${resolvedCompiler.version} compiled and executed cleanly.`,
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
}

export async function executePythonTraceInSandbox(
  sourceCode: string,
  stdin = '',
  maxFrames = 300
) {
  return executeCodeTraceInSandbox('python', sourceCode, stdin, maxFrames);
}

export async function executeCodeTraceInSandbox(
  language: ProgrammingLanguage,
  sourceCode: string,
  stdin = '',
  maxFrames = 300
): Promise<{
  status: 'completed' | 'runtime_error' | 'syntax_error' | 'timeout' | 'truncated' | 'missing_runtime';
  total_steps: number;
  frames: unknown[];
  final_output: string;
  error: { type: string; message: string; line: number | null; column?: number | null } | null;
  duration_ms: number;
  truncated: boolean;
  limit_reason: string | null;
  max_frames: number;
}> {
  const py = resolvePythonExecutable();
  if (!py) {
    return {
      status: 'missing_runtime',
      total_steps: 0,
      frames: [],
      final_output: '',
      error: {
        type: 'RuntimeUnavailable',
        message: 'Python 3 host runner was not found on this Windows machine.',
        line: null,
      },
      duration_ms: 0,
      truncated: false,
      limit_reason: null,
      max_frames: maxFrames,
    };
  }

  const tracerScriptName =
    language === 'python'
      ? 'python_tracer_runner.py'
      : language === 'c' || language === 'cpp'
      ? 'gdb_tracer_runner.py'
      : language === 'java'
      ? 'java_tracer_runner.py'
      : '';

  if (!tracerScriptName) {
    return {
      status: 'runtime_error',
      total_steps: 0,
      frames: [],
      final_output: '',
      error: {
        type: 'UnsupportedLanguageTracer',
        message: `Execution tracing is not supported for '${language}' yet.`,
        line: null,
      },
      duration_ms: 0,
      truncated: false,
      limit_reason: null,
      max_frames: maxFrames,
    };
  }

  const tracerScript = path.resolve(
    process.cwd(),
    'backend',
    'app',
    'services',
    tracerScriptName
  );
  if (!fs.existsSync(tracerScript)) {
    return {
      status: 'runtime_error',
      total_steps: 0,
      frames: [],
      final_output: '',
      error: {
        type: 'TracerMissingError',
        message: `Tracer runner script (${tracerScriptName}) is missing.`,
        line: null,
      },
      duration_ms: 0,
      truncated: false,
      limit_reason: null,
      max_frames: maxFrames,
    };
  }

  const payload = JSON.stringify({
    language,
    code: sourceCode,
    stdin: stdin.slice(0, 8000),
    max_frames: Math.max(1, Math.min(300, maxFrames)),
    timeout_seconds: language === 'python' ? 3.0 : 4.5,
    max_output_bytes: 32768,
  });

  // Never forward API keys, DB tokens, or host env secrets into student execution processes.
  const isolatedEnv: Record<string, string> = {
    PYTHONIOENCODING: 'utf-8',
    PYTHONUTF8: '1',
    PYTHONDONTWRITEBYTECODE: '1',
  };
  if (isWin && process.env.SYSTEMROOT) {
    isolatedEnv.SYSTEMROOT = process.env.SYSTEMROOT;
  }
  if (language === 'c' || language === 'cpp' || language === 'java') {
    for (const key of ['TEMP', 'TMP', 'LOCALAPPDATA', 'ProgramFiles', 'JAVA_HOME', 'PATH']) {
      if (process.env[key]) isolatedEnv[key] = process.env[key]!;
    }
    const gcc = resolveGccExecutable();
    const gxx = resolveGxxExecutable();
    const javac = resolveJavacExecutable();
    const java = resolveJavaExecutable();
    if (gcc) isolatedEnv.GCC_EXECUTABLE = gcc.executable;
    if (gxx) isolatedEnv.GXX_EXECUTABLE = gxx.executable;
    if (javac) isolatedEnv.JAVAC_EXECUTABLE = javac.executable;
    if (java) isolatedEnv.JAVA_EXECUTABLE = java.executable;
  }

  const timeoutMs = language === 'python' ? 4500 : 12000;

  return await new Promise((resolve) => {
    const start = Date.now();
    const child = spawn(py.executable, ['-I', tracerScript], {
      cwd: os.tmpdir(),
      env: isolatedEnv,
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;
    const maxBuffer = 2 * 1024 * 1024;

    const finish = (resObj: Awaited<ReturnType<typeof executeCodeTraceInSandbox>>) => {
      if (settled) return;
      settled = true;
      resolve(resObj);
    };

    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore
      }
      finish({
        status: 'timeout',
        total_steps: 0,
        frames: [],
        final_output: stdout.slice(0, 32768),
        error: {
          type: 'TimeoutError',
          message: `Execution timed out after ${(timeoutMs / 1000).toFixed(1)}s in the isolated trace sandbox.`,
          line: null,
        },
        duration_ms: Date.now() - start,
        truncated: true,
        limit_reason: 'Execution exceeded sandbox time limit.',
        max_frames: maxFrames,
      });
    }, timeoutMs);

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');

    child.stdout?.on('data', (chunk: string) => {
      if (stdout.length < maxBuffer) {
        stdout += chunk.slice(0, maxBuffer - stdout.length);
      }
    });
    child.stderr?.on('data', (chunk: string) => {
      if (stderr.length < 32768) {
        stderr += chunk.slice(0, 32768 - stderr.length);
      }
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      finish({
        status: 'runtime_error',
        total_steps: 0,
        frames: [],
        final_output: '',
        error: {
          type: 'TracerSpawnError',
          message: err.message,
          line: null,
        },
        duration_ms: Date.now() - start,
        truncated: false,
        limit_reason: null,
        max_frames: maxFrames,
      });
    });

    child.on('close', () => {
      clearTimeout(timer);
      const trimmed = stdout.trim();
      if (!trimmed) {
        finish({
          status: 'runtime_error',
          total_steps: 0,
          frames: [],
          final_output: '',
          error: {
            type: 'TracerError',
            message: stderr.trim() || 'Isolated tracer exited without trace output.',
            line: null,
          },
          duration_ms: Date.now() - start,
          truncated: false,
          limit_reason: null,
          max_frames: maxFrames,
        });
        return;
      }
      try {
        const parsed = JSON.parse(trimmed);
        finish(parsed);
      } catch {
        finish({
          status: 'runtime_error',
          total_steps: 0,
          frames: [],
          final_output: '',
          error: {
            type: 'TracerParseError',
            message: 'Isolated tracer returned invalid JSON output.',
            line: null,
          },
          duration_ms: Date.now() - start,
          truncated: false,
          limit_reason: null,
          max_frames: maxFrames,
        });
      }
    });

    child.stdin?.write(payload);
    child.stdin?.end();
  });
}

export async function capturePythonTraceSummary(
  sourceCode: string,
  stdin = ''
): Promise<string> {
  try {
    const trace = await executePythonTraceInSandbox(sourceCode, stdin, 120);
    if (!trace || trace.status === 'missing_runtime' || trace.frames.length === 0) {
      return '';
    }
    const frames = trace.frames as Array<Record<string, unknown>>;
    const last = frames[frames.length - 1] || {};
    const sample = frames.slice(-8).map((f) => ({
      step: f.step ?? f.step_number,
      line: f.line ?? f.source_line,
      event: f.event ?? f.event_type,
      variables: f.variables ?? f.variable_snapshot,
      condition: f.condition_info ?? f.branch_info,
    }));
    return JSON.stringify({
      status: trace.status,
      totalSteps: trace.total_steps,
      truncated: trace.truncated,
      finalVariables: last.variables ?? last.variable_snapshot ?? null,
      recentSteps: sample,
    });
  } catch {
    return '';
  }
}

function resolveVenvPythonExecutable(): string | null {
  const candidates = isWin
    ? [
        path.resolve(process.cwd(), 'backend', '.venv', 'Scripts', 'python.exe'),
        path.resolve(process.cwd(), '.venv', 'Scripts', 'python.exe'),
      ]
    : [
        path.resolve(process.cwd(), 'backend', '.venv', 'bin', 'python'),
        path.resolve(process.cwd(), '.venv', 'bin', 'python'),
      ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return resolvePythonExecutable()?.executable || null;
}

export async function renderProgressReportPdf(
  payload: unknown
): Promise<{ pdfBase64: string; byteLength: number }> {
  const pythonExe = resolveVenvPythonExecutable();
  if (!pythonExe) {
    throw new Error('Python environment with ReportLab is not available.');
  }

  const scriptPath = path.resolve(
    process.cwd(),
    'backend',
    'app',
    'services',
    'pdf_report_service.py'
  );
  if (!fs.existsSync(scriptPath)) {
    throw new Error('PDF report generator service is missing.');
  }

  const jsonPayload = JSON.stringify(payload ?? {});
  return new Promise((resolve, reject) => {
    const child = spawn(pythonExe, [scriptPath], {
      cwd: process.cwd(),
      env: {
        PATH: process.env.PATH || '',
        SystemRoot: process.env.SystemRoot || 'C:\\Windows',
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
      },
      shell: false,
      windowsHide: true,
    });

    let settled = false;
    const chunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let totalBytes = 0;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        reject(new Error('PDF report generation timed out.'));
      }
    }, 20000);

    child.stdout?.on('data', (d: Buffer) => {
      totalBytes += d.length;
      if (totalBytes <= 12 * 1024 * 1024) {
        chunks.push(d);
      }
    });
    child.stderr?.on('data', (d: Buffer) => errChunks.push(d));

    child.on('error', (err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      const out = Buffer.concat(chunks).toString('utf8').trim();
      const errOut = Buffer.concat(errChunks).toString('utf8').trim();
      if (code !== 0 || !out) {
        reject(new Error(errOut || `PDF generator exited with code ${code ?? 'unknown'}.`));
        return;
      }
      try {
        const parsed = JSON.parse(out) as {
          ok?: boolean;
          pdf_base64?: string;
          byte_length?: number;
        };
        if (!parsed.ok || !parsed.pdf_base64) {
          reject(new Error('PDF generator returned incomplete payload.'));
          return;
        }
        resolve({
          pdfBase64: parsed.pdf_base64,
          byteLength: Number(parsed.byte_length || 0),
        });
      } catch {
        reject(new Error('PDF generator returned invalid JSON output.'));
      }
    });

    child.stdin?.write(jsonPayload);
    child.stdin?.end();
  });
}
