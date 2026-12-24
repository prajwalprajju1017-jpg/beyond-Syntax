import React, { useState } from 'react';
import { motion } from 'motion/react';
import {
  Bell,
  Bot,
  Code2,
  Compass,
  Home,
  LineChart,
  LogOut,
  Menu,
  Moon,
  Settings,
  Sparkles,
  Sun,
  Target,
  X,
} from 'lucide-react';
import { LanguageSelector, useI18n } from '../lib/i18n';
import { AmbientCodeField3D } from './AmbientCodeField3D';
import { QuickMentorDrawer } from './QuickMentorDrawer';
import type { AppView, ExplanationLanguage, StudentProfile } from '../types';

interface WorkspaceShellProps {
  student: StudentProfile;
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  unreadNotifications: number;
  resolvedTheme: 'dark' | 'light';
  onToggleTheme: () => void;
  onChangeLanguage: (lang: ExplanationLanguage) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

function getBackdropImage(view: AppView): string {
  switch (view) {
    case 'dashboard':
      return '/images/hero-neural-code.jpg';
    case 'learning-path':
    case 'mentor':
    case 'progress':
    case 'notifications':
      return '/images/mentor-concept-nebula.jpg';
    case 'studio':
    case 'practice':
    case 'settings':
    default:
      return '/images/studio-circuit-depth.jpg';
  }
}

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  student,
  activeView,
  onNavigate,
  unreadNotifications,
  resolvedTheme,
  onToggleTheme,
  onChangeLanguage,
  onLogout,
  children,
}) => {
  const { t } = useI18n();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [enable3DField, setEnable3DField] = useState(true);

  const navItems: { id: AppView; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'dashboard', label: t.nav.dashboard, icon: Home },
    { id: 'studio', label: t.nav.studio, icon: Code2 },
    { id: 'learning-path', label: 'Learning Path', icon: Compass },
    { id: 'mentor', label: t.nav.mentor, icon: Bot },
    { id: 'practice', label: t.nav.practice, icon: Target },
    { id: 'progress', label: t.nav.progress, icon: LineChart },
    { id: 'notifications', label: t.nav.notifications, icon: Bell },
    { id: 'settings', label: t.nav.settings, icon: Settings },
  ];

  const activeLabel = navItems.find((i) => i.id === activeView)?.label || t.nav.dashboard;
  const backdropUrl = getBackdropImage(activeView);

  const handleNavClick = (view: AppView) => {
    onNavigate(view);
    setMobileMenuOpen(false);
  };

  return (
    <div className="relative min-h-screen bg-slate-50 dark:bg-[#0B1117] text-slate-900 dark:text-slate-100 flex overflow-x-hidden">
      {/* Layered Background Image + Readability Scrim + Optional 3D Ambient Particles */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-cover bg-center bg-no-repeat transition-all duration-700"
        style={{
          backgroundImage: `url('${backdropUrl}')`,
          opacity: resolvedTheme === 'dark' ? 0.24 : 0.09,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-gradient-to-br from-slate-50/92 via-slate-50/88 to-cyan-50/90 dark:from-[#0B1117]/88 dark:via-[#0B1117]/82 dark:to-[#091522]/90"
      />
      {enable3DField && <AmbientCodeField3D resolvedTheme={resolvedTheme} intensity="subtle" />}

      {/* Desktop Sidebar */}
      <aside className="relative z-20 hidden lg:flex w-60 shrink-0 flex-col border-r border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-[#0F161F]/80 backdrop-blur-xl">
        <div className="h-15 px-5 flex items-center gap-2.5 border-b border-slate-200/80 dark:border-slate-800/80">
          <div className="w-7 h-7 rounded-md bg-gradient-to-br from-cyan-500/25 to-indigo-500/20 border border-cyan-500/35 flex items-center justify-center text-cyan-600 dark:text-cyan-400">
            <Code2 className="w-4 h-4" />
          </div>
          <span className="font-display font-semibold text-base tracking-tight whitespace-nowrap">
            Beyond Syntax
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Workspace Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`relative w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'text-cyan-700 dark:text-cyan-300'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/70 dark:hover:bg-[#16202C]/70'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="sidebarActivePill"
                    transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                    className="absolute inset-0 rounded-xl bg-cyan-500/14 border border-cyan-500/30 shadow-xs"
                  />
                )}
                <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'notifications' && unreadNotifications > 0 && (
                  <span className="relative z-10 text-xs font-mono tabular-nums text-cyan-600 dark:text-cyan-400">
                    {unreadNotifications}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200/80 dark:border-slate-800/80 space-y-3">
          <div className="space-y-0.5">
            <div className="text-sm font-medium truncate text-slate-900 dark:text-slate-100">
              {student.displayName}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {student.preferredLanguage} · {student.skillLevel}
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100/80 dark:hover:bg-[#16202C]/80 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t.nav.signOut}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white/95 dark:bg-[#0F161F]/95 backdrop-blur-xl border-r border-slate-200 dark:border-slate-800 flex flex-col z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="font-display font-semibold text-base">Beyond Syntax</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium ${
                      isActive
                        ? 'bg-cyan-500/12 text-cyan-700 dark:text-cyan-300'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'notifications' && unreadNotifications > 0 && (
                      <span className="text-xs font-mono tabular-nums text-cyan-500">
                        {unreadNotifications}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t.nav.signOut}</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        <header className="h-15 shrink-0 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/75 dark:bg-[#0F161F]/75 backdrop-blur-xl px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#16202C]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 whitespace-nowrap">
                {t.nav.workspace}
              </span>
              <span className="hidden sm:inline text-slate-400">/</span>
              <h1 className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                {activeLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setEnable3DField((v) => !v)}
              title={enable3DField ? 'Disable 3D ambient backdrop' : 'Enable 3D ambient backdrop'}
              aria-label={enable3DField ? 'Disable 3D ambient backdrop' : 'Enable 3D ambient backdrop'}
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                enable3DField
                  ? 'bg-cyan-500/12 border-cyan-500/30 text-cyan-700 dark:text-cyan-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>3D FX</span>
            </button>

            <LanguageSelector
              value={student.preferredLanguage}
              onChange={onChangeLanguage}
              compact
            />

            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              aria-label="Notifications"
              className="relative p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-[#16202C]/80 transition-colors cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-cyan-500" />
              )}
            </button>

            <button
              type="button"
              onClick={() => onNavigate('mentor')}
              title="Open AI Learning Mentor"
              aria-label="Open AI Learning Mentor"
              className={`p-2 rounded-lg transition-colors cursor-pointer ${
                activeView === 'mentor'
                  ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-300 border border-cyan-500/30'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-[#16202C]/80'
              }`}
            >
              <Bot className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-[#16202C]/80 transition-colors cursor-pointer"
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto">{children}</main>
      </div>

      {/* Right-Side Quick Access AI Mentor Icon & Slide-Over Drawer */}
      <QuickMentorDrawer
        student={student}
        isFullMentorActive={activeView === 'mentor'}
        onOpenFullMentor={() => onNavigate('mentor')}
      />
    </div>
  );
};
