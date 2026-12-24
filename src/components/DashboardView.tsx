import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BookOpen,
  Bot,
  CheckCircle2,
  Clock,
  Code2,
  Compass,
  Link2,
  Lock,
  Play,
  RefreshCw,
  Sparkles,
  Target,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../lib/api';
import { useConceptMapStream } from '../hooks/useConceptMapStream';
import { useI18n } from '../lib/i18n';
import { ConceptOrbit3D, type ConceptNode3D, type ModelPreset3D } from './ConceptOrbit3D';
import { DailyStreakCard } from './DailyStreakCard';
import { InteractiveCard } from './InteractiveCard';
import type {
  AppView,
  AstLatestResponse,
  AstTreeNode,
  ConceptNodeData,
  DashboardAnalytics,
  StudentProfile,
} from '../types';

interface DashboardViewProps {
  student: StudentProfile;
  resolvedTheme?: 'dark' | 'light';
  onNavigate: (view: AppView) => void;
  onStartMentorTopic: (topic: string) => void;
}

function getGreetingKey(): 'goodMorning' | 'goodAfternoon' | 'goodEvening' {
  const hour = new Date().getHours();
  if (hour < 12) return 'goodMorning';
  if (hour < 17) return 'goodAfternoon';
  return 'goodEvening';
}

function formatMasteryLabel(
  state: DashboardAnalytics['conceptProgress'][number]['masteryState']
): string {
  switch (state) {
    case 'mastered':
      return 'Mastered';
    case 'proficient':
      return 'Proficient';
    case 'developing':
      return 'Developing';
    default:
      return 'Insufficient evidence';
  }
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  student,
  resolvedTheme = 'dark',
  onNavigate,
  onStartMentorTopic,
}) => {
  const { t } = useI18n();
  const [analytics, setAnalytics] = useState<DashboardAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [mapMode, setMapMode] = useState<ModelPreset3D>('core');
  const [astLatest, setAstLatest] = useState<AstLatestResponse | null>(null);
  const [selectedAstId, setSelectedAstId] = useState<string | null>(null);
  const [collapsedAstIds, setCollapsedAstIds] = useState<string[]>([]);

  const {
    conceptMap,
    connectionState,
    error: conceptMapError,
    recentlyAdvancedIds,
    refresh: refreshConceptMap,
  } = useConceptMapStream(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<DashboardAnalytics>('/api/analytics')
      .then((data) => {
        if (active) setAnalytics(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (mapMode !== 'lattice') return;
    let active = true;
    apiRequest<AstLatestResponse>('/api/ast/latest')
      .then((res) => {
        if (!active) return;
        setAstLatest(res);
        setSelectedAstId(res.tree?.nodes?.[0]?.id ?? null);
        setCollapsedAstIds([]);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mapMode]);

  const conceptNodes: ConceptNode3D[] = useMemo(() => {
    const NODE_PALETTE = [
      '#22d3ee', // cyan
      '#f59e0b', // amber
      '#818cf8', // indigo
      '#10b981', // emerald
      '#a78bfa', // violet
      '#38bdf8', // sky
      '#fb7185', // rose
      '#34d399', // teal
    ];
    if (conceptMap && conceptMap.nodes.length > 0) {
      return conceptMap.nodes.map((node, idx) => ({
        id: node.id,
        label: node.label,
        badge: node.status.toUpperCase(),
        metric: `${node.masteryPercent}%`,
        description:
          node.activitiesCompleted > 0
            ? `${node.activitiesCompleted} completed activit${node.activitiesCompleted === 1 ? 'y' : 'ies'}`
            : node.status === 'locked'
            ? 'Complete prerequisites to unlock.'
            : 'Ready to practise — start in Code Studio or AI Mentor.',
        status: node.status,
        masteryPercent: node.masteryPercent,
        relatedIds: node.relatedConcepts.map((r) => r.id),
        prerequisiteIds: node.prerequisites.map((p) => p.id),
        dependentIds: node.dependents.map((d) => d.id),
        orderIndex: node.orderIndex,
        newlyCompleted: recentlyAdvancedIds.includes(node.id),
        color:
          node.status === 'mastered'
            ? '#10b981'
            : NODE_PALETTE[(node.orderIndex ?? idx) % NODE_PALETTE.length],
      }));
    }
    return [];
  }, [conceptMap, recentlyAdvancedIds]);

  const selectedAstNode: AstTreeNode | null = useMemo(() => {
    const list = astLatest?.tree?.nodes || [];
    if (list.length === 0) return null;
    return list.find((n) => n.id === selectedAstId) || list[0] || null;
  }, [astLatest, selectedAstId]);

  const toggleAstCollapse = (nodeId: string) => {
    setCollapsedAstIds((prev) =>
      prev.includes(nodeId) ? prev.filter((id) => id !== nodeId) : [...prev, nodeId]
    );
  };

  const selectedConceptData: ConceptNodeData | null = useMemo(() => {
    if (!conceptMap?.nodes.length) return null;
    return (
      conceptMap.nodes.find((n) => n.id === selectedNodeId) ||
      conceptMap.nodes.find((n) => n.recommendedNext) ||
      conceptMap.nodes[0] ||
      null
    );
  }, [conceptMap, selectedNodeId]);

  const selectedConceptNode =
    conceptNodes.find((n) => n.id === selectedConceptData?.id) || conceptNodes[0] || null;

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto p-6 space-y-6">
        <div className="h-20 rounded-2xl bg-white/75 dark:bg-[#111922]/75 border border-slate-200 dark:border-slate-800 animate-pulse" />
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-36 rounded-2xl bg-white/75 dark:bg-[#111922]/75 border border-slate-200 dark:border-slate-800 animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  if (error || !analytics) {
    return (
      <div className="max-w-6xl mx-auto p-6">
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-600 dark:text-rose-300">
          {error || 'Dashboard analytics unavailable.'}
        </div>
      </div>
    );
  }

  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset =
    circumference - (analytics.learningProgressPercent / 100) * circumference;

  const activePath = analytics.activePath;
  const activeStep = activePath
    ? activePath.steps.find((s) => s.status === 'current' || s.status === 'needs_review') ||
      activePath.steps[activePath.steps.length - 1]
    : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="max-w-6xl mx-auto p-6 space-y-6"
    >
      {/* Welcome & Quick Actions */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-1">
        <div className="space-y-1">
          <h2 className="font-display text-2xl font-semibold tracking-tight">
            {t.dashboard[getGreetingKey()]}, {student.displayName}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {t.dashboard.goalPrefix}: {student.learningGoal} · {t.dashboard.explanationsIn}{' '}
            {student.preferredLanguage}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('mentor')}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-[#111922]/80 backdrop-blur-md hover:border-cyan-500/60 text-sm font-medium flex items-center gap-2 transition-all whitespace-nowrap cursor-pointer"
          >
            <Bot className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
            <span>{t.dashboard.askMentor}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('studio')}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-teal-600 hover:from-cyan-500 hover:to-teal-500 text-white text-sm font-medium flex items-center gap-2 shadow-md shadow-cyan-950/20 transition-all whitespace-nowrap cursor-pointer"
          >
            <Code2 className="w-4 h-4" />
            <span>{t.dashboard.openStudio}</span>
          </button>
        </div>
      </section>

      {/* Top 4-Card Summary Grid with 3D Tilt & Spotlight */}
      <section className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <InteractiveCard
          tiltIntensity={5}
          className="p-5 rounded-2xl bg-white/80 dark:bg-[#111922]/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/90 flex items-center gap-4"
        >
          <div className="relative w-20 h-20 shrink-0">
            <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80">
              <circle
                cx="40"
                cy="40"
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth="7"
                className="text-slate-200 dark:text-slate-800"
              />
              <circle
                cx="40"
                cy="40"
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                className="text-cyan-500 transition-all duration-500"
              />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="font-mono text-base font-semibold tabular-nums">
                {analytics.learningProgressPercent}%
              </span>
            </div>
          </div>
          <div className="space-y-1 min-w-0">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t.dashboard.learningProgress}
            </div>
            <div className="text-sm font-semibold tabular-nums">
              {analytics.completedMilestones} / {analytics.totalMilestones} {t.dashboard.milestones}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t.dashboard.lessonsAndChallenges}
            </p>
          </div>
        </InteractiveCard>

        <InteractiveCard
          tiltIntensity={5}
          glowColor="rgba(56, 189, 248, 0.16)"
          className="p-5 rounded-2xl bg-white/80 dark:bg-[#111922]/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/90 flex flex-col justify-between space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t.dashboard.codingPerformance}
            </span>
            <Target className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
          </div>
          <div className="space-y-1">
            <div className="font-mono text-2xl font-semibold tabular-nums">
              {analytics.problemsSolved}
              <span className="text-sm font-normal text-slate-400">
                {' '}
                / {analytics.problemsAttempted} {t.dashboard.attempted}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {analytics.problemsAttempted > 0
                ? `${analytics.solveRatePercent}%`
                : t.dashboard.noChallengesYet}
            </p>
          </div>
        </InteractiveCard>

        <InteractiveCard
          tiltIntensity={5}
          glowColor="rgba(16, 185, 129, 0.16)"
          className="p-5 rounded-2xl bg-white/80 dark:bg-[#111922]/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/90 flex flex-col justify-between space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t.dashboard.mistakesResolved}
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="space-y-1">
            <div className="font-mono text-2xl font-semibold tabular-nums">
              {analytics.mistakesFixed}
              <span className="text-sm font-normal text-slate-400">
                {' '}
                / {analytics.totalMistakes} {t.dashboard.diagnosed}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {analytics.totalCodeRuns} {t.dashboard.totalRuns}
            </p>
          </div>
        </InteractiveCard>

        <InteractiveCard
          tiltIntensity={5}
          glowColor="rgba(129, 140, 248, 0.18)"
          className="p-5 rounded-2xl bg-white/80 dark:bg-[#111922]/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/90 flex flex-col justify-between space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {t.dashboard.continueLearning}
            </span>
            <BookOpen className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
          </div>
          {activePath && activeStep ? (
            <div className="space-y-2">
              <div className="text-sm font-semibold truncate" title={activePath.title}>
                {activePath.title}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('learning-path')}
                className="text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>
                  #{activeStep.sequence}: {activeStep.topic}
                </span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
                {t.dashboard.noActivePath}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('learning-path')}
                className="text-xs font-medium text-cyan-600 dark:text-cyan-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <span>{t.dashboard.startGuidedPath}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </InteractiveCard>
      </section>

      {/* GitHub-Style Daily Learning Streak & Contribution Heatmap */}
      {analytics.dailyStreak && <DailyStreakCard streak={analytics.dailyStreak} />}

      {/* Interactive Live 3D Concept Map */}
      <section className="space-y-4">
        {conceptMap?.summary && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className="px-3.5 py-2.5 rounded-xl bg-white/75 dark:bg-[#111922]/75 border border-slate-200/80 dark:border-slate-800/90">
              <div className="text-[10px] font-mono uppercase text-slate-400">Overall</div>
              <div className="text-base font-semibold text-cyan-600 dark:text-cyan-400 font-mono">
                {conceptMap.summary.overallProgressPercent}%
              </div>
            </div>
            <div className="px-3.5 py-2.5 rounded-xl bg-white/75 dark:bg-[#111922]/75 border border-slate-200/80 dark:border-slate-800/90">
              <div className="text-[10px] font-mono uppercase text-slate-400">Mastered</div>
              <div className="text-base font-semibold text-emerald-600 dark:text-emerald-400 font-mono">
                {conceptMap.summary.conceptsMastered}/{conceptMap.summary.totalConcepts}
              </div>
            </div>
            <div className="px-3.5 py-2.5 rounded-xl bg-white/75 dark:bg-[#111922]/75 border border-slate-200/80 dark:border-slate-800/90">
              <div className="text-[10px] font-mono uppercase text-slate-400">Quiz Accuracy</div>
              <div className="text-base font-semibold text-slate-900 dark:text-slate-100 font-mono">
                {conceptMap.summary.quizAccuracy === null ? '—' : `${conceptMap.summary.quizAccuracy}%`}
              </div>
            </div>
            <div className="px-3.5 py-2.5 rounded-xl bg-white/75 dark:bg-[#111922]/75 border border-slate-200/80 dark:border-slate-800/90">
              <div className="text-[10px] font-mono uppercase text-slate-400">Lessons</div>
              <div className="text-base font-semibold text-slate-900 dark:text-slate-100 font-mono">
                {conceptMap.summary.lessonsCompleted}
                {conceptMap.summary.totalLessons > 0 ? `/${conceptMap.summary.totalLessons}` : ''}
              </div>
            </div>
            <div className="px-3.5 py-2.5 rounded-xl bg-white/75 dark:bg-[#111922]/75 border border-slate-200/80 dark:border-slate-800/90">
              <div className="text-[10px] font-mono uppercase text-slate-400">Challenges</div>
              <div className="text-base font-semibold text-slate-900 dark:text-slate-100 font-mono">
                {conceptMap.summary.challengesCompleted}
              </div>
            </div>
            <div className="px-3.5 py-2.5 rounded-xl bg-white/75 dark:bg-[#111922]/75 border border-slate-200/80 dark:border-slate-800/90">
              <div className="text-[10px] font-mono uppercase text-slate-400">Streak</div>
              <div className="text-base font-semibold text-amber-600 dark:text-amber-400 font-mono">
                {conceptMap.summary.currentStreak > 0 ? `${conceptMap.summary.currentStreak}d` : '0d'}
              </div>
            </div>
          </div>
        )}

        {conceptMapError && (
          <div className="px-4 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400 flex items-center justify-between gap-2">
            <span>{conceptMapError}</span>
            <button
              type="button"
              onClick={() => void refreshConceptMap()}
              className="underline cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-12 gap-6 items-stretch min-w-0">
          <div className="lg:col-span-7 min-w-0 w-full max-w-full">
            <ConceptOrbit3D
              nodes={conceptNodes}
              selectedId={selectedConceptNode?.id}
              onSelectNode={(node) => setSelectedNodeId(node.id)}
              astTree={astLatest?.tree ?? null}
              selectedAstId={selectedAstNode?.id ?? null}
              collapsedAstIds={collapsedAstIds}
              onSelectAstNode={(node) => setSelectedAstId(node.id)}
              onModeChange={setMapMode}
              resolvedTheme={resolvedTheme}
              heightClass="h-[320px] sm:h-[360px]"
              initialPreset="core"
              compact
              liveStatus={connectionState}
              overallProgressPercent={conceptMap?.summary.overallProgressPercent}
              caption={
                mapMode === 'core'
                  ? 'Concept Core · Prerequisites left, unlocks right'
                  : mapMode === 'lattice'
                  ? 'AST Lattice · Real Python syntax tree from your latest run'
                  : 'Mastery Helix · Learning journey bottom to top'
              }
            />
          </div>

          <InteractiveCard
            tiltIntensity={2}
            className="lg:col-span-5 p-6 rounded-2xl bg-white/80 dark:bg-[#111922]/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/90 flex flex-col justify-between space-y-4"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-600 dark:text-cyan-400">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{mapMode === 'lattice' ? 'AST Node Inspector' : '3D Concept Inspector'}</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void refreshConceptMap()}
                    title="Refresh live concept progress"
                    className="p-1 rounded-md text-slate-400 hover:text-cyan-400 transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  {mapMode !== 'lattice' && selectedConceptData && (
                    <span
                      className={`px-2 py-0.5 rounded-full border font-mono text-[11px] ${
                        selectedConceptData.status === 'mastered'
                          ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-600 dark:text-emerald-300'
                          : selectedConceptData.status === 'learning'
                          ? 'bg-cyan-500/15 border-cyan-500/35 text-cyan-600 dark:text-cyan-300'
                          : 'bg-slate-500/15 border-slate-500/30 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Concept: {selectedConceptData.masteryPercent}%
                    </span>
                  )}
                  {mapMode === 'lattice' && selectedAstNode?.line && (
                    <span className="px-2 py-0.5 rounded-full border border-cyan-500/35 bg-cyan-500/15 font-mono text-[11px] text-cyan-600 dark:text-cyan-300">
                      Line {selectedAstNode.line}
                    </span>
                  )}
                </div>
              </div>

              {mapMode === 'lattice' ? (
                selectedAstNode ? (
                  <div className="space-y-3">
                    <div>
                      <div className="text-[10px] font-mono uppercase text-slate-400">
                        {selectedAstNode.type} · {selectedAstNode.kind} · Depth {selectedAstNode.depth}
                      </div>
                      <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                        {selectedAstNode.label}
                      </h3>
                    </div>
                    {selectedAstNode.codeLine && (
                      <pre className="p-2.5 rounded-lg bg-slate-950/90 border border-slate-800 text-[11px] font-mono text-cyan-300 overflow-x-auto">
                        {selectedAstNode.codeLine}
                      </pre>
                    )}
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      <span className="px-2 py-1 rounded-lg bg-slate-100/70 dark:bg-[#0D141C]/80 border border-slate-200 dark:border-slate-800 font-mono">
                        Children: {selectedAstNode.childCount}
                      </span>
                      {selectedAstNode.childCount > 0 && (
                        <button
                          type="button"
                          onClick={() => toggleAstCollapse(selectedAstNode.id)}
                          className="px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-500/35 text-cyan-600 dark:text-cyan-300 font-medium cursor-pointer"
                        >
                          {collapsedAstIds.includes(selectedAstNode.id)
                            ? 'Expand Branch'
                            : 'Collapse Branch'}
                        </button>
                      )}
                    </div>
                    {astLatest?.tree?.nodes && astLatest.tree.nodes.length > 0 && (
                      <div className="max-h-32 overflow-y-auto flex flex-wrap gap-1 pt-1">
                        {astLatest.tree.nodes.slice(0, 18).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => setSelectedAstId(n.id)}
                            className={`px-2 py-0.5 rounded text-[10px] font-mono border cursor-pointer ${
                              selectedAstNode.id === n.id
                                ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-300'
                                : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {n.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-xs text-slate-400 py-4 space-y-1">
                    <div className="font-medium text-slate-300">No Python code AST yet.</div>
                    <div>Run a Python program in Code Studio and switch back to AST Lattice to inspect its real syntax tree.</div>
                  </div>
                )
              ) : selectedConceptData ? (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-[10px] font-mono uppercase text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        {selectedConceptData.status === 'locked' && <Lock className="w-3 h-3" />}
                        {selectedConceptData.status === 'mastered' && (
                          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                        )}
                        {selectedConceptData.status}
                      </span>
                      <span>·</span>
                      <span>{selectedConceptData.category}</span>
                      {selectedConceptData.recommendedNext && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 dark:text-amber-300">
                          NEXT
                        </span>
                      )}
                    </div>
                    <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                      {selectedConceptData.label}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {selectedConceptData.description}
                    </p>
                  </div>

                  {/* Mastery Bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span className="text-slate-400">Mastery Progress</span>
                      <span className="text-slate-700 dark:text-slate-200">
                        {selectedConceptData.masteryPercent}%
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          selectedConceptData.status === 'mastered'
                            ? 'bg-emerald-500'
                            : selectedConceptData.status === 'learning'
                            ? 'bg-cyan-500'
                            : 'bg-slate-500'
                        }`}
                        style={{ width: `${selectedConceptData.masteryPercent}%` }}
                      />
                    </div>
                  </div>

                  {/* Activity Breakdown */}
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-100/70 dark:bg-[#0D141C]/80 border border-slate-200/70 dark:border-slate-800/80">
                      <span className="text-slate-400">Activities: </span>
                      <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                        {selectedConceptData.activitiesCompleted}
                      </span>
                    </div>
                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-100/70 dark:bg-[#0D141C]/80 border border-slate-200/70 dark:border-slate-800/80">
                      <span className="text-slate-400">Quiz Acc: </span>
                      <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                        {selectedConceptData.quizAccuracy === null
                          ? '—'
                          : `${selectedConceptData.quizAccuracy}% (${selectedConceptData.quizCorrect}/${selectedConceptData.quizAttempts})`}
                      </span>
                    </div>
                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-100/70 dark:bg-[#0D141C]/80 border border-slate-200/70 dark:border-slate-800/80">
                      <span className="text-slate-400">Challenges: </span>
                      <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                        {selectedConceptData.challengesCompleted}
                      </span>
                    </div>
                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-100/70 dark:bg-[#0D141C]/80 border border-slate-200/70 dark:border-slate-800/80">
                      <span className="text-slate-400">Fixes: </span>
                      <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                        {selectedConceptData.mistakesFixed}/{selectedConceptData.mistakesIdentified}
                      </span>
                    </div>
                  </div>

                  {/* Last Activity Timestamp */}
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <Clock className="w-3 h-3" />
                    <span>
                      Last activity:{' '}
                      {selectedConceptData.lastActivityAt
                        ? new Date(selectedConceptData.lastActivityAt).toLocaleString()
                        : 'Not practiced yet'}
                    </span>
                  </div>

                  {/* Related Concepts */}
                  {selectedConceptData.relatedConcepts.length > 0 && (
                    <div className="space-y-1">
                      <div className="flex items-center gap-1 text-[10px] font-mono uppercase text-slate-400">
                        <Link2 className="w-3 h-3" />
                        <span>Related Concepts</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedConceptData.relatedConcepts.map((rel) => (
                          <button
                            key={rel.id}
                            type="button"
                            onClick={() => setSelectedNodeId(rel.id)}
                            className="px-2 py-0.5 rounded-md text-[10px] font-medium border bg-slate-100/70 dark:bg-[#0D141C]/80 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-cyan-500/50 hover:text-cyan-400 transition-colors cursor-pointer"
                          >
                            {rel.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Recommended Next Concept */}
                  {conceptMap?.summary.recommendedNextConcept &&
                    conceptMap.summary.recommendedNextConcept.id !== selectedConceptData.id && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedNodeId(conceptMap.summary.recommendedNextConcept!.id)
                        }
                        className="w-full text-left px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/25 hover:border-amber-400/50 transition-colors cursor-pointer"
                      >
                        <div className="text-[10px] font-mono uppercase text-amber-500 dark:text-amber-300">
                          Recommended Next: {conceptMap.summary.recommendedNextConcept.label}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                          {conceptMap.summary.recommendedNextConcept.reason}
                        </div>
                      </button>
                    )}
                </div>
              ) : (
                <div className="text-xs text-slate-400 py-4">
                  No concept data available yet. Run code or complete a lesson to begin tracking.
                </div>
              )}
            </div>

            <div className="pt-1 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                onStartMentorTopic(
                  selectedConceptNode
                    ? `Explain ${selectedConceptNode.label} clearly with examples`
                    : 'Explain core programming concepts'
                )
              }
              className="flex-1 py-2 px-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Bot className="w-3.5 h-3.5" />
              <span>Explore with Mentor</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('studio')}
              className="py-2 px-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-cyan-500/60 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Code2 className="w-3.5 h-3.5 text-cyan-500" />
              <span>Code Studio</span>
            </button>
          </div>
        </InteractiveCard>
        </div>
      </section>

      {/* Weekly Activity Chart & Concept Mastery */}
      <section className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-12 gap-6 min-w-0">
        <InteractiveCard
          tiltIntensity={0}
          className="lg:col-span-7 p-6 rounded-2xl bg-white/80 dark:bg-[#111922]/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/90 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-semibold">{t.dashboard.weeklyActivity}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t.dashboard.weeklyActivityDesc}
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {t.dashboard.sevenDayLog}
            </span>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={analytics.weeklyActivity}
                margin={{ top: 8, right: 8, left: -24, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="c2cActivityGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#06B6D4" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="rgba(148, 163, 184, 0.15)"
                  vertical={false}
                />
                <XAxis
                  dataKey="day"
                  tick={{ fill: '#94A3B8', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#94A3B8', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    borderColor: '#1E293B',
                    borderRadius: '8px',
                    fontSize: '12px',
                    color: '#F1F5F9',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="sessions"
                  name="Learning Actions"
                  stroke="#06B6D4"
                  strokeWidth={2}
                  fill="url(#c2cActivityGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </InteractiveCard>

        <InteractiveCard
          tiltIntensity={0}
          className="lg:col-span-5 p-6 rounded-2xl bg-white/80 dark:bg-[#111922]/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/90 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-semibold">{t.dashboard.conceptMastery}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t.dashboard.conceptMasteryDesc}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('progress')}
              className="text-xs text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
            >
              {t.dashboard.details}
            </button>
          </div>

          {analytics.conceptProgress.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {t.dashboard.insufficientEvidence}
              </p>
              <p className="text-xs text-slate-500">
                {t.dashboard.insufficientEvidenceDesc}
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {analytics.conceptProgress.slice(0, 5).map((item) => (
                <div key={item.conceptId} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate pr-2">
                      {item.conceptLabel}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      {item.masteryState === 'insufficient_evidence'
                        ? `${item.evidenceCount}/2 checks`
                        : `${item.accuracy}% · ${formatMasteryLabel(item.masteryState)}`}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 dark:bg-[#1A2430] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        item.masteryState === 'insufficient_evidence'
                          ? 'bg-slate-400 dark:bg-slate-600'
                          : item.accuracy >= 80
                          ? 'bg-emerald-500'
                          : item.accuracy >= 60
                          ? 'bg-cyan-500'
                          : 'bg-amber-500'
                      }`}
                      style={{
                        width: `${Math.max(8, item.accuracy)}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </InteractiveCard>
      </section>

      {/* AI Recommendation */}
      <InteractiveCard
        tiltIntensity={2}
        className="p-6 rounded-2xl bg-white/80 dark:bg-[#111922]/80 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/90 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3.5">
          <div className="w-9 h-9 rounded-lg bg-cyan-500/12 border border-cyan-500/25 flex items-center justify-center text-cyan-600 dark:text-cyan-400 shrink-0">
            <Compass className="w-4 h-4" />
          </div>
          <div className="space-y-1">
            <div className="text-xs font-medium text-cyan-600 dark:text-cyan-400">
              {t.dashboard.recommendedNext}
            </div>
            <h3 className="font-display text-base font-semibold">
              {analytics.aiRecommendation.title}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
              {analytics.aiRecommendation.reason}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            if (
              analytics.aiRecommendation.targetView === 'mentor' &&
              analytics.aiRecommendation.topicPrompt
            ) {
              onStartMentorTopic(analytics.aiRecommendation.topicPrompt);
            } else {
              onNavigate(analytics.aiRecommendation.targetView);
            }
          }}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-teal-600 hover:from-cyan-500 hover:to-teal-500 text-white text-sm font-medium flex items-center gap-2 shrink-0 whitespace-nowrap transition-all cursor-pointer"
        >
          <Play className="w-3.5 h-3.5" />
          <span>{analytics.aiRecommendation.actionLabel}</span>
        </button>
      </InteractiveCard>
    </motion.div>
  );
};
