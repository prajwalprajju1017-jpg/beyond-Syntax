import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Bot,
  CheckCircle2,
  Code2,
  Compass,
  Lightbulb,
  Lock,
  Plus,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { GeminiQuickConnectBanner } from './GeminiQuickConnectBanner';
import { MultiLanguagePicker } from './MultiLanguagePicker';
import {
  PROGRAMMING_LANGUAGES,
  type ExplanationLanguage,
  type LearningPath,
  type ProgrammingLanguage,
  type StudentProfile,
} from '../types';

interface LearningPathViewProps {
  student: StudentProfile;
  initialTopic?: string | null;
  onClearInitialTopic?: () => void;
  onOpenInStudio: (language: ProgrammingLanguage, code: string) => void;
  onAskMentorAboutStep: (prompt: string) => void;
}

const SUGGESTED_TOPICS = [
  'Python data types and type conversion',
  'Zero-based indexing and lists',
  'For loops and range bounds',
  'Functions, parameters, and return values',
];

export const LearningPathView: React.FC<LearningPathViewProps> = ({
  student,
  initialTopic,
  onClearInitialTopic,
  onOpenInStudio,
  onAskMentorAboutStep,
}) => {
  const { t } = useI18n();
  const [paths, setPaths] = useState<LearningPath[]>([]);
  const [selectedPathId, setSelectedPathId] = useState<string | null>(null);
  const [selectedStepIdx, setSelectedStepIdx] = useState<number>(0);

  const [newTopic, setNewTopic] = useState(initialTopic || '');
  const [newLang, setNewLang] = useState<ProgrammingLanguage>(
    student.enabledLanguages?.[0] || 'python'
  );
  const [explainLanguages, setExplainLanguages] = useState<ExplanationLanguage[]>([
    student.preferredLanguage || 'English',
  ]);
  const [creatingPath, setCreatingPath] = useState(false);

  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [checkFeedback, setCheckFeedback] = useState<{
    isCorrect: boolean;
    explanation: string;
  } | null>(null);
  const [checkingStep, setCheckingStep] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aiConfigured, setAiConfigured] = useState<boolean>(true);

  useEffect(() => {
    apiRequest<{ configured: boolean }>('/api/ai/status')
      .then((res) => setAiConfigured(res.configured))
      .catch(() => {});
    apiRequest<{ paths: LearningPath[] }>('/api/mentor/overview')
      .then((res) => {
        setPaths(res.paths);
        if (res.paths.length > 0) {
          setSelectedPathId(res.paths[0].id);
          setSelectedStepIdx(Math.min(res.paths[0].currentStepIndex, res.paths[0].steps.length - 1));
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Failed to load learning paths.');
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (initialTopic) {
      setNewTopic(initialTopic);
      onClearInitialTopic?.();
    }
  }, [initialTopic, onClearInitialTopic]);

  const activePath = paths.find((p) => p.id === selectedPathId) || null;
  const activeStep = activePath ? activePath.steps[selectedStepIdx] || activePath.steps[0] : null;

  const handleCreatePath = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTopic.trim() || creatingPath) return;
    setError(null);
    setCreatingPath(true);

    try {
      const res = await apiRequest<{ path: LearningPath; paths: LearningPath[] }>(
        '/api/mentor/paths',
        {
          method: 'POST',
          body: JSON.stringify({
            topic: newTopic,
            language: newLang,
            explanationLanguages: explainLanguages,
          }),
        }
      );
      setPaths(res.paths);
      setSelectedPathId(res.path.id);
      setSelectedStepIdx(0);
      setSelectedOption(null);
      setCheckFeedback(null);
      setNewTopic('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not build learning path.');
    } finally {
      setCreatingPath(false);
    }
  };

  const handleStepCheck = async () => {
    if (!activePath || !activeStep || selectedOption === null || checkingStep) return;
    setCheckingStep(true);
    setError(null);
    try {
      const res = await apiRequest<{
        isCorrect: boolean;
        correctIndex: number;
        explanation: string;
        paths: LearningPath[];
      }>(`/api/mentor/paths/${activePath.id}/steps/${activeStep.id}/check`, {
        method: 'POST',
        body: JSON.stringify({ selectedIndex: selectedOption }),
      });
      setPaths(res.paths);
      setCheckFeedback({
        isCorrect: res.isCorrect,
        explanation: res.explanation,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not verify answer.');
    } finally {
      setCheckingStep(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto p-6">
        <div className="h-64 rounded-xl bg-white/80 dark:bg-[#111922]/80 border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto p-4 sm:p-6 space-y-5">
      {!aiConfigured && (
        <GeminiQuickConnectBanner
          description="Connect your Gemini API key below (or in Profile & Settings / .env) to generate personalized multi-step learning paths."
          onConnected={() => {
            setAiConfigured(true);
            setError(null);
          }}
        />
      )}
      {error && (
        <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Path Generator & Saved Paths */}
        <aside className="lg:col-span-4 space-y-4">
          <form
            onSubmit={handleCreatePath}
            className="p-5 rounded-2xl bg-white/85 dark:bg-[#111922]/85 backdrop-blur-md border border-slate-200 dark:border-slate-800 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
              <h2 className="font-display text-sm font-semibold">{t.mentor.startPathTitle}</h2>
            </div>
            <div className="space-y-2">
              <label htmlFor="pathTopic" className="block text-xs text-slate-500 dark:text-slate-400">
                {t.mentor.whatToLearn} ({explainLanguages.join(' + ')})
              </label>
              <input
                id="pathTopic"
                type="text"
                value={newTopic}
                onChange={(e) => setNewTopic(e.target.value)}
                placeholder="e.g. Python data types"
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <MultiLanguagePicker
              selected={explainLanguages}
              onChange={setExplainLanguages}
              defaultLanguage={student.preferredLanguage}
              label="Explain in"
              compact
            />

            <div className="flex items-center gap-2">
              <select
                value={newLang}
                onChange={(e) => setNewLang(e.target.value as ProgrammingLanguage)}
                aria-label="Programming language for path"
                className="flex-1 px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500"
              >
                {PROGRAMMING_LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={creatingPath || !newTopic.trim()}
                className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{creatingPath ? t.mentor.generating : t.mentor.generatePath}</span>
              </button>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="text-xs text-slate-400">Suggested topics</div>
              <div className="flex flex-wrap gap-1.5">
                {SUGGESTED_TOPICS.map((topic) => (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => setNewTopic(topic)}
                    className="text-left text-xs px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#17212D] hover:bg-cyan-500/15 text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
                  >
                    {topic}
                  </button>
                ))}
              </div>
            </div>
          </form>

          <div className="p-5 rounded-2xl bg-white/85 dark:bg-[#111922]/85 backdrop-blur-md border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="font-display text-sm font-semibold">{t.mentor.savedPaths}</h3>
            {paths.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">{t.mentor.noPaths}</p>
            ) : (
              <div className="space-y-2">
                {paths.map((p) => {
                  const done = p.steps.filter((s) => s.status === 'completed').length;
                  const isSelected = p.id === selectedPathId;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedPathId(p.id);
                        setSelectedStepIdx(Math.min(p.currentStepIndex, p.steps.length - 1));
                        setSelectedOption(null);
                        setCheckFeedback(null);
                      }}
                      className={`w-full text-left p-3 rounded-xl border transition-colors space-y-1 cursor-pointer ${
                        isSelected
                          ? 'bg-cyan-500/12 border-cyan-500 text-slate-900 dark:text-white'
                          : 'bg-slate-50 dark:bg-[#0D141C] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="text-sm font-medium truncate">{p.title}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {p.language.toUpperCase()} · {done}/{p.steps.length} steps ·{' '}
                        {p.explanationLanguage}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>

        {/* Right Column: Active Lesson Stepper & Understanding Check */}
        <div className="lg:col-span-8 space-y-5">
          {activePath && activeStep ? (
            <div className="p-6 rounded-2xl bg-white/85 dark:bg-[#111922]/85 backdrop-blur-md border border-slate-200 dark:border-slate-800 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs text-cyan-600 dark:text-cyan-400 font-medium">
                    {activePath.language.toUpperCase()} · {activePath.explanationLanguage}
                  </div>
                  <h2 className="font-display text-lg font-semibold">{activePath.title}</h2>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      onAskMentorAboutStep(
                        `Help me understand Step ${activeStep.sequence} ("${activeStep.topic}") in my "${activePath.title}" learning path.`
                      )
                    }
                    className="px-3 py-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 text-xs font-medium flex items-center gap-1.5 hover:bg-cyan-500/20 transition-colors cursor-pointer"
                  >
                    <Bot className="w-3.5 h-3.5" />
                    <span>Ask AI Mentor</span>
                  </button>
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Step {activeStep.sequence} of {activePath.steps.length}
                  </span>
                </div>
              </div>

              {/* Ordered Stepper */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {activePath.steps.map((step, idx) => {
                  const locked = step.status === 'locked';
                  const current = idx === selectedStepIdx;
                  return (
                    <button
                      key={step.id}
                      type="button"
                      disabled={locked}
                      onClick={() => {
                        setSelectedStepIdx(idx);
                        setSelectedOption(null);
                        setCheckFeedback(null);
                      }}
                      className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        current
                          ? 'bg-cyan-500/12 border-cyan-500'
                          : step.status === 'completed'
                          ? 'bg-emerald-500/8 border-emerald-500/30'
                          : step.status === 'needs_review'
                          ? 'bg-amber-500/8 border-amber-500/30'
                          : 'bg-slate-50 dark:bg-[#0D141C] border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-mono tabular-nums">0{step.sequence}</span>
                        {step.status === 'completed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                        ) : step.status === 'needs_review' ? (
                          <AlertCircle className="w-3.5 h-3.5 text-amber-500" />
                        ) : locked ? (
                          <Lock className="w-3.5 h-3.5 text-slate-400" />
                        ) : (
                          <BookOpen className="w-3.5 h-3.5 text-cyan-500" />
                        )}
                      </div>
                      <div className="text-xs font-medium truncate">{step.topic}</div>
                    </button>
                  );
                })}
              </div>

              {/* Lesson Body */}
              <div className="space-y-4">
                <div className="space-y-1">
                  <h3 className="font-display text-base font-semibold">
                    {activeStep.sequence}. {activeStep.topic}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {activeStep.activity}
                  </p>
                </div>

                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                  {activeStep.explanation}
                </p>

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B1117] overflow-hidden">
                  <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-mono text-slate-500">Code Example</span>
                    <button
                      type="button"
                      onClick={() => onOpenInStudio(activePath.language, activeStep.codeExample)}
                      className="text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      <span>Try in Code Studio</span>
                    </button>
                  </div>
                  <pre className="p-3.5 font-mono text-xs overflow-x-auto text-slate-800 dark:text-slate-200">
                    {activeStep.codeExample}
                  </pre>
                </div>

                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0D141C] border border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-700 dark:text-cyan-300">
                    <Lightbulb className="w-3.5 h-3.5" />
                    <span>Real-Life Analogy</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {activeStep.analogy}
                  </p>
                </div>

                {/* Lesson Understanding Check */}
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Lesson Understanding Check
                  </div>
                  <p className="text-sm font-medium">{activeStep.checkQuestion}</p>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {activeStep.checkOptions.map((opt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setSelectedOption(idx);
                          setCheckFeedback(null);
                        }}
                        className={`text-left p-3 rounded-lg border text-xs transition-colors cursor-pointer ${
                          selectedOption === idx
                            ? 'bg-cyan-500/12 border-cyan-500 text-slate-900 dark:text-white'
                            : 'bg-slate-50 dark:bg-[#0D141C] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={selectedOption === null || checkingStep}
                      onClick={handleStepCheck}
                      className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                    >
                      {checkingStep ? 'Checking...' : 'Submit Check'}
                    </button>

                    {activeStep.status === 'completed' &&
                      selectedStepIdx < activePath.steps.length - 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStepIdx((i) => i + 1);
                            setSelectedOption(null);
                            setCheckFeedback(null);
                          }}
                          className="px-3.5 py-2 rounded-lg border border-cyan-500/40 text-xs font-medium text-cyan-600 dark:text-cyan-400 flex items-center gap-1 cursor-pointer"
                        >
                          <span>Next Step</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                  </div>

                  {checkFeedback && (
                    <div
                      className={`p-3.5 rounded-lg border text-xs space-y-1.5 ${
                        checkFeedback.isCorrect
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
                      }`}
                    >
                      <div className="font-semibold">
                        {checkFeedback.isCorrect
                          ? 'Step completed! Next lesson unlocked.'
                          : 'Needs review — let us reinforce this before moving on.'}
                      </div>
                      <p>{checkFeedback.explanation}</p>
                      {!checkFeedback.isCorrect && (
                        <button
                          type="button"
                          onClick={() =>
                            onAskMentorAboutStep(
                              `I got the check wrong on "${activeStep.topic}". Can you explain it differently with another simple example?`
                            )
                          }
                          className="font-medium underline cursor-pointer"
                        >
                          Ask AI Mentor to explain differently
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="p-10 rounded-2xl bg-white/85 dark:bg-[#111922]/85 backdrop-blur-md border border-slate-200 dark:border-slate-800 text-center space-y-3">
              <Compass className="w-9 h-9 text-cyan-500 mx-auto" />
              <h2 className="font-display text-lg font-semibold">
                Build Your Personalized Learning Path
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Enter any programming topic on the left to generate a structured 5-step lesson
                roadmap in {explainLanguages.join(' + ')}.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
