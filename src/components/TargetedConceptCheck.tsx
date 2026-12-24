import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  HelpCircle,
  Lightbulb,
  RefreshCw,
  Sparkles,
  Target,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  AppView,
  TargetedAssessment,
  TargetedAssessmentQuestion,
  TargetedAssessmentSummary,
  TargetedQuestionAnswerResponse,
  TargetedQuestionType,
} from '../types';

interface TargetedConceptCheckProps {
  assessment: TargetedAssessment | null;
  loading: boolean;
  error: string | null;
  onRetryGenerate: () => void;
  onAssessmentUpdated: (next: TargetedAssessment) => void;
  onNavigate?: (view: AppView) => void;
  onStartMentorTopic?: (topic: string) => void;
}

const QUESTION_TYPE_LABELS: Record<TargetedQuestionType, string> = {
  multiple_choice: 'Multiple Choice',
  predict_output: 'Predict Output',
  identify_error: 'Identify Error',
  conceptual: 'Conceptual',
  code_completion: 'Code Completion',
};

const DIFFICULTY_STYLES: Record<string, string> = {
  beginner: 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300',
  intermediate: 'bg-cyan-500/12 border-cyan-500/30 text-cyan-700 dark:text-cyan-300',
  advanced: 'bg-violet-500/12 border-violet-500/30 text-violet-700 dark:text-violet-300',
};

export const TargetedConceptCheck: React.FC<TargetedConceptCheckProps> = ({
  assessment,
  loading,
  error,
  onRetryGenerate,
  onAssessmentUpdated,
  onNavigate,
  onStartMentorTopic,
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOptionIndex, setSelectedOptionIndex] = useState<number | null>(null);
  const [textAnswer, setTextAnswer] = useState('');
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [completingAssessment, setCompletingAssessment] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [showingResults, setShowingResults] = useState(false);

  // Reset UI navigation whenever a new assessment is generated
  useEffect(() => {
    setCurrentIndex(0);
    setSelectedOptionIndex(null);
    setTextAnswer('');
    setRevealedHints({});
    setLocalError(null);
    setShowingResults(Boolean(assessment?.summary));
  }, [assessment?.assessmentId]);

  const questions = assessment?.questions || [];
  const activeQuestion: TargetedAssessmentQuestion | null = questions[currentIndex] || null;

  // Sync draft selection when switching between questions
  useEffect(() => {
    if (!activeQuestion) return;
    setLocalError(null);
    if (activeQuestion.answered) {
      setSelectedOptionIndex(activeQuestion.submittedIndex);
      setTextAnswer(activeQuestion.submittedAnswer || '');
    } else {
      setSelectedOptionIndex(null);
      setTextAnswer('');
    }
  }, [activeQuestion?.id, activeQuestion?.answered]);

  const answeredCount = useMemo(
    () => questions.filter((q) => q.answered).length,
    [questions]
  );
  const allAnswered = questions.length > 0 && answeredCount === questions.length;
  const progressPct =
    questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

  const handleSelectQuestion = (idx: number) => {
    if (idx < 0 || idx >= questions.length) return;
    setShowingResults(false);
    setCurrentIndex(idx);
  };

  const handleSubmitCurrent = async () => {
    if (!assessment || !activeQuestion || activeQuestion.answered || submittingAnswer) return;
    const isChoice = activeQuestion.options.length >= 2;
    if (isChoice && selectedOptionIndex === null) return;
    if (!isChoice && !textAnswer.trim()) return;

    setSubmittingAnswer(true);
    setLocalError(null);
    try {
      const res = await apiRequest<TargetedQuestionAnswerResponse>(
        `/api/studio/concept-check/${assessment.assessmentId}/answer`,
        {
          method: 'POST',
          body: JSON.stringify({
            questionId: activeQuestion.id,
            selectedIndex: isChoice ? selectedOptionIndex : null,
            submittedAnswer: isChoice
              ? activeQuestion.options[selectedOptionIndex!] || ''
              : textAnswer.trim(),
            hintUsed: Boolean(revealedHints[activeQuestion.id]),
          }),
        }
      );

      const nextQuestions = assessment.questions.map((q) =>
        q.id === activeQuestion.id
          ? {
              ...q,
              answered: true,
              submittedIndex: res.submittedIndex,
              submittedAnswer: res.submittedAnswer,
              isCorrect: res.isCorrect,
              correctIndex: res.correctIndex,
              correctAnswer: res.correctAnswer,
              explanation: res.explanation,
              adaptiveExample: res.adaptiveExample,
            }
          : q
      );

      onAssessmentUpdated({
        ...assessment,
        questions: nextQuestions,
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to submit answer.');
    } finally {
      setSubmittingAnswer(false);
    }
  };

  const handleCompleteAssessment = async () => {
    if (!assessment || completingAssessment) return;
    if (assessment.summary) {
      setShowingResults(true);
      return;
    }
    setCompletingAssessment(true);
    setLocalError(null);
    try {
      const summary = await apiRequest<TargetedAssessmentSummary>(
        `/api/studio/concept-check/${assessment.assessmentId}/complete`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );
      onAssessmentUpdated({
        ...assessment,
        status: 'completed',
        summary,
      });
      setShowingResults(true);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to finalize assessment.');
    } finally {
      setCompletingAssessment(false);
    }
  };

  if (loading) {
    return (
      <div className="pt-4 border-t border-slate-200 dark:border-[#343C4A]/80">
        <div className="p-4 rounded-xl bg-slate-50/90 dark:bg-[#1C222D]/90 border border-slate-200 dark:border-[#343C4A] space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cyan-600 dark:text-[#20D9D2]">
            <Sparkles className="w-3.5 h-3.5 animate-pulse" />
            <span>Targeted Concept Check</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-[#A7B0BE]">
            Generating personalized questions (up to 5) from your code, diagnostics, and learning history...
          </p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="pt-4 border-t border-slate-200 dark:border-[#343C4A]/80">
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-300">
              Targeted Concept Check Unavailable
            </span>
            <button
              type="button"
              onClick={onRetryGenerate}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-xs font-medium text-rose-700 dark:text-rose-200 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry</span>
            </button>
          </div>
          <p className="text-xs text-rose-700 dark:text-rose-300">{error}</p>
        </div>
      </div>
    );
  }

  if (!assessment || questions.length === 0) {
    return null;
  }

  // Final Assessment Results View
  if (showingResults && assessment.summary) {
    const s = assessment.summary;
    const scoreBadgeStyle =
      s.scorePercent >= 80
        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
        : s.scorePercent >= 50
        ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-700 dark:text-[#42C8E8]'
        : 'bg-amber-500/15 border-amber-500/35 text-amber-700 dark:text-amber-300';

    return (
      <div className="pt-4 border-t border-slate-200 dark:border-[#343C4A]/80 space-y-3">
        <div className="p-4 rounded-xl bg-slate-50/90 dark:bg-[#1C222D] border border-slate-200 dark:border-[#343C4A] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-cyan-600 dark:text-[#20D9D2]">
                <Award className="w-3.5 h-3.5" />
                <span>Concept Assessment Results</span>
              </div>
              <div className="text-sm font-semibold text-slate-900 dark:text-[#F5F7FA]">
                Concept: {s.primaryConceptLabel}
              </div>
            </div>
            <span className={`px-2.5 py-1 rounded-full border text-xs font-semibold ${scoreBadgeStyle}`}>
              {s.understandingLevel}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2.5 rounded-lg bg-white dark:bg-[#222A36] border border-slate-200 dark:border-[#343C4A]">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#A7B0BE]">
                Score
              </div>
              <div className="text-base font-bold font-mono text-slate-900 dark:text-[#F5F7FA]">
                {s.correctAnswers}/{s.totalQuestions}
              </div>
              <div className="text-[11px] text-cyan-600 dark:text-[#42C8E8] font-mono">
                {s.scorePercent}%
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-white dark:bg-[#222A36] border border-slate-200 dark:border-[#343C4A]">
              <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-[#A7B0BE]">
                Total
              </div>
              <div className="text-base font-bold font-mono text-slate-900 dark:text-[#F5F7FA]">
                {s.totalQuestions}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-[#A7B0BE]">Questions</div>
            </div>
            <div className="p-2.5 rounded-lg bg-emerald-500/8 border border-emerald-500/25">
              <div className="text-[10px] uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                Correct
              </div>
              <div className="text-base font-bold font-mono text-emerald-700 dark:text-emerald-300">
                {s.correctAnswers}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-rose-500/8 border border-rose-500/25">
              <div className="text-[10px] uppercase tracking-wider text-rose-700 dark:text-rose-300">
                Incorrect
              </div>
              <div className="text-base font-bold font-mono text-rose-700 dark:text-rose-300">
                {s.incorrectAnswers}
              </div>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-white dark:bg-[#222A36] border border-slate-200 dark:border-[#343C4A] space-y-1.5">
              <div className="font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Concepts Understood</span>
              </div>
              {s.conceptsUnderstood.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {s.conceptsUnderstood.map((c) => (
                    <span
                      key={c}
                      className="px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-500/25 text-emerald-700 dark:text-emerald-200"
                    >
                      {c}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-slate-500 dark:text-[#A7B0BE]">None verified yet in this run.</p>
              )}
            </div>

            <div className="p-3 rounded-lg bg-white dark:bg-[#222A36] border border-slate-200 dark:border-[#343C4A] space-y-1.5">
              <div className="font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5" />
                <span>Concepts Requiring Revision</span>
              </div>
              {s.conceptsNeedingRevision.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {s.conceptsNeedingRevision.map((c) => (
                    <span
                      key={c}
                      className="px-2 py-0.5 rounded-md bg-amber-500/12 border border-amber-500/25 text-amber-700 dark:text-amber-200"
                    >
                      {c}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-slate-500 dark:text-[#A7B0BE]">None — solid understanding!</p>
              )}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-cyan-500/8 border border-cyan-500/25 space-y-1 text-xs">
            <div className="font-semibold text-cyan-700 dark:text-[#20D9D2] flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5" />
              <span>Recommended Next Practice</span>
            </div>
            <p className="text-slate-700 dark:text-[#F5F7FA] leading-relaxed">
              {s.recommendedNextPractice}
            </p>
            {s.adaptiveSummary && (
              <p className="text-slate-600 dark:text-[#A7B0BE] leading-relaxed pt-0.5">
                {s.adaptiveSummary}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowingResults(false)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#343C4A] text-xs font-medium text-slate-700 dark:text-[#F5F7FA] hover:border-cyan-500/60 cursor-pointer"
            >
              Review Questions
            </button>
            <div className="flex flex-wrap items-center gap-2">
              {onStartMentorTopic && (
                <button
                  type="button"
                  onClick={() =>
                    onStartMentorTopic(
                      s.conceptsNeedingRevision.length > 0
                        ? `Help me revise ${s.conceptsNeedingRevision.join(', ')} with clear examples`
                        : `Give me a harder edge-case challenge on ${s.primaryConceptLabel}`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-[#222A36] hover:bg-cyan-500/20 text-xs font-medium text-slate-800 dark:text-[#F5F7FA] cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5 text-cyan-500" />
                  <span>Ask AI Mentor</span>
                </button>
              )}
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('practice')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium cursor-pointer"
                >
                  <Target className="w-3.5 h-3.5" />
                  <span>Go to Practice</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!activeQuestion) return null;

  const isChoice = activeQuestion.options.length >= 2;
  const hintOpen = Boolean(revealedHints[activeQuestion.id]);
  const isLastQuestion = currentIndex === questions.length - 1;

  return (
    <div className="pt-4 border-t border-slate-200 dark:border-[#343C4A]/80 space-y-3">
      <div className="p-4 rounded-xl bg-slate-50/90 dark:bg-[#1C222D] border border-slate-200 dark:border-[#343C4A] space-y-3.5">
        {/* Header & Concept */}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-0.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-600 dark:text-[#20D9D2]">
              TARGETED CONCEPT CHECK
            </div>
            <div className="text-xs font-semibold text-slate-800 dark:text-[#F5F7FA]">
              Concept: {activeQuestion.conceptLabel}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="px-2 py-0.5 rounded-full bg-slate-200/80 dark:bg-[#222A36] border border-slate-300 dark:border-[#343C4A] text-[10px] font-medium text-slate-700 dark:text-[#A7B0BE]">
              {QUESTION_TYPE_LABELS[activeQuestion.questionType] || 'Question'}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full border text-[10px] font-medium capitalize ${
                DIFFICULTY_STYLES[activeQuestion.difficulty] || DIFFICULTY_STYLES.beginner
              }`}
            >
              {activeQuestion.difficulty}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-cyan-500/12 border border-cyan-500/30 text-[11px] font-mono font-semibold text-cyan-700 dark:text-[#42C8E8]">
              Question {currentIndex + 1} of {questions.length}
            </span>
          </div>
        </div>

        {/* Progress Bar & Question Navigation */}
        <div className="space-y-2">
          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-[#14171F] overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#20D9D2] to-[#42C8E8] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {questions.map((q, idx) => {
                const isCurrent = idx === currentIndex;
                let pillStyle =
                  'bg-white dark:bg-[#222A36] border-slate-300 dark:border-[#343C4A] text-slate-600 dark:text-[#A7B0BE]';
                if (q.answered) {
                  pillStyle = q.isCorrect
                    ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/15 border-rose-500/45 text-rose-700 dark:text-rose-300';
                }
                if (isCurrent) {
                  pillStyle += ' ring-2 ring-[#20D9D2]/70';
                }
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => handleSelectQuestion(idx)}
                    aria-label={`Question ${idx + 1}`}
                    className={`w-7 h-7 rounded-lg border text-xs font-mono font-semibold flex items-center justify-center transition-all cursor-pointer ${pillStyle}`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            {assessment.summary && (
              <button
                type="button"
                onClick={() => setShowingResults(true)}
                className="text-xs font-medium text-cyan-600 dark:text-[#20D9D2] hover:underline cursor-pointer"
              >
                View Results ({assessment.summary.correctAnswers}/{assessment.summary.totalQuestions})
              </button>
            )}
          </div>
        </div>

        {/* Question Prompt & Optional Code Snippet */}
        <div className="space-y-2.5">
          <p className="text-sm font-medium text-slate-900 dark:text-[#F5F7FA] leading-relaxed">
            {activeQuestion.question}
          </p>

          {activeQuestion.codeSnippet && (
            <pre className="p-3 rounded-lg bg-[#14171F] border border-[#343C4A] text-xs font-mono text-slate-100 overflow-x-auto leading-relaxed">
              <code>{activeQuestion.codeSnippet}</code>
            </pre>
          )}
        </div>

        {/* Hint Button & Box */}
        {activeQuestion.hasHint && !activeQuestion.answered && (
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() =>
                setRevealedHints((prev) => ({
                  ...prev,
                  [activeQuestion.id]: !prev[activeQuestion.id],
                }))
              }
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-[#42C8E8] hover:underline cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>{hintOpen ? 'Hide Question Hint' : 'Need a Hint?'}</span>
            </button>
            {hintOpen && (
              <div className="p-2.5 rounded-lg bg-cyan-500/10 border border-cyan-500/25 text-xs text-slate-700 dark:text-slate-200">
                {activeQuestion.hint}
              </div>
            )}
          </div>
        )}

        {/* Options or Code Completion Input */}
        {isChoice ? (
          <div className="space-y-2">
            {activeQuestion.options.map((opt, idx) => {
              const isSelected = selectedOptionIndex === idx;
              const isAnswered = activeQuestion.answered;
              const isRightOption = activeQuestion.correctIndex === idx;
              let btnStyle =
                'bg-white dark:bg-[#14171F] border-slate-200 dark:border-[#343C4A] hover:border-cyan-500/60 text-slate-800 dark:text-[#F5F7FA]';

              if (isAnswered) {
                if (isRightOption) {
                  btnStyle =
                    'bg-emerald-500/12 border-emerald-500 text-emerald-700 dark:text-emerald-300';
                } else if (isSelected && !activeQuestion.isCorrect) {
                  btnStyle =
                    'bg-rose-500/12 border-rose-500 text-rose-700 dark:text-rose-300';
                }
              } else if (isSelected) {
                btnStyle =
                  'bg-cyan-500/12 border-[#20D9D2] text-slate-900 dark:text-white';
              }

              return (
                <button
                  key={idx}
                  type="button"
                  disabled={isAnswered}
                  onClick={() => setSelectedOptionIndex(idx)}
                  className={`w-full text-left px-3.5 py-2.5 rounded-lg border text-xs transition-colors cursor-pointer disabled:cursor-default flex items-start gap-2.5 ${btnStyle}`}
                >
                  <span className="font-mono font-bold text-[11px] opacity-75 shrink-0 mt-0.5">
                    {String.fromCharCode(65 + idx)}.
                  </span>
                  <span className="break-words">{opt}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-600 dark:text-[#A7B0BE]">
              Type the missing code / expression to complete the snippet:
            </label>
            <input
              type="text"
              disabled={activeQuestion.answered}
              value={textAnswer}
              onChange={(e) => setTextAnswer(e.target.value)}
              placeholder="Enter exact code completion..."
              className="w-full px-3 py-2 rounded-lg bg-[#14171F] border border-[#343C4A] text-xs font-mono text-slate-100 focus:outline-none focus:border-[#20D9D2] disabled:opacity-75"
            />
          </div>
        )}

        {localError && (
          <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
            {localError}
          </div>
        )}

        {/* Post-submission Feedback (never shown prior to submission) */}
        {activeQuestion.answered && (
          <div
            className={`p-3 rounded-lg border text-xs space-y-2 ${
              activeQuestion.isCorrect
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-200'
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold">
              {activeQuestion.isCorrect ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>Correct! Concept reinforced.</span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                  <span>
                    Not quite — Correct answer:{' '}
                    <code className="font-mono px-1.5 py-0.5 rounded bg-black/20">
                      {activeQuestion.correctAnswer}
                    </code>
                  </span>
                </>
              )}
            </div>

            {activeQuestion.explanation && (
              <p className="leading-relaxed opacity-95">{activeQuestion.explanation}</p>
            )}

            {!activeQuestion.isCorrect && activeQuestion.adaptiveExample && (
              <div className="p-2.5 rounded-md bg-white/70 dark:bg-[#14171F]/90 border border-amber-500/25 space-y-1">
                <div className="flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
                  <Lightbulb className="w-3.5 h-3.5" />
                  <span>Adaptive Example to Reinforce This Concept</span>
                </div>
                <p className="font-mono text-[11px] whitespace-pre-wrap text-slate-800 dark:text-slate-200">
                  {activeQuestion.adaptiveExample}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Action & Navigation Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={currentIndex === 0}
            onClick={() => handleSelectQuestion(currentIndex - 1)}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-[#343C4A] text-xs font-medium text-slate-700 dark:text-[#F5F7FA] disabled:opacity-40 hover:border-cyan-500/60 cursor-pointer disabled:cursor-default"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Previous Question</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {!activeQuestion.answered && (
              <button
                type="button"
                disabled={
                  submittingAnswer ||
                  (isChoice ? selectedOptionIndex === null : !textAnswer.trim())
                }
                onClick={handleSubmitCurrent}
                className="px-4 py-2 rounded-lg bg-[#20D9D2] hover:bg-[#42C8E8] text-[#14171F] text-xs font-bold disabled:opacity-45 transition-colors cursor-pointer"
              >
                {submittingAnswer ? 'Evaluating...' : 'Submit Answer'}
              </button>
            )}

            {!isLastQuestion && (
              <button
                type="button"
                onClick={() => handleSelectQuestion(currentIndex + 1)}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-slate-200 dark:bg-[#222A36] hover:bg-cyan-500/20 text-xs font-semibold text-slate-800 dark:text-[#F5F7FA] cursor-pointer"
              >
                <span>Next Question</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}

            {allAnswered && (
              <button
                type="button"
                disabled={completingAssessment}
                onClick={handleCompleteAssessment}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gradient-to-r from-[#20D9D2] to-[#42C8E8] text-[#14171F] text-xs font-bold shadow-xs hover:opacity-95 disabled:opacity-50 cursor-pointer"
              >
                <Award className="w-3.5 h-3.5" />
                <span>
                  {completingAssessment
                    ? 'Calculating Results...'
                    : assessment.summary
                    ? 'View Assessment Results'
                    : 'Finish & View Results'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
