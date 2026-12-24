import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type {
  DashboardAnalytics,
  MistakeRecordItem,
  ProgrammingLanguage,
} from '../types';

interface ProgressViewProps {
  onReopenInStudio: (language: ProgrammingLanguage, code: string) => void;
}

type ProgressTab = 'overview' | 'mistakes' | 'insights';

export const ProgressView: React.FC<ProgressViewProps> = ({ onReopenInStudio }) => {
  const { t } = useI18n();
  const [tab, setTab] = useState<ProgressTab>('overview');
  const [analytics, setAnalytics] = useState<DashboardAnalytics | null>(null);
  const [mistakes, setMistakes] = useState<MistakeRecordItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiRequest<DashboardAnalytics>('/api/analytics'),
      apiRequest<{ mistakes: MistakeRecordItem[] }>('/api/mistakes'),
    ])
      .then(([analyticsData, mistakesData]) => {
        setAnalytics(analyticsData);
        setMistakes(mistakesData.mistakes);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load progress.'))
      .finally(() => setLoading(false));
  }, []);

  const filteredMistakes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return mistakes;
    return mistakes.filter(
      (m) =>
        m.likelyConcept.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.language.toLowerCase().includes(q) ||
        m.observedIssue.toLowerCase().includes(q)
    );
  }, [mistakes, searchQuery]);

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto p-6">
        <div className="h-64 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  if (error || !analytics) {
    return (
      <div className="max-w-6xl mx-auto p-6">
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-600 dark:text-rose-300">
          {error || 'Progress data unavailable.'}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
      {/* Integrated Tabs: Overview | Mistake History | Insights */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-[#111922] border border-slate-200 dark:border-slate-800">
          {(
            [
              { id: 'overview', label: t.progress.overview },
              { id: 'mistakes', label: `${t.progress.mistakeHistory} (${mistakes.length})` },
              { id: 'insights', label: t.progress.insightsTrends },
            ] as { id: ProgressTab; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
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

        <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {analytics.totalCodeRuns} runs · {analytics.mistakesFixed}/{analytics.totalMistakes} errors
          resolved
        </div>
      </div>

      {/* OVERVIEW TAB */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-2 gap-6">
            {/* Learning Growth */}
            <div className="p-6 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 space-y-4">
              <div>
                <h2 className="font-display text-base font-semibold">Learning Growth</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Calculated from saved quiz accuracy and completed checks over time
                </p>
              </div>
              {analytics.learningGrowth.length === 0 ? (
                <div className="h-52 flex items-center justify-center text-xs text-slate-500">
                  No quiz attempts recorded yet. Complete checks in Code Studio, Mentor, or Practice.
                </div>
              ) : (
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={analytics.learningGrowth}
                      margin={{ top: 8, right: 8, left: -24, bottom: 0 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="rgba(148, 163, 184, 0.15)"
                        vertical={false}
                      />
                      <XAxis dataKey="label" tick={{ fill: '#94A3B8', fontSize: 12 }} />
                      <YAxis domain={[0, 100]} tick={{ fill: '#94A3B8', fontSize: 12 }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0F172A',
                          borderColor: '#1E293B',
                          borderRadius: '8px',
                          fontSize: '12px',
                          color: '#F1F5F9',
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="masteryIndex"
                        name="Mastery Index"
                        stroke="#06B6D4"
                        strokeWidth={2}
                        dot={{ r: 3 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Quiz Performance */}
            <div className="p-6 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 space-y-4">
              <div>
                <h2 className="font-display text-base font-semibold">{t.progress.quizPerformance}</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Daily quiz accuracy (%) across recorded attempts
                </p>
              </div>
              {analytics.quizPerformance.length === 0 ? (
                <div className="h-52 flex items-center justify-center text-xs text-slate-500">
                  Answer targeted concept checks or topic quizzes to track accuracy.
                </div>
              ) : (
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={analytics.quizPerformance}
                      margin={{ top: 8, right: 8, left: -24, bottom: 0 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="rgba(148, 163, 184, 0.15)"
                        vertical={false}
                      />
                      <XAxis dataKey="date" tick={{ fill: '#94A3B8', fontSize: 12 }} />
                      <YAxis domain={[0, 100]} tick={{ fill: '#94A3B8', fontSize: 12 }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0F172A',
                          borderColor: '#1E293B',
                          borderRadius: '8px',
                          fontSize: '12px',
                          color: '#F1F5F9',
                        }}
                      />
                      <Bar dataKey="accuracy" name="Accuracy (%)" fill="#22D3EE" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Concept Mastery Table */}
          <div className="p-6 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 space-y-4">
            <div>
              <h2 className="font-display text-base font-semibold">{t.progress.conceptLedger}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Concepts remain marked as "Insufficient evidence" until at least 2 checks are
                completed, and "Mastered" requires 3+ checks at 80%+ accuracy.
              </p>
            </div>
            {analytics.conceptProgress.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">No concept evidence recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2.5 pr-4 font-medium">Concept</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                      <th className="py-2.5 px-4 font-medium text-right">Checks</th>
                      <th className="py-2.5 pl-4 font-medium text-right">Accuracy</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                    {analytics.conceptProgress.map((c) => (
                      <tr key={c.conceptId}>
                        <td className="py-3 pr-4 font-medium text-slate-900 dark:text-slate-100">
                          {c.conceptLabel}
                        </td>
                        <td className="py-3 px-4 capitalize text-slate-600 dark:text-slate-300">
                          {c.masteryState.replace('_', ' ')}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-500">
                          {c.correctCount}/{c.evidenceCount}
                        </td>
                        <td className="py-3 pl-4 text-right font-mono tabular-nums font-semibold">
                          {c.accuracy}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MISTAKE HISTORY TAB */}
      {tab === 'mistakes' && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by concept, language, or error..."
              className="w-full pl-9 pr-3.5 py-2 text-sm rounded-lg bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500"
            />
          </div>

          {filteredMistakes.length === 0 ? (
            <div className="p-8 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 text-center space-y-1">
              <p className="text-sm font-medium">No mistake records found</p>
              <p className="text-xs text-slate-500">
                When Code Studio catches a compile or runtime issue, your full diagnosis, quiz
                outcome, and retry status are logged here.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredMistakes.map((m) => (
                <div
                  key={m.id}
                  className="p-5 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="text-xs text-cyan-600 dark:text-cyan-400 font-medium">
                        {m.language.toUpperCase()} · {m.category} · {m.likelyConcept}
                      </div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {m.observedIssue}
                      </h3>
                      <div className="text-xs text-slate-500 flex items-center gap-3">
                        <span>{new Date(m.createdAt).toLocaleString()}</span>
                        <span>·</span>
                        <span
                          className={
                            m.retriedAndFixed
                              ? 'text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1'
                              : 'text-amber-600 dark:text-amber-400 flex items-center gap-1'
                          }
                        >
                          {m.retriedAndFixed ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Retried & Fixed</span>
                            </>
                          ) : (
                            <>
                              <Clock className="w-3.5 h-3.5" />
                              <span>Pending Retry</span>
                            </>
                          )}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onReopenInStudio(m.language, m.sourceCode)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-cyan-500 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>Re-open in Code Studio</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid md:grid-cols-2 gap-3 text-xs">
                    <pre className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800 font-mono overflow-x-auto max-h-40">
                      {m.sourceCode}
                    </pre>
                    <div className="space-y-2 p-3 rounded-lg bg-slate-50 dark:bg-[#0D141C] border border-slate-200 dark:border-slate-800">
                      <div className="font-semibold text-slate-700 dark:text-slate-200">
                        AI Explanation ({m.confidence} confidence)
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                        {m.whyItHappened}
                      </p>
                      {m.quizAnswered && (
                        <div className="pt-1 text-slate-500">
                          Targeted check: {m.quizCorrect ? 'Answered correctly' : 'Needs review'}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* INSIGHTS & TRENDS TAB */}
      {tab === 'insights' && (
        <div className="grid md:grid-cols-2 gap-6">
          <div className="p-6 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="font-display text-base font-semibold">Mistake Trends by Concept</h2>
            {analytics.mistakeTrends.length === 0 ? (
              <p className="text-xs text-slate-500">No recurring mistake trends recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {analytics.mistakeTrends.map((t) => (
                  <div
                    key={t.conceptId}
                    className="py-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {t.conceptLabel}
                      </div>
                      <div className="text-slate-500 font-mono tabular-nums">
                        {t.fixedCount}/{t.totalCount} resolved
                      </div>
                    </div>
                    <span
                      className={`flex items-center gap-1 font-medium ${
                        t.recentTrend === 'improving'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : t.recentTrend === 'recurring'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-500'
                      }`}
                    >
                      {t.recentTrend === 'improving' ? (
                        <TrendingDown className="w-3.5 h-3.5" />
                      ) : (
                        <TrendingUp className="w-3.5 h-3.5" />
                      )}
                      <span className="capitalize">{t.recentTrend}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-6 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="font-display text-base font-semibold">Next Step Guidance</h2>
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#0D141C] border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="text-xs font-medium text-cyan-600 dark:text-cyan-400">
                {analytics.aiRecommendation.title}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {analytics.aiRecommendation.reason}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
