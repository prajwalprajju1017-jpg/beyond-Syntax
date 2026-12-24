import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  FlaskConical,
  Globe2,
  HelpCircle,
  Lightbulb,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useI18n } from '../lib/i18n';
import {
  defineBeyondSyntaxMonacoTheme,
  ensureMonacoConfigured,
  monaco,
} from '../lib/monacoSetup';
import { GeminiQuickConnectBanner } from './GeminiQuickConnectBanner';
import { MultiLanguagePicker } from './MultiLanguagePicker';
import { TargetedConceptCheck } from './TargetedConceptCheck';
import { UniversalErrorDiagnosticCard } from './UniversalErrorDiagnosticCard';
import { VisualCodeThinking } from './VisualCodeThinking';
import {
  EXPLANATION_LANGUAGES,
  PROGRAMMING_LANGUAGES,
  type AppView,
  type ExecutionResult,
  type ExplanationLanguage,
  type LocalizedExplanationBlock,
  type MistakeDiagnosis,
  type ProgrammingLanguage,
  type QuickFixProposal,
  type RuntimeStatusInfo,
  type StudentProfile,
  type TargetedAssessment,
  type UniversalAnalysisResult,
  type UniversalDiagnostic,
} from '../types';

ensureMonacoConfigured();

interface CodeStudioViewProps {
  student: StudentProfile;
  resolvedTheme: 'dark' | 'light';
  initialCodePayload?: { language: ProgrammingLanguage; code: string } | null;
  onClearInitialPayload?: () => void;
  onNavigate?: (view: AppView) => void;
  onStartMentorTopic?: (topic: string) => void;
}

export const CodeStudioView: React.FC<CodeStudioViewProps> = ({
  student,
  resolvedTheme,
  initialCodePayload,
  onClearInitialPayload,
  onNavigate,
  onStartMentorTopic,
}) => {
  const { t } = useI18n();
  const availableLanguages = useMemo(() => {
    const enabled = student.enabledLanguages || ['python', 'javascript'];
    const filtered = PROGRAMMING_LANGUAGES.filter((l) => enabled.includes(l.id));
    return filtered.length > 0 ? filtered : PROGRAMMING_LANGUAGES;
  }, [student.enabledLanguages]);

  const [starters, setStarters] = useState<Record<ProgrammingLanguage, string> | null>(null);
  const [language, setLanguage] = useState<ProgrammingLanguage>(
    initialCodePayload?.language || availableLanguages[0].id
  );
  const [code, setCode] = useState<string>(initialCodePayload?.code || '');
  const [stdin, setStdin] = useState<string>('');
  const [showStdin, setShowStdin] = useState<boolean>(false);

  const [explainLanguages, setExplainLanguages] = useState<ExplanationLanguage[]>([
    student.preferredLanguage || 'English',
  ]);
  const [activeLangTab, setActiveLangTab] = useState<'all' | ExplanationLanguage>('all');

  const [running, setRunning] = useState(false);
  const [reExplaining, setReExplaining] = useState(false);
  const [execution, setExecution] = useState<ExecutionResult | null>(null);
  const [diagnosis, setDiagnosis] = useState<MistakeDiagnosis | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [resolvedPrevious, setResolvedPrevious] = useState(false);

  const [showHint, setShowHint] = useState(false);
  const [targetedAssessment, setTargetedAssessment] = useState<TargetedAssessment | null>(null);
  const [assessmentLoading, setAssessmentLoading] = useState(false);
  const [assessmentError, setAssessmentError] = useState<string | null>(null);
  const [aiConfigured, setAiConfigured] = useState<boolean>(true);
  const [runtimes, setRuntimes] = useState<RuntimeStatusInfo[]>([]);
  const [loadingRuntimes, setLoadingRuntimes] = useState(false);
  const [showVisualizer, setShowVisualizer] = useState(false);

  // Universal Intelligent Error Detection & Reporting state
  const [universalReport, setUniversalReport] = useState<UniversalAnalysisResult | null>(null);
  const [analyzingCode, setAnalyzingCode] = useState(false);
  const [diagFilter, setDiagFilter] = useState<'all' | 'errors' | 'warnings'>('all');
  const [quickFixNotice, setQuickFixNotice] = useState<string | null>(null);

  // Define Expected Behaviour & Logical Analysis state
  const [showExpectedBehaviour, setShowExpectedBehaviour] = useState(false);
  const [problemDescription, setProblemDescription] = useState('');
  const [additionalRequirements, setAdditionalRequirements] = useState('');
  const [expectedOutput, setExpectedOutput] = useState('');
  const [additionalTests, setAdditionalTests] = useState<
    { id: string; label: string; stdin: string; expectedOutput: string }[]
  >([]);
  const [autoGenerateEdgeTests, setAutoGenerateEdgeTests] = useState(true);
  const [runningLogicAnalysis, setRunningLogicAnalysis] = useState(false);

  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof monaco | null>(null);
  const decorationsRef = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const liveDiagnosticsRef = useRef<UniversalDiagnostic[]>([]);
  const skipNextDebounceRef = useRef(false);
  liveDiagnosticsRef.current = universalReport?.diagnostics || [];

  const fetchRuntimes = () => {
    setLoadingRuntimes(true);
    apiRequest<{ runtimes: RuntimeStatusInfo[] }>('/api/studio/runtimes')
      .then((res) => setRuntimes(res.runtimes || []))
      .catch(() => {})
      .finally(() => setLoadingRuntimes(false));
  };

  useEffect(() => {
    apiRequest<{ starters: Record<ProgrammingLanguage, string> }>('/api/studio/starter')
      .then((res) => {
        setStarters(res.starters);
        if (!initialCodePayload && !code) {
          setCode(res.starters[language] || '');
        }
      })
      .catch(() => {});
    apiRequest<{ configured: boolean }>('/api/ai/status')
      .then((res) => setAiConfigured(res.configured))
      .catch(() => {});
    fetchRuntimes();
  }, []);

  useEffect(() => {
    if (initialCodePayload) {
      setLanguage(initialCodePayload.language);
      setCode(initialCodePayload.code);
      onClearInitialPayload?.();
    }
  }, [initialCodePayload, onClearInitialPayload]);

  const runUniversalAnalysis = useCallback(
    async (
      targetCode: string,
      targetLang: ProgrammingLanguage,
      execErr = '',
      execOut: string | null = null,
      execStat: string | null = null
    ) => {
      if (!targetCode.trim()) {
        setUniversalReport(null);
        return;
      }
      setAnalyzingCode(true);
      const combinedSpec = [problemDescription.trim(), additionalRequirements.trim()]
        .filter(Boolean)
        .join('\n');
      try {
        const res = await apiRequest<UniversalAnalysisResult>('/api/studio/analyze', {
          method: 'POST',
          body: JSON.stringify({
            language: targetLang,
            sourceCode: targetCode,
            stderr: execErr,
            stdout: execOut,
            expectedOutput: expectedOutput.trim() || null,
            execStatus: execStat,
            problemDescription: combinedSpec || null,
          }),
        });
        setUniversalReport(res);
      } catch {
        // Keep last valid report silently on transient errors
      } finally {
        setAnalyzingCode(false);
      }
    },
    [additionalRequirements, expectedOutput, problemDescription]
  );

  // Automatic debounced universal static analysis as student writes code (Python AST + C/C++/Java static logic)
  useEffect(() => {
    if (!code.trim()) {
      setUniversalReport(null);
      setAnalyzingCode(false);
      return;
    }
    if (!['python', 'c', 'cpp', 'java'].includes(language)) {
      if (!execution?.universalReport) setUniversalReport(null);
      setAnalyzingCode(false);
      return;
    }

    if (skipNextDebounceRef.current) {
      skipNextDebounceRef.current = false;
      return;
    }

    let cancelled = false;
    const combinedSpec = [problemDescription.trim(), additionalRequirements.trim()]
      .filter(Boolean)
      .join('\n');
    const timer = window.setTimeout(async () => {
      setAnalyzingCode(true);
      try {
        const res = await apiRequest<UniversalAnalysisResult>('/api/studio/analyze', {
          method: 'POST',
          body: JSON.stringify({
            language,
            sourceCode: code,
            expectedOutput: expectedOutput.trim() || null,
            problemDescription: combinedSpec || null,
          }),
        });
        if (!cancelled) {
          setUniversalReport(res);
        }
      } catch {
        // Keep last diagnostics silently if offline/transient
      } finally {
        if (!cancelled) setAnalyzingCode(false);
      }
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [additionalRequirements, code, expectedOutput, language, problemDescription]);

  // Sync Monaco theme when resolvedTheme changes
  useEffect(() => {
    if (monacoRef.current) {
      defineBeyondSyntaxMonacoTheme(monacoRef.current, resolvedTheme);
    }
  }, [resolvedTheme]);

  // Sync red (error) and amber (warning/potential_issue) Monaco markers + inline highlights
  useEffect(() => {
    const editor = editorRef.current;
    const monacoInstance = monacoRef.current;
    if (!editor || !monacoInstance) return;
    const model = editor.getModel();
    if (!model) return;

    const lineCount = model.getLineCount();
    const markers: monaco.editor.IMarkerData[] = [];
    const newDecorations: monaco.editor.IModelDeltaDecoration[] = [];
    const activeDiags = universalReport?.diagnostics || [];

    for (const diag of activeDiags) {
      if (!diag.line) continue;
      const safeLine = Math.max(1, Math.min(diag.line, lineCount));
      const maxCol = model.getLineMaxColumn(safeLine);
      const startCol = Math.max(1, Math.min(diag.column || 1, maxCol));
      const endCol = Math.max(startCol, Math.min(diag.endColumn || maxCol, maxCol));
      const isErr = diag.severity === 'error';
      const isInfo = diag.severity === 'suggestion';

      markers.push({
        startLineNumber: safeLine,
        startColumn: startCol,
        endLineNumber: safeLine,
        endColumn: endCol === startCol ? maxCol : endCol,
        message: diag.suggestedCorrection
          ? `${diag.errorType}: ${diag.actualEvidence} -> Suggested: ${diag.suggestedCorrection}`
          : `${diag.errorType}: ${diag.actualEvidence}`,
        severity: isErr
          ? monacoInstance.MarkerSeverity.Error
          : isInfo
          ? monacoInstance.MarkerSeverity.Info
          : monacoInstance.MarkerSeverity.Warning,
        code: diag.quickFix ? `fix:${diag.quickFix.replacementText}` : undefined,
      });

      newDecorations.push({
        range: new monacoInstance.Range(safeLine, 1, safeLine, 1),
        options: {
          isWholeLine: true,
          className: isErr ? 'c2c-exec-line-error' : 'c2c-exec-line-warning',
        },
      });

      newDecorations.push({
        range: new monacoInstance.Range(
          safeLine,
          startCol,
          safeLine,
          endCol > startCol ? endCol : Math.min(maxCol, startCol + 1)
        ),
        options: {
          inlineClassName: isErr
            ? 'c2c-syntax-token-error'
            : isInfo
            ? 'c2c-diag-info-token'
            : 'c2c-diag-warning-token',
          glyphMarginClassName: isErr ? 'c2c-exec-glyph-error' : 'c2c-exec-glyph-warning',
          hoverMessage: {
            value: `**${diag.errorType}** (${diag.category})\n\n${diag.contextualAnalysis}${
              diag.suggestedCorrection
                ? `\n\nSuggested fix: \`${diag.suggestedCorrection}\``
                : ''
            }`,
          },
        },
      });
    }

    monacoInstance.editor.setModelMarkers(model, 'beyond-syntax-universal', markers);
    if (decorationsRef.current) decorationsRef.current.clear();
    decorationsRef.current = editor.createDecorationsCollection(newDecorations);
  }, [universalReport]);

  const navigateToDiagnostic = useCallback(
    (line: number | null, column: number | null = 1, endColumn?: number | null) => {
      const editor = editorRef.current;
      const monacoInstance = monacoRef.current;
      if (!editor || !monacoInstance || !line) return;
      const model = editor.getModel();
      if (!model) return;
      const safeLine = Math.max(1, Math.min(line, model.getLineCount()));
      const maxCol = model.getLineMaxColumn(safeLine);
      const startCol = Math.max(1, Math.min(column || 1, maxCol));
      const endCol = Math.max(startCol, Math.min(endColumn || startCol, maxCol));
      editor.revealPositionInCenter({ lineNumber: safeLine, column: startCol });
      if (endCol > startCol) {
        editor.setSelection(new monacoInstance.Range(safeLine, startCol, safeLine, endCol));
      } else {
        editor.setPosition({ lineNumber: safeLine, column: startCol });
      }
      editor.focus();
    },
    []
  );

  const runLogicalAnalysisAndTests = useCallback(
    async (targetCode: string, targetLang: ProgrammingLanguage) => {
      if (!targetCode.trim()) return;
      setRunningLogicAnalysis(true);
      try {
        const res = await apiRequest<{ execution: ExecutionResult }>('/api/studio/logical-analyze', {
          method: 'POST',
          body: JSON.stringify({
            language: targetLang,
            sourceCode: targetCode,
            stdin,
            problemDescription,
            additionalRequirements,
            expectedOutput,
            testCases: additionalTests.map((tc) => ({
              label: tc.label,
              stdin: tc.stdin,
              expectedOutput: tc.expectedOutput,
            })),
            generateEdgeTests: Boolean(
              (problemDescription.trim() || additionalRequirements.trim()) && autoGenerateEdgeTests
            ),
            explanationLanguages: explainLanguages,
          }),
        });
        setExecution(res.execution);
        if (res.execution.universalReport) {
          setUniversalReport(res.execution.universalReport);
        }
      } catch {
        // Keep last valid analysis silently on transient errors
      } finally {
        setRunningLogicAnalysis(false);
      }
    },
    [additionalRequirements, additionalTests, autoGenerateEdgeTests, expectedOutput, explainLanguages, problemDescription, stdin]
  );

  const applyQuickFixProposal = useCallback(
    (fix: QuickFixProposal) => {
      const editor = editorRef.current;
      const monacoInstance = monacoRef.current;
      let nextCodeValue: string | null = null;

      if (editor && monacoInstance) {
        const model = editor.getModel();
        if (model && fix.line >= 1 && fix.line <= model.getLineCount()) {
          const maxCol = model.getLineMaxColumn(fix.line);
          const startCol = Math.max(1, Math.min(fix.column, maxCol));
          const endCol = Math.max(startCol, Math.min(fix.endColumn, maxCol));
          const range = new monacoInstance.Range(fix.line, startCol, fix.line, endCol);
          editor.executeEdits('beyond-syntax-quick-fix', [
            { range, text: fix.replacementText, forceMoveMarkers: true },
          ]);
          nextCodeValue = model.getValue();
          setCode(nextCodeValue);
          editor.revealPositionInCenter({ lineNumber: fix.line, column: startCol });
          editor.focus();
        }
      }

      if (nextCodeValue === null) {
        const lines = code.split(/\r?\n/);
        const idx = fix.line - 1;
        if (idx >= 0 && idx < lines.length) {
          const lineText = lines[idx];
          const before = lineText.slice(0, Math.max(0, fix.column - 1));
          const after = lineText.slice(Math.max(0, fix.endColumn - 1));
          lines[idx] = `${before}${fix.replacementText}${after}`;
          nextCodeValue = lines.join('\n');
          setCode(nextCodeValue);
        }
      }

      if (nextCodeValue !== null) {
        const hasLogicalSpec = Boolean(
          problemDescription.trim() ||
            additionalRequirements.trim() ||
            expectedOutput.trim() ||
            additionalTests.length > 0
        );
        setQuickFixNotice(
          hasLogicalSpec
            ? `Applied "${fix.title}" on Line ${fix.line}. Reanalysing code and rerunning test cases...`
            : `Applied "${fix.title}" on Line ${fix.line}. Program reanalyzed — review and click Run Code when ready.`
        );
        if (hasLogicalSpec) {
          skipNextDebounceRef.current = true;
          void runLogicalAnalysisAndTests(nextCodeValue, language);
        } else {
          setExecution(null);
          void runUniversalAnalysis(nextCodeValue, language);
        }
      }
    },
    [additionalRequirements, additionalTests.length, code, expectedOutput, language, problemDescription, runLogicalAnalysisAndTests, runUniversalAnalysis]
  );

  const handleMonacoMount: OnMount = (editor, monacoInstance) => {
    editorRef.current = editor;
    monacoRef.current = monacoInstance;
    defineBeyondSyntaxMonacoTheme(monacoInstance, resolvedTheme);

    monacoInstance.languages.registerCodeActionProvider('python', {
      provideCodeActions(
        model: monaco.editor.ITextModel,
        _range: monaco.Range,
        context: monaco.languages.CodeActionContext
      ) {
        const actions: monaco.languages.CodeAction[] = [];
        for (const marker of context.markers) {
          const matching = liveDiagnosticsRef.current.find(
            (d) => d.line === marker.startLineNumber && d.quickFix
          );
          if (matching && matching.quickFix) {
            const qf = matching.quickFix;
            actions.push({
              title: `Beyond Syntax Quick Fix: ${qf.title}`,
              kind: 'quickfix',
              isPreferred: true,
              edit: {
                edits: [
                  {
                    resource: model.uri,
                    textEdit: {
                      range: new monacoInstance.Range(
                        qf.line,
                        qf.column,
                        qf.endLine,
                        qf.endColumn
                      ),
                      text: qf.replacementText,
                    },
                    versionId: model.getVersionId(),
                  },
                ],
              },
            });
          }
        }
        return { actions, dispose() {} };
      },
    });
  };

  const handleLanguageChange = (newLang: ProgrammingLanguage) => {
    setLanguage(newLang);
    if (starters && (!code.trim() || Object.values(starters).includes(code))) {
      setCode(starters[newLang] || '');
    }
    setExecution(null);
    setUniversalReport(null);
    setDiagnosis(null);
    setAiError(null);
    setResolvedPrevious(false);
    setTargetedAssessment(null);
    setAssessmentError(null);
    setAssessmentLoading(false);
  };

  const handleReset = () => {
    if (starters) {
      setCode(starters[language] || '');
    }
    setExecution(null);
    setUniversalReport(null);
    setDiagnosis(null);
    setAiError(null);
    setResolvedPrevious(false);
    setShowHint(false);
    setTargetedAssessment(null);
    setAssessmentError(null);
    setAssessmentLoading(false);
  };

  const generateTargetedCheck = useCallback(
    async (
      execData: ExecutionResult | null,
      diagData: MistakeDiagnosis | null,
      sourceStr: string,
      langs: ExplanationLanguage[]
    ) => {
      if (!diagData || !sourceStr.trim()) return;
      setAssessmentLoading(true);
      setAssessmentError(null);
      try {
        const diagsList =
          execData?.universalReport?.diagnostics ||
          universalReport?.diagnostics ||
          execData?.diagnostics ||
          [];
        const res = await apiRequest<TargetedAssessment>('/api/studio/concept-check/generate', {
          method: 'POST',
          body: JSON.stringify({
            runId: execData?.runId || null,
            mistakeId: diagData.mistakeId || null,
            language,
            sourceCode: sourceStr,
            executionStatus: execData?.status || 'success',
            stdout: execData?.stdout || '',
            stderr: execData?.stderr || '',
            diagnostics: diagsList,
            explanationSummary: {
              conceptId: diagData.conceptId,
              conceptLabel: diagData.conceptLabel,
              observedIssue: diagData.observedIssue,
              whyItHappened: diagData.whyItHappened,
              likelyConceptGap: diagData.likelyConceptGap,
            },
            explanationLanguages: langs,
          }),
        });
        setTargetedAssessment(res);
      } catch (err) {
        setAssessmentError(
          err instanceof Error ? err.message : 'Unable to generate Targeted Concept Check.'
        );
      } finally {
        setAssessmentLoading(false);
      }
    },
    [language, universalReport]
  );

  const executeCode = async (analyzeAlways = false, codeOverride?: string) => {
    const activeSource = codeOverride ?? code;
    if (!activeSource.trim() || running) return;
    setRunning(true);
    setAiError(null);
    setResolvedPrevious(false);
    setShowHint(false);
    setTargetedAssessment(null);
    setAssessmentError(null);
    setAssessmentLoading(false);

    try {
      const res = await apiRequest<{
        execution: ExecutionResult;
        diagnosis: MistakeDiagnosis | null;
        aiError: string | null;
        resolvedPreviousMistake: boolean;
      }>('/api/studio/run', {
        method: 'POST',
        body: JSON.stringify({
          language,
          sourceCode: activeSource,
          stdin,
          analyzeAlways,
          explanationLanguages: explainLanguages,
          problemDescription,
          additionalRequirements,
          expectedOutput,
          testCases: additionalTests.map((tc) => ({
            label: tc.label,
            stdin: tc.stdin,
            expectedOutput: tc.expectedOutput,
          })),
          generateEdgeTests: Boolean(
            (problemDescription.trim() || additionalRequirements.trim()) && autoGenerateEdgeTests
          ),
        }),
      });
      setExecution(res.execution);
      if (res.execution.universalReport) {
        setUniversalReport(res.execution.universalReport);
      } else {
        setUniversalReport(null);
      }
      setDiagnosis(res.diagnosis);
      setActiveLangTab('all');
      setAiError(res.aiError);
      setResolvedPrevious(res.resolvedPreviousMistake);
      if (res.diagnosis) {
        void generateTargetedCheck(res.execution, res.diagnosis, activeSource, explainLanguages);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Execution failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleReExplainInSelected = async (nextLanguages?: ExplanationLanguage[]) => {
    const langs = nextLanguages || explainLanguages;
    if (!code.trim() || reExplaining || running) return;
    setReExplaining(true);
    setAiError(null);
    setTargetedAssessment(null);
    setAssessmentError(null);
    try {
      const res = await apiRequest<{ diagnosis: MistakeDiagnosis }>('/api/studio/explain', {
        method: 'POST',
        body: JSON.stringify({
          language,
          sourceCode: code,
          stdin,
          execution,
          explanationLanguages: langs,
        }),
      });
      setDiagnosis(res.diagnosis);
      setActiveLangTab('all');
      void generateTargetedCheck(execution, res.diagnosis, code, langs);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Could not generate explanation.');
    } finally {
      setReExplaining(false);
    }
  };

  const activeRuntimeInfo = useMemo(
    () => runtimes.find((r) => r.language === language) || null,
    [runtimes, language]
  );

  const localizedBlocks: LocalizedExplanationBlock[] = useMemo(() => {
    if (!diagnosis) return [];
    if (diagnosis.localizedExplanations && diagnosis.localizedExplanations.length > 0) {
      return diagnosis.localizedExplanations;
    }
    return [
      {
        language: diagnosis.explanationLanguages?.[0] || student.preferredLanguage || 'English',
        conceptLabel: diagnosis.conceptLabel,
        observedIssue: diagnosis.observedIssue,
        whyItHappened: diagnosis.whyItHappened,
        likelyConceptGap: diagnosis.likelyConceptGap,
        clarifyingQuestion: diagnosis.clarifyingQuestion,
        realLifeAnalogy: diagnosis.realLifeAnalogy,
        hint: diagnosis.hint,
      },
    ];
  }, [diagnosis, student.preferredLanguage]);

  const visibleBlocks = useMemo(() => {
    if (activeLangTab === 'all') return localizedBlocks;
    const match = localizedBlocks.filter((b) => b.language === activeLangTab);
    return match.length > 0 ? match : localizedBlocks;
  }, [localizedBlocks, activeLangTab]);

  const diagnosisHasLanguageChanges = useMemo(() => {
    if (!diagnosis) return false;
    const current = [...(diagnosis.explanationLanguages || [student.preferredLanguage])].sort();
    const target = [...explainLanguages].sort();
    return JSON.stringify(current) !== JSON.stringify(target);
  }, [diagnosis, explainLanguages, student.preferredLanguage]);

  if (showVisualizer) {
    return (
      <div className="max-w-[1600px] mx-auto p-3 sm:p-5">
        <VisualCodeThinking
          student={student}
          language={language}
          initialCode={code}
          initialStdin={stdin}
          defaultExplainLanguages={explainLanguages}
          onChangeCode={(nextCode) => setCode(nextCode)}
          onUnderstandMistake={(srcCode) => {
            setCode(srcCode);
            setShowVisualizer(false);
            executeCode(true, srcCode);
          }}
          onClose={() => setShowVisualizer(false)}
        />
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto p-4 sm:p-6 space-y-4">
      {/* Studio Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-white/85 dark:bg-[#111922]/85 backdrop-blur-md border border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="studioLang" className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.studio.runtime}
          </label>
          <select
            id="studioLang"
            value={language}
            onChange={(e) => handleLanguageChange(e.target.value as ProgrammingLanguage)}
            className="px-3 py-1.5 rounded-lg text-sm font-medium bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-700 focus:outline-none focus:border-cyan-500"
          >
            {PROGRAMMING_LANGUAGES.map((l) => {
              const rt = runtimes.find((r) => r.language === l.id);
              const suffix = rt
                ? rt.available
                  ? rt.version || l.runtime
                  : `${l.runtime} — Missing`
                : l.runtime;
              return (
                <option key={l.id} value={l.id}>
                  {l.label} ({suffix})
                </option>
              );
            })}
          </select>

          <button
            type="button"
            onClick={fetchRuntimes}
            disabled={loadingRuntimes}
            title="Re-scan installed compilers & runtimes"
            className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#182330] border border-slate-200 dark:border-slate-800 flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${loadingRuntimes ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Runtimes</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#182330] border border-slate-200 dark:border-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t.studio.resetStarter}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <MultiLanguagePicker
            selected={explainLanguages}
            onChange={setExplainLanguages}
            defaultLanguage={student.preferredLanguage}
            label="Explain in"
            compact
          />

          <button
            type="button"
            onClick={() => setShowVisualizer(true)}
            disabled={!code.trim()}
            title={
              ['python', 'c', 'cpp', 'java'].includes(language)
                ? `Open Visual Code Thinking to step through ${language.toUpperCase()} execution`
                : 'Visual Code Thinking supports Python, C, C++, and Java'
            }
            className="px-3.5 py-2 rounded-lg border border-cyan-500/45 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-700 dark:text-[#20D9D2] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Visualise Execution</span>
          </button>

          <button
            type="button"
            onClick={() => executeCode(true)}
            disabled={running || !code.trim()}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-cyan-500/60 text-xs font-medium flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
            <span>{t.studio.runExplain}</span>
          </button>

          <button
            type="button"
            onClick={() => executeCode(false)}
            disabled={running || !code.trim()}
            className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-medium flex items-center gap-2 disabled:opacity-50 whitespace-nowrap transition-colors cursor-pointer"
          >
            <Play className="w-4 h-4" />
            <span>{running ? t.studio.running : t.studio.runCode}</span>
          </button>
        </div>
      </div>

      {/* Main 2-Pane Workspace */}
      {!aiConfigured && (
        <GeminiQuickConnectBanner
          description="Sandbox code execution is ready. Connect your Gemini API key below (or in Profile & Settings / .env) to enable AI mistake diagnosis and concept explanations."
          onConnected={() => {
            setAiConfigured(true);
            setAiError(null);
          }}
        />
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-12 gap-4 sm:gap-5 items-start min-w-0">
        {/* Left Pane: Code Editor + Stdin + Output */}
        <div className="lg:col-span-7 space-y-4 min-w-0 max-w-full">
          <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-[#111922]/85 backdrop-blur-md">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono">
                  main.{PROGRAMMING_LANGUAGES.find((l) => l.id === language)?.extension || 'txt'}
                </span>
                {language === 'python' || universalReport || execution ? (() => {
                  const statuses = universalReport?.analysisStatuses;
                  const hasSyntaxErr = statuses
                    ? statuses.syntax.status === 'error'
                    : (universalReport?.diagnostics || []).some(
                        (d) =>
                          d.severity === 'error' &&
                          (d.category === 'Syntax Error' ||
                            d.category === 'Indentation Error' ||
                            d.category === 'Compilation Error')
                      );
                  const runtimeStatus = statuses?.runtime.status || (
                    !execution
                      ? 'not_run'
                      : execution.status === 'success'
                      ? 'passed'
                      : execution.status === 'timeout'
                      ? 'timeout'
                      : execution.status === 'missing_runtime'
                      ? 'missing_runtime'
                      : 'error'
                  );
                  const logicalStatus = statuses?.logical.status || (
                    (universalReport?.diagnostics || []).some(
                      (d) => d.category === 'Logical Error' && d.severity === 'error'
                    )
                      ? 'confirmed_error'
                      : (universalReport?.diagnostics || []).some(
                          (d) => d.category === 'Logical Error'
                        )
                      ? 'potential_issue'
                      : 'not_verified'
                  );
                  const logicalLabel =
                    statuses?.logical.label ||
                    (logicalStatus === 'confirmed_error'
                      ? 'CONFIRMED LOGICAL ERROR'
                      : logicalStatus === 'potential_issue'
                      ? 'POTENTIAL LOGICAL ISSUE'
                      : logicalStatus === 'verified'
                      ? 'Verified'
                      : 'LOGICAL ANALYSIS NOT VERIFIED');
                  return (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                          analyzingCode
                            ? 'bg-slate-500/10 border-slate-500/30 text-slate-500 dark:text-slate-400'
                            : hasSyntaxErr
                            ? 'bg-rose-500/12 border-rose-500/40 text-rose-600 dark:text-rose-300'
                            : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            analyzingCode
                              ? 'bg-slate-400 animate-pulse'
                              : hasSyntaxErr
                              ? 'bg-rose-500'
                              : 'bg-emerald-500'
                          }`}
                        />
                        <span>
                          Syntax: {analyzingCode ? 'Checking...' : hasSyntaxErr ? 'Errors' : 'Clean'}
                        </span>
                      </span>

                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                          runtimeStatus === 'not_run'
                            ? 'bg-slate-500/10 border-slate-500/30 text-slate-500 dark:text-slate-400'
                            : runtimeStatus === 'passed'
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-500/12 border-rose-500/40 text-rose-600 dark:text-rose-300'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            runtimeStatus === 'not_run'
                              ? 'bg-slate-400'
                              : runtimeStatus === 'passed'
                              ? 'bg-emerald-500'
                              : 'bg-rose-500'
                          }`}
                        />
                        <span>
                          Runtime:{' '}
                          {statuses?.runtime.label ||
                            (runtimeStatus === 'not_run'
                              ? 'Not Run'
                              : runtimeStatus === 'passed'
                              ? 'Exit 0'
                              : 'Error')}
                        </span>
                      </span>

                      <span
                        title={statuses?.logical.reason || ''}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                          logicalStatus === 'confirmed_error'
                            ? 'bg-rose-500/12 border-rose-500/40 text-rose-600 dark:text-rose-300'
                            : logicalStatus === 'potential_issue'
                            ? 'bg-amber-500/12 border-amber-500/40 text-amber-700 dark:text-amber-300'
                            : logicalStatus === 'verified'
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                            : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-700 dark:text-cyan-300'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            logicalStatus === 'confirmed_error'
                              ? 'bg-rose-500'
                              : logicalStatus === 'potential_issue'
                              ? 'bg-amber-500'
                              : logicalStatus === 'verified'
                              ? 'bg-emerald-500'
                              : 'bg-cyan-400'
                          }`}
                        />
                        <span>Logic: {logicalLabel}</span>
                      </span>
                    </div>
                  );
                })() : null}
              </div>
              <span>
                {t.studio.explanations}: {explainLanguages.join(' + ')}
              </span>
            </div>
            <div className="h-[340px] sm:h-[380px] overflow-hidden">
              <Editor
                height="100%"
                language={language === 'cpp' ? 'cpp' : language}
                value={code}
                onChange={(val) => {
                  setCode(val ?? '');
                  setQuickFixNotice(null);
                }}
                onMount={handleMonacoMount}
                options={{
                  fontSize: 13.5,
                  fontFamily: 'JetBrains Mono, ui-monospace, monospace',
                  minimap: { enabled: false },
                  scrollBeyondLastLine: false,
                  glyphMargin: true,
                  lineNumbers: 'on',
                  renderLineHighlight: 'all',
                  automaticLayout: true,
                  padding: { top: 10, bottom: 10 },
                  quickSuggestions: true,
                }}
              />
            </div>
          </div>

          {/* Live Quick-Fix Confirmation Notice */}
          {quickFixNotice && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{quickFixNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setQuickFixNotice(null)}
                className="text-[11px] underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Universal Intelligent Error Detection & Reporting Panel */}
          {universalReport && universalReport.diagnostics.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-[#111922]/90 backdrop-blur-md p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert
                    className={`w-4 h-4 ${
                      universalReport.summary.confirmedErrors > 0
                        ? 'text-rose-500'
                        : 'text-amber-500'
                    }`}
                  />
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Universal Intelligent Error Report &amp; Auto-Suggestion
                  </h2>
                </div>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  {universalReport.language.toUpperCase()} Analyzer
                </span>
              </div>

              {/* Report Summary Counters */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                {[
                  { label: 'Total Diagnostics', val: universalReport.summary.totalDiagnostics, tone: 'text-slate-900 dark:text-slate-100' },
                  { label: 'Confirmed Errors', val: universalReport.summary.confirmedErrors, tone: 'text-rose-600 dark:text-rose-300' },
                  { label: 'Potential Issues', val: universalReport.summary.potentialIssues, tone: 'text-sky-600 dark:text-sky-300' },
                  { label: 'Warnings', val: universalReport.summary.warnings, tone: 'text-amber-600 dark:text-amber-300' },
                  { label: 'Suggestions', val: universalReport.summary.suggestions, tone: 'text-cyan-600 dark:text-[#20D9D2]' },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                  >
                    <span className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                      {stat.label}
                    </span>
                    <span className={`font-mono font-bold tabular-nums ${stat.tone}`}>
                      {stat.val}
                    </span>
                  </div>
                ))}
              </div>

              {/* Filter Tabs when multiple diagnostics exist */}
              {universalReport.diagnostics.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {[
                    { id: 'all', label: `All (${universalReport.diagnostics.length})` },
                    { id: 'errors', label: `Confirmed Errors (${universalReport.summary.confirmedErrors})` },
                    {
                      id: 'warnings',
                      label: `Potential & Warnings (${
                        universalReport.summary.potentialIssues +
                        universalReport.summary.warnings +
                        universalReport.summary.suggestions
                      })`,
                    },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDiagFilter(tab.id as typeof diagFilter)}
                      className={`px-2.5 py-1 rounded-lg border font-medium cursor-pointer transition-colors ${
                        diagFilter === tab.id
                          ? 'bg-cyan-500/15 border-cyan-500/45 text-cyan-700 dark:text-[#20D9D2]'
                          : 'bg-slate-50 dark:bg-[#0B1117] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-3">
                {universalReport.diagnostics
                  .filter((d) => {
                    if (diagFilter === 'errors') return d.severity === 'error';
                    if (diagFilter === 'warnings') return d.severity !== 'error';
                    return true;
                  })
                  .map((diag) => (
                    <UniversalErrorDiagnosticCard
                      key={diag.id}
                      diagnostic={diag}
                      language={language}
                      sourceCode={code}
                      explanationLanguages={explainLanguages}
                      problemDescription={[problemDescription.trim(), additionalRequirements.trim()]
                        .filter(Boolean)
                        .join('\n')}
                      onJumpToLine={navigateToDiagnostic}
                      onApplyFix={applyQuickFixProposal}
                      onVisualiseExecution={
                        ['python', 'c', 'cpp', 'java'].includes(language)
                          ? () => setShowVisualizer(true)
                          : undefined
                      }
                      onTestAgain={() => void runLogicalAnalysisAndTests(code, language)}
                    />
                  ))}
              </div>
            </div>
          )}

          {/* Define Expected Behaviour Panel (Optional Logical Verification) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-[#111922]/85 backdrop-blur-md">
            <button
              type="button"
              onClick={() => setShowExpectedBehaviour((v) => !v)}
              className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                {showExpectedBehaviour ? (
                  <ChevronDown className="w-4 h-4 text-cyan-500" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-cyan-500" />
                )}
                <FlaskConical className="w-3.5 h-3.5 text-cyan-600 dark:text-[#20D9D2]" />
                <span>Define Expected Behaviour</span>
              </span>
              <span className="text-[11px] text-slate-400">
                {expectedOutput.trim() ||
                problemDescription.trim() ||
                additionalRequirements.trim() ||
                additionalTests.length > 0
                  ? `${[
                      problemDescription.trim() ? 'Spec' : '',
                      additionalRequirements.trim() ? 'Requirements' : '',
                      expectedOutput.trim() ? 'Expected Output' : '',
                      additionalTests.length > 0 ? `${additionalTests.length} Test(s)` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}`
                  : 'Optional · Detect logical mismatches'}
              </span>
            </button>
            {showExpectedBehaviour && (
              <div className="px-4 pb-4 pt-1 space-y-3 border-t border-slate-200/70 dark:border-slate-800/80 text-xs">
                <div className="space-y-1">
                  <label className="block font-medium text-slate-600 dark:text-slate-300">
                    1. What should your program do?
                  </label>
                  <textarea
                    value={problemDescription}
                    onChange={(e) => setProblemDescription(e.target.value)}
                    rows={2}
                    placeholder="e.g., Compute the average of all scores in the list scores..."
                    className="w-full p-2.5 rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800 text-xs focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block font-medium text-slate-600 dark:text-slate-300">
                      2. Expected output (optional)
                    </label>
                    <input
                      type="text"
                      value={expectedOutput}
                      onChange={(e) => setExpectedOutput(e.target.value)}
                      placeholder="e.g., 86.6 or Average: 86.6"
                      className="w-full px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800 font-mono text-xs focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block font-medium text-slate-600 dark:text-slate-300">
                      3. Test inputs (optional stdin)
                    </label>
                    <input
                      type="text"
                      value={stdin}
                      onChange={(e) => setStdin(e.target.value)}
                      placeholder="Optional single-line or custom stdin below..."
                      className="w-full px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800 font-mono text-xs focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block font-medium text-slate-600 dark:text-slate-300">
                    4. Additional requirements (optional)
                  </label>
                  <textarea
                    value={additionalRequirements}
                    onChange={(e) => setAdditionalRequirements(e.target.value)}
                    rows={2}
                    placeholder="e.g., Must handle empty lists without error; passing marks >= 35..."
                    className="w-full p-2.5 rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800 text-xs focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="font-medium text-slate-600 dark:text-slate-300">
                      5. Additional test cases (optional)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setAdditionalTests((prev) => [
                          ...prev,
                          {
                            id: String(Date.now() + prev.length),
                            label: `Test Case ${prev.length + 1}`,
                            stdin: '',
                            expectedOutput: '',
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-[#20D9D2] hover:bg-cyan-500/20 font-medium cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Test Case</span>
                    </button>
                  </div>

                  {additionalTests.map((tc, idx) => (
                    <div
                      key={tc.id}
                      className="grid sm:grid-cols-12 gap-2 items-center p-2 rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800"
                    >
                      <input
                        type="text"
                        value={tc.label}
                        onChange={(e) =>
                          setAdditionalTests((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row))
                          )
                        }
                        placeholder="Label"
                        className="sm:col-span-3 px-2 py-1.5 rounded bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-700 text-xs"
                      />
                      <input
                        type="text"
                        value={tc.stdin}
                        onChange={(e) =>
                          setAdditionalTests((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, stdin: e.target.value } : row))
                          )
                        }
                        placeholder="stdin input"
                        className="sm:col-span-4 px-2 py-1.5 rounded bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-700 font-mono text-xs"
                      />
                      <input
                        type="text"
                        value={tc.expectedOutput}
                        onChange={(e) =>
                          setAdditionalTests((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, expectedOutput: e.target.value } : row
                            )
                          )
                        }
                        placeholder="Expected output"
                        className="sm:col-span-4 px-2 py-1.5 rounded bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-700 font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setAdditionalTests((prev) => prev.filter((_, i) => i !== idx))
                        }
                        title="Remove test case"
                        className="sm:col-span-1 p-1.5 text-slate-400 hover:text-rose-500 flex justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoGenerateEdgeTests}
                      onChange={(e) => setAutoGenerateEdgeTests(e.target.checked)}
                      className="rounded border-slate-600 text-cyan-500 focus:ring-cyan-500"
                    />
                    <span>Generate &amp; run edge-case tests when problem description is provided</span>
                  </label>

                  <button
                    type="button"
                    disabled={runningLogicAnalysis || running || !code.trim()}
                    onClick={() => void runLogicalAnalysisAndTests(code, language)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    <span>{runningLogicAnalysis ? 'Analysing Logic...' : 'Analyse Logic & Run Tests'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Custom Stdin Panel */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-[#111922]/85 backdrop-blur-md">
            <button
              type="button"
              onClick={() => setShowStdin((v) => !v)}
              className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                {showStdin ? (
                  <ChevronDown className="w-4 h-4" />
                ) : (
                  <ChevronRight className="w-4 h-4" />
                )}
                <span>{t.studio.customStdin}</span>
              </span>
              <span className="text-slate-400">
                {stdin.trim() ? `${stdin.split('\n').length} line(s)` : t.studio.optional}
              </span>
            </button>
            {showStdin && (
              <div className="px-4 pb-3.5">
                <textarea
                  value={stdin}
                  onChange={(e) => setStdin(e.target.value)}
                  rows={3}
                  placeholder="Enter lines passed to input() / scanf() / stdin..."
                  className="w-full p-2.5 rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800 font-mono text-xs focus:outline-none focus:border-cyan-500"
                />
              </div>
            )}
          </div>

          {/* Execution Output & Diagnostics Panel */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-[#111922]/85 backdrop-blur-md p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-slate-400" />
                <h2 className="font-display text-sm font-semibold">{t.studio.outputDiagnostics}</h2>
              </div>
              {execution && (
                <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
                  <span
                    className={`flex items-center gap-1.5 font-sans font-medium ${
                      execution.status === 'success'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : execution.status === 'timeout' || execution.status === 'missing_runtime'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {execution.status === 'success' ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : execution.status === 'timeout' || execution.status === 'missing_runtime' ? (
                      <AlertTriangle className="w-3.5 h-3.5" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {execution.status === 'success'
                        ? t.studio.executedSuccess
                        : execution.status === 'compile_error'
                        ? t.studio.compileError
                        : execution.status === 'timeout'
                        ? t.studio.timedOut
                        : execution.status === 'missing_runtime'
                        ? 'Compiler / Runtime Missing'
                        : t.studio.runtimeError}
                    </span>
                  </span>
                  {execution.exitCode !== null && (
                    <span className="text-slate-500 dark:text-slate-400">
                      exit {execution.exitCode}
                    </span>
                  )}
                  <span className="text-slate-400">{execution.durationMs} ms</span>
                </div>
              )}
            </div>

            {activeRuntimeInfo && !activeRuntimeInfo.available && (
              <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 space-y-1.5">
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{activeRuntimeInfo.label} compiler/runtime is not installed on this machine</span>
                </div>
                {activeRuntimeInfo.installGuide && <p>{activeRuntimeInfo.installGuide}</p>}
                {activeRuntimeInfo.installCommand && (
                  <pre className="p-2 rounded bg-slate-900 text-cyan-200 font-mono text-[11px] overflow-x-auto">
                    {activeRuntimeInfo.installCommand}
                  </pre>
                )}
              </div>
            )}

            {!execution ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                {t.studio.emptyPrompt}
              </p>
            ) : (
              <div className="space-y-3">
                {resolvedPrevious && (
                  <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Previous mistake resolved independently! Your Mistake History has been
                      updated.
                    </span>
                  </div>
                )}

                {execution.stdout && (
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      stdout
                    </div>
                    <pre className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800 font-mono text-xs overflow-x-auto whitespace-pre-wrap">
                      {execution.stdout}
                    </pre>
                  </div>
                )}

                {execution.stderr && (!universalReport || universalReport.diagnostics.length === 0) && (
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-rose-600 dark:text-rose-400">
                      stderr / compiler output
                    </div>
                    <pre className="p-3 rounded-lg bg-rose-500/5 border border-rose-500/25 font-mono text-xs text-rose-700 dark:text-rose-300 overflow-x-auto whitespace-pre-wrap">
                      {execution.stderr}
                    </pre>
                  </div>
                )}

                {!execution.stdout && !execution.stderr && (
                  <p className="text-xs font-mono text-slate-400">(Program produced no output)</p>
                )}

                {execution.testResults && execution.testResults.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                      <span className="flex items-center gap-1.5">
                        <FlaskConical className="w-3.5 h-3.5 text-cyan-500" />
                        <span>Logical Test Cases &amp; Edge Verification</span>
                      </span>
                      <span className="font-mono text-[11px]">
                        {execution.testResults.filter((t) => t.passed).length}/
                        {execution.testResults.length} Passed
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {execution.testResults.map((tr, i) => (
                        <div
                          key={`${tr.label}-${i}`}
                          className={`p-2.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                            tr.passed
                              ? 'bg-emerald-500/8 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                              : 'bg-rose-500/8 border-rose-500/30 text-rose-800 dark:text-rose-200'
                          }`}
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="font-semibold flex items-center gap-1.5">
                              {tr.passed ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                              )}
                              <span>{tr.label}</span>
                              {tr.category && (
                                <span className="px-1.5 py-0.2 rounded bg-black/10 dark:bg-white/10 font-mono text-[10px]">
                                  {tr.category}
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[11px] opacity-90">
                              Input: {tr.stdin ? JSON.stringify(tr.stdin) : '(none)'} · Expected:{' '}
                              {JSON.stringify(tr.expectedOutput)} · Actual:{' '}
                              {JSON.stringify(tr.actualOutput)}
                            </div>
                          </div>
                          <span className="font-mono font-semibold text-[11px]">
                            {tr.passed ? 'PASS' : 'MISMATCH'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(!universalReport || universalReport.diagnostics.length === 0) &&
                  execution.diagnostics.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Static & Parser Evidence ({execution.astSummary})
                      </div>
                      <div className="space-y-1">
                        {execution.diagnostics.map((d, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => navigateToDiagnostic(d.line, d.column)}
                            title={d.line ? `Click to jump to Line ${d.line}` : undefined}
                            className="w-full text-left text-xs font-mono px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800 hover:border-cyan-500/50 flex items-start gap-2 cursor-pointer transition-colors"
                          >
                            <span className="text-cyan-600 dark:text-cyan-400 shrink-0">
                              {d.line ? `L${d.line}${d.column ? `:${d.column}` : ''}` : '—'}
                            </span>
                            <span className="text-slate-700 dark:text-slate-300">
                              {d.type}: {d.message}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
              </div>
            )}
          </div>
        </div>

        {/* Right Pane: AI Concept Analysis & Targeted Check */}
        <div className="lg:col-span-5 space-y-4 min-w-0 max-w-full">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/85 dark:bg-[#111922]/85 backdrop-blur-md p-5 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                <h2 className="font-display text-base font-semibold">
                  {t.studio.conceptAnalysis}
                </h2>
              </div>
              {diagnosis && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {diagnosis.confidence === 'high'
                    ? 'High confidence'
                    : diagnosis.confidence === 'moderate'
                    ? 'Likely concept gap'
                    : 'Exploratory diagnosis'}
                </span>
              )}
            </div>

            {/* Live Multi-Language Selection right inside the Concept Analysis Pane */}
            <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#0D141C]/90 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
              <MultiLanguagePicker
                selected={explainLanguages}
                onChange={setExplainLanguages}
                defaultLanguage={student.preferredLanguage}
                label="Explanation Languages"
              />
              {diagnosis && (
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-800/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {diagnosisHasLanguageChanges
                      ? 'Language selection updated — re-explain now:'
                      : 'Showing explanation in selected languages'}
                  </span>
                  <button
                    type="button"
                    disabled={reExplaining || running}
                    onClick={() => handleReExplainInSelected()}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                      diagnosisHasLanguageChanges
                        ? 'bg-cyan-600 hover:bg-cyan-500 text-white shadow-xs'
                        : 'bg-slate-200/80 dark:bg-[#182330] text-slate-700 dark:text-slate-200 hover:bg-cyan-500/20'
                    }`}
                  >
                    <RefreshCw className={`w-3 h-3 ${reExplaining ? 'animate-spin' : ''}`} />
                    <span>
                      {reExplaining
                        ? 'Explaining...'
                        : `Explain in ${explainLanguages.length} ${
                            explainLanguages.length === 1 ? 'Language' : 'Languages'
                          }`}
                    </span>
                  </button>
                </div>
              )}
            </div>

            {(running || reExplaining) && (
              <div className="py-10 text-center space-y-2">
                <div className="w-6 h-6 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Generating explanation in {explainLanguages.join(', ')}...
                </p>
              </div>
            )}

            {!running && !reExplaining && aiError && (
              <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 space-y-1">
                <div className="font-semibold">AI Analysis Unavailable</div>
                <p>{aiError}</p>
              </div>
            )}

            {!running && !reExplaining && !diagnosis && !aiError && (
              <div className="py-6 space-y-3 text-sm text-slate-600 dark:text-slate-400">
                <p>
                  Select one or multiple languages above, then run your code to get an
                  evidence-grounded explanation in every language you chose.
                </p>
                <ul className="text-xs space-y-1.5 text-slate-500 dark:text-slate-400">
                  <li>1. Inspects stdout, stderr, and AST/compiler evidence.</li>
                  <li>2. Explains the underlying concept in {explainLanguages.join(', ')}.</li>
                  <li>3. Connects a relatable analogy and visual trace.</li>
                  <li>4. Asks a targeted question before you fix your code.</li>
                </ul>
              </div>
            )}

            {!running && !reExplaining && diagnosis && (
              <div className="space-y-5">
                {/* Multi-language view tabs when >1 language */}
                {localizedBlocks.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setActiveLangTab('all')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        activeLangTab === 'all'
                          ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/40'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      All ({localizedBlocks.length})
                    </button>
                    {localizedBlocks.map((block) => {
                      const meta = EXPLANATION_LANGUAGES.find((l) => l.id === block.language);
                      return (
                        <button
                          key={block.language}
                          type="button"
                          onClick={() => setActiveLangTab(block.language)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                            activeLangTab === block.language
                              ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/40'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {meta?.nativeLabel || block.language}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Localized Explanation Cards */}
                <div className="space-y-4">
                  {visibleBlocks.map((block) => {
                    const meta = EXPLANATION_LANGUAGES.find((l) => l.id === block.language);
                    return (
                      <div
                        key={block.language}
                        className="p-4 rounded-xl bg-slate-50/70 dark:bg-[#0D141C]/80 border border-slate-200/80 dark:border-slate-800 space-y-4"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs text-cyan-600 dark:text-cyan-400 font-medium">
                            {diagnosis.category} · {block.conceptLabel}
                          </div>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-cyan-500/12 border border-cyan-500/30 text-[11px] font-medium text-cyan-700 dark:text-cyan-300">
                            <Globe2 className="w-3 h-3" />
                            <span>{meta?.nativeLabel || block.language}</span>
                          </span>
                        </div>

                        <div className="p-3 rounded-lg bg-white/80 dark:bg-[#111922]/90 border border-slate-200 dark:border-slate-800 space-y-1">
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            Observed Issue
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {block.observedIssue}
                          </p>
                        </div>

                        <div className="space-y-1">
                          <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                            Why It Happened ({block.likelyConceptGap})
                          </h3>
                          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                            {block.whyItHappened}
                          </p>
                        </div>

                        {block.clarifyingQuestion && (
                          <div className="p-3 rounded-lg bg-amber-500/8 border border-amber-500/25 space-y-1">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                              <HelpCircle className="w-3.5 h-3.5" />
                              <span>Quick Check on Your Intent</span>
                            </div>
                            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                              {block.clarifyingQuestion}
                            </p>
                          </div>
                        )}

                        <div className="p-3 rounded-lg bg-white/80 dark:bg-[#111922]/90 border border-slate-200 dark:border-slate-800 space-y-1">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300">
                            <Lightbulb className="w-3.5 h-3.5" />
                            <span>Real-Life Analogy</span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {block.realLifeAnalogy}
                          </p>
                        </div>

                        {showHint && (
                          <div className="p-3 rounded-lg bg-cyan-500/8 border border-cyan-500/25 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                            <span className="font-semibold text-cyan-700 dark:text-cyan-300">
                              Hint:{' '}
                            </span>
                            {block.hint}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Hint Toggle */}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowHint((v) => !v)}
                    className="text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                  >
                    {showHint ? 'Hide Hints' : 'Need a Hint to Fix Your Code?'}
                  </button>
                </div>

                {/* Visual Execution Trace */}
                {diagnosis.visualTrace && diagnosis.visualTrace.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Execution Trace
                    </h3>
                    <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                      {diagnosis.visualTrace.map((traceStep, idx) => (
                        <div key={idx} className="p-2.5 flex items-start gap-2.5">
                          <span className="font-mono tabular-nums text-cyan-600 dark:text-cyan-400 shrink-0">
                            #{traceStep.stepNumber}
                            {traceStep.line ? ` L${traceStep.line}` : ''}
                          </span>
                          <div className="space-y-0.5 min-w-0">
                            <div className="font-mono text-slate-800 dark:text-slate-200 break-words">
                              {traceStep.stateSummary}
                            </div>
                            <div className="text-slate-500 dark:text-slate-400">{traceStep.note}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* AI-Powered Targeted Concept Check (1-5 dynamic questions) */}
                <TargetedConceptCheck
                  assessment={targetedAssessment}
                  loading={assessmentLoading}
                  error={assessmentError}
                  onRetryGenerate={() =>
                    void generateTargetedCheck(execution, diagnosis, code, explainLanguages)
                  }
                  onAssessmentUpdated={setTargetedAssessment}
                  onNavigate={onNavigate}
                  onStartMentorTopic={onStartMentorTopic}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
