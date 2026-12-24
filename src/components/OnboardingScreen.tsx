import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Check, Code2, Globe2, GraduationCap } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { AmbientCodeField3D } from './AmbientCodeField3D';
import { InteractiveCard } from './InteractiveCard';
import {
  EXPLANATION_LANGUAGES,
  PROGRAMMING_LANGUAGES,
  type ExplanationLanguage,
  type ProgrammingLanguage,
  type SkillLevel,
  type StudentProfile,
} from '../types';

interface OnboardingScreenProps {
  student: StudentProfile;
  onComplete: (updated: StudentProfile) => void;
  resolvedTheme?: 'dark' | 'light';
}

export const OnboardingScreen: React.FC<OnboardingScreenProps> = ({
  student,
  onComplete,
  resolvedTheme = 'dark',
}) => {
  const { language: uiLanguage, setLanguage, t } = useI18n();
  const skillLevels: { id: SkillLevel; title: string; desc: string }[] = [
    { id: 'beginner', title: t.onboarding.beginner, desc: t.onboarding.beginnerDesc },
    { id: 'intermediate', title: t.onboarding.intermediate, desc: t.onboarding.intermediateDesc },
    { id: 'advanced', title: t.onboarding.advanced, desc: t.onboarding.advancedDesc },
  ];

  const [displayName, setDisplayName] = useState(student.displayName || 'Student');
  const [learningGoal, setLearningGoal] = useState(
    student.learningGoal || 'Understand coding concepts deeply instead of memorizing syntax'
  );
  const [preferredLanguage, setPreferredLanguage] = useState<ExplanationLanguage>(
    uiLanguage || student.preferredLanguage || 'English'
  );
  const [enabledLanguages, setEnabledLanguages] = useState<ProgrammingLanguage[]>(
    student.enabledLanguages?.length
      ? student.enabledLanguages
      : ['python', 'javascript', 'c', 'cpp', 'java']
  );
  const [skillLevel, setSkillLevel] = useState<SkillLevel>(
    student.skillLevel || 'beginner'
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleProgLang = (id: ProgrammingLanguage) => {
    setEnabledLanguages((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((item) => item !== id) : prev;
      }
      return [...prev, id];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await apiRequest<{ student: StudentProfile }>(
        '/api/profile/onboarding',
        {
          method: 'PUT',
          body: JSON.stringify({
            displayName,
            learningGoal,
            preferredLanguage,
            enabledLanguages,
            skillLevel,
          }),
        }
      );
      onComplete(res.student);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save preferences.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-slate-50 dark:bg-[#0B1117] text-slate-900 dark:text-slate-100 flex flex-col overflow-x-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-cover bg-center bg-no-repeat"
        style={{
          backgroundImage: "url('/images/mentor-concept-nebula.jpg')",
          opacity: resolvedTheme === 'dark' ? 0.34 : 0.14,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-gradient-to-b from-slate-50/88 via-slate-50/82 to-cyan-50/85 dark:from-[#0B1117]/84 dark:via-[#0B1117]/78 dark:to-[#091522]/90"
      />
      <AmbientCodeField3D resolvedTheme={resolvedTheme} intensity="subtle" />

      <header className="relative z-20 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/75 dark:bg-[#0B1117]/75 backdrop-blur-xl px-6 lg:px-12 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-600 dark:text-cyan-400">
            <Code2 className="w-4 h-4" />
          </div>
          <span className="font-display font-semibold text-lg tracking-tight">
            Beyond Syntax
          </span>
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          Step 1 of 1 · Personalize Your Learning
        </span>
      </header>

      <main className="relative z-10 flex-1 max-w-4xl w-full mx-auto px-6 py-10 lg:py-14">
        <motion.form
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          onSubmit={handleSubmit}
          className="space-y-8"
        >
          <div className="space-y-2">
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
              {t.onboarding.title}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
              {t.onboarding.subtitle}
            </p>
          </div>

          {error && (
            <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-sm text-rose-600 dark:text-rose-300">
              {error}
            </div>
          )}

          <InteractiveCard
            tiltIntensity={0}
            className="p-5 rounded-2xl bg-white/80 dark:bg-[#111922]/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800 grid sm:grid-cols-2 gap-4"
          >
            <div className="space-y-1.5">
              <label htmlFor="onboardName" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.onboarding.displayName}
              </label>
              <input
                id="onboardName"
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/90 border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="onboardGoal" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.onboarding.learningGoal}
              </label>
              <input
                id="onboardGoal"
                type="text"
                value={learningGoal}
                onChange={(e) => setLearningGoal(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-slate-50/90 dark:bg-[#0B1117]/90 border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </InteractiveCard>

          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
              <h2 className="font-display text-sm font-semibold">
                {t.onboarding.preferredLangTitle}
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t.onboarding.preferredLangDesc}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {EXPLANATION_LANGUAGES.map((lang) => {
                const active = preferredLanguage === lang.id;
                return (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => {
                      setPreferredLanguage(lang.id);
                      setLanguage(lang.id);
                    }}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer backdrop-blur-md ${
                      active
                        ? 'bg-cyan-500/18 border-cyan-400 text-slate-900 dark:text-white shadow-sm shadow-cyan-500/15 -translate-y-0.5'
                        : 'bg-white/75 dark:bg-[#111922]/75 border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-cyan-500/40'
                    }`}
                  >
                    <div className="text-sm font-medium">{lang.nativeLabel}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {lang.label}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <Code2 className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
              <h2 className="font-display text-sm font-semibold">
                {t.onboarding.progLangTitle}
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t.onboarding.progLangDesc}
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {PROGRAMMING_LANGUAGES.map((lang) => {
                const selected = enabledLanguages.includes(lang.id);
                return (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => toggleProgLang(lang.id)}
                    className={`p-3 rounded-xl border text-left transition-all flex items-start justify-between gap-2 cursor-pointer backdrop-blur-md ${
                      selected
                        ? 'bg-cyan-500/18 border-cyan-400 text-slate-900 dark:text-white shadow-sm shadow-cyan-500/15 -translate-y-0.5'
                        : 'bg-white/75 dark:bg-[#111922]/75 border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-cyan-500/40'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-medium">{lang.label}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {lang.runtime}
                      </div>
                    </div>
                    {selected && <Check className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0 mt-0.5" />}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
              <h2 className="font-display text-sm font-semibold">{t.onboarding.skillLevelTitle}</h2>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              {skillLevels.map((lvl) => {
                const active = skillLevel === lvl.id;
                return (
                  <button
                    key={lvl.id}
                    type="button"
                    onClick={() => setSkillLevel(lvl.id)}
                    className={`p-4 rounded-xl border text-left transition-all space-y-1 cursor-pointer backdrop-blur-md ${
                      active
                        ? 'bg-cyan-500/18 border-cyan-400 text-slate-900 dark:text-white shadow-sm shadow-cyan-500/15 -translate-y-0.5'
                        : 'bg-white/75 dark:bg-[#111922]/75 border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-cyan-500/40'
                    }`}
                  >
                    <div className="text-sm font-semibold">{lvl.title}</div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {lvl.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="py-2.5 px-6 rounded-xl bg-gradient-to-r from-cyan-600 to-teal-600 hover:from-cyan-500 hover:to-teal-500 text-white text-sm font-medium transition-all flex items-center gap-2 shadow-md shadow-cyan-900/20 disabled:opacity-60 cursor-pointer"
            >
              <span>{saving ? t.onboarding.saving : t.onboarding.submit}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </motion.form>
      </main>
    </div>
  );
};
