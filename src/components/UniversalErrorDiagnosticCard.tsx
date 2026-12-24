import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  MapPin,
  Play,
  RotateCw,
  Sparkles,
  Terminal,
  Wrench,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  DiagnosticAiExplanationBlock,
  ExplanationLanguage,
  ProgrammingLanguage,
  QuickFixProposal,
  UniversalDiagnostic,
} from '../types';

interface UniversalErrorDiagnosticCardProps {
  diagnostic: UniversalDiagnostic;
  language: ProgrammingLanguage;
  sourceCode: string;
  explanationLanguages: ExplanationLanguage[];
  problemDescription?: string;
  onJumpToLine: (
    line: number | null,
    column: number | null,
    endColumn?: number | null
  ) => void;
  onApplyFix: (fix: QuickFixProposal) => void;
  onVisualiseExecution?: () => void;
  onTestAgain?: () => void;
}

const SOURCE_LABELS: Record<string, string> = {
  python_parser: 'ACTUAL PYTHON PARSER EVIDENCE',
  static_analyzer: 'STATIC & SYMBOL ANALYSIS EVIDENCE',
  runtime_evidence: 'ACTUAL RUNTIME EVIDENCE',
  compiler_evidence: 'ACTUAL COMPILER / RUNTIME EVIDENCE',
  security_quality: 'CODE QUALITY & SECURITY EVIDENCE',
};

const SEVERITY_BADGES: Record<
  UniversalDiagnostic['severity'],
  { label: string; cls: string; borderCls: string }
> = {
  error: {
    label: 'Confirmed Error',
    cls: 'bg-rose-500/15 border-rose-500/40 text-rose-600 dark:text-rose-300',
    borderCls: 'border-rose-500/35',
  },
  potential_issue: {
    label: 'Potential Logical Issue',
    cls: 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300',
    borderCls: 'border-amber-500/35',
  },
  warning: {
    label: 'Warning',
    cls: 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300',
    borderCls: 'border-amber-500/35',
  },
  suggestion: {
    label: 'Suggestion',
    cls: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-700 dark:text-cyan-300',
    borderCls: 'border-cyan-500/35',
  },
};

export const UniversalErrorDiagnosticCard: React.FC<
  UniversalErrorDiagnosticCardProps
> = ({
  diagnostic,
  language,
  sourceCode,
  explanationLanguages,
  problemDescription,
  onJumpToLine,
  onApplyFix,
  onVisualiseExecution,
  onTestAgain,
}) => {
  const [pendingFixPreview, setPendingFixPreview] = useState<QuickFixProposal | null>(null);
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [explanations, setExplanations] = useState<DiagnosticAiExplanationBlock[]>([]);

  const sevMeta = SEVERITY_BADGES[diagnostic.severity] || SEVERITY_BADGES.error;
  const statusLabel = diagnostic.statusBadge || sevMeta.label;
  const isWarningStyle = diagnostic.severity === 'warning' || diagnostic.severity === 'potential_issue';
  const isLogical = /logical|mismatch/i.test(`${diagnostic.category} ${diagnostic.errorType}`);

  const handleExplain = async () => {
    if (explaining) return;
    setExplaining(true);
    setAiError(null);
    try {
      const res = await apiRequest<{ explanations: DiagnosticAiExplanationBlock[] }>(
        '/api/studio/explain-diagnostic',
        {
          method: 'POST',
          body: JSON.stringify({
            language,
            sourceCode,
            diagnostic,
            problemDescription: problemDescription || '',
            explanationLanguages,
          }),
        }
      );
      setExplanations(res.explanations || []);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to generate explanation right now.');
    } finally {
      setExplaining(false);
    }
  };

  const isInputOrEnvError =
    diagnostic.category === 'Input Handling Error' ||
    diagnostic.category === 'Execution Environment Error' ||
    diagnostic.category === 'MISSING_STANDARD_INPUT';

  return (
    <div
      className={`p-4 rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/95 border ${sevMeta.borderCls} space-y-3 text-xs transition-all`}
    >
      {/* Header Row: 1. Error Type, 2. Severity Badge, 3. Clickable Location */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {isWarningStyle ? (
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
          ) : (
            <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
          )}
          <span className="text-slate-500 dark:text-slate-400 font-medium">Error Type:</span>
          <span
            className={`font-semibold ${
              isWarningStyle
                ? 'text-amber-600 dark:text-amber-300'
                : 'text-rose-600 dark:text-rose-300'
            }`}
          >
            {isInputOrEnvError && !diagnostic.errorType.includes(diagnostic.category)
              ? `${diagnostic.category} · ${diagnostic.errorType}`
              : diagnostic.errorType}
          </span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${sevMeta.cls}`}>
            {statusLabel}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onJumpToLine(diagnostic.line, diagnostic.column, diagnostic.endColumn)}
          disabled={!diagnostic.line}
          title={diagnostic.line ? `Jump to Line ${diagnostic.line}` : 'Location unavailable'}
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-cyan-500/12 border border-cyan-500/35 font-mono text-[11px] text-cyan-700 dark:text-[#20D9D2] hover:bg-cyan-500/20 disabled:opacity-50 cursor-pointer disabled:cursor-default"
        >
          <MapPin className="w-3 h-3" />
          <span>
            {diagnostic.line
              ? `Location: Line ${diagnostic.line}${
                  diagnostic.column ? `, Col ${diagnostic.column}` : ''
                }`
              : 'Location: Not available'}
          </span>
        </button>
      </div>

      {/* 4. Actual Parser / Compiler / Runtime Evidence */}
      <div className="p-2.5 rounded-lg bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 space-y-1">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {SOURCE_LABELS[diagnostic.source] || 'DIAGNOSTIC EVIDENCE'}
        </div>
        <div
          className={`font-mono ${
            isWarningStyle
              ? 'text-amber-700 dark:text-amber-300'
              : 'text-rose-600 dark:text-rose-300'
          } break-words`}
        >
          {diagnostic.actualEvidence}
        </div>
        {diagnostic.codeLine && (
          <pre className="pt-1 font-mono text-[11.5px] text-slate-800 dark:text-slate-200 overflow-x-auto">
            {diagnostic.line ? `L${diagnostic.line}: ` : ''}
            {diagnostic.codeLine}
          </pre>
        )}
      </div>

      {/* Expected vs Actual Behaviour / Output comparison when available */}
      {(diagnostic.actualOutput != null ||
        diagnostic.expectedOutput != null ||
        diagnostic.actualBehaviour != null ||
        diagnostic.expectedBehaviour != null) && (
        <div className="grid sm:grid-cols-2 gap-2 font-mono text-[11px]">
          <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 space-y-0.5">
            <div className="text-[10px] uppercase tracking-wider text-emerald-700 dark:text-emerald-300 font-semibold">
              Expected Behaviour
            </div>
            <div className="text-emerald-800 dark:text-emerald-200 break-words whitespace-pre-wrap">
              {diagnostic.expectedBehaviour || diagnostic.expectedOutput || '(not provided)'}
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 space-y-0.5">
            <div className="text-[10px] uppercase tracking-wider text-rose-600 dark:text-rose-300 font-semibold">
              Actual Behaviour
            </div>
            <div className="text-rose-700 dark:text-rose-200 break-words whitespace-pre-wrap">
              {diagnostic.actualBehaviour || diagnostic.actualOutput || '(empty)'}
            </div>
          </div>
        </div>
      )}

      {/* 5. Incorrect Token/Expression -> 6. Suggested Correction & 7. Confidence */}
      <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0">
        {isInputOrEnvError ? (
          <div className="px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 font-mono max-w-full break-words">
            <span className="text-slate-500 dark:text-slate-400">Code Status: </span>
            <span className="font-semibold text-amber-700 dark:text-amber-300">
              {diagnostic.statusBadge || 'Valid input statement — environment / stdin issue'}
            </span>
          </div>
        ) : (
          <div className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 font-mono max-w-full break-words">
            <span className="text-slate-500 dark:text-slate-400">
              {isLogical ? 'Actual Expression: ' : 'Incorrect Token / Expr: '}
            </span>
            <span className="font-semibold text-rose-600 dark:text-rose-300">
              {diagnostic.incorrectToken || 'Not available'}
            </span>
          </div>
        )}

        <ArrowRight className="hidden sm:block w-3.5 h-3.5 text-slate-400 shrink-0" />

        <div className="px-2.5 py-1.5 rounded-lg bg-emerald-500/12 border border-emerald-500/35 font-mono max-w-full break-words">
          <span className="text-slate-500 dark:text-slate-400">
            {isInputOrEnvError ? 'Suggested Solution: ' : 'Suggested Correction: '}
          </span>
          <span className="font-semibold text-emerald-700 dark:text-emerald-300">
            {diagnostic.suggestedCorrection ||
              (isLogical
                ? 'Requires expected behaviour to determine exact fix'
                : 'Unable to determine')}
          </span>
          {typeof diagnostic.confidence === 'number' && (
            <span className="ml-1.5 text-[10px] opacity-80">
              ({Math.round(diagnostic.confidence * 100)}%)
            </span>
          )}
        </div>
      </div>

      {/* 8. Contextual Analysis */}
      <div className="space-y-1">
        <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
          Contextual Analysis:
        </div>
        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
          {diagnostic.contextualAnalysis}
        </p>
      </div>

      {/* Multiple Alternative Suggestions when applicable */}
      {diagnostic.alternatives.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Alternatives:</span>
          {diagnostic.alternatives.slice(1).map((alt, i) => (
            <button
              key={`${alt.replacement}-${i}`}
              type="button"
              onClick={() => {
                if (alt.quickFix) {
                  setPendingFixPreview(alt.quickFix);
                }
              }}
              title={alt.reason}
              className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 hover:border-cyan-500 font-mono text-[11px] text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              {alt.replacement} ({Math.round(alt.confidence * 100)}%)
            </button>
          ))}
        </div>
      )}

      {/* Before / After Approval Diff Preview for Quick Fix */}
      {pendingFixPreview && (
        <div className="p-3 rounded-lg bg-white dark:bg-[#111922] border border-emerald-500/45 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-600 dark:text-emerald-300">
            <span>Review Proposed Code Change (Line {pendingFixPreview.line})</span>
            <span className="font-mono text-slate-400">{pendingFixPreview.title}</span>
          </div>
          <div className="grid sm:grid-cols-2 gap-2 font-mono text-[11px]">
            <div className="p-2 rounded bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 overflow-x-auto">
              <div className="text-[10px] uppercase opacity-75 mb-0.5">Before</div>
              <pre>{pendingFixPreview.beforeCode}</pre>
            </div>
            <div className="p-2 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 overflow-x-auto">
              <div className="text-[10px] uppercase opacity-75 mb-0.5">After</div>
              <pre>{pendingFixPreview.afterCode}</pre>
            </div>
          </div>
          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => {
                onApplyFix(pendingFixPreview);
                setPendingFixPreview(null);
              }}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Confirm &amp; Apply Change</span>
            </button>
            <button
              type="button"
              onClick={() => setPendingFixPreview(null)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* 9, 10, 11. Action Buttons Row */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {diagnostic.quickFix && !pendingFixPreview && (
          <button
            type="button"
            onClick={() => setPendingFixPreview(diagnostic.quickFix)}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>Apply Suggested Fix</span>
          </button>
        )}

        <button
          type="button"
          onClick={handleExplain}
          disabled={explaining}
          className="px-3 py-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-700 dark:text-[#20D9D2] text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{explaining ? 'Generating AI Explanation...' : 'Explain Error (Gemini)'}</span>
        </button>

        {diagnostic.line && (
          <button
            type="button"
            onClick={() => onJumpToLine(diagnostic.line, diagnostic.column, diagnostic.endColumn)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-cyan-500/50 text-slate-600 dark:text-slate-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <MapPin className="w-3 h-3" />
            <span>Jump to Line</span>
          </button>
        )}

        {onVisualiseExecution && ['python', 'c', 'cpp', 'java'].includes(language) && (
          <button
            type="button"
            onClick={onVisualiseExecution}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-cyan-500/50 text-slate-600 dark:text-slate-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Play className="w-3 h-3" />
            <span>Visualise Execution</span>
          </button>
        )}

        {onTestAgain && (
          <button
            type="button"
            onClick={onTestAgain}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-cyan-500/50 text-slate-600 dark:text-slate-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCw className="w-3 h-3" />
            <span>Test Again</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setShowTechDetails((v) => !v)}
          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 text-xs font-medium flex items-center gap-1 cursor-pointer ml-auto"
        >
          <Terminal className="w-3 h-3" />
          <span>View Technical Details</span>
          {showTechDetails ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" />
          )}
        </button>
      </div>

      {/* Expandable Technical Details */}
      {showTechDetails && (
        <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-[#080C11] border border-slate-200 dark:border-slate-800 space-y-1.5">
          <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
            Category: {diagnostic.category} · Source: {diagnostic.source} · Priority: P
            {diagnostic.priority}
          </div>
          <pre className="font-mono text-[11px] text-slate-700 dark:text-slate-300 overflow-x-auto whitespace-pre-wrap">
            {diagnostic.technicalDetails || diagnostic.actualEvidence}
          </pre>
        </div>
      )}

      {/* Gemini 5-Point Explanation */}
      {aiError && (
        <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
          {aiError}
        </div>
      )}

      {explanations.length > 0 && (
        <div className="p-3 rounded-lg bg-cyan-500/8 border border-cyan-500/30 space-y-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-cyan-700 dark:text-cyan-300">
            AI Diagnostic Explanation (Grounded on Verified Evidence)
          </div>
          {explanations.map((exp, idx) => (
            <div key={`${exp.language}-${idx}`} className="space-y-1.5 text-xs">
              <div className="font-semibold text-cyan-700 dark:text-[#20D9D2]">
                {exp.language}
              </div>
              <p className="text-slate-700 dark:text-slate-200">
                <span className="font-semibold">
                  {isLogical ? '1. What is wrong with the logic: ' : '1. What is wrong: '}
                </span>
                {exp.whatIsWrong}
              </p>
              <p className="text-slate-600 dark:text-slate-300">
                <span className="font-semibold">
                  {isLogical ? '2. Why it produces the actual behaviour: ' : '2. Why it happened: '}
                </span>
                {exp.whyItHappened}
              </p>
              {exp.whatShouldHappenInstead && (
                <p className="text-slate-600 dark:text-slate-300">
                  <span className="font-semibold">3. What should happen instead: </span>
                  {exp.whatShouldHappenInstead}
                </p>
              )}
              <p className="text-slate-600 dark:text-slate-300">
                <span className="font-semibold">
                  {exp.whatShouldHappenInstead ? '4. Programming concept involved: ' : '3. Concept involved: '}
                </span>
                {exp.conceptInvolved}
              </p>
              <p className="text-slate-600 dark:text-slate-300">
                <span className="font-semibold">
                  {exp.whatShouldHappenInstead
                    ? '5. How to correct the logic: '
                    : isLogical
                    ? '4. How to correct it: '
                    : '4. How to fix: '}
                </span>
                {exp.howToFix}
              </p>
              <p className="text-slate-600 dark:text-slate-300">
                <span className="font-semibold">
                  {exp.whatShouldHappenInstead
                    ? '6. How to avoid this type of mistake: '
                    : '5. How to avoid repeating it: '}
                </span>
                {exp.howToAvoid}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
