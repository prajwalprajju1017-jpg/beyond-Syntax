import React, { useEffect, useMemo, useState } from 'react';
import { Bell, CheckCheck, Sparkles, Target, Clock, Award } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type { AppView, NotificationItem, StudentProfile } from '../types';

interface NotificationsViewProps {
  student: StudentProfile;
  onNavigate: (view: AppView) => void;
  onNotificationsUpdated: (unreadCount: number) => void;
  onUpdateStudent: (student: StudentProfile) => void;
}

type FilterType = 'all' | 'reminder' | 'challenge' | 'ai_tip';

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  student,
  onNavigate,
  onNotificationsUpdated,
  onUpdateStudent,
}) => {
  const { t } = useI18n();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [filter, setFilter] = useState<FilterType>('all');
  const [loading, setLoading] = useState(true);

  const loadNotifications = async () => {
    try {
      const res = await apiRequest<{ notifications: NotificationItem[] }>('/api/notifications');
      setItems(res.notifications);
      onNotificationsUpdated(res.notifications.filter((n) => !n.isRead).length);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNotifications();
  }, []);

  const filtered = useMemo(() => {
    if (filter === 'all') return items;
    if (filter === 'reminder') {
      return items.filter((n) => n.type === 'reminder' || n.type === 'milestone');
    }
    return items.filter((n) => n.type === filter);
  }, [items, filter]);

  const markRead = async (id: string) => {
    await apiRequest(`/api/notifications/${id}/read`, { method: 'POST' });
    const next = items.map((n) => (n.id === id ? { ...n, isRead: true } : n));
    setItems(next);
    onNotificationsUpdated(next.filter((n) => !n.isRead).length);
  };

  const markAllRead = async () => {
    await apiRequest('/api/notifications/read-all', { method: 'POST' });
    const next = items.map((n) => ({ ...n, isRead: true }));
    setItems(next);
    onNotificationsUpdated(0);
  };

  const toggleReminders = async () => {
    const res = await apiRequest<{ student: StudentProfile }>('/api/profile/settings', {
      method: 'PUT',
      body: JSON.stringify({ notifyReminders: !student.notifyReminders }),
    });
    onUpdateStudent(res.student);
  };

  const iconForType = (type: NotificationItem['type']) => {
    switch (type) {
      case 'challenge':
        return <Target className="w-4 h-4 text-cyan-500" />;
      case 'ai_tip':
        return <Sparkles className="w-4 h-4 text-amber-500" />;
      case 'milestone':
        return <Award className="w-4 h-4 text-emerald-500" />;
      default:
        return <Clock className="w-4 h-4 text-slate-400" />;
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-[#111922] border border-slate-200 dark:border-slate-800">
          {(
            [
              { id: 'all', label: t.notifications.all },
              { id: 'reminder', label: t.notifications.remindersMilestones },
              { id: 'challenge', label: t.notifications.challenges },
              { id: 'ai_tip', label: t.notifications.aiTips },
            ] as { id: FilterType; label: string }[]
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                filter === f.id
                  ? 'bg-white dark:bg-[#1A2533] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={toggleReminders}
            className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111922] cursor-pointer"
          >
            {t.notifications.remindersLabel}: {student.notifyReminders ? t.notifications.enabled : t.notifications.disabled}
          </button>
          {items.some((i) => !i.isRead) && (
            <button
              type="button"
              onClick={markAllRead}
              className="text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>{t.notifications.markAllRead}</span>
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="h-40 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 animate-pulse" />
      ) : filtered.length === 0 ? (
        <div className="p-8 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 text-center space-y-2">
          <Bell className="w-6 h-6 text-slate-400 mx-auto" />
          <p className="text-sm font-medium">{t.notifications.noneTitle}</p>
          <p className="text-xs text-slate-500">
            {t.notifications.noneDesc}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((n) => (
            <div
              key={n.id}
              className={`p-4 rounded-xl border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                n.isRead
                  ? 'bg-white dark:bg-[#111922] border-slate-200 dark:border-slate-800 opacity-80'
                  : 'bg-white dark:bg-[#131D28] border-cyan-500/35'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="mt-0.5 shrink-0">{iconForType(n.type)}</div>
                <div className="space-y-1">
                  <div className="text-sm font-semibold">{n.title}</div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {n.message}
                  </p>
                  <div className="text-xs text-slate-400">
                    {new Date(n.createdAt).toLocaleString()}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {n.actionView && (
                  <button
                    type="button"
                    onClick={() => {
                      markRead(n.id);
                      onNavigate(n.actionView!);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium cursor-pointer"
                  >
                    {t.notifications.open}
                  </button>
                )}
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => markRead(n.id)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                  >
                    {t.notifications.dismiss}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
