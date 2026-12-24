import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Code2,
  Lock,
  LogOut,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Target,
  Unlock,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useI18n } from '../lib/i18n';
import {
  defineBeyondSyntaxMonacoTheme,
  ensureMonacoConfigured,
  type monaco,
} from '../lib/monacoSetup';
import { MultiLanguagePicker } from './MultiLanguagePicker';
import {
  PROGRAMMING_LANGUAGES,
  type CodingChallenge,
  type ExplanationLanguage,
  type PracticeQuestionItem,
  type ProgrammingLanguage,
  type SkillLevel,
  type StudentProfile,
} from '../types';

ensureMonacoConfigured();

interface PracticeViewProps {
  student: StudentProfile;
  resolvedTheme: 'dark' | 'light';
  onGoToStudio: () => void;
}

type PracticeTab = 'topic' | 'mistake' | 'challenge';

export const PracticeView: React.FC<PracticeViewProps> = ({
  student,
  resolvedTheme,
  onGoToStudio,
}) => {
  const { t } = useI18n();
  const [tab, setTab] = useState<PracticeTab>('topic');
  const [difficultyFilter, setDifficultyFilter] = useState<'all' | SkillLevel>('all');

  const [challenges, setChallenges] = useState<CodingChallenge[]>([]);
  const [topicQuestions, setTopicQuestions] = useState<PracticeQuestionItem[]>([]);
  const [mistakeCount, setMistakeCount] = useState(0);
  const [solvedChallengeIds, setSolvedChallengeIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  // Topic & Mistake quiz state
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [quizFeedback, setQuizFeedback] = useState<
    Record<string, { isCorrect: boolean; correctIndex: number; explanation: string }>
  >({});

  const [mistakeQuizQuestions, setMistakeQuizQuestions] = useState<PracticeQuestionItem[]>([]);
  const [generatingMistakeQuiz, setGeneratingMistakeQuiz] = useState(false);
  const [explainLanguages, setExplainLanguages] = useState<ExplanationLanguage[]>([
    student.preferredLanguage || 'English',
  ]);

  // Coding challenge state
  const [activeChallengeId, setActiveChallengeId] = useState<string>('');
  const [challengeLang, setChallengeLang] = useState<ProgrammingLanguage>(
    student.enabledLanguages?.[0] || 'python'
  );
  const [challengeCode, setChallengeCode] = useState<string>('');
  const [runningTests, setRunningTests] = useState(false);
  const [submittingChallenge, setSubmittingChallenge] = useState(false);
  const [testOutcome, setTestOutcome] = useState<{
    mode?: 'run' | 'submit';
    allPassed: boolean;
    passedCount: number;
    totalTests: number;
    durationMs: number;
    testResults: {
      label: string;
      passed: boolean;
      status: string;
      actualStdout: string;
      expectedStdout: string;
      stderr: string;
    }[];
  } | null>(null);

  // Locked Challenge Mode session & integrity state
  const [activeSession, setActiveSession] = useState<{
    sessionId: string;
    challengeAttemptId: string;
    challengeId: string;
    startedAt: string;
    executionAttempts: number;
    blockedAttemptCount: number;
    flaggedForReview: boolean;
  } | null>(null);
  const [startingSession, setStartingSession] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [integrityWarning, setIntegrityWarning] = useState<{
    message: string;
    warningLevel: 'warning' | 'strong_warning';
    blockedCount: number;
    flaggedForReview: boolean;
    eventType: string;
  } | null>(null);
  const [sessionCompletedBanner, setSessionCompletedBanner] = useState<string | null>(null);

  const challengeWorkspaceRef = useRef<HTMLDivElement | null>(null);
  const monacoEditorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const monacoInstanceRef = useRef<typeof monaco | null>(null);
  const activeSessionRef = useRef(activeSession);
  activeSessionRef.current = activeSession;
  const lastBlockedAtRef = useRef<number>(0);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{
      challenges: CodingChallenge[];
      topicQuestions: PracticeQuestionItem[];
      mistakeCount: number;
      solvedChallengeIds: string[];
    }>('/api/practice/overview')
      .then((res) => {
        setChallenges(res.challenges);
        setTopicQuestions(res.topicQuestions);
        setMistakeCount(res.mistakeCount);
        setSolvedChallengeIds(res.solvedChallengeIds);
        if (res.challenges.length > 0) {
          setActiveChallengeId(res.challenges[0].id);
          setChallengeCode(res.challenges[0].starterCode[challengeLang] || '');
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load practice.'))
      .finally(() => setLoading(false));
  }, []);

  const filteredTopicQuestions = useMemo(() => {
    if (difficultyFilter === 'all') return topicQuestions;
    return topicQuestions.filter((q) => q.difficulty === difficultyFilter);
  }, [topicQuestions, difficultyFilter]);

  const activeChallenge = useMemo(
    () => challenges.find((c) => c.id === activeChallengeId) || challenges[0] || null,
    [challenges, activeChallengeId]
  );

  const isLockedMode = Boolean(activeSession);

  // Sync Monaco theme when resolvedTheme changes
  useEffect(() => {
    if (monacoInstanceRef.current) {
      defineBeyondSyntaxMonacoTheme(monacoInstanceRef.current, resolvedTheme);
    }
  }, [resolvedTheme]);

  // Challenge elapsed timer while Locked Mode is active
  useEffect(() => {
    if (!activeSession) {
      setElapsedSeconds(0);
      return;
    }
    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeSession]);

  const recordBlockedClipboardAttempt = useCallback(
    (eventType: string, trigger: string, shortcut: string | null = null) => {
      const sess = activeSessionRef.current;
      if (!sess) return;
      const nowMs = Date.now();
      // Coalesce simultaneous keydown + paste/monaco events from one user action
      if (nowMs - lastBlockedAtRef.current < 300) {
        return;
      }
      lastBlockedAtRef.current = nowMs;

      const optimisticCount = sess.blockedAttemptCount + 1;
      setActiveSession((prev) =>
        prev
          ? {
              ...prev,
              blockedAttemptCount: prev.blockedAttemptCount + 1,
              flaggedForReview: prev.flaggedForReview || optimisticCount >= 3,
            }
          : prev
      );

      setIntegrityWarning({
        message:
          optimisticCount === 1
            ? 'Clipboard Restricted — Copying and pasting are disabled during this challenge. Please write your own solution.'
            : optimisticCount >= 3
            ? `Clipboard Restricted — Repeated clipboard attempt #${optimisticCount} blocked and flagged for review. Copying and pasting are disabled during this challenge.`
            : `Clipboard Restricted — Attempt #${optimisticCount} blocked. Copying and pasting are disabled during this challenge. Please write your own solution.`,
        warningLevel: optimisticCount === 1 ? 'warning' : 'strong_warning',
        blockedCount: optimisticCount,
        flaggedForReview: optimisticCount >= 3,
        eventType,
      });

      void apiRequest<{
        blockedCount: number;
        warningLevel: 'warning' | 'strong_warning';
        flaggedForReview: boolean;
        message: string;
      }>(`/api/practice/challenge-session/${sess.sessionId}/integrity-event`, {
        method: 'POST',
        body: JSON.stringify({
          eventType,
          challengeAttemptId: sess.challengeAttemptId,
          metadata: { trigger, shortcut },
        }),
      })
        .then((res) => {
          setIntegrityWarning({
            message: res.message,
            warningLevel: res.warningLevel,
            blockedCount: res.blockedCount,
            flaggedForReview: res.flaggedForReview,
            eventType,
          });
          setActiveSession((prev) =>
            prev
              ? {
                  ...prev,
                  blockedAttemptCount: res.blockedCount,
                  flaggedForReview: res.flaggedForReview,
                }
              : prev
          );
        })
        .catch(() => {
          // Keep local warning displayed cleanly even on offline transient
        });
    },
    []
  );

  // Attach strict scoped DOM clipboard / shortcut / drag-drop listeners ONLY during active Locked Mode
  useEffect(() => {
    const el = challengeWorkspaceRef.current;
    if (!activeSession || !el || tab !== 'challenge') return;

    const onClipboardEvent = (evt: ClipboardEvent) => {
      evt.preventDefault();
      evt.stopPropagation();
      recordBlockedClipboardAttempt(`${evt.type}_blocked`, 'dom_clipboard', evt.type);
    };

    const onContextMenu = (evt: MouseEvent) => {
      evt.preventDefault();
      evt.stopPropagation();
      recordBlockedClipboardAttempt('contextmenu_blocked', 'right_click', 'contextmenu');
    };

    const onDragDrop = (evt: DragEvent) => {
      evt.preventDefault();
      evt.stopPropagation();
      if (evt.type === 'drop') {
        const hasFiles = Boolean(evt.dataTransfer?.files && evt.dataTransfer.files.length > 0);
        recordBlockedClipboardAttempt(
          hasFiles ? 'file_drop_blocked' : 'drop_blocked',
          'drag_and_drop',
          hasFiles ? 'file_drop' : 'text_drop'
        );
      }
    };

    const onKeyDown = (evt: KeyboardEvent) => {
      const key = evt.key.toLowerCase();
      const isCtrlOrCmd = evt.ctrlKey || evt.metaKey;

      // Allow Undo (Ctrl/Cmd+Z), Redo (Ctrl/Cmd+Y / Ctrl+Shift+Z), Select All (Ctrl+A), Backspace, navigation
      if (isCtrlOrCmd && !evt.altKey && (key === 'v' || key === 'c' || key === 'x')) {
        evt.preventDefault();
        evt.stopPropagation();
        const modLabel = evt.metaKey ? 'Cmd' : 'Ctrl';
        const evtName =
          key === 'v'
            ? 'shortcut_paste_blocked'
            : key === 'c'
            ? 'shortcut_copy_blocked'
            : 'shortcut_cut_blocked';
        recordBlockedClipboardAttempt(evtName, 'keyboard_shortcut', `${modLabel}+${key.toUpperCase()}`);
        return;
      }

      if (evt.shiftKey && evt.key === 'Insert') {
        evt.preventDefault();
        evt.stopPropagation();
        recordBlockedClipboardAttempt('shortcut_paste_blocked', 'keyboard_shortcut', 'Shift+Insert');
        return;
      }

      if (evt.ctrlKey && evt.key === 'Insert') {
        evt.preventDefault();
        evt.stopPropagation();
        recordBlockedClipboardAttempt('shortcut_copy_blocked', 'keyboard_shortcut', 'Ctrl+Insert');
      }
    };

    el.addEventListener('paste', onClipboardEvent, { capture: true });
    el.addEventListener('copy', onClipboardEvent, { capture: true });
    el.addEventListener('cut', onClipboardEvent, { capture: true });
    el.addEventListener('contextmenu', onContextMenu, { capture: true });
    el.addEventListener('dragstart', onDragDrop, { capture: true });
    el.addEventListener('dragover', onDragDrop, { capture: true });
    el.addEventListener('drop', onDragDrop, { capture: true });
    el.addEventListener('keydown', onKeyDown, { capture: true });

    return () => {
      el.removeEventListener('paste', onClipboardEvent, { capture: true });
      el.removeEventListener('copy', onClipboardEvent, { capture: true });
      el.removeEventListener('cut', onClipboardEvent, { capture: true });
      el.removeEventListener('contextmenu', onContextMenu, { capture: true });
      el.removeEventListener('dragstart', onDragDrop, { capture: true });
      el.removeEventListener('dragover', onDragDrop, { capture: true });
      el.removeEventListener('drop', onDragDrop, { capture: true });
      el.removeEventListener('keydown', onKeyDown, { capture: true });
    };
  }, [activeSession, tab, recordBlockedClipboardAttempt]);

  // Cleanly end active session if component unmounts
  useEffect(() => {
    return () => {
      const sess = activeSessionRef.current;
      if (sess) {
        void apiRequest(`/api/practice/challenge-session/${sess.sessionId}/end`, {
          method: 'POST',
          body: JSON.stringify({ status: 'exited' }),
        }).catch(() => {});
      }
    };
  }, []);

  const handleStartChallenge = async () => {
    if (!activeChallenge || startingSession || activeSession) return;
    setStartingSession(true);
    setError(null);
    setIntegrityWarning(null);
    setSessionCompletedBanner(null);
    setTestOutcome(null);
    const starter = activeChallenge.starterCode[challengeLang] || '';
    setChallengeCode(starter);
    try {
      const res = await apiRequest<{
        sessionId: string;
        challengeAttemptId: string;
        challengeId: string;
        startedAt: string;
        blockedAttemptCount: number;
        flaggedForReview: boolean;
      }>('/api/practice/challenge-session/start', {
        method: 'POST',
        body: JSON.stringify({
          challengeId: activeChallenge.id,
          language: challengeLang,
          starterCode: starter,
        }),
      });
      setActiveSession({
        sessionId: res.sessionId,
        challengeAttemptId: res.challengeAttemptId,
        challengeId: res.challengeId,
        startedAt: res.startedAt,
        executionAttempts: 0,
        blockedAttemptCount: 0,
        flaggedForReview: false,
      });
      window.setTimeout(() => monacoEditorRef.current?.focus(), 60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start locked challenge session.');
    } finally {
      setStartingSession(false);
    }
  };

  const handleExitChallenge = async (status: 'exited' | 'completed' = 'exited') => {
    const sess = activeSession;
    setActiveSession(null);
    setIntegrityWarning(null);
    if (!sess) return;
    try {
      await apiRequest(`/api/practice/challenge-session/${sess.sessionId}/end`, {
        method: 'POST',
        body: JSON.stringify({ status, sourceCode: challengeCode }),
      });
    } catch {
      // Restrictions are cleared regardless
    }
  };

  const handleSelectChallenge = (c: CodingChallenge) => {
    if (activeSession) {
      void handleExitChallenge('exited');
    }
    setActiveChallengeId(c.id);
    setChallengeCode(c.starterCode[challengeLang] || '');
    setTestOutcome(null);
    setSessionCompletedBanner(null);
  };

  const handleChallengeLangChange = (lang: ProgrammingLanguage) => {
    if (activeSession) return;
    setChallengeLang(lang);
    if (activeChallenge) {
      setChallengeCode(activeChallenge.starterCode[lang] || '');
    }
    setTestOutcome(null);
  };

  const handleSwitchPracticeTab = (nextTab: PracticeTab) => {
    if (tab === 'challenge' && nextTab !== 'challenge' && activeSession) {
      void handleExitChallenge('exited');
    }
    setTab(nextTab);
  };

  const handleChallengeMonacoMount: OnMount = (editor, monacoInstance) => {
    monacoEditorRef.current = editor;
    monacoInstanceRef.current = monacoInstance;
    defineBeyondSyntaxMonacoTheme(monacoInstance, resolvedTheme);

    // Override Monaco internal clipboard commands during Locked Mode
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyV, () => {
      if (activeSessionRef.current) {
        recordBlockedClipboardAttempt('shortcut_paste_blocked', 'monaco_command', 'Ctrl/Cmd+V');
      } else {
        editor.trigger('unlocked', 'editor.action.clipboardPasteAction', null);
      }
    });
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyC, () => {
      if (activeSessionRef.current) {
        recordBlockedClipboardAttempt('shortcut_copy_blocked', 'monaco_command', 'Ctrl/Cmd+C');
      } else {
        editor.trigger('unlocked', 'editor.action.clipboardCopyAction', null);
      }
    });
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyX, () => {
      if (activeSessionRef.current) {
        recordBlockedClipboardAttempt('shortcut_cut_blocked', 'monaco_command', 'Ctrl/Cmd+X');
      } else {
        editor.trigger('unlocked', 'editor.action.clipboardCutAction', null);
      }
    });
    editor.addCommand(monacoInstance.KeyMod.Shift | monacoInstance.KeyCode.Insert, () => {
      if (activeSessionRef.current) {
        recordBlockedClipboardAttempt('shortcut_paste_blocked', 'monaco_command', 'Shift+Insert');
      }
    });

    // Belt-and-suspenders guard: undo immediately if browser paste somehow enters Monaco
    editor.onDidPaste(() => {
      if (activeSessionRef.current) {
        editor.trigger('locked-guard', 'undo', null);
        recordBlockedClipboardAttempt('paste_blocked', 'monaco_did_paste', 'paste');
      }
    });
  };

  const handleSubmitQuestion = async (
    q: PracticeQuestionItem,
    sourceType: 'topic' | 'mistake_quiz'
  ) => {
    const chosen = selectedAnswers[q.id];
    if (chosen === undefined) return;
    setError(null);
    try {
      const res = await apiRequest<{
        isCorrect: boolean;
        correctIndex: number;
        explanation: string;
      }>('/api/practice/quiz-submit', {
        method: 'POST',
        body: JSON.stringify({
          sourceType,
          questionId: q.id,
          conceptId: q.conceptId,
          conceptLabel: q.conceptLabel,
          question: q.question,
          selectedIndex: chosen,
          correctIndex: q.correctIndex,
          explanation: q.explanation,
        }),
      });
      setQuizFeedback((prev) => ({ ...prev, [q.id]: res }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not verify answer.');
    }
  };

  const handleGenerateMistakeQuiz = async () => {
    setError(null);
    setGeneratingMistakeQuiz(true);
    try {
      const res = await apiRequest<{ questions: PracticeQuestionItem[] }>(
        '/api/practice/mistake-quiz',
        {
          method: 'POST',
          body: JSON.stringify({ explanationLanguages: explainLanguages }),
        }
      );
      setMistakeQuizQuestions(res.questions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate mistake quiz.');
    } finally {
      setGeneratingMistakeQuiz(false);
    }
  };

  const executeChallengeAction = async (mode: 'run' | 'submit') => {
    if (!activeChallenge || !activeSession) return;
    if (mode === 'run' && runningTests) return;
    if (mode === 'submit' && submittingChallenge) return;

    if (mode === 'run') setRunningTests(true);
    else setSubmittingChallenge(true);
    setError(null);

    try {
      const res = await apiRequest<{
        mode?: 'run' | 'submit';
        executionAttempts?: number;
        allPassed: boolean;
        passedCount: number;
        totalTests: number;
        durationMs: number;
        testResults: {
          label: string;
          passed: boolean;
          status: string;
          actualStdout: string;
          expectedStdout: string;
          stderr: string;
        }[];
      }>('/api/practice/challenge-submit', {
        method: 'POST',
        body: JSON.stringify({
          challengeId: activeChallenge.id,
          language: challengeLang,
          sourceCode: challengeCode,
          sessionId: activeSession.sessionId,
          mode,
        }),
      });
      setTestOutcome(res);
      setActiveSession((prev) =>
        prev ? { ...prev, executionAttempts: res.executionAttempts ?? prev.executionAttempts + 1 } : prev
      );

      if (mode === 'submit') {
        if (res.allPassed && !solvedChallengeIds.includes(activeChallenge.id)) {
          setSolvedChallengeIds((prev) => [...prev, activeChallenge.id]);
        }
        setActiveSession(null);
        setIntegrityWarning(null);
        setSessionCompletedBanner(
          res.allPassed
            ? `Challenge Submitted! All ${res.totalTests} test cases passed. Normal editor access has been restored.`
            : `Challenge Submitted (${res.passedCount}/${res.totalTests} passed). Normal editor access has been restored.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Challenge execution failed.');
    } finally {
      setRunningTests(false);
      setSubmittingChallenge(false);
    }
  };

  const formatTimer = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto p-6">
        <div className="h-64 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-[#111922] border border-slate-200 dark:border-slate-800">
          {(
            [
              { id: 'topic', label: t.practice.topicQuizzes },
              { id: 'mistake', label: t.practice.mistakeQuiz },
              { id: 'challenge', label: t.practice.codingChallenges },
            ] as { id: PracticeTab; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSwitchPracticeTab(item.id)}
              className={`px-3.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                tab === item.id
                  ? 'bg-white dark:bg-[#1A2533] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'topic' && (
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#111922] border border-slate-200 dark:border-slate-800">
            {(['all', 'beginner', 'intermediate', 'advanced'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setDifficultyFilter(lvl)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                  difficultyFilter === lvl
                    ? 'bg-white dark:bg-[#1A2533] text-slate-900 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* TAB 1: Topic Practice */}
      {tab === 'topic' && (
        <div className="grid md:grid-cols-2 gap-4">
          {filteredTopicQuestions.map((q) => {
            const feedback = quizFeedback[q.id];
            const chosen = selectedAnswers[q.id];
            return (
              <div
                key={q.id}
                className="p-5 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 space-y-4 flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="text-xs text-slate-500 dark:text-slate-400 capitalize">
                    {q.conceptLabel} · {q.difficulty}
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {q.question}
                  </h3>
                  {q.codeSnippet && (
                    <pre className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800 font-mono text-xs overflow-x-auto">
                      {q.codeSnippet}
                    </pre>
                  )}
                  <div className="space-y-2">
                    {q.options.map((opt, idx) => {
                      const isSel = chosen === idx;
                      let cls =
                        'bg-slate-50 dark:bg-[#0D141C] border-slate-200 dark:border-slate-800 hover:border-cyan-500/50';
                      if (feedback) {
                        if (feedback.correctIndex === idx) {
                          cls =
                            'bg-emerald-500/12 border-emerald-500 text-emerald-700 dark:text-emerald-300';
                        } else if (isSel && !feedback.isCorrect) {
                          cls =
                            'bg-rose-500/12 border-rose-500 text-rose-700 dark:text-rose-300';
                        }
                      } else if (isSel) {
                        cls = 'bg-cyan-500/12 border-cyan-500 text-slate-900 dark:text-white';
                      }
                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={Boolean(feedback)}
                          onClick={() =>
                            setSelectedAnswers((prev) => ({ ...prev, [q.id]: idx }))
                          }
                          className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer disabled:cursor-default ${cls}`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {!feedback ? (
                  <button
                    type="button"
                    disabled={chosen === undefined}
                    onClick={() => handleSubmitQuestion(q, 'topic')}
                    className="self-start px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                  >
                    Verify Answer
                  </button>
                ) : (
                  <div
                    className={`p-3 rounded-lg border text-xs space-y-1 ${
                      feedback.isCorrect
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
                    }`}
                  >
                    <div className="font-semibold">
                      {feedback.isCorrect ? 'Correct' : 'Incorrect'}
                    </div>
                    <p>{feedback.explanation}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 2: Mistake-Based Quiz */}
      {tab === 'mistake' && (
        <div className="space-y-5">
          <div className="p-5 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold">
                Quizzes From Your Code Studio Mistakes
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Questions are generated specifically from your {mistakeCount} diagnosed error(s) in{' '}
                {explainLanguages.join(', ')}.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <MultiLanguagePicker
                selected={explainLanguages}
                onChange={setExplainLanguages}
                defaultLanguage={student.preferredLanguage}
                label="Quiz in"
                compact
              />
              {mistakeCount > 0 ? (
                <button
                  type="button"
                  onClick={handleGenerateMistakeQuiz}
                  disabled={generatingMistakeQuiz}
                  className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium flex items-center gap-2 shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  {generatingMistakeQuiz ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {generatingMistakeQuiz
                      ? 'Generating Quiz...'
                      : mistakeQuizQuestions.length > 0
                      ? 'Generate New Set'
                      : 'Generate Mistake Quiz'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onGoToStudio}
                  className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium flex items-center gap-2 shrink-0 cursor-pointer"
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>Go to Code Studio</span>
                </button>
              )}
            </div>
          </div>

          {mistakeQuizQuestions.length > 0 && (
            <div className="grid md:grid-cols-3 gap-4">
              {mistakeQuizQuestions.map((q) => {
                const feedback = quizFeedback[q.id];
                const chosen = selectedAnswers[q.id];
                return (
                  <div
                    key={q.id}
                    className="p-5 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 space-y-3 flex flex-col justify-between"
                  >
                    <div className="space-y-3">
                      <div className="text-xs text-cyan-600 dark:text-cyan-400 font-medium">
                        {q.conceptLabel}
                      </div>
                      <p className="text-sm font-medium">{q.question}</p>
                      {q.codeSnippet && (
                        <pre className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800 font-mono text-xs overflow-x-auto">
                          {q.codeSnippet}
                        </pre>
                      )}
                      <div className="space-y-1.5">
                        {q.options.map((opt, idx) => (
                          <button
                            key={idx}
                            type="button"
                            disabled={Boolean(feedback)}
                            onClick={() =>
                              setSelectedAnswers((prev) => ({ ...prev, [q.id]: idx }))
                            }
                            className={`w-full text-left px-3 py-2 rounded-lg border text-xs cursor-pointer ${
                              feedback
                                ? feedback.correctIndex === idx
                                  ? 'bg-emerald-500/12 border-emerald-500'
                                  : chosen === idx
                                  ? 'bg-rose-500/12 border-rose-500'
                                  : 'bg-slate-50 dark:bg-[#0D141C] border-slate-200 dark:border-slate-800'
                                : chosen === idx
                                ? 'bg-cyan-500/12 border-cyan-500'
                                : 'bg-slate-50 dark:bg-[#0D141C] border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>

                    {!feedback ? (
                      <button
                        type="button"
                        disabled={chosen === undefined}
                        onClick={() => handleSubmitQuestion(q, 'mistake_quiz')}
                        className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
                      >
                        Check Answer
                      </button>
                    ) : (
                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0D141C] border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                        <div className="font-semibold">
                          {feedback.isCorrect ? 'Correct' : 'Needs Review'}
                        </div>
                        <p className="text-slate-600 dark:text-slate-300">{feedback.explanation}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Coding Challenges (with Locked Coding Challenge Mode) */}
      {tab === 'challenge' && activeChallenge && (
        <div ref={challengeWorkspaceRef} className="space-y-4">
          {/* Locked Mode Header Banner */}
          {isLockedMode ? (
            <div className="p-3.5 rounded-xl bg-[#1C222D] border border-cyan-500/45 flex flex-wrap items-center justify-between gap-3 text-xs shadow-sm">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-[#20D9D2]/50 font-bold tracking-wider text-[#20D9D2]">
                  <Lock className="w-3.5 h-3.5" />
                  <span>🔒 LOCKED CHALLENGE MODE ACTIVE</span>
                </span>
                <span className="text-[#A7B0BE]">
                  Copy, cut, paste, context-menu, and drag-and-drop are disabled inside this challenge workspace.
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 font-mono text-[#F5F7FA]">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#14171F] border border-[#343C4A]">
                  <Clock className="w-3.5 h-3.5 text-[#42C8E8]" />
                  <span>{formatTimer(elapsedSeconds)}</span>
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-[#14171F] border border-[#343C4A] text-[11px]">
                  Runs: {activeSession?.executionAttempts ?? 0}
                </span>
                {activeSession && activeSession.blockedAttemptCount > 0 && (
                  <span
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${
                      activeSession.flaggedForReview
                        ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                        : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                    }`}
                  >
                    Blocked: {activeSession.blockedAttemptCount}
                    {activeSession.flaggedForReview ? ' · Flagged' : ''}
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 text-slate-600 dark:text-[#A7B0BE]">
                <Unlock className="w-4 h-4 text-cyan-500 shrink-0" />
                <span>
                  Select a challenge and click <strong className="text-slate-900 dark:text-[#F5F7FA]">Start Challenge</strong> to enter Locked Challenge Mode with Monaco Editor.
                </span>
              </div>
              <button
                type="button"
                onClick={handleStartChallenge}
                disabled={startingSession}
                className="px-4 py-2 rounded-lg bg-[#20D9D2] hover:bg-[#42C8E8] text-[#14171F] font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{startingSession ? 'Starting Session...' : 'Start Challenge'}</span>
              </button>
            </div>
          )}

          {/* Integrity Warning Notification */}
          {integrityWarning && (
            <div
              role="alert"
              className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 text-xs ${
                integrityWarning.warningLevel === 'strong_warning'
                  ? 'bg-rose-500/12 border-rose-500/45 text-rose-700 dark:text-rose-200'
                  : 'bg-amber-500/12 border-amber-500/45 text-amber-800 dark:text-amber-200'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {integrityWarning.warningLevel === 'strong_warning' ? (
                  <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                )}
                <div className="space-y-0.5">
                  <div className="font-semibold">{integrityWarning.message}</div>
                  {integrityWarning.flaggedForReview && (
                    <div className="text-[11px] opacity-90">
                      This attempt has been flagged for review due to repeated blocked clipboard actions ({integrityWarning.blockedCount}).
                    </div>
                  )}
                </div>
              </div>
              <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-black/15">
                Attempt #{integrityWarning.blockedCount}
              </span>
            </div>
          )}

          {/* Post-submission / Restored Mode Banner */}
          {sessionCompletedBanner && !isLockedMode && (
            <div className="p-3.5 rounded-xl bg-emerald-500/12 border border-emerald-500/35 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span className="font-medium">{sessionCompletedBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setSessionCompletedBanner(null)}
                className="underline text-[11px] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="grid lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-4 space-y-3">
              <div className="p-4 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center gap-2 pb-1">
                  <Target className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                  <h2 className="font-display text-sm font-semibold">Select Challenge</h2>
                </div>
                {challenges.map((c) => {
                  const isSolved = solvedChallengeIds.includes(c.id);
                  const isActive = c.id === activeChallenge.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      disabled={isLockedMode && !isActive}
                      onClick={() => handleSelectChallenge(c)}
                      className={`w-full text-left p-3 rounded-lg border transition-colors flex items-start justify-between gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        isActive
                          ? 'bg-cyan-500/12 border-cyan-500'
                          : 'bg-slate-50 dark:bg-[#0D141C] border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="text-sm font-medium truncate">{c.title}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 capitalize">
                          {c.conceptLabel} · {c.difficulty}
                        </div>
                      </div>
                      {isSolved && <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />}
                    </button>
                  );
                })}
              </div>

              <div className="p-4 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 space-y-3 select-none">
                <h3 className="font-display text-sm font-semibold">{activeChallenge.title}</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {activeChallenge.description}
                </p>
                <div className="space-y-1">
                  <div className="text-xs font-medium text-slate-500">Constraints</div>
                  <ul className="text-xs text-slate-500 dark:text-slate-400 space-y-1 list-disc pl-4">
                    {activeChallenge.constraints.map((con, i) => (
                      <li key={i}>{con}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            <div className="lg:col-span-8 space-y-4">
              <div
                className={`rounded-xl overflow-hidden border bg-white dark:bg-[#14171F] transition-colors ${
                  isLockedMode
                    ? 'border-[#20D9D2]/60 shadow-[0_0_0_1px_rgba(32,217,210,0.18)]'
                    : 'border-slate-200 dark:border-[#343C4A]'
                }`}
              >
                <div className="px-4 py-2.5 border-b border-slate-200 dark:border-[#343C4A] flex flex-wrap items-center justify-between gap-2.5 bg-slate-50 dark:bg-[#1C222D]">
                  <div className="flex items-center gap-2">
                    <select
                      value={challengeLang}
                      disabled={isLockedMode}
                      onChange={(e) =>
                        handleChallengeLangChange(e.target.value as ProgrammingLanguage)
                      }
                      aria-label="Challenge programming language"
                      className="px-2.5 py-1.5 rounded-md text-xs font-medium bg-white dark:bg-[#14171F] border border-slate-200 dark:border-[#343C4A] disabled:opacity-60"
                    >
                      {PROGRAMMING_LANGUAGES.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.label}
                        </option>
                      ))}
                    </select>
                    <span className="text-[11px] font-mono text-slate-500 dark:text-[#A7B0BE]">
                      {isLockedMode ? 'Manual Typing · Undo/Redo Enabled' : 'Preview Mode'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isLockedMode ? (
                      <button
                        type="button"
                        onClick={handleStartChallenge}
                        disabled={startingSession}
                        className="px-4 py-1.5 rounded-lg bg-[#20D9D2] hover:bg-[#42C8E8] text-[#14171F] text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>{startingSession ? 'Starting...' : 'Start Challenge'}</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => void executeChallengeAction('run')}
                          disabled={runningTests || submittingChallenge}
                          className="px-3.5 py-1.5 rounded-lg border border-cyan-500/45 bg-cyan-500/12 hover:bg-cyan-500/20 text-cyan-700 dark:text-[#20D9D2] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>{runningTests ? 'Running...' : 'Run Code'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void executeChallengeAction('submit')}
                          disabled={runningTests || submittingChallenge}
                          className="px-3.5 py-1.5 rounded-lg bg-[#20D9D2] hover:bg-[#42C8E8] text-[#14171F] text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{submittingChallenge ? 'Submitting...' : 'Submit Challenge'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExitChallenge('exited')}
                          disabled={runningTests || submittingChallenge}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-[#343C4A] text-xs text-slate-600 dark:text-[#A7B0BE] hover:text-rose-400 flex items-center gap-1 cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Exit</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="h-[340px] relative">
                  <Editor
                    height="100%"
                    language={challengeLang === 'cpp' ? 'cpp' : challengeLang}
                    value={challengeCode}
                    onChange={(val) => {
                      if (activeSessionRef.current) {
                        setChallengeCode(val ?? '');
                      }
                    }}
                    onMount={handleChallengeMonacoMount}
                    options={{
                      readOnly: !isLockedMode,
                      contextmenu: !isLockedMode,
                      dragAndDrop: !isLockedMode,
                      dropIntoEditor: { enabled: !isLockedMode },
                      fontSize: 13.5,
                      fontFamily: 'JetBrains Mono, ui-monospace, monospace',
                      minimap: { enabled: false },
                      scrollBeyondLastLine: false,
                      lineNumbers: 'on',
                      autoIndent: 'full',
                      quickSuggestions: true,
                      automaticLayout: true,
                      padding: { top: 10, bottom: 10 },
                    }}
                  />
                </div>
              </div>

              {testOutcome && (
                <div className="p-4 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span
                      className={`font-semibold flex items-center gap-1.5 ${
                        testOutcome.allPassed
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {testOutcome.allPassed ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <XCircle className="w-4 h-4" />
                      )}
                      <span>
                        {testOutcome.passedCount} / {testOutcome.totalTests} Test Cases Passed
                      </span>
                    </span>
                    <span className="font-mono tabular-nums text-slate-400">
                      {testOutcome.durationMs} ms
                    </span>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {testOutcome.testResults.map((tr, idx) => (
                      <div
                        key={idx}
                        className={`p-3 rounded-lg border text-xs space-y-1 ${
                          tr.passed
                            ? 'bg-emerald-500/8 border-emerald-500/30'
                            : 'bg-rose-500/8 border-rose-500/30'
                        }`}
                      >
                        <div className="font-medium flex items-center justify-between">
                          <span>{tr.label}</span>
                          <span>{tr.passed ? 'Passed' : 'Failed'}</span>
                        </div>
                        <div className="font-mono text-slate-600 dark:text-slate-300">
                          Expected: {tr.expectedStdout} · Got: {tr.actualStdout || '(empty)'}
                        </div>
                        {tr.stderr && (
                          <div className="font-mono text-rose-600 dark:text-rose-300 truncate">
                            {tr.stderr}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <p className="text-[11px] text-slate-500 dark:text-[#A7B0BE] px-1">
                Note: Locked Challenge Mode enforces browser-level clipboard, shortcut, context-menu, and drag-and-drop restrictions inside this workspace while keeping normal editing intact; for high-stakes proctored exams, a dedicated managed lockdown browser or supervised environment is recommended.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
