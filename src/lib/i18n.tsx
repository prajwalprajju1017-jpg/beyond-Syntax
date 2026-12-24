import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Globe2 } from 'lucide-react';
import { EXPLANATION_LANGUAGES, type ExplanationLanguage } from '../types';
import { apiRequest } from './api';

export interface TranslationsShape {
  nav: {
    dashboard: string;
    studio: string;
    mentor: string;
    practice: string;
    progress: string;
    notifications: string;
    settings: string;
    workspace: string;
    signOut: string;
    language: string;
  };
  auth: {
    tagline: string;
    badge: string;
    heroTitle: string;
    heroSubtitle: string;
    cycleTitle: string;
    cycleSubtitle: string;
    stage01: string;
    stage02: string;
    stage03: string;
    stage04: string;
    stage05: string;
    stage06: string;
    stage07: string;
    feature1Title: string;
    feature1Desc: string;
    feature2Title: string;
    feature2Desc: string;
    feature3Title: string;
    feature3Desc: string;
    signInTitle: string;
    registerTitle: string;
    resetTitle: string;
    signInSubtitle: string;
    registerSubtitle: string;
    resetSubtitle: string;
    signInTab: string;
    createAccountTab: string;
    fullName: string;
    studentEmail: string;
    password: string;
    forgotPassword: string;
    sendResetCode: string;
    updatePassword: string;
    backToSignIn: string;
    or: string;
    continueGuest: string;
    pleaseWait: string;
  };
  onboarding: {
    title: string;
    subtitle: string;
    displayName: string;
    learningGoal: string;
    preferredLangTitle: string;
    preferredLangDesc: string;
    progLangTitle: string;
    progLangDesc: string;
    skillLevelTitle: string;
    beginner: string;
    beginnerDesc: string;
    intermediate: string;
    intermediateDesc: string;
    advanced: string;
    advancedDesc: string;
    submit: string;
    saving: string;
  };
  dashboard: {
    goodMorning: string;
    goodAfternoon: string;
    goodEvening: string;
    goalPrefix: string;
    explanationsIn: string;
    askMentor: string;
    openStudio: string;
    learningProgress: string;
    milestones: string;
    lessonsAndChallenges: string;
    codingPerformance: string;
    attempted: string;
    noChallengesYet: string;
    mistakesResolved: string;
    diagnosed: string;
    totalRuns: string;
    continueLearning: string;
    noActivePath: string;
    startGuidedPath: string;
    weeklyActivity: string;
    weeklyActivityDesc: string;
    sevenDayLog: string;
    conceptMastery: string;
    conceptMasteryDesc: string;
    details: string;
    insufficientEvidence: string;
    insufficientEvidenceDesc: string;
    recommendedNext: string;
  };
  studio: {
    runtime: string;
    resetStarter: string;
    runExplain: string;
    runCode: string;
    running: string;
    explanations: string;
    customStdin: string;
    optional: string;
    outputDiagnostics: string;
    emptyPrompt: string;
    executedSuccess: string;
    compileError: string;
    timedOut: string;
    runtimeError: string;
    conceptAnalysis: string;
    readyTitle: string;
    readyDesc: string;
  };
  mentor: {
    startPathTitle: string;
    whatToLearn: string;
    generatePath: string;
    generating: string;
    savedPaths: string;
    noPaths: string;
    lessonContent: string;
    quickCheck: string;
    verifyAnswer: string;
    askPlaceholder: string;
    send: string;
  };
  practice: {
    topicQuizzes: string;
    mistakeQuiz: string;
    codingChallenges: string;
    allLevels: string;
    verifyAnswer: string;
    generateMistakeQuiz: string;
    runTests: string;
  };
  progress: {
    overview: string;
    mistakeHistory: string;
    insightsTrends: string;
    learningGrowth: string;
    quizPerformance: string;
    conceptLedger: string;
    searchMistakes: string;
  };
  notifications: {
    all: string;
    remindersMilestones: string;
    challenges: string;
    aiTips: string;
    remindersLabel: string;
    enabled: string;
    disabled: string;
    markAllRead: string;
    noneTitle: string;
    noneDesc: string;
    open: string;
    dismiss: string;
  };
  settings: {
    profileDetails: string;
    displayName: string;
    email: string;
    learningGoal: string;
    languagesAppearance: string;
    preferredExplanationLang: string;
    programmingLanguages: string;
    appearance: string;
    dark: string;
    light: string;
    system: string;
    aiMentorNotifications: string;
    skillLevel: string;
    explanationDetail: string;
    mentorDifficulty: string;
    savePreferences: string;
    saving: string;
    saved: string;
    geminiIntegration: string;
    databaseConnection: string;
    privacyControls: string;
    exportData: string;
    clearHistory: string;
  };
}

export const DEFAULT_TRANSLATIONS: TranslationsShape = {
  nav: {
    dashboard: 'Dashboard',
    studio: 'Code Studio',
    mentor: 'AI Learning Mentor',
    practice: 'Practice & Quizzes',
    progress: 'My Progress',
    notifications: 'Notifications',
    settings: 'Profile & Settings',
    workspace: 'Workspace',
    signOut: 'Sign Out',
    language: 'Language',
  },
  auth: {
    tagline: 'Python · JavaScript · C · C++ · 7 Languages',
    badge: 'Student Programming Workspace',
    heroTitle: "Don't Just Fix the Error. Understand Your Thinking.",
    heroSubtitle:
      'Beyond Syntax connects isolated code execution, syntax and runtime diagnostics, multilingual explanations, relatable analogies, and targeted practice into one continuous learning loop.',
    cycleTitle: 'Core Learning Cycle',
    cycleSubtitle: 'Evidence-driven mentorship',
    stage01: 'Write Code',
    stage02: 'Detect Issue',
    stage03: 'Understand Why',
    stage04: 'Learn Concept',
    stage05: 'Practise',
    stage06: 'Track Progress',
    stage07: 'Improve',
    feature1Title: '7 Explanation Languages',
    feature1Desc: 'English, Kannada, Hindi, Telugu, Tamil, Malayalam, and Bengali while keeping code intact.',
    feature2Title: 'Sandboxed Execution',
    feature2Desc: 'Real Python AST inspection, Node.js, GCC, and G++ runtimes with strict isolation.',
    feature3Title: 'Honest Progress Tracking',
    feature3Desc: 'Every chart and mastery bar updates only from your saved attempts and quizzes.',
    signInTitle: 'Sign in to your workspace',
    registerTitle: 'Create student account',
    resetTitle: 'Reset your password',
    signInSubtitle: 'Continue your learning paths, code history, and concept mastery.',
    registerSubtitle: 'Set up your personal coding workspace in under a minute.',
    resetSubtitle: 'Verify your email with a one-time code to choose a new password.',
    signInTab: 'Sign In',
    createAccountTab: 'Create Account',
    fullName: 'Full Name',
    studentEmail: 'Student Email',
    password: 'Password',
    forgotPassword: 'Forgot password?',
    sendResetCode: 'Send Reset Code',
    updatePassword: 'Update Password',
    backToSignIn: 'Back to Sign In',
    or: 'or',
    continueGuest: 'Continue as Guest Student',
    pleaseWait: 'Please wait...',
  },
  onboarding: {
    title: "Let's set up your learning workspace",
    subtitle: 'Personalize your language, runtimes, and starting level.',
    displayName: 'Display Name',
    learningGoal: 'Learning Goal',
    preferredLangTitle: 'Preferred Language (UI & Explanations)',
    preferredLangDesc:
      'Interface labels, mentor lessons, analogies, mistake explanations, and quizzes use this language while keeping code syntax intact.',
    progLangTitle: 'Programming Languages of Interest',
    progLangDesc: 'All listed runtimes are verified and executable in our isolated Code Studio sandbox.',
    skillLevelTitle: 'Current Skill Level',
    beginner: 'Beginner',
    beginnerDesc: 'New to coding or building core fundamentals step by step.',
    intermediate: 'Intermediate',
    intermediateDesc: 'Comfortable with loops and functions; strengthening problem solving.',
    advanced: 'Advanced',
    advancedDesc: 'Focused on deeper debugging, edge cases, and algorithmic precision.',
    submit: 'Continue to Dashboard',
    saving: 'Saving Setup...',
  },
  dashboard: {
    goodMorning: 'Good morning',
    goodAfternoon: 'Good afternoon',
    goodEvening: 'Good evening',
    goalPrefix: 'Goal',
    explanationsIn: 'Explanations in',
    askMentor: 'Ask AI Mentor',
    openStudio: 'Open Code Studio',
    learningProgress: 'Learning Progress',
    milestones: 'milestones',
    lessonsAndChallenges: 'Lessons & solved challenges',
    codingPerformance: 'Coding Performance',
    attempted: 'attempted',
    noChallengesYet: 'No coding challenges attempted yet',
    mistakesResolved: 'Mistakes Resolved',
    diagnosed: 'diagnosed',
    totalRuns: 'total code runs',
    continueLearning: 'Continue Learning',
    noActivePath: 'No active path yet',
    startGuidedPath: 'Start a guided learning path',
    weeklyActivity: 'Weekly Activity',
    weeklyActivityDesc: 'Code runs, quizzes, and practice sessions over the last 7 days',
    sevenDayLog: '7-day log',
    conceptMastery: 'Concept Mastery',
    conceptMasteryDesc: 'Requires 2+ checks for status; 3+ at 80%+ for Mastered',
    details: 'Details',
    insufficientEvidence: 'Insufficient assessment evidence yet.',
    insufficientEvidenceDesc:
      'Complete a targeted check in Code Studio or a Practice quiz to populate mastery bars.',
    recommendedNext: 'Recommended Next Step',
  },
  studio: {
    runtime: 'Runtime',
    resetStarter: 'Reset Starter',
    runExplain: 'Run & Explain Concept',
    runCode: 'Run Code',
    running: 'Running...',
    explanations: 'Explanations',
    customStdin: 'Custom Program Input (stdin)',
    optional: 'Optional',
    outputDiagnostics: 'Output & Diagnostics',
    emptyPrompt:
      'Click Run Code to execute your program in an isolated sandbox and inspect output or AST/compiler diagnostics.',
    executedSuccess: 'Executed Successfully',
    compileError: 'Syntax / Compile Error',
    timedOut: 'Timed Out',
    runtimeError: 'Runtime Error',
    conceptAnalysis: 'Concept & Mistake Analysis',
    readyTitle: 'Ready to execute & explain',
    readyDesc:
      'Run your code to get real execution output, AST/compiler evidence, a beginner-friendly analogy, and a targeted check question.',
  },
  mentor: {
    startPathTitle: 'Start a Learning Path',
    whatToLearn: 'What would you like to understand?',
    generatePath: 'Generate Path',
    generating: 'Generating...',
    savedPaths: 'Your Learning Paths',
    noPaths: 'No learning paths yet. Pick a topic above to create one.',
    lessonContent: 'Lesson Explanation',
    quickCheck: 'Quick Check',
    verifyAnswer: 'Verify Answer',
    askPlaceholder: 'Ask your AI mentor a follow-up question...',
    send: 'Send',
  },
  practice: {
    topicQuizzes: 'Topic Quizzes',
    mistakeQuiz: 'Mistake-Based Quiz',
    codingChallenges: 'Coding Challenges',
    allLevels: 'All Levels',
    verifyAnswer: 'Verify Answer',
    generateMistakeQuiz: 'Generate Mistake Quiz',
    runTests: 'Run Test Cases',
  },
  progress: {
    overview: 'Overview',
    mistakeHistory: 'Mistake History',
    insightsTrends: 'Insights & Trends',
    learningGrowth: 'Learning Growth',
    quizPerformance: 'Quiz Performance',
    conceptLedger: 'Concept Evidence Ledger',
    searchMistakes: 'Search mistakes by concept, language, or error...',
  },
  notifications: {
    all: 'All',
    remindersMilestones: 'Reminders & Milestones',
    challenges: 'Challenges',
    aiTips: 'AI Tips',
    remindersLabel: 'Reminders',
    enabled: 'Enabled',
    disabled: 'Disabled',
    markAllRead: 'Mark all read',
    noneTitle: 'No notifications in this view',
    noneDesc:
      'Updates appear when you complete lessons, fix mistakes independently, or solve coding challenges.',
    open: 'Open',
    dismiss: 'Dismiss',
  },
  settings: {
    profileDetails: 'Profile Details',
    displayName: 'Display Name',
    email: 'Email',
    learningGoal: 'Learning Goal',
    languagesAppearance: 'Languages & Appearance',
    preferredExplanationLang: 'Preferred Language (Website UI & AI Explanations)',
    programmingLanguages: 'Programming Languages',
    appearance: 'Appearance',
    dark: 'dark',
    light: 'light',
    system: 'system',
    aiMentorNotifications: 'AI Mentor & Notifications',
    skillLevel: 'Skill Level',
    explanationDetail: 'Explanation Detail',
    mentorDifficulty: 'Mentor Difficulty',
    savePreferences: 'Save Preferences',
    saving: 'Saving...',
    saved: 'Settings saved.',
    geminiIntegration: 'Gemini AI Integration',
    databaseConnection: 'Database Connection',
    privacyControls: 'Privacy & Data Controls',
    exportData: 'Export Learning Data (JSON)',
    clearHistory: 'Clear Learning History',
  },
};

const STORAGE_KEY = 'c2c_ui_language';
const bundleCache = new Map<ExplanationLanguage, TranslationsShape>([
  ['English', DEFAULT_TRANSLATIONS],
]);

interface I18nContextValue {
  language: ExplanationLanguage;
  t: TranslationsShape;
  loadingLanguage: boolean;
  setLanguage: (lang: ExplanationLanguage) => Promise<void>;
  applyBundle: (lang: ExplanationLanguage, bundle: TranslationsShape) => void;
}

const I18nContext = createContext<I18nContextValue>({
  language: 'English',
  t: DEFAULT_TRANSLATIONS,
  loadingLanguage: false,
  setLanguage: async () => {},
  applyBundle: () => {},
});

function readStoredLanguage(): ExplanationLanguage {
  if (typeof window === 'undefined') return 'English';
  const raw = window.localStorage.getItem(STORAGE_KEY);
  const found = EXPLANATION_LANGUAGES.find((l) => l.id === raw);
  return found ? found.id : 'English';
}

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<ExplanationLanguage>(readStoredLanguage);
  const [translations, setTranslations] = useState<TranslationsShape>(DEFAULT_TRANSLATIONS);
  const [loadingLanguage, setLoadingLanguage] = useState(false);

  const loadBundle = useCallback(async (lang: ExplanationLanguage) => {
    setLanguageState(lang);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, lang);
    }

    const cached = bundleCache.get(lang);
    if (cached) {
      setTranslations(cached);
      return;
    }

    setLoadingLanguage(true);
    try {
      const res = await apiRequest<{
        language: ExplanationLanguage;
        code: string;
        translations: TranslationsShape;
      }>(`/api/i18n/translations?lang=${encodeURIComponent(lang)}`);
      bundleCache.set(res.language, res.translations);
      setTranslations(res.translations);
      if (typeof document !== 'undefined') {
        document.documentElement.lang = res.code;
      }
    } catch {
      // Keep previous translations if network request fails
    } finally {
      setLoadingLanguage(false);
    }
  }, []);

  useEffect(() => {
    if (language !== 'English') {
      loadBundle(language);
    }
  }, []);

  const applyBundle = useCallback((lang: ExplanationLanguage, bundle: TranslationsShape) => {
    bundleCache.set(lang, bundle);
    setLanguageState(lang);
    setTranslations(bundle);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, lang);
    }
  }, []);

  return (
    <I18nContext.Provider
      value={{
        language,
        t: translations,
        loadingLanguage,
        setLanguage: loadBundle,
        applyBundle,
      }}
    >
      {children}
    </I18nContext.Provider>
  );
};

export function useI18n() {
  return useContext(I18nContext);
}

interface LanguageSelectorProps {
  value: ExplanationLanguage;
  onChange: (lang: ExplanationLanguage) => void;
  disabled?: boolean;
  compact?: boolean;
}

/** Dropdown selector showing all 7 supported UI & explanation languages with native labels. */
export const LanguageSelector: React.FC<LanguageSelectorProps> = ({
  value,
  onChange,
  disabled = false,
  compact = false,
}) => {
  return (
    <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111922] text-xs">
      <Globe2 className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
      <select
        aria-label="Select website language"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as ExplanationLanguage)}
        className="bg-transparent text-slate-700 dark:text-slate-200 font-medium focus:outline-none cursor-pointer"
      >
        {EXPLANATION_LANGUAGES.map((l) => (
          <option key={l.id} value={l.id} className="bg-white dark:bg-[#111922]">
            {compact ? l.nativeLabel : `${l.nativeLabel} (${l.label})`}
          </option>
        ))}
      </select>
    </div>
  );
};
