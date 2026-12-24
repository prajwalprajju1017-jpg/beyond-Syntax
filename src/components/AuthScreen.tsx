import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Building2,
  Calendar,
  CheckCircle2,
  Code2,
  Compass,
  Cpu,
  Eye,
  EyeOff,
  Globe2,
  GraduationCap,
  Layers,
  Lightbulb,
  LineChart,
  Lock,
  Mail,
  MapPin,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  Terminal,
  User,
} from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import { LanguageSelector, useI18n } from '../lib/i18n';
import { AmbientCodeField3D } from './AmbientCodeField3D';
import { ConceptOrbit3D, type ConceptNode3D } from './ConceptOrbit3D';
import { InteractiveCard } from './InteractiveCard';
import {
  EXPLANATION_LANGUAGES,
  type ExplanationLanguage,
  type SkillLevel,
  type StudentProfile,
} from '../types';

interface AuthScreenProps {
  onAuthenticated: (student: StudentProfile) => void;
  resolvedTheme?: 'dark' | 'light';
}

type AuthMode = 'login' | 'register' | 'reset';

const LIVE_DEMOS = [
  {
    id: 'python',
    label: 'Python',
    code: 'nums = [10, 20, 30]\nprint(nums[3])',
    error: 'IndexError: list index out of range',
    concept: 'Zero-Based Indexing & Bounds',
    insight:
      'A 3-item list occupies indices 0, 1, and 2. Index 3 steps past the final memory slot.',
  },
  {
    id: 'javascript',
    label: 'JavaScript',
    code: 'const user = null;\nconsole.log(user.name);',
    error: "TypeError: Cannot read properties of null (reading 'name')",
    concept: 'Null Guards & Optional Chaining',
    insight:
      'Accessing properties before verifying object existence breaks execution; guard with user?.name.',
  },
  {
    id: 'cpp',
    label: 'C++',
    code: 'int arr[3] = {1, 2, 3};\nfor (int i = 0; i <= 3; i++) sum += arr[i];',
    error: 'Undefined Behavior: Off-by-one loop boundary (i <= 3)',
    concept: 'Half-Open Loop Intervals [0, N)',
    insight:
      'Using i < n ensures the loop executes exactly n times without reading unallocated stack memory.',
  },
];

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onAuthenticated,
  resolvedTheme = 'dark',
}) => {
  const { language, setLanguage, t } = useI18n();

  const learningStages = useMemo(
    () => [
      {
        step: '01',
        label: t.auth.stage01,
        icon: Code2,
        color: '#22d3ee',
        detail: 'Write or paste code in Python, JavaScript, C, or C++ inside a safe sandbox.',
      },
      {
        step: '02',
        label: t.auth.stage02,
        icon: Search,
        color: '#38bdf8',
        detail: 'Capture runtime tracebacks and pinpoint exact line-level state transitions.',
      },
      {
        step: '03',
        label: t.auth.stage03,
        icon: Lightbulb,
        color: '#10b981',
        detail: 'Map every error to the underlying computer science concept you need next.',
      },
      {
        step: '04',
        label: t.auth.stage04,
        icon: BookOpen,
        color: '#818cf8',
        detail: 'Read crystal-clear AI explanations tailored in your chosen native language.',
      },
      {
        step: '05',
        label: t.auth.stage05,
        icon: Target,
        color: '#f59e0b',
        detail: 'Practice targeted micro-challenges generated directly from your past mistakes.',
      },
      {
        step: '06',
        label: t.auth.stage06,
        icon: LineChart,
        color: '#a78bfa',
        detail: 'Track real mastery evidence and watch recurring mistakes turn into strengths.',
      },
      {
        step: '07',
        label: t.auth.stage07,
        icon: Compass,
        color: '#34d399',
        detail: 'Follow an adaptive roadmap guided step-by-step by your AI Learning Mentor.',
      },
    ],
    [t]
  );

  const orbitNodes: ConceptNode3D[] = useMemo(
    () =>
      learningStages.map((s) => ({
        id: s.step,
        label: s.label,
        badge: `STAGE ${s.step}`,
        description: s.detail,
        color: s.color,
      })),
    [learningStages]
  );

  const [selectedStageStep, setSelectedStageStep] = useState<string>('01');
  const [selectedDemoIdx, setSelectedDemoIdx] = useState<number>(0);
  const [tracedDemo, setTracedDemo] = useState<boolean>(true);

  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState(() => {
    try {
      return window.sessionStorage.getItem('c2c_remembered_email') || '';
    } catch {
      return '';
    }
  });
  const [rememberEmail, setRememberEmail] = useState(true);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [institutionName, setInstitutionName] = useState('');
  const [courseStream, setCourseStream] = useState('');
  const [academicYear, setAcademicYear] = useState('1st Year');
  const [cityLocation, setCityLocation] = useState('');
  const [regSkillLevel, setRegSkillLevel] = useState<SkillLevel>('beginner');
  const [regPreferredLanguage, setRegPreferredLanguage] = useState<ExplanationLanguage>(language);
  const [learningGoal, setLearningGoal] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const passwordStrength = useMemo(() => {
    if (!password) return { score: 0, label: '', barClass: 'w-0 bg-slate-600' };
    let score = 1;
    if (password.length >= 8) score++;
    if (/[A-Z]/.test(password) && /[0-9]/.test(password)) score++;
    if (/[^A-Za-z0-9]/.test(password) && password.length >= 10) score++;
    if (score <= 1) return { score: 1, label: 'Weak', barClass: 'w-1/3 bg-rose-500' };
    if (score === 2) return { score: 2, label: 'Fair', barClass: 'w-2/3 bg-amber-500' };
    return { score: 3, label: 'Strong', barClass: 'w-full bg-emerald-500' };
  }, [password]);

  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetCode, setResetCode] = useState('');
  const [previewResetCode, setPreviewResetCode] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const activeStage =
    learningStages.find((s) => s.step === selectedStageStep) || learningStages[0];
  const activeDemo = LIVE_DEMOS[selectedDemoIdx];

  const persistRememberedEmail = (targetEmail: string) => {
    try {
      if (rememberEmail && targetEmail.trim()) {
        window.sessionStorage.setItem('c2c_remembered_email', targetEmail.trim());
      } else {
        window.sessionStorage.removeItem('c2c_remembered_email');
      }
    } catch {
      // Ignore storage failures
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if (mode === 'register') {
      if (displayName.trim().length < 2) {
        setError('Please enter your full name (at least 2 characters).');
        return;
      }
      if (institutionName.trim().length < 2) {
        setError('Please enter your educational institute, college, or school name.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match. Please re-enter the same password.');
        return;
      }
    }

    setLoading(true);

    try {
      if (mode === 'login') {
        const res = await apiRequest<{ token: string; student: StudentProfile }>(
          '/api/auth/login',
          {
            method: 'POST',
            body: JSON.stringify({ email, password }),
          }
        );
        persistRememberedEmail(email);
        setAuthToken(res.token);
        onAuthenticated(res.student);
      } else if (mode === 'register') {
        const res = await apiRequest<{ token: string; student: StudentProfile }>(
          '/api/auth/register',
          {
            method: 'POST',
            body: JSON.stringify({
              email,
              password,
              displayName: displayName.trim(),
              institutionName: institutionName.trim(),
              courseStream: courseStream.trim(),
              academicYear,
              cityLocation: cityLocation.trim(),
              skillLevel: regSkillLevel,
              preferredLanguage: regPreferredLanguage,
              learningGoal:
                learningGoal.trim() ||
                'Understand coding concepts deeply instead of memorizing syntax',
            }),
          }
        );
        persistRememberedEmail(email);
        setAuthToken(res.token);
        onAuthenticated(res.student);
      } else if (mode === 'reset') {
        if (resetStep === 'request') {
          const res = await apiRequest<{ message: string; previewResetCode?: string }>(
            '/api/auth/forgot-password',
            {
              method: 'POST',
              body: JSON.stringify({ email }),
            }
          );
          setInfo(res.message);
          if (res.previewResetCode) {
            setPreviewResetCode(res.previewResetCode);
            setResetCode(res.previewResetCode);
          }
          setResetStep('confirm');
        } else {
          const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
            method: 'POST',
            body: JSON.stringify({ email, code: resetCode, newPassword }),
          });
          setInfo(res.message);
          setMode('login');
          setResetStep('request');
          setPreviewResetCode(null);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGuestStart = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; student: StudentProfile }>(
        '/api/auth/guest',
        { method: 'POST' }
      );
      setAuthToken(res.token);
      onAuthenticated(res.student);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start guest session.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-slate-50 dark:bg-[#0B1117] text-slate-900 dark:text-slate-100 flex flex-col overflow-x-hidden">
      {/* Layered Background Image + Atmospheric Scrim + Interactive 3D Field */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-cover bg-center bg-no-repeat transition-opacity duration-500"
        style={{
          backgroundImage: "url('/images/hero-neural-code.jpg')",
          opacity: resolvedTheme === 'dark' ? 0.36 : 0.14,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-gradient-to-br from-slate-50/90 via-slate-50/80 to-cyan-50/85 dark:from-[#0B1117]/88 dark:via-[#0B1117]/74 dark:to-[#091522]/90"
      />
      <AmbientCodeField3D resolvedTheme={resolvedTheme} intensity="normal" />

      {/* Glass Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/75 dark:bg-[#0B1117]/75 backdrop-blur-xl px-4 sm:px-6 lg:px-12 py-3 sm:py-3.5 flex items-center justify-between gap-2 sm:gap-6">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 shrink">
          <div className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 rounded-xl bg-gradient-to-br from-cyan-500/25 to-indigo-500/20 border border-cyan-500/40 flex items-center justify-center text-cyan-600 dark:text-cyan-400 shadow-sm shadow-cyan-500/15">
            <Code2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <span className="font-display font-semibold text-base sm:text-lg tracking-tight block leading-none truncate">
              Beyond Syntax
            </span>
            <span className="hidden sm:block text-[10px] font-mono text-cyan-600 dark:text-cyan-400/85 truncate">
              INTERACTIVE 3D LEARNING ENGINE
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div className="text-xs text-slate-500 dark:text-slate-400 hidden md:block whitespace-nowrap">
            {t.auth.tagline}
          </div>
          <LanguageSelector value={language} onChange={setLanguage} />
        </div>
      </header>

      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-10 py-5 sm:py-8 lg:py-12 space-y-8 sm:space-y-10 min-w-0">
        {/* Top Hero Grid: Interactive 3D Showcase + Auth Card */}
        <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-12 gap-6 sm:gap-8 lg:gap-10 items-start min-w-0">
          {/* Left Column: Hero + Interactive 3D Concept Core */}
          <section className="lg:col-span-7 space-y-5 sm:space-y-6 min-w-0 w-full max-w-full">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45 }}
              className="space-y-3 sm:space-y-3.5 min-w-0"
            >
              <div className="inline-flex max-w-full items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/12 border border-cyan-500/30 text-[11px] sm:text-xs font-medium text-cyan-700 dark:text-cyan-300">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t.auth.badge}</span>
              </div>
              <h1 className="font-display text-2xl sm:text-4xl lg:text-[2.75rem] font-semibold tracking-tight leading-[1.15] text-balance break-words">
                {t.auth.heroTitle}
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl break-words">
                {t.auth.heroSubtitle}
              </p>
            </motion.div>

            {/* Interactive 3D Model Viewport */}
            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.5, delay: 0.08 }}
            >
              <ConceptOrbit3D
                nodes={orbitNodes}
                selectedId={selectedStageStep}
                onSelectNode={(node) => setSelectedStageStep(node.id)}
                resolvedTheme={resolvedTheme}
                heightClass="h-[320px] sm:h-[360px]"
                caption="Drag to spin 3D model · Click any orbiting stage node"
              />
            </motion.div>

            {/* Interactive 7-Stage Core Learning Cycle linked to 3D Nodes */}
            <InteractiveCard
              tiltIntensity={0}
              className="border border-slate-200/80 dark:border-slate-800/90 bg-white/80 dark:bg-[#111922]/80 backdrop-blur-md rounded-2xl p-5 space-y-4 shadow-lg shadow-slate-950/5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-cyan-500" />
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t.auth.cycleTitle}
                  </h2>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {t.auth.cycleSubtitle}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                {learningStages.map((stage) => {
                  const Icon = stage.icon;
                  const isActive = selectedStageStep === stage.step;
                  return (
                    <button
                      key={stage.step}
                      type="button"
                      onClick={() => setSelectedStageStep(stage.step)}
                      className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer group ${
                        isActive
                          ? 'bg-cyan-500/15 border-cyan-400/60 shadow-sm shadow-cyan-500/15 -translate-y-0.5'
                          : 'bg-slate-50/80 dark:bg-[#0D141C]/80 border-slate-200/80 dark:border-slate-800/80 hover:border-cyan-500/40'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                        <span className="font-mono tabular-nums">{stage.step}</span>
                        <Icon
                          className={`w-3.5 h-3.5 transition-transform group-hover:scale-110 ${
                            isActive
                              ? 'text-cyan-500 dark:text-cyan-300'
                              : 'text-cyan-600/80 dark:text-cyan-400/80'
                          }`}
                        />
                      </div>
                      <div className="text-[11px] font-medium text-slate-800 dark:text-slate-200 leading-snug line-clamp-2">
                        {stage.label}
                      </div>
                    </button>
                  );
                })}
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={activeStage.step}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2 }}
                  className="p-3.5 rounded-xl bg-slate-100/80 dark:bg-[#0B1117]/85 border border-slate-200/70 dark:border-slate-800/90 flex items-start gap-3"
                >
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border"
                    style={{
                      backgroundColor: `${activeStage.color}18`,
                      borderColor: `${activeStage.color}55`,
                      color: activeStage.color,
                    }}
                  >
                    <activeStage.icon className="w-4 h-4" />
                  </div>
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <span className="font-mono text-cyan-600 dark:text-cyan-400">
                        {activeStage.step}
                      </span>
                      <span>{activeStage.label}</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {activeStage.detail}
                    </p>
                  </div>
                </motion.div>
              </AnimatePresence>
            </InteractiveCard>
          </section>

          {/* Right Column: Enhanced Interactive Auth Portal + Live Concept Sandbox Preview */}
          <section className="lg:col-span-5 space-y-5">
            <InteractiveCard
              tiltIntensity={1.5}
              className="bg-white/90 dark:bg-[#111922]/90 backdrop-blur-2xl border border-slate-200/85 dark:border-[#2B3748] rounded-2xl p-6 sm:p-7 space-y-5 shadow-2xl shadow-cyan-950/20"
            >
              {/* Portal Header + Security Status */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/12 border border-cyan-500/30 text-[11px] font-medium text-cyan-700 dark:text-[#20D9D2]">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Student Learning Portal</span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-400">
                    {mode === 'register' ? 'Academic Setup' : 'Encrypted Session'}
                  </span>
                </div>
                <div>
                  <h2 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-[#F5F7FA]">
                    {mode === 'login'
                      ? t.auth.signInTitle
                      : mode === 'register'
                      ? t.auth.registerTitle
                      : t.auth.resetTitle}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                    {mode === 'login'
                      ? t.auth.signInSubtitle
                      : mode === 'register'
                      ? 'Tell us your name, school or college, and learning preferences to tailor your workspace.'
                      : t.auth.resetSubtitle}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-[#0B1117]/90 border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                    setInfo(null);
                  }}
                  className={`py-2 px-3 text-xs font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                    mode === 'login'
                      ? 'bg-white dark:bg-[#1C2533] text-slate-900 dark:text-[#20D9D2] border border-transparent dark:border-[#20D9D2]/30 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {t.auth.signInTab}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                    setInfo(null);
                  }}
                  className={`py-2 px-3 text-xs font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                    mode === 'register'
                      ? 'bg-white dark:bg-[#1C2533] text-slate-900 dark:text-[#20D9D2] border border-transparent dark:border-[#20D9D2]/30 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {t.auth.createAccountTab}
                </button>
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-700 dark:text-rose-300"
                >
                  {error}
                </div>
              )}

              {info && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/35 text-xs text-emerald-700 dark:text-emerald-300 space-y-1">
                  <p>{info}</p>
                  {previewResetCode && (
                    <p className="font-mono font-semibold">
                      Verification code: {previewResetCode}
                    </p>
                  )}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3.5">
                {mode === 'register' && (
                  <>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="displayName"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        {t.auth.fullName} <span className="text-rose-400">*</span>
                      </label>
                      <div className="relative">
                        <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          id="displayName"
                          type="text"
                          required
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="e.g. Aarav Sharma"
                          className="w-full pl-9 pr-3.5 py-2.5 text-sm rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/90 border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/15 transition-all"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div className="space-y-1.5">
                  <label
                    htmlFor="email"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    {t.auth.studentEmail}{' '}
                    {mode === 'register' && <span className="text-rose-400">*</span>}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="student@college.edu"
                      className="w-full pl-9 pr-3.5 py-2.5 text-sm rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/90 border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/15 transition-all"
                    />
                  </div>
                </div>

                {mode === 'register' && (
                  <div className="space-y-3 pt-1 border-t border-slate-200/70 dark:border-slate-800/80">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                      Academic &amp; Student Details
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="institutionName"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Educational Institute / School / College{' '}
                        <span className="text-rose-400">*</span>
                      </label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          id="institutionName"
                          type="text"
                          required
                          value={institutionName}
                          onChange={(e) => setInstitutionName(e.target.value)}
                          placeholder="e.g. RV College of Engineering / National Public School"
                          className="w-full pl-9 pr-3.5 py-2 text-sm rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/90 border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/15 transition-all"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label
                          htmlFor="courseStream"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Course / Stream
                        </label>
                        <div className="relative">
                          <GraduationCap className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            id="courseStream"
                            type="text"
                            list="courseSuggestions"
                            value={courseStream}
                            onChange={(e) => setCourseStream(e.target.value)}
                            placeholder="e.g. B.Tech CSE, BCA, 12th"
                            className="w-full pl-8 pr-3 py-2 text-xs rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/90 border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500"
                          />
                          <datalist id="courseSuggestions">
                            <option value="B.E. / B.Tech Computer Science" />
                            <option value="BCA / B.Sc Computer Science" />
                            <option value="MCA / M.Tech" />
                            <option value="Diploma in Computer Engineering" />
                            <option value="High School (Class 9–12)" />
                            <option value="Self-Taught / Coding Bootcamp" />
                          </datalist>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="academicYear"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Year / Grade
                        </label>
                        <div className="relative">
                          <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <select
                            id="academicYear"
                            value={academicYear}
                            onChange={(e) => setAcademicYear(e.target.value)}
                            className="w-full pl-8 pr-3 py-2 text-xs rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/90 border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500"
                          >
                            <option value="1st Year">1st Year</option>
                            <option value="2nd Year">2nd Year</option>
                            <option value="3rd Year">3rd Year</option>
                            <option value="4th Year / Final">4th Year / Final</option>
                            <option value="High School (9th-12th)">High School (9th–12th)</option>
                            <option value="Postgraduate">Postgraduate</option>
                            <option value="Self-Learner">Self-Learner</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label
                          htmlFor="cityLocation"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          City / State (Optional)
                        </label>
                        <div className="relative">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            id="cityLocation"
                            type="text"
                            value={cityLocation}
                            onChange={(e) => setCityLocation(e.target.value)}
                            placeholder="e.g. Bengaluru, KA"
                            className="w-full pl-8 pr-3 py-2 text-xs rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/90 border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="regSkillLevel"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Coding Experience
                        </label>
                        <select
                          id="regSkillLevel"
                          value={regSkillLevel}
                          onChange={(e) => setRegSkillLevel(e.target.value as SkillLevel)}
                          className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/90 border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500"
                        >
                          <option value="beginner">Beginner (Learning Basics)</option>
                          <option value="intermediate">Intermediate (Loops &amp; Functions)</option>
                          <option value="advanced">Advanced (DSA &amp; Systems)</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label
                          htmlFor="regPreferredLang"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Explanation Language
                        </label>
                        <div className="relative">
                          <Globe2 className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <select
                            id="regPreferredLang"
                            value={regPreferredLanguage}
                            onChange={(e) =>
                              setRegPreferredLanguage(e.target.value as ExplanationLanguage)
                            }
                            className="w-full pl-8 pr-3 py-2 text-xs rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/90 border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500"
                          >
                            {EXPLANATION_LANGUAGES.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.nativeLabel} ({l.label})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="learningGoal"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Primary Goal (Optional)
                        </label>
                        <input
                          id="learningGoal"
                          type="text"
                          value={learningGoal}
                          onChange={(e) => setLearningGoal(e.target.value)}
                          placeholder="e.g. Master Python & debugging"
                          className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/90 border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {mode !== 'reset' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="password"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        {t.auth.password} {mode === 'register' && <span className="text-rose-400">*</span>}
                      </label>
                      {mode === 'login' && (
                        <button
                          type="button"
                          onClick={() => {
                            setMode('reset');
                            setResetStep('request');
                            setError(null);
                            setInfo(null);
                          }}
                          className="text-xs text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                        >
                          {t.auth.forgotPassword}
                        </button>
                      )}
                    </div>

                    <div className={mode === 'register' ? 'grid sm:grid-cols-2 gap-2.5' : ''}>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          id="password"
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Minimum 6 characters"
                          className="w-full pl-9 pr-10 py-2.5 text-sm rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/90 border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/15 transition-all"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>

                      {mode === 'register' && (
                        <div className="relative">
                          <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            id="confirmPassword"
                            type={showPassword ? 'text' : 'password'}
                            required
                            minLength={6}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="Confirm password"
                            aria-label="Confirm Password"
                            className="w-full pl-9 pr-3.5 py-2.5 text-sm rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/90 border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/15 transition-all"
                          />
                        </div>
                      )}
                    </div>

                    {mode === 'register' && password && (
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <div className="flex-1 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div className={`h-full transition-all duration-300 ${passwordStrength.barClass}`} />
                        </div>
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {passwordStrength.label}
                          {confirmPassword && password !== confirmPassword ? ' · Mismatch' : ''}
                        </span>
                      </div>
                    )}

                    {mode === 'login' && (
                      <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer pt-0.5">
                        <input
                          type="checkbox"
                          checked={rememberEmail}
                          onChange={(e) => setRememberEmail(e.target.checked)}
                          className="accent-cyan-500 rounded"
                        />
                        <span>Remember my email on this session</span>
                      </label>
                    )}
                  </div>
                )}

                {mode === 'reset' && resetStep === 'confirm' && (
                  <>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="resetCode"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        6-Digit Reset Code
                      </label>
                      <input
                        id="resetCode"
                        type="text"
                        required
                        value={resetCode}
                        onChange={(e) => setResetCode(e.target.value)}
                        placeholder="123456"
                        className="w-full px-3.5 py-2.5 text-sm font-mono rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/90 border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="newPassword"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        New Password
                      </label>
                      <input
                        id="newPassword"
                        type="password"
                        required
                        minLength={6}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Minimum 6 characters"
                        className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/90 border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500"
                      />
                    </div>
                  </>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-cyan-600 via-teal-600 to-cyan-500 hover:from-cyan-500 hover:to-teal-500 text-white text-sm font-semibold transition-all flex items-center justify-center gap-2 shadow-lg shadow-cyan-900/25 disabled:opacity-60 cursor-pointer"
                >
                  <span>
                    {loading
                      ? t.auth.pleaseWait
                      : mode === 'login'
                      ? t.auth.signInTab
                      : mode === 'register'
                      ? t.auth.createAccountTab
                      : resetStep === 'request'
                      ? t.auth.sendResetCode
                      : t.auth.updatePassword}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                {mode === 'reset' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                      setInfo(null);
                    }}
                    className="w-full text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {t.auth.backToSignIn}
                  </button>
                )}
              </form>

              {mode === 'login' && (
                <div className="grid grid-cols-3 gap-2 pt-1">
                  {[
                    { label: 'Visual Execution', sub: 'Step tracer' },
                    { label: '7 Languages', sub: 'Native AI help' },
                    { label: '5 Runtimes', sub: 'Safe sandbox' },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="p-2 rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/80 border border-slate-200/80 dark:border-slate-800/90 text-center"
                    >
                      <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 flex items-center justify-center gap-1">
                        <CheckCircle2 className="w-3 h-3 text-cyan-500 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        {item.sub}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                <span className="shrink mx-3 text-xs text-slate-400">{t.auth.or}</span>
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              </div>

              <button
                type="button"
                onClick={handleGuestStart}
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-300/90 dark:border-cyan-500/35 hover:border-cyan-400 bg-slate-50/80 dark:bg-[#0D141C]/90 text-sm font-medium text-slate-800 dark:text-slate-100 transition-all flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                <span>{t.auth.continueGuest}</span>
              </button>
            </InteractiveCard>

            {/* Interactive Live Mistake -> Concept Simulator Card */}
            <InteractiveCard
              tiltIntensity={3}
              className="bg-white/80 dark:bg-[#111922]/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <Terminal className="w-4 h-4 text-cyan-500" />
                  <span>Interactive Trace Simulator</span>
                </div>
                <div className="flex items-center gap-1">
                  {LIVE_DEMOS.map((demo, idx) => (
                    <button
                      key={demo.id}
                      type="button"
                      onClick={() => {
                        setSelectedDemoIdx(idx);
                        setTracedDemo(true);
                      }}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-mono transition-colors cursor-pointer ${
                        selectedDemoIdx === idx
                          ? 'bg-cyan-500/20 text-cyan-600 dark:text-cyan-300 border border-cyan-500/40'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      {demo.label}
                    </button>
                  ))}
                </div>
              </div>

              <pre className="p-3 rounded-xl bg-slate-900 text-cyan-200 font-mono text-[11.5px] leading-relaxed overflow-x-auto border border-slate-800">
                <code>{activeDemo.code}</code>
              </pre>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono text-rose-500 dark:text-rose-400 truncate">
                  {activeDemo.error}
                </span>
                <button
                  type="button"
                  onClick={() => setTracedDemo((v) => !v)}
                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium hover:bg-emerald-500/25 transition-colors cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  <span>{tracedDemo ? 'Concept Mapped' : 'Trace Concept'}</span>
                </button>
              </div>

              {tracedDemo && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    <Cpu className="w-3.5 h-3.5" />
                    <span>{activeDemo.concept}</span>
                  </div>
                  <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    {activeDemo.insight}
                  </p>
                </div>
              )}
            </InteractiveCard>
          </section>
        </div>

        {/* Interactive Feature Cards Row */}
        <section className="grid sm:grid-cols-3 gap-4">
          <InteractiveCard
            tiltIntensity={5}
            className="p-5 rounded-2xl bg-white/75 dark:bg-[#111922]/75 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/90 space-y-1.5"
          >
            <div className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              {t.auth.feature1Title}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {t.auth.feature1Desc}
            </p>
          </InteractiveCard>

          <InteractiveCard
            tiltIntensity={5}
            glowColor="rgba(16, 185, 129, 0.16)"
            className="p-5 rounded-2xl bg-white/75 dark:bg-[#111922]/75 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/90 space-y-1.5"
          >
            <div className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              {t.auth.feature2Title}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {t.auth.feature2Desc}
            </p>
          </InteractiveCard>

          <InteractiveCard
            tiltIntensity={5}
            glowColor="rgba(129, 140, 248, 0.18)"
            className="p-5 rounded-2xl bg-white/75 dark:bg-[#111922]/75 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/90 space-y-1.5"
          >
            <div className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              {t.auth.feature3Title}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {t.auth.feature3Desc}
            </p>
          </InteractiveCard>
        </section>
      </main>
    </div>
  );
};
