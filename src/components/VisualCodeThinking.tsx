import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import {
  defineBeyondSyntaxMonacoTheme,
  ensureMonacoConfigured,
  monaco,
} from '../lib/monacoSetup';
import {
  AlertTriangle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  Cpu,
  Eye,
  GitBranch,
  History,
  Layers,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { MultiLanguagePicker } from './MultiLanguagePicker';
import {
  EXPLANATION_LANGUAGES,
  type ExecutionTraceFrame,
  type ExecutionTraceHistoryItem,
  type ExecutionTraceResult,
  type ExplanationLanguage,
  type ProgrammingLanguage,
  type StudentProfile,
  type TraceStepExplanationBlock,
  type TraceVariableValue,
} from '../types';

ensureMonacoConfigured();

interface VisualCodeThinkingProps {
  student: StudentProfile;
  language: ProgrammingLanguage;
  initialCode: string;
  initialStdin: string;
  defaultExplainLanguages: ExplanationLanguage[];
  onChangeCode?: (nextCode: string) => void;
  onUnderstandMistake?: (sourceCode: string, stderrText: string) => void;
  onClose: () => void;
}

const SPEED_OPTIONS: { label: string; ms: number }[] = [
  { label: '0.5x', ms: 1600 },
  { label: '1x', ms: 900 },
  { label: '1.5x', ms: 550 },
  { label: '2x', ms: 320 },
];

export const VisualCodeThinking: React.FC<VisualCodeThinkingProps> = ({
  student,
  language,
  initialCode,
  initialStdin,
  defaultExplainLanguages,
  onChangeCode,
  onUnderstandMistake,
  onClose,
}) => {
  const [code, setCode] = useState(initialCode);
  const [stdin, setStdin] = useState(initialStdin);
  const [tracing, setTracing] = useState(false);
  const [traceError, setTraceError] = useState<string | null>(null);
  const [trace, setTrace] = useState<ExecutionTraceResult | null>(null);

  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(900);

  const [explainLanguages, setExplainLanguages] = useState<ExplanationLanguage[]>(
    defaultExplainLanguages.length > 0
      ? defaultExplainLanguages
      : [student.preferredLanguage || 'English']
  );
  const [explaining, setExplaining] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);
  const [stepExplanations, setStepExplanations] = useState<
    Record<number, TraceStepExplanationBlock[]>
  >({});

  const [showHistory, setShowHistory] = useState(false);
  const [historyItems, setHistoryItems] = useState<ExecutionTraceHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [mobileTab, setMobileTab] = useState<'editor' | 'visualiser' | 'output'>('visualiser');

  // Resizable desktop 3-panel percentage widths: [editor%, visualiser%, output%]
  const [panelWidths, setPanelWidths] = useState<[number, number, number]>([34, 42, 24]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const decorationsRef = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);

  const currentFrame: ExecutionTraceFrame | null = useMemo(() => {
    if (!trace || !trace.frames || trace.frames.length === 0) return null;
    const clamped = Math.max(0, Math.min(stepIndex, trace.frames.length - 1));
    return trace.frames[clamped];
  }, [trace, stepIndex]);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const res = await apiRequest<{ traces: ExecutionTraceHistoryItem[] }>(
        '/api/visualizer/history'
      );
      setHistoryItems(res.traces || []);
    } catch {
      // Ignore transient errors when loading history
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  const runTrace = useCallback(
    async (sourceOverride?: string, stdinOverride?: string) => {
      const targetCode = sourceOverride ?? code;
      const targetStdin = stdinOverride ?? stdin;
      if (!targetCode.trim()) return;

      setIsPlaying(false);
      setTracing(true);
      setTraceError(null);
      setExplainError(null);
      setStepExplanations({});

      try {
        const res = await apiRequest<ExecutionTraceResult>('/api/visualizer/trace', {
          method: 'POST',
          body: JSON.stringify({
            language,
            code: targetCode,
            stdin: targetStdin,
            max_frames: 300,
          }),
        });
        setTrace(res);
        setStepIndex(0);
        loadHistory();
      } catch (err) {
        setTraceError(err instanceof Error ? err.message : 'Could not trace Python execution.');
      } finally {
        setTracing(false);
      }
    },
    [code, stdin, language, loadHistory]
  );

  const isTraceSupported = ['python', 'c', 'cpp', 'java'].includes(language);
  const traceEngineLabel =
    language === 'python'
      ? 'Python Trace Engine'
      : language === 'c'
      ? 'GCC / GDB Trace Engine'
      : language === 'cpp'
      ? 'G++ / GDB Trace Engine'
      : language === 'java'
      ? 'JVM JDI Trace Engine'
      : `${language} (Unavailable)`;
  const sourceExt =
    language === 'python'
      ? 'py'
      : language === 'c'
      ? 'c'
      : language === 'cpp'
      ? 'cpp'
      : language === 'java'
      ? 'java'
      : 'js';

  useEffect(() => {
    loadHistory();
    if (initialCode.trim() && isTraceSupported) {
      runTrace(initialCode, initialStdin);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Playback interval timer strictly advances recorded frames
  useEffect(() => {
    if (!isPlaying || !trace || trace.frames.length === 0) return;
    if (stepIndex >= trace.frames.length - 1) {
      setIsPlaying(false);
      return;
    }
    const id = window.setTimeout(() => {
      setStepIndex((prev) => {
        if (!trace || prev >= trace.frames.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, speedMs);
    return () => window.clearTimeout(id);
  }, [isPlaying, stepIndex, trace, speedMs]);

  // Update Monaco Editor line highlighting and error markers whenever currentFrame changes
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const model = editor.getModel();
    if (!model) return;

    const lineCount = model.getLineCount();
    const activeLine = currentFrame?.line;
    const isErrLine =
      currentFrame?.event === 'exception' || trace?.status === 'syntax_error';

    if (decorationsRef.current) {
      decorationsRef.current.clear();
    }

    const newDecorations: monaco.editor.IModelDeltaDecoration[] = [];
    if (activeLine && activeLine >= 1 && activeLine <= lineCount) {
      newDecorations.push({
        range: new monaco.Range(activeLine, 1, activeLine, 1),
        options: {
          isWholeLine: true,
          className: isErrLine ? 'c2c-exec-line-error' : 'c2c-exec-line',
          glyphMarginClassName: isErrLine ? 'c2c-exec-glyph-error' : 'c2c-exec-glyph',
          hoverMessage: {
            value: `**Step ${currentFrame?.step}**: ${currentFrame?.note || ''}`,
          },
        },
      });
      editor.revealLineInCenterIfOutsideViewport(activeLine);
    } else if (trace?.error?.line && trace.error.line >= 1 && trace.error.line <= lineCount) {
      newDecorations.push({
        range: new monaco.Range(trace.error.line, 1, trace.error.line, 1),
        options: {
          isWholeLine: true,
          className: 'c2c-exec-line-error',
          glyphMarginClassName: 'c2c-exec-glyph-error',
        },
      });
      editor.revealLineInCenterIfOutsideViewport(trace.error.line);
    }

    decorationsRef.current = editor.createDecorationsCollection(newDecorations);

    const markers: monaco.editor.IMarkerData[] = [];
    const errObj = currentFrame?.exception || trace?.error;
    if (errObj && errObj.line && errObj.line >= 1 && errObj.line <= lineCount) {
      markers.push({
        startLineNumber: errObj.line,
        startColumn: errObj.column || 1,
        endLineNumber: errObj.line,
        endColumn: model.getLineMaxColumn(errObj.line),
        message: `${errObj.type}: ${errObj.message}`,
        severity: monaco.MarkerSeverity.Error,
      });
    }
    monaco.editor.setModelMarkers(model, 'visual-code-thinking', markers);
  }, [currentFrame, trace]);

  const handleEditorMount: OnMount = (editor, monacoInstance) => {
    editorRef.current = editor;
    defineBeyondSyntaxMonacoTheme(monacoInstance, 'dark');
  };

  // Drag resize handlers between Panel 1 | Panel 2 and Panel 2 | Panel 3
  const startResize = (dividerIdx: 0 | 1) => (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidths = [...panelWidths] as [number, number, number];
    const containerWidth = containerRef.current?.getBoundingClientRect().width || 1200;

    const onMove = (moveEvent: PointerEvent) => {
      const deltaPct = ((moveEvent.clientX - startX) / containerWidth) * 100;
      const next: [number, number, number] = [...startWidths];
      if (dividerIdx === 0) {
        const w0 = Math.max(22, Math.min(52, startWidths[0] + deltaPct));
        const diff = w0 - startWidths[0];
        const w1 = Math.max(24, startWidths[1] - diff);
        if (w1 >= 24) {
          next[0] = w0;
          next[1] = w1;
          setPanelWidths(next);
        }
      } else {
        const w1 = Math.max(24, Math.min(56, startWidths[1] + deltaPct));
        const diff = w1 - startWidths[1];
        const w2 = Math.max(18, startWidths[2] - diff);
        if (w2 >= 18) {
          next[1] = w1;
          next[2] = w2;
          setPanelWidths(next);
        }
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleExplainCurrentStep = async () => {
    if (!trace || !currentFrame || explaining) return;
    setExplaining(true);
    setExplainError(null);
    try {
      const res = await apiRequest<{
        trace_id: string;
        step: number;
        explanations: TraceStepExplanationBlock[];
      }>(`/api/visualizer/trace/${trace.trace_id}/explain`, {
        method: 'POST',
        body: JSON.stringify({
          step: currentFrame.step,
          preferred_language: explainLanguages[0] || student.preferredLanguage || 'English',
          explanation_languages: explainLanguages,
        }),
      });
      setStepExplanations((prev) => ({
        ...prev,
        [currentFrame.step]: res.explanations || [],
      }));
    } catch (err) {
      setExplainError(err instanceof Error ? err.message : 'Failed to explain execution step.');
    } finally {
      setExplaining(false);
    }
  };

  const handleLoadHistoryTrace = async (traceId: string) => {
    setShowHistory(false);
    setTracing(true);
    setTraceError(null);
    try {
      const res = await apiRequest<ExecutionTraceResult & { source_code?: string }>(
        `/api/visualizer/trace/${traceId}`
      );
      if (res.source_code) {
        setCode(res.source_code);
        onChangeCode?.(res.source_code);
      }
      setTrace(res);
      setStepIndex(0);
      setIsPlaying(false);
      setStepExplanations({});
    } catch (err) {
      setTraceError(err instanceof Error ? err.message : 'Failed to load trace.');
    } finally {
      setTracing(false);
    }
  };

  const handleDeleteTrace = async (traceId: string) => {
    try {
      await apiRequest(`/api/visualizer/trace/${traceId}`, { method: 'DELETE' });
      setHistoryItems((prev) => prev.filter((item) => item.trace_id !== traceId));
      if (trace?.trace_id === traceId) {
        setTrace(null);
        setStepIndex(0);
      }
    } catch {
      // Ignore
    }
  };

  const handleClearHistory = async () => {
    try {
      await apiRequest('/api/visualizer/history', { method: 'DELETE' });
      setHistoryItems([]);
    } catch {
      // Ignore
    }
  };

  const sequenceVariables = useMemo(() => {
    if (!currentFrame) return [];
    return Object.values(currentFrame.variables).filter(
      (v): v is TraceVariableValue => Boolean(v.isSequence && v.items)
    );
  }, [currentFrame]);

  const activeExplanations = currentFrame ? stepExplanations[currentFrame.step] : undefined;

  const lastFinalVariables = useMemo(() => {
    if (!trace || trace.frames.length === 0) return [];
    const last = trace.frames[trace.frames.length - 1];
    return Object.values(last.variables);
  }, [trace]);

  const errorBanner = currentFrame?.exception || trace?.error || null;

  return (
    <div className="min-h-screen flex flex-col bg-[#14171F] text-[#F5F7FA] border border-[#343C4A] rounded-xl overflow-hidden shadow-2xl">
      {/* Top Metallic Night Bar */}
      <header className="px-4 py-3 bg-[#1C222D] border-b border-[#343C4A] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#222A36] border border-[#20D9D2]/50 flex items-center justify-center shadow-[0_0_16px_rgba(32,217,210,0.2)]">
            <Eye className="w-5 h-5 text-[#20D9D2]" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm sm:text-base font-bold tracking-tight text-[#F5F7FA]">
                Visual Code Thinking
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono uppercase bg-[#20D9D2]/15 text-[#20D9D2] border border-[#20D9D2]/35">
                {traceEngineLabel}
              </span>
            </div>
            <p className="text-[11px] text-[#A7B0BE]">
              Step-by-step live execution replay · Variables, loops, conditions, lists & call stack
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => runTrace()}
            disabled={tracing || !isTraceSupported || !code.trim()}
            className="px-3.5 py-2 rounded-lg bg-[#20D9D2] hover:bg-[#42C8E8] text-[#14171F] font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${tracing ? 'animate-spin' : ''}`} />
            <span>{tracing ? 'Tracing...' : 'Trace & Visualise'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowHistory((v) => !v);
              loadHistory();
            }}
            className="px-3 py-2 rounded-lg bg-[#222A36] hover:bg-[#2A3442] border border-[#343C4A] text-xs font-medium text-[#F5F7FA] flex items-center gap-1.5 cursor-pointer"
          >
            <History className="w-3.5 h-3.5 text-[#42C8E8]" />
            <span>History ({historyItems.length})</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="px-3 py-2 rounded-lg bg-[#222A36] hover:bg-[#2E3848] border border-[#343C4A] text-xs font-medium text-[#A7B0BE] hover:text-[#F5F7FA] flex items-center gap-1.5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Back to Studio</span>
          </button>
        </div>
      </header>

      {/* Trace History Drawer (collapsible) */}
      {showHistory && (
        <div className="px-4 py-3 bg-[#1C222D] border-b border-[#343C4A] space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#F5F7FA]">
              Saved Visualisation History (Latest 20)
            </span>
            {historyItems.length > 0 && (
              <button
                type="button"
                onClick={handleClearHistory}
                className="text-[11px] text-rose-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear History</span>
              </button>
            )}
          </div>
          {loadingHistory ? (
            <p className="text-xs text-[#A7B0BE]">Loading trace history...</p>
          ) : historyItems.length === 0 ? (
            <p className="text-xs text-[#A7B0BE]">No saved traces yet. Run a trace to save it here.</p>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 max-h-40 overflow-y-auto">
              {historyItems.map((item) => (
                <div
                  key={item.trace_id}
                  className="p-2.5 rounded-lg bg-[#222A36] border border-[#343C4A] flex items-start justify-between gap-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => handleLoadHistoryTrace(item.trace_id)}
                    className="text-left min-w-0 flex-1 cursor-pointer hover:text-[#20D9D2]"
                  >
                    <div className="font-mono text-[11px] truncate text-[#F5F7FA]">
                      {item.source_code.split('\n')[0] || 'python script'}
                    </div>
                    <div className="text-[10px] text-[#A7B0BE] mt-0.5">
                      {item.execution_status} · {item.total_steps} steps
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteTrace(item.trace_id)}
                    title="Delete trace"
                    className="text-[#A7B0BE] hover:text-rose-400 p-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Playback & Timeline Controls Bar */}
      <div className="px-4 py-2.5 bg-[#1C222D]/90 border-b border-[#343C4A] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setStepIndex(0);
            }}
            disabled={!trace || trace.frames.length === 0}
            title="Restart (Step 1)"
            className="px-2.5 py-1.5 rounded-lg bg-[#222A36] hover:bg-[#2C3646] border border-[#343C4A] text-xs font-medium flex items-center gap-1 disabled:opacity-40 cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5 text-[#42C8E8]" />
            <span className="hidden sm:inline">Restart</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setStepIndex((prev) => Math.max(0, prev - 1));
            }}
            disabled={!trace || stepIndex <= 0}
            title="Step Backward"
            className="px-2.5 py-1.5 rounded-lg bg-[#222A36] hover:bg-[#2C3646] border border-[#343C4A] text-xs font-medium flex items-center gap-1 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5 text-[#20D9D2]" />
            <span>Step Back</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!trace || trace.frames.length === 0) return;
              if (stepIndex >= trace.frames.length - 1) {
                setStepIndex(0);
                setIsPlaying(true);
              } else {
                setIsPlaying((p) => !p);
              }
            }}
            disabled={!trace || trace.frames.length === 0}
            className="px-3.5 py-1.5 rounded-lg bg-[#20D9D2] hover:bg-[#42C8E8] text-[#14171F] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              if (!trace) return;
              setStepIndex((prev) => Math.min(trace.frames.length - 1, prev + 1));
            }}
            disabled={!trace || stepIndex >= (trace?.frames.length || 1) - 1}
            title="Step Forward"
            className="px-2.5 py-1.5 rounded-lg bg-[#222A36] hover:bg-[#2C3646] border border-[#343C4A] text-xs font-medium flex items-center gap-1 disabled:opacity-40 cursor-pointer"
          >
            <span>Step Forward</span>
            <ChevronRight className="w-3.5 h-3.5 text-[#20D9D2]" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (!trace) return;
              setIsPlaying(false);
              setStepIndex(Math.max(0, trace.frames.length - 1));
            }}
            disabled={!trace || trace.frames.length === 0}
            title="Jump to Final Step"
            className="px-2.5 py-1.5 rounded-lg bg-[#222A36] hover:bg-[#2C3646] border border-[#343C4A] text-xs font-medium flex items-center gap-1 disabled:opacity-40 cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5 text-[#42C8E8]" />
          </button>

          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setTrace(null);
              setStepIndex(0);
              setTraceError(null);
              setExplainError(null);
              setStepExplanations({});
            }}
            disabled={!trace && !traceError}
            title="Reset Visualiser State"
            className="px-2.5 py-1.5 rounded-lg bg-[#222A36] hover:bg-[#2C3646] border border-[#343C4A] text-xs text-[#A7B0BE] hover:text-[#F5F7FA] flex items-center gap-1 disabled:opacity-40 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Reset</span>
          </button>
        </div>

        {/* Interactive Timeline Slider & Speed */}
        <div className="flex flex-wrap items-center gap-3 flex-1 justify-end min-w-[240px]">
          {trace && trace.frames.length > 0 && (
            <div className="flex items-center gap-2.5 flex-1 max-w-md">
              <span className="font-mono text-xs text-[#20D9D2] tabular-nums whitespace-nowrap">
                Step {stepIndex + 1} / {trace.frames.length}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0, trace.frames.length - 1)}
                value={stepIndex}
                onChange={(e) => {
                  setIsPlaying(false);
                  setStepIndex(Number(e.target.value));
                }}
                aria-label="Execution step timeline"
                className="flex-1 accent-[#20D9D2] cursor-pointer"
              />
            </div>
          )}

          <div className="flex items-center gap-1 bg-[#14171F] p-1 rounded-lg border border-[#343C4A]">
            {SPEED_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setSpeedMs(opt.ms)}
                className={`px-2 py-1 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                  speedMs === opt.ms
                    ? 'bg-[#20D9D2]/20 text-[#20D9D2] border border-[#20D9D2]/40'
                    : 'text-[#A7B0BE] hover:text-[#F5F7FA]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Unsupported Language / Error / Truncation Notice */}
      {language !== 'python' && (
        <div className="px-4 py-3 bg-amber-500/10 border-b border-amber-500/30 text-xs text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            Visual Code Thinking currently supports <strong>Python</strong> execution tracing.{' '}
            {language.toUpperCase()} tracing is planned as a future language adapter. Switch runtime
            to Python in Code Studio to step-trace live execution.
          </span>
        </div>
      )}

      {trace?.truncated && trace.limit_reason && (
        <div className="px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/30 text-xs text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            <strong>Sandbox Safety Limit:</strong> {trace.limit_reason} The recorded partial trace (
            {trace.total_steps} steps) is preserved below for replay.
          </span>
        </div>
      )}

      {traceError && (
        <div className="px-4 py-2.5 bg-rose-500/10 border-b border-rose-500/30 text-xs text-rose-200 flex items-center gap-2">
          <XCircle className="w-4 h-4 shrink-0" />
          <span>{traceError}</span>
        </div>
      )}

      {/* Mobile Panel Switcher */}
      <div className="lg:hidden px-4 py-2 bg-[#1C222D] border-b border-[#343C4A] grid grid-cols-3 gap-2">
        {(
          [
            { id: 'editor', label: 'Code Editor', icon: Code2 },
            { id: 'visualiser', label: 'Visualiser', icon: Cpu },
            { id: 'output', label: 'Output', icon: Terminal },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = mobileTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMobileTab(tab.id)}
              className={`py-2 px-2 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 border cursor-pointer ${
                active
                  ? 'bg-[#20D9D2]/15 border-[#20D9D2] text-[#20D9D2]'
                  : 'bg-[#222A36] border-[#343C4A] text-[#A7B0BE]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main 3-Panel Resizable Desktop Workspace */}
      <div
        ref={containerRef}
        className="flex-1 flex flex-col lg:flex-row min-h-[600px] lg:h-[calc(100vh-190px)] overflow-hidden"
      >
        {/* PANEL 1 — CODE EDITOR (Monaco) */}
        <section
          style={{ width: undefined }}
          className={`${
            mobileTab === 'editor' ? 'flex' : 'hidden'
          } lg:flex flex-col border-b lg:border-b-0 lg:border-r border-[#343C4A] bg-[#14171F] min-w-0`}
          data-panel-width={panelWidths[0]}
        >
          <div className="hidden lg:contents">
            {/* Desktop dynamic flexBasis applied via CSS custom wrapper below */}
          </div>
          <div className="px-3.5 py-2 bg-[#1C222D] border-b border-[#343C4A] flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <Code2 className="w-3.5 h-3.5 text-[#20D9D2]" />
              <span className="font-semibold text-[#F5F7FA]">Panel 1 · Code Editor</span>
              <span className="font-mono text-[11px] text-[#A7B0BE]">main.{sourceExt}</span>
            </div>
            {currentFrame?.line && (
              <span className="px-2 py-0.5 rounded bg-[#20D9D2]/15 border border-[#20D9D2]/40 font-mono text-[11px] text-[#20D9D2]">
                Line {currentFrame.line}
              </span>
            )}
          </div>

          <div className="flex-1 min-h-[340px]">
            <Editor
              height="100%"
              language={language === 'cpp' ? 'cpp' : language}
              value={code}
              onChange={(val) => {
                const next = val ?? '';
                setCode(next);
                onChangeCode?.(next);
              }}
              onMount={handleEditorMount}
              options={{
                fontSize: 13,
                fontFamily: 'JetBrains Mono, ui-monospace, monospace',
                minimap: { enabled: false },
                scrollBeyondLastLine: false,
                glyphMargin: true,
                lineNumbers: 'on',
                renderLineHighlight: 'all',
                padding: { top: 12, bottom: 12 },
                automaticLayout: true,
              }}
            />
          </div>

          {/* Inline Stdin Input Box */}
          <div className="p-2.5 bg-[#1C222D] border-t border-[#343C4A] space-y-1">
            <label htmlFor="vctStdin" className="block text-[11px] font-medium text-[#A7B0BE]">
              Program Stdin (used by input())
            </label>
            <textarea
              id="vctStdin"
              rows={2}
              value={stdin}
              onChange={(e) => setStdin(e.target.value)}
              placeholder="Optional standard input lines..."
              className="w-full p-2 rounded-lg bg-[#14171F] border border-[#343C4A] font-mono text-xs text-[#F5F7FA] focus:outline-none focus:border-[#20D9D2]"
            />
          </div>
        </section>

        {/* Desktop Drag Handle 1 */}
        <div
          role="separator"
          aria-orientation="vertical"
          onPointerDown={startResize(0)}
          title="Drag to resize Editor & Visualiser"
          className="hidden lg:flex w-1.5 bg-[#1C222D] hover:bg-[#20D9D2]/60 cursor-col-resize items-center justify-center transition-colors shrink-0"
        >
          <div className="w-0.5 h-10 bg-[#343C4A] rounded-full" />
        </div>

        {/* PANEL 2 — EXECUTION VISUALISER */}
        <section
          className={`${
            mobileTab === 'visualiser' ? 'flex' : 'hidden'
          } lg:flex flex-col bg-[#14171F] border-b lg:border-b-0 lg:border-r border-[#343C4A] min-w-0 overflow-hidden`}
        >
          <div className="px-3.5 py-2 bg-[#1C222D] border-b border-[#343C4A] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <Cpu className="w-3.5 h-3.5 text-[#42C8E8]" />
              <span className="font-semibold text-[#F5F7FA]">Panel 2 · Execution Visualiser</span>
            </div>
            {currentFrame && (
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                <span className="px-2 py-0.5 rounded bg-[#222A36] border border-[#343C4A] text-[#F5F7FA]">
                  Step {currentFrame.step}/{trace?.total_steps}
                </span>
                {currentFrame.line && (
                  <span className="px-2 py-0.5 rounded bg-[#222A36] border border-[#343C4A] text-[#42C8E8]">
                    L{currentFrame.line}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded bg-[#20D9D2]/15 border border-[#20D9D2]/35 text-[#20D9D2] uppercase">
                  {currentFrame.event}
                </span>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
            {tracing ? (
              <div className="py-16 text-center space-y-2">
                <div className="w-7 h-7 border-2 border-[#20D9D2] border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-xs text-[#A7B0BE]">
                  Tracing Python execution in isolated sandbox...
                </p>
              </div>
            ) : !trace ? (
              <div className="p-5 rounded-xl bg-[#222A36] border border-[#343C4A] text-center space-y-2">
                <Eye className="w-7 h-7 text-[#20D9D2] mx-auto" />
                <div className="text-sm font-semibold text-[#F5F7FA]">
                  Ready to Visualise Execution
                </div>
                <p className="text-xs text-[#A7B0BE]">
                  Click <strong>Trace &amp; Visualise</strong> above to record live execution frames
                  and step through variables, loops, conditions, lists, and functions.
                </p>
              </div>
            ) : trace.frames.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#222A36] border border-rose-500/40 space-y-1.5">
                <div className="text-xs font-semibold text-rose-300">
                  No Execution Frames Recorded ({trace.status})
                </div>
                <p className="text-xs text-[#A7B0BE]">
                  {trace.error?.message || 'Fix the syntax error above and re-run Trace & Visualise.'}
                </p>
              </div>
            ) : currentFrame ? (
              <>
                {/* Current Line Note + Loop / Condition Banner */}
                <div className="p-3 rounded-xl bg-[#222A36] border border-[#343C4A] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-[#20D9D2] font-semibold">
                      Scope: {currentFrame.functionName}
                    </span>
                    {currentFrame.loopInfo && (
                      <span className="px-2 py-0.5 rounded-full bg-[#42C8E8]/15 border border-[#42C8E8]/40 text-[#42C8E8] font-mono text-[11px]">
                        {currentFrame.loopInfo.completed
                          ? `Loop Completed (${currentFrame.loopInfo.iteration} iterations)`
                          : `Iteration ${currentFrame.loopInfo.iteration} · ${currentFrame.loopInfo.kind}`}
                      </span>
                    )}
                  </div>
                  {currentFrame.sourceLineText && (
                    <pre className="p-2 rounded-lg bg-[#14171F] border border-[#343C4A] font-mono text-xs text-[#F5F7FA] overflow-x-auto">
                      {currentFrame.line ? `${currentFrame.line}: ` : ''}
                      {currentFrame.sourceLineText}
                    </pre>
                  )}
                  <p className="text-xs text-[#A7B0BE]">{currentFrame.note}</p>
                </div>

                {/* Conditional Branch Visualisation */}
                {currentFrame.conditionInfo && (
                  <div className="p-3.5 rounded-xl bg-[#222A36] border border-[#42C8E8]/40 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#F5F7FA] flex items-center gap-1.5">
                        <GitBranch className="w-3.5 h-3.5 text-[#42C8E8]" />
                        <span>Conditional Evaluation ({currentFrame.conditionInfo.branchType})</span>
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full font-mono text-[11px] font-bold ${
                          currentFrame.conditionInfo.evaluatedTo === true
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                        }`}
                      >
                        {currentFrame.conditionInfo.evaluatedTo === true
                          ? 'TRUE'
                          : currentFrame.conditionInfo.evaluatedTo === false
                          ? 'FALSE'
                          : 'EVALUATED'}
                      </span>
                    </div>
                    <div className="grid sm:grid-cols-3 gap-2 text-xs">
                      <div className="p-2 rounded-lg bg-[#14171F] border border-[#343C4A]">
                        <div className="text-[10px] text-[#A7B0BE]">Condition</div>
                        <div className="font-mono text-[#F5F7FA]">
                          {currentFrame.conditionInfo.expression}
                        </div>
                      </div>
                      <div className="p-2 rounded-lg bg-[#14171F] border border-[#343C4A]">
                        <div className="text-[10px] text-[#A7B0BE]">Actual Values</div>
                        <div className="font-mono text-[#20D9D2]">
                          {currentFrame.conditionInfo.substitutedExpression}
                        </div>
                      </div>
                      <div className="p-2 rounded-lg bg-[#14171F] border border-[#343C4A]">
                        <div className="text-[10px] text-[#A7B0BE]">Executed Branch</div>
                        <div className="font-mono text-[#42C8E8]">
                          {currentFrame.conditionInfo.executedBranch || 'evaluated'}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Variable Tracker */}
                <div className="p-3.5 rounded-xl bg-[#222A36] border border-[#343C4A] space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#F5F7FA]">
                      Variable Tracker (Step {currentFrame.step})
                    </span>
                    <span className="text-[11px] text-[#A7B0BE]">
                      {Object.keys(currentFrame.variables).length} variable(s) in scope
                    </span>
                  </div>
                  {Object.keys(currentFrame.variables).length === 0 ? (
                    <p className="text-xs text-[#A7B0BE] italic">
                      No user variables assigned in this scope yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead>
                          <tr className="text-[11px] text-[#A7B0BE] border-b border-[#343C4A]">
                            <th className="py-1.5 pr-3">Variable</th>
                            <th className="py-1.5 pr-3">Value</th>
                            <th className="py-1.5 pr-3">Type</th>
                            <th className="py-1.5">Change</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#343C4A]/60">
                          {Object.values(currentFrame.variables).map((v) => {
                            const isChanged = v.changed;
                            return (
                              <tr
                                key={v.name}
                                className={`transition-colors duration-300 ${
                                  isChanged ? 'bg-[#20D9D2]/10' : ''
                                }`}
                              >
                                <td className="py-2 pr-3 font-mono font-semibold text-[#F5F7FA]">
                                  {v.name}
                                </td>
                                <td className="py-2 pr-3 font-mono text-[#20D9D2] break-all">
                                  {v.display}
                                </td>
                                <td className="py-2 pr-3 text-[#A7B0BE]">{v.type}</td>
                                <td className="py-2">
                                  {isChanged ? (
                                    v.previousDisplay ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#20D9D2]/15 border border-[#20D9D2]/40 font-mono text-[10px] text-[#20D9D2]">
                                        <span>{v.previousDisplay}</span>
                                        <ArrowRight className="w-2.5 h-2.5" />
                                        <span>{v.display}</span>
                                      </span>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[10px] text-emerald-300 font-medium">
                                        Created
                                      </span>
                                    )
                                  ) : (
                                    <span className="text-[10px] text-[#A7B0BE]">Unchanged</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Array & List Visualisation */}
                {(sequenceVariables.length > 0 || currentFrame.arrayAccesses.length > 0) && (
                  <div className="p-3.5 rounded-xl bg-[#222A36] border border-[#343C4A] space-y-3">
                    <div className="text-xs font-semibold text-[#F5F7FA]">
                      Array &amp; List Visualisation
                    </div>

                    {sequenceVariables.map((seq) => {
                      const matchingAccesses = currentFrame.arrayAccesses.filter(
                        (a) => a.target === seq.name
                      );
                      const invalidAccess = matchingAccesses.find((a) => !a.inBounds);

                      return (
                        <div key={seq.name} className="space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono font-semibold text-[#42C8E8]">
                              {seq.name} ({seq.type}, length {seq.length ?? seq.items?.length ?? 0})
                            </span>
                            {matchingAccesses.length > 0 && (
                              <span
                                className={`text-[11px] font-mono px-2 py-0.5 rounded ${
                                  invalidAccess
                                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                    : 'bg-[#20D9D2]/15 text-[#20D9D2] border border-[#20D9D2]/40'
                                }`}
                              >
                                {invalidAccess
                                  ? `INVALID ACCESS: ${seq.name}[${invalidAccess.index}]`
                                  : `ACCESS: ${seq.name}[${matchingAccesses[0].index}] -> ${matchingAccesses[0].valueDisplay}`}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-stretch gap-2">
                            {(seq.items || []).map((item) => {
                              const isHighlighted = matchingAccesses.some(
                                (a) => a.inBounds && a.index === item.index
                              );
                              return (
                                <div
                                  key={item.index}
                                  className={`min-w-[64px] rounded-lg border text-center overflow-hidden transition-all duration-300 ${
                                    isHighlighted
                                      ? 'border-[#20D9D2] bg-[#20D9D2]/15 shadow-[0_0_12px_rgba(32,217,210,0.3)] scale-[1.03]'
                                      : 'border-[#343C4A] bg-[#14171F]'
                                  }`}
                                >
                                  <div className="px-2 py-0.5 text-[10px] font-mono bg-[#1C222D] text-[#A7B0BE] border-b border-[#343C4A]">
                                    INDEX {item.index}
                                  </div>
                                  <div className="px-2.5 py-2 font-mono text-xs font-semibold text-[#F5F7FA]">
                                    {item.display}
                                  </div>
                                </div>
                              );
                            })}

                            {invalidAccess && (
                              <div className="min-w-[90px] rounded-lg border border-dashed border-rose-500 bg-rose-500/15 text-center overflow-hidden">
                                <div className="px-2 py-0.5 text-[10px] font-mono bg-rose-500/25 text-rose-200 border-b border-rose-500/40">
                                  INDEX {invalidAccess.index}
                                </div>
                                <div className="px-2.5 py-2 font-mono text-[11px] font-semibold text-rose-300">
                                  OUT OF RANGE
                                </div>
                              </div>
                            )}
                          </div>

                          {invalidAccess?.error && (
                            <p className="text-[11px] text-rose-300 font-mono">
                              {invalidAccess.error}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Function Call Stack & Return */}
                {(currentFrame.callStack.length > 0 || currentFrame.returnInfo) && (
                  <div className="p-3.5 rounded-xl bg-[#222A36] border border-[#343C4A] space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#F5F7FA] flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-[#20D9D2]" />
                        <span>Function Call Stack</span>
                      </span>
                      {currentFrame.returnInfo && (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 font-mono text-[11px] text-emerald-300">
                          {currentFrame.returnInfo.functionName}() returned{' '}
                          {currentFrame.returnInfo.valueDisplay} ({currentFrame.returnInfo.valueType})
                        </span>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {[...currentFrame.callStack].reverse().map((frameItem, idx) => (
                        <div
                          key={`${frameItem.functionName}-${idx}`}
                          className={`p-2 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                            idx === 0
                              ? 'bg-[#14171F] border-[#20D9D2]/50'
                              : 'bg-[#14171F]/60 border-[#343C4A]'
                          }`}
                        >
                          <span className="font-mono font-semibold text-[#F5F7FA]">
                            {frameItem.functionName}
                            {Object.keys(frameItem.arguments).length > 0
                              ? `(${Object.entries(frameItem.arguments)
                                  .map(([k, v]) => `${k}=${v}`)
                                  .join(', ')})`
                              : '()'}
                          </span>
                          <span className="text-[11px] text-[#A7B0BE] font-mono">
                            {idx === 0 ? 'Active Frame' : 'Paused Frame'}
                            {frameItem.line ? ` · L${frameItem.line}` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* AI Step Explanation ("Explain This Step") */}
                <div className="p-3.5 rounded-xl bg-[#222A36] border border-[#20D9D2]/35 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F5F7FA]">
                      <Sparkles className="w-3.5 h-3.5 text-[#20D9D2]" />
                      <span>Explain This Step (Gemini AI)</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleExplainCurrentStep}
                      disabled={explaining}
                      className="px-3 py-1.5 rounded-lg bg-[#20D9D2] hover:bg-[#42C8E8] text-[#14171F] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{explaining ? 'Explaining...' : 'Explain This Step'}</span>
                    </button>
                  </div>

                  <MultiLanguagePicker
                    selected={explainLanguages}
                    onChange={setExplainLanguages}
                    defaultLanguage={student.preferredLanguage}
                    label="Explain in"
                    compact
                  />

                  {explainError && (
                    <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                      {explainError}
                    </div>
                  )}

                  {activeExplanations && activeExplanations.length > 0 && (
                    <div className="space-y-3">
                      {activeExplanations.map((exp, idx) => {
                        const langMeta = EXPLANATION_LANGUAGES.find((l) => l.id === exp.language);
                        return (
                          <div
                            key={`${exp.language}-${idx}`}
                            className="p-3 rounded-lg bg-[#14171F] border border-[#343C4A] space-y-2 text-xs"
                          >
                            <div className="text-[11px] font-semibold text-[#20D9D2]">
                              {langMeta?.nativeLabel || exp.language} · Step {currentFrame.step}
                            </div>
                            <div className="space-y-1.5 text-[#F5F7FA]">
                              <p>
                                <span className="text-[#42C8E8] font-semibold">
                                  1. Happening now:{' '}
                                </span>
                                {exp.whatIsHappening}
                              </p>
                              <p>
                                <span className="text-[#42C8E8] font-semibold">
                                  2. Why executing:{' '}
                                </span>
                                {exp.whyExecuting}
                              </p>
                              <p>
                                <span className="text-[#42C8E8] font-semibold">
                                  3. Variable changes:{' '}
                                </span>
                                {exp.variableChanges}
                              </p>
                              <p>
                                <span className="text-[#42C8E8] font-semibold">4. Output: </span>
                                {exp.outputReason}
                              </p>
                              <p>
                                <span className="text-[#42C8E8] font-semibold">
                                  5. What happens next:{' '}
                                </span>
                                {exp.whatHappensNext}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Recorded Execution Timeline */}
                <div className="p-3.5 rounded-xl bg-[#222A36] border border-[#343C4A] space-y-2">
                  <div className="text-xs font-semibold text-[#F5F7FA] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#42C8E8]" />
                    <span>Execution Timeline</span>
                  </div>
                  <div className="max-h-44 overflow-y-auto divide-y divide-[#343C4A]/60 border border-[#343C4A] rounded-lg bg-[#14171F]">
                    {trace.frames.map((frame, idx) => {
                      const active = idx === stepIndex;
                      return (
                        <button
                          key={frame.step}
                          type="button"
                          onClick={() => {
                            setIsPlaying(false);
                            setStepIndex(idx);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#20D9D2]/15 text-[#F5F7FA]'
                              : 'text-[#A7B0BE] hover:bg-[#1C222D]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`font-mono shrink-0 ${
                                frame.event === 'exception'
                                  ? 'text-rose-400'
                                  : active
                                  ? 'text-[#20D9D2]'
                                  : 'text-[#42C8E8]'
                              }`}
                            >
                              #{frame.step} {frame.line ? `L${frame.line}` : ''}
                            </span>
                            <span className="truncate">{frame.note}</span>
                          </div>
                          {frame.outputDelta && (
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 shrink-0">
                              stdout
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </section>

        {/* Desktop Drag Handle 2 */}
        <div
          role="separator"
          aria-orientation="vertical"
          onPointerDown={startResize(1)}
          title="Drag to resize Visualiser & Output"
          className="hidden lg:flex w-1.5 bg-[#1C222D] hover:bg-[#20D9D2]/60 cursor-col-resize items-center justify-center transition-colors shrink-0"
        >
          <div className="w-0.5 h-10 bg-[#343C4A] rounded-full" />
        </div>

        {/* PANEL 3 — OUTPUT */}
        <section
          className={`${
            mobileTab === 'output' ? 'flex' : 'hidden'
          } lg:flex flex-col bg-[#14171F] min-w-0 flex-1 overflow-hidden`}
        >
          <div className="px-3.5 py-2 bg-[#1C222D] border-b border-[#343C4A] flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <Terminal className="w-3.5 h-3.5 text-[#20D9D2]" />
              <span className="font-semibold text-[#F5F7FA]">Panel 3 · Output</span>
            </div>
            {trace && (
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-mono uppercase border ${
                  trace.status === 'completed'
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : trace.status === 'truncated' || trace.status === 'timeout'
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                    : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                }`}
              >
                {trace.status}
              </span>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
            {/* Step Output vs Cumulative Output */}
            <div className="p-3 rounded-xl bg-[#222A36] border border-[#343C4A] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#F5F7FA]">
                  Standard Output (up to Step {currentFrame?.step ?? 0})
                </span>
                {currentFrame?.outputDelta && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                    + Printed at this step
                  </span>
                )}
              </div>
              <pre className="p-3 rounded-lg bg-[#14171F] border border-[#343C4A] font-mono text-xs text-[#F5F7FA] min-h-[96px] max-h-56 overflow-auto whitespace-pre-wrap">
                {currentFrame ? currentFrame.output || '(no output yet at this step)' : trace?.final_output || '(run trace to inspect output)'}
              </pre>
            </div>

            {/* Runtime / Syntax Error Card + Understand My Mistake */}
            {errorBanner && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/40 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs font-semibold text-rose-300 flex items-center gap-1.5">
                    <XCircle className="w-4 h-4 shrink-0" />
                    <span>
                      {errorBanner.type}
                      {errorBanner.line ? ` on Line ${errorBanner.line}` : ''}
                    </span>
                  </div>
                </div>
                <pre className="p-2.5 rounded-lg bg-[#14171F] border border-rose-500/30 font-mono text-xs text-rose-200 whitespace-pre-wrap">
                  {errorBanner.message}
                </pre>
                {onUnderstandMistake && (
                  <button
                    type="button"
                    onClick={() =>
                      onUnderstandMistake(
                        code,
                        `${errorBanner.type}${errorBanner.line ? ` (line ${errorBanner.line})` : ''}: ${errorBanner.message}`
                      )
                    }
                    className="w-full py-2 px-3 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Understand My Mistake</span>
                  </button>
                )}
              </div>
            )}

            {/* Final Variable States */}
            {lastFinalVariables.length > 0 && (
              <div className="p-3 rounded-xl bg-[#222A36] border border-[#343C4A] space-y-2">
                <div className="text-xs font-semibold text-[#F5F7FA]">Final Variable States</div>
                <div className="space-y-1.5">
                  {lastFinalVariables.map((v) => (
                    <div
                      key={v.name}
                      className="px-2.5 py-1.5 rounded-lg bg-[#14171F] border border-[#343C4A] flex items-center justify-between text-xs font-mono"
                    >
                      <span className="text-[#A7B0BE]">{v.name}</span>
                      <span className="text-[#20D9D2]">{v.display}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Execution Summary */}
            {trace && (
              <div className="p-3 rounded-xl bg-[#222A36] border border-[#343C4A] space-y-1.5 text-xs">
                <div className="font-semibold text-[#F5F7FA]">Execution Summary</div>
                <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                  <div className="p-2 rounded bg-[#14171F] border border-[#343C4A]">
                    <div className="text-[#A7B0BE]">Total Steps</div>
                    <div className="text-[#F5F7FA] font-semibold">{trace.total_steps}</div>
                  </div>
                  <div className="p-2 rounded bg-[#14171F] border border-[#343C4A]">
                    <div className="text-[#A7B0BE]">Trace Time</div>
                    <div className="text-[#F5F7FA] font-semibold">{trace.duration_ms} ms</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Enforce desktop panel width proportions dynamically */}
      <style>{`
        @media (min-width: 1024px) {
          [data-panel-width] {
            width: ${panelWidths[0]}%;
            flex: none;
          }
          [data-panel-width] + [role="separator"] + section {
            width: ${panelWidths[1]}%;
            flex: none;
          }
        }
      `}</style>
    </div>
  );
};
