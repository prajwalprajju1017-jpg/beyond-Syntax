/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { apiRequest, setAuthToken, setUnauthorizedHandler } from './lib/api';
import { I18nProvider, type TranslationsShape, useI18n } from './lib/i18n';
import { AuthScreen } from './components/AuthScreen';
import { WorkspaceShell } from './components/WorkspaceShell';
import type {
  AppView,
  ExplanationLanguage,
  NotificationItem,
  ProgrammingLanguage,
  StudentProfile,
} from './types';

const OnboardingScreen = lazy(() =>
  import('./components/OnboardingScreen').then((m) => ({ default: m.OnboardingScreen }))
);
const DashboardView = lazy(() =>
  import('./components/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const CodeStudioView = lazy(() =>
  import('./components/CodeStudioView').then((m) => ({ default: m.CodeStudioView }))
);
const LearningPathView = lazy(() =>
  import('./components/LearningPathView').then((m) => ({ default: m.LearningPathView }))
);
const MentorView = lazy(() =>
  import('./components/MentorView').then((m) => ({ default: m.MentorView }))
);
const PracticeView = lazy(() =>
  import('./components/PracticeView').then((m) => ({ default: m.PracticeView }))
);
const ProgressView = lazy(() =>
  import('./components/ProgressView').then((m) => ({ default: m.ProgressView }))
);
const NotificationsView = lazy(() =>
  import('./components/NotificationsView').then((m) => ({ default: m.NotificationsView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);

function ViewFallback() {
  return (
    <div className="min-h-[280px] flex items-center justify-center">
      <div className="flex items-center gap-2.5 text-sm text-slate-400">
        <span className="h-2 w-2 rounded-full bg-cyan-400 animate-pulse" />
        Loading view...
      </div>
    </div>
  );
}

function resolveTheme(mode: StudentProfile['appearance'] | undefined): 'dark' | 'light' {
  if (mode === 'light') return 'light';
  if (mode === 'system' && typeof window !== 'undefined') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'dark';
}

function AppContent() {
  const { setLanguage, applyBundle } = useI18n();
  const [student, setStudent] = useState<StudentProfile | null>(null);
  const [booting, setBooting] = useState(true);
  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  const [studioPayload, setStudioPayload] = useState<{
    language: ProgrammingLanguage;
    code: string;
  } | null>(null);
  const [mentorTopicPrompt, setMentorTopicPrompt] = useState<string | null>(null);

  const resolvedTheme = resolveTheme(student?.appearance);

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedTheme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [resolvedTheme]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthToken(null);
      setStudent(null);
      setActiveView('dashboard');
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    let active = true;

    apiRequest<{ student: StudentProfile }>('/api/auth/me')
      .then((res) => {
        if (!active) return;
        setStudent(res.student);
        if (res.student.onboardingCompleted) {
          setLanguage(res.student.preferredLanguage);
        }
      })
      .catch(() => {
        if (active) setStudent(null);
      })
      .finally(() => {
        if (active) setBooting(false);
      });

    return () => {
      active = false;
    };
  }, [setLanguage]);

  const handleChangeLanguage = async (nextLang: ExplanationLanguage) => {
    await setLanguage(nextLang);
    if (student) {
      setStudent({ ...student, preferredLanguage: nextLang });
      try {
        const res = await apiRequest<{
          student: StudentProfile;
          bundle?: { language: ExplanationLanguage; translations: TranslationsShape };
        }>('/api/profile/language', {
          method: 'PUT',
          body: JSON.stringify({ preferredLanguage: nextLang }),
        });
        setStudent(res.student);
        if (res.bundle?.translations) {
          applyBundle(res.bundle.language, res.bundle.translations);
        }
      } catch {
        // Keep optimistic UI language
      }
    }
  };

  useEffect(() => {
    if (!student || !student.onboardingCompleted) return;
    apiRequest<{ notifications: NotificationItem[] }>('/api/notifications')
      .then((res) => {
        setUnreadNotifications(res.notifications.filter((n) => !n.isRead).length);
      })
      .catch(() => {});
  }, [student, activeView]);

  const handleToggleTheme = async () => {
    const nextAppearance = resolvedTheme === 'dark' ? 'light' : 'dark';
    if (student) {
      setStudent({ ...student, appearance: nextAppearance });
      try {
        const res = await apiRequest<{ student: StudentProfile }>('/api/profile/settings', {
          method: 'PUT',
          body: JSON.stringify({ appearance: nextAppearance }),
        });
        setStudent(res.student);
      } catch {
        // Keep optimistic UI theme
      }
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore logout network errors
    }
    setAuthToken(null);
    setStudent(null);
    setActiveView('dashboard');
  };

  const handleOpenInStudio = useCallback((language: ProgrammingLanguage, code: string) => {
    setStudioPayload({ language, code });
    setActiveView('studio');
  }, []);

  const handleStartMentorTopic = useCallback((topic: string) => {
    setMentorTopicPrompt(topic);
    setActiveView('mentor');
  }, []);

  const handleClearInitialPayload = useCallback(() => setStudioPayload(null), []);
  const handleClearInitialTopic = useCallback(() => setMentorTopicPrompt(null), []);

  if (booting) {
    return (
      <div className="min-h-screen bg-[#0B1117] text-slate-200 flex items-center justify-center">
        <div className="text-sm text-slate-400">Loading Beyond Syntax...</div>
      </div>
    );
  }

  if (!student) {
    return (
      <AuthScreen
        resolvedTheme={resolvedTheme}
        onAuthenticated={(s) => {
          setStudent(s);
          if (s.onboardingCompleted) {
            setLanguage(s.preferredLanguage);
          }
        }}
      />
    );
  }

  if (!student.onboardingCompleted) {
    return (
      <Suspense fallback={<ViewFallback />}>
        <OnboardingScreen
          student={student}
          resolvedTheme={resolvedTheme}
          onComplete={(updated) => {
            setStudent(updated);
            setLanguage(updated.preferredLanguage);
            setActiveView('dashboard');
          }}
        />
      </Suspense>
    );
  }

  return (
    <WorkspaceShell
      student={student}
      activeView={activeView}
      onNavigate={setActiveView}
      unreadNotifications={unreadNotifications}
      resolvedTheme={resolvedTheme}
      onToggleTheme={handleToggleTheme}
      onChangeLanguage={handleChangeLanguage}
      onLogout={handleLogout}
    >
      <Suspense fallback={<ViewFallback />}>
      {activeView === 'dashboard' && (
        <DashboardView
          student={student}
          resolvedTheme={resolvedTheme}
          onNavigate={setActiveView}
          onStartMentorTopic={handleStartMentorTopic}
        />
      )}
      {activeView === 'studio' && (
        <CodeStudioView
          student={student}
          resolvedTheme={resolvedTheme}
          initialCodePayload={studioPayload}
          onClearInitialPayload={handleClearInitialPayload}
          onNavigate={setActiveView}
          onStartMentorTopic={handleStartMentorTopic}
        />
      )}
      {activeView === 'learning-path' && (
        <LearningPathView
          student={student}
          initialTopic={mentorTopicPrompt}
          onClearInitialTopic={handleClearInitialTopic}
          onOpenInStudio={handleOpenInStudio}
          onAskMentorAboutStep={(prompt) => {
            setMentorTopicPrompt(prompt);
            setActiveView('mentor');
          }}
        />
      )}
      {activeView === 'mentor' && (
        <MentorView
          student={student}
          initialTopic={mentorTopicPrompt}
          onClearInitialTopic={handleClearInitialTopic}
          onOpenInStudio={handleOpenInStudio}
          onOpenLearningPath={() => setActiveView('learning-path')}
        />
      )}
      {activeView === 'practice' && (
        <PracticeView
          student={student}
          resolvedTheme={resolvedTheme}
          onGoToStudio={() => setActiveView('studio')}
        />
      )}
      {activeView === 'progress' && (
        <ProgressView onReopenInStudio={handleOpenInStudio} />
      )}
      {activeView === 'notifications' && (
        <NotificationsView
          student={student}
          onNavigate={setActiveView}
          onNotificationsUpdated={setUnreadNotifications}
          onUpdateStudent={setStudent}
        />
      )}
      {activeView === 'settings' && (
        <SettingsView
          student={student}
          onUpdateStudent={(updated) => {
            setStudent(updated);
            setLanguage(updated.preferredLanguage);
          }}
        />
      )}
      </Suspense>
    </WorkspaceShell>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <AppContent />
    </I18nProvider>
  );
}
