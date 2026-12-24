import type { Response } from 'express';
import { store } from './store.ts';

export type ConceptStatus = 'locked' | 'learning' | 'mastered';

export interface ConceptNodeData {
  id: string;
  label: string;
  category: string;
  description: string;
  status: ConceptStatus;
  masteryPercent: number;
  activitiesCompleted: number;
  quizAttempts: number;
  quizCorrect: number;
  quizAccuracy: number | null;
  lessonsCompleted: number;
  challengesCompleted: number;
  mistakesIdentified: number;
  mistakesFixed: number;
  relatedConcepts: { id: string; label: string }[];
  prerequisites: { id: string; label: string }[];
  dependents: { id: string; label: string }[];
  orderIndex: number;
  lastActivityAt: string | null;
  recommendedNext: boolean;
  formulaNote: string;
}

export interface ConceptEdgeData {
  from: string;
  to: string;
  relation: string;
}

export interface ConceptMapResponse {
  summary: {
    overallProgressPercent: number;
    conceptsMastered: number;
    conceptsLearning: number;
    conceptsLocked: number;
    totalConcepts: number;
    quizAccuracy: number | null;
    quizAttempts: number;
    quizCorrect: number;
    lessonsCompleted: number;
    totalLessons: number;
    challengesCompleted: number;
    mistakesFixed: number;
    mistakesTotal: number;
    currentStreak: number;
    activeToday: boolean;
    lastUpdatedAt: string;
    recommendedNextConcept: { id: string; label: string; reason: string } | null;
  };
  nodes: ConceptNodeData[];
  edges: ConceptEdgeData[];
}

interface CurriculumNodeDef {
  id: string;
  label: string;
  category: string;
  description: string;
  prerequisites: string[];
  related: string[];
  aliases: string[];
}

const CURRICULUM_NODES: CurriculumNodeDef[] = [
  {
    id: 'variables_types',
    label: 'Variables & Types',
    category: 'Foundation',
    description: 'Store values cleanly and convert types explicitly before operations.',
    prerequisites: [],
    related: ['assignment_vs_comparison', 'division_by_zero', 'zero_based_indexing'],
    aliases: ['variables', 'types', 'type_conversion', 'input_types', 'variables_input_types'],
  },
  {
    id: 'assignment_vs_comparison',
    label: 'Conditionals & Equality',
    category: 'Control Flow',
    description: 'Distinguish assignment (=) from equality (==) and branch accurately.',
    prerequisites: ['variables_types'],
    related: ['variables_types', 'loop_bounds'],
    aliases: ['conditionals', 'assignment', 'syntax_blocks', 'comparison', 'equality'],
  },
  {
    id: 'zero_based_indexing',
    label: 'Zero-Based Indexing',
    category: 'Data Structures',
    description: 'Access sequence items safely within valid bounds [0, len - 1].',
    prerequisites: ['variables_types'],
    related: ['loop_bounds', 'dictionaries_maps'],
    aliases: ['indexing', 'list_indexing', 'array_bounds', 'index_error', 'zero_based_indexing'],
  },
  {
    id: 'loop_bounds',
    label: 'Loops & Bounds',
    category: 'Control Flow',
    description: 'Write iteration ranges and termination checks without off-by-one bugs.',
    prerequisites: ['assignment_vs_comparison'],
    related: ['zero_based_indexing', 'functions_scope', 'assignment_vs_comparison'],
    aliases: ['loops', 'loop_bounds_range', 'iteration', 'range'],
  },
  {
    id: 'division_by_zero',
    label: 'Safe Arithmetic & Guards',
    category: 'Runtime Safety',
    description: 'Validate denominators and edge values to prevent runtime crashes.',
    prerequisites: ['variables_types'],
    related: ['variables_types', 'null_reference'],
    aliases: ['division_by_zero', 'zero_division', 'arithmetic', 'runtime_safety'],
  },
  {
    id: 'functions_scope',
    label: 'Functions & Scope',
    category: 'Modularity',
    description: 'Design reusable functions with clear parameters, returns, and scope.',
    prerequisites: ['loop_bounds'],
    related: ['loop_bounds', 'dictionaries_maps', 'null_reference'],
    aliases: ['functions', 'functions_return_values', 'functions_iteration', 'scope', 'recursion'],
  },
  {
    id: 'dictionaries_maps',
    label: 'Dictionaries & Maps',
    category: 'Data Structures',
    description: 'Map keys to values safely using lookups and default fallbacks.',
    prerequisites: ['zero_based_indexing', 'functions_scope'],
    related: ['zero_based_indexing', 'functions_scope', 'null_reference'],
    aliases: ['dictionaries', 'dictionaries_frequency_maps', 'hash_maps', 'key_error'],
  },
  {
    id: 'null_reference',
    label: 'Null Guards & Debugging',
    category: 'Debugging',
    description: 'Guard against missing values and trace errors from root cause to fix.',
    prerequisites: ['functions_scope'],
    related: ['division_by_zero', 'functions_scope', 'dictionaries_maps'],
    aliases: ['null_reference', 'debugging', 'error_diagnosis', 'none_type'],
  },
];

function normalizeConceptId(rawId: string, rawLabel?: string): string {
  const clean = `${rawId || ''} ${rawLabel || ''}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  for (const node of CURRICULUM_NODES) {
    if (clean === node.id.replace(/_/g, ' ')) return node.id;
    for (const alias of node.aliases) {
      if (clean.includes(alias.replace(/_/g, ' '))) {
        return node.id;
      }
    }
  }
  const slug = (rawId || rawLabel || 'general')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40);
  return slug || 'general';
}

function computeStreakDays(studentId: string): { currentStreak: number; activeToday: boolean } {
  const dates = new Set<string>();
  for (const r of store.codeRuns) {
    if (r.student_id === studentId) dates.add(r.created_at.slice(0, 10));
  }
  for (const q of store.quizAttempts) {
    if (q.student_id === studentId) dates.add(q.created_at.slice(0, 10));
  }
  for (const p of store.practiceAttempts) {
    if (p.student_id === studentId) dates.add(p.created_at.slice(0, 10));
  }
  for (const m of store.mentorMessages) {
    if (m.student_id === studentId && m.role === 'student') {
      dates.add(m.created_at.slice(0, 10));
    }
  }

  if (dates.size === 0) return { currentStreak: 0, activeToday: false };

  const today = new Date();
  const todayIso = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()))
    .toISOString()
    .slice(0, 10);
  const y = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 1))
    .toISOString()
    .slice(0, 10);

  const activeToday = dates.has(todayIso);
  let anchorOffset = activeToday ? 0 : dates.has(y) ? 1 : -1;
  if (anchorOffset < 0) return { currentStreak: 0, activeToday: false };

  let streak = 0;
  while (true) {
    const d = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - anchorOffset)
    )
      .toISOString()
      .slice(0, 10);
    if (dates.has(d)) {
      streak += 1;
      anchorOffset += 1;
    } else {
      break;
    }
  }
  return { currentStreak: streak, activeToday };
}

export function buildStudentConceptMap(studentId: string): ConceptMapResponse {
  interface MutableStat {
    id: string;
    label: string;
    category: string;
    description: string;
    prerequisites: string[];
    related: string[];
    quizAttempts: number;
    quizCorrect: number;
    lessonsCompleted: number;
    challengesCompleted: number;
    mistakesIdentified: number;
    mistakesFixed: number;
    lastActivityAt: string | null;
  }

  const statMap = new Map<string, MutableStat>();
  for (const def of CURRICULUM_NODES) {
    statMap.set(def.id, {
      id: def.id,
      label: def.label,
      category: def.category,
      description: def.description,
      prerequisites: def.prerequisites,
      related: def.related,
      quizAttempts: 0,
      quizCorrect: 0,
      lessonsCompleted: 0,
      challengesCompleted: 0,
      mistakesIdentified: 0,
      mistakesFixed: 0,
      lastActivityAt: null,
    });
  }

  const ensureStat = (rawId: string, rawLabel?: string): MutableStat => {
    const normId = normalizeConceptId(rawId, rawLabel);
    let stat = statMap.get(normId);
    if (!stat) {
      stat = {
        id: normId,
        label: rawLabel || normId.replace(/_/g, ' '),
        category: 'Practised Concept',
        description: `Concept tracked from your real activity in ${rawLabel || normId}.`,
        prerequisites: [],
        related: ['variables_types'],
        quizAttempts: 0,
        quizCorrect: 0,
        lessonsCompleted: 0,
        challengesCompleted: 0,
        mistakesIdentified: 0,
        mistakesFixed: 0,
        lastActivityAt: null,
      };
      statMap.set(normId, stat);
    }
    return stat;
  };

  const bumpTimestamp = (stat: MutableStat, ts: string | null | undefined) => {
    if (!ts) return;
    if (!stat.lastActivityAt || ts > stat.lastActivityAt) {
      stat.lastActivityAt = ts;
    }
  };

  // 1. Quiz attempts (strictly scoped to this student)
  let totalQuizAttempts = 0;
  let totalQuizCorrect = 0;
  for (const q of store.quizAttempts) {
    if (q.student_id !== studentId) continue;
    totalQuizAttempts += 1;
    if (q.is_correct === 1) totalQuizCorrect += 1;
    const stat = ensureStat(q.concept_id);
    stat.quizAttempts += 1;
    if (q.is_correct === 1) stat.quizCorrect += 1;
    bumpTimestamp(stat, q.created_at);
  }

  // 2. Learning path steps (completed lessons)
  let totalLessons = 0;
  let lessonsCompletedTotal = 0;
  const studentPathIds = new Set<string>();
  const pathUpdatedById = new Map<string, string>();
  for (const p of store.learningPaths.values()) {
    if (p.student_id === studentId) {
      studentPathIds.add(p.id);
      pathUpdatedById.set(p.id, p.updated_at);
    }
  }
  for (const step of store.learningPathSteps.values()) {
    if (!studentPathIds.has(step.path_id)) continue;
    totalLessons += 1;
    if (step.status === 'completed') {
      lessonsCompletedTotal += 1;
      const stat = ensureStat(step.topic, step.topic);
      stat.lessonsCompleted += 1;
      bumpTimestamp(stat, pathUpdatedById.get(step.path_id));
    }
  }

  // 3. Coding challenges completed (distinct solved per concept)
  const solvedProblemIds = new Set<string>();
  for (const p of store.practiceAttempts) {
    if (p.student_id !== studentId) continue;
    const stat = ensureStat(p.concept_id, p.problem_title);
    bumpTimestamp(stat, p.created_at);
    if (p.passed === 1 && !solvedProblemIds.has(p.problem_id)) {
      solvedProblemIds.add(p.problem_id);
      stat.challengesCompleted += 1;
    }
  }

  // 4. Mistakes identified and fixed
  let mistakesTotal = 0;
  let mistakesFixedTotal = 0;
  for (const m of store.mistakeRecords) {
    if (m.student_id !== studentId) continue;
    mistakesTotal += 1;
    const stat = ensureStat(m.concept_id, m.likely_concept);
    stat.mistakesIdentified += 1;
    if (m.retried_and_fixed === 1) {
      mistakesFixedTotal += 1;
      stat.mistakesFixed += 1;
    }
    bumpTimestamp(stat, m.created_at);
  }

  // 5. Fallback concept_progress timestamps if no individual row matched
  for (const cp of store.conceptProgress.values()) {
    if (cp.student_id !== studentId) continue;
    const stat = ensureStat(cp.concept_id, cp.concept_label);
    bumpTimestamp(stat, cp.last_practiced_at);
  }

  // First pass: calculate explainable mastery % for each concept
  // Formula (0–100, never inflated by visiting pages or wrong answers):
  //   - Validated quiz/check accuracy: up to 60 pts * evidenceFactor min(1, attempts/3)
  //   - Passed coding challenges: up to 25 pts (25 per solved challenge, capped at 25)
  //   - Completed lessons / fixed mistakes: up to 15 pts (15 for >=1 completed lesson or fixed mistake)
  const masteryById = new Map<string, number>();
  const activitiesById = new Map<string, number>();
  const preliminaryStatus = new Map<string, ConceptStatus>();

  for (const stat of statMap.values()) {
    const activitiesCompleted =
      stat.quizAttempts + stat.lessonsCompleted + stat.challengesCompleted + stat.mistakesFixed;
    const quizScore =
      stat.quizAttempts > 0
        ? (stat.quizCorrect / stat.quizAttempts) * 60 * Math.min(1, stat.quizAttempts / 3)
        : 0;
    const challengeScore = Math.min(25, stat.challengesCompleted * 25);
    const applicationScore = Math.min(15, (stat.lessonsCompleted + stat.mistakesFixed) * 15);
    const masteryPercent = Math.round(Math.min(100, quizScore + challengeScore + applicationScore));

    masteryById.set(stat.id, masteryPercent);
    activitiesById.set(stat.id, activitiesCompleted);

    if (masteryPercent >= 80 && activitiesCompleted >= 2) {
      preliminaryStatus.set(stat.id, 'mastered');
    } else if (activitiesCompleted > 0 || stat.mistakesIdentified > 0) {
      preliminaryStatus.set(stat.id, 'learning');
    } else {
      preliminaryStatus.set(stat.id, 'locked');
    }
  }

  // Unlock concepts whose prerequisites are mastered (mark as 'learning' with 0% mastery so they're visibly ready)
  for (const stat of statMap.values()) {
    if (preliminaryStatus.get(stat.id) === 'locked') {
      const prereqsMet =
        stat.prerequisites.length === 0 ||
        stat.prerequisites.every((pid) => preliminaryStatus.get(pid) === 'mastered');
      if (prereqsMet) {
        preliminaryStatus.set(stat.id, 'learning');
      }
    }
  }

  // Choose recommended next concept:
  // Priority 1: concept with unfixed mistakes
  // Priority 2: 'learning' concept with lowest mastery > 0
  // Priority 3: first 'learning' concept with 0% mastery (unlocked & ready)
  const orderedStats = Array.from(statMap.values());
  let recommendedStat =
    orderedStats.find((s) => s.mistakesIdentified > s.mistakesFixed) ||
    [...orderedStats]
      .filter((s) => preliminaryStatus.get(s.id) === 'learning' && (masteryById.get(s.id) || 0) > 0)
      .sort((a, b) => (masteryById.get(a.id) || 0) - (masteryById.get(b.id) || 0))[0] ||
    orderedStats.find((s) => preliminaryStatus.get(s.id) === 'learning') ||
    null;

  const nodes: ConceptNodeData[] = orderedStats.map((stat, idx) => {
    const masteryPercent = masteryById.get(stat.id) || 0;
    const activitiesCompleted = activitiesById.get(stat.id) || 0;
    const status = preliminaryStatus.get(stat.id) || 'locked';
    const quizAccuracy =
      stat.quizAttempts > 0
        ? Math.round((stat.quizCorrect / stat.quizAttempts) * 100)
        : null;

    const relatedConcepts = stat.related
      .filter((rid) => statMap.has(rid))
      .map((rid) => ({
        id: rid,
        label: statMap.get(rid)!.label,
      }));

    const prerequisites = stat.prerequisites
      .filter((pid) => statMap.has(pid))
      .map((pid) => ({
        id: pid,
        label: statMap.get(pid)!.label,
      }));

    const dependents = orderedStats
      .filter((other) => other.prerequisites.includes(stat.id))
      .map((other) => ({
        id: other.id,
        label: other.label,
      }));

    return {
      id: stat.id,
      label: stat.label,
      category: stat.category,
      description: stat.description,
      status,
      masteryPercent,
      activitiesCompleted,
      quizAttempts: stat.quizAttempts,
      quizCorrect: stat.quizCorrect,
      quizAccuracy,
      lessonsCompleted: stat.lessonsCompleted,
      challengesCompleted: stat.challengesCompleted,
      mistakesIdentified: stat.mistakesIdentified,
      mistakesFixed: stat.mistakesFixed,
      relatedConcepts,
      prerequisites,
      dependents,
      orderIndex: idx,
      lastActivityAt: stat.lastActivityAt,
      recommendedNext: Boolean(recommendedStat && recommendedStat.id === stat.id),
      formulaNote: '60% validated quiz accuracy × evidence + 25% challenge pass + 15% lesson/mistake fix',
    };
  });

  // Deduplicated semantic edges for AST Lattice
  const edgeSet = new Set<string>();
  const edges: ConceptEdgeData[] = [];
  for (const stat of orderedStats) {
    for (const relId of stat.related) {
      if (!statMap.has(relId) || relId === stat.id) continue;
      const key = stat.id < relId ? `${stat.id}:${relId}` : `${relId}:${stat.id}`;
      if (edgeSet.has(key)) continue;
      edgeSet.add(key);
      edges.push({
        from: stat.id,
        to: relId,
        relation: stat.prerequisites.includes(relId) || statMap.get(relId)!.prerequisites.includes(stat.id)
          ? 'prerequisite'
          : 'related',
      });
    }
  }

  const conceptsMastered = nodes.filter((n) => n.status === 'mastered').length;
  const conceptsLearning = nodes.filter((n) => n.status === 'learning').length;
  const conceptsLocked = nodes.filter((n) => n.status === 'locked').length;
  const overallProgressPercent =
    nodes.length > 0
      ? Math.round(nodes.reduce((sum, n) => sum + n.masteryPercent, 0) / nodes.length)
      : 0;

  const { currentStreak, activeToday } = computeStreakDays(studentId);

  return {
    summary: {
      overallProgressPercent,
      conceptsMastered,
      conceptsLearning,
      conceptsLocked,
      totalConcepts: nodes.length,
      quizAccuracy:
        totalQuizAttempts > 0 ? Math.round((totalQuizCorrect / totalQuizAttempts) * 100) : null,
      quizAttempts: totalQuizAttempts,
      quizCorrect: totalQuizCorrect,
      lessonsCompleted: lessonsCompletedTotal,
      totalLessons,
      challengesCompleted: solvedProblemIds.size,
      mistakesFixed: mistakesFixedTotal,
      mistakesTotal,
      currentStreak,
      activeToday,
      lastUpdatedAt: new Date().toISOString(),
      recommendedNextConcept: recommendedStat
        ? {
            id: recommendedStat.id,
            label: recommendedStat.label,
            reason:
              recommendedStat.mistakesIdentified > recommendedStat.mistakesFixed
                ? 'You have an unfixed mistake linked to this concept.'
                : (masteryById.get(recommendedStat.id) || 0) > 0
                ? `Currently at ${masteryById.get(recommendedStat.id)}% mastery — complete one more check to build proficiency.`
                : 'Unlocked foundation concept ready to practise.',
          }
        : null,
    },
    nodes,
    edges,
  };
}

// ==========================================
// Per-student authenticated SSE event bus
// ==========================================
const sseClientsByStudent = new Map<string, Set<Response>>();

export function registerProgressStreamClient(studentId: string, res: Response): () => void {
  let set = sseClientsByStudent.get(studentId);
  if (!set) {
    set = new Set();
    sseClientsByStudent.set(studentId, set);
  }
  set.add(res);

  return () => {
    const current = sseClientsByStudent.get(studentId);
    if (!current) return;
    current.delete(res);
    if (current.size === 0) {
      sseClientsByStudent.delete(studentId);
    }
  };
}

export function emitStudentProgressUpdate(studentId: string, reason: string): void {
  const clients = sseClientsByStudent.get(studentId);
  if (!clients || clients.size === 0) return;

  const mapData = buildStudentConceptMap(studentId);
  const payload = JSON.stringify({
    type: 'progress_update',
    reason,
    timestamp: new Date().toISOString(),
    conceptMap: mapData,
  });

  for (const res of clients) {
    try {
      res.write(`data: ${payload}\n\n`);
    } catch {
      clients.delete(res);
    }
  }
}
