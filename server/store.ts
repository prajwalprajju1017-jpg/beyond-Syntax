import crypto from 'node:crypto';

export interface StudentRow {
  id: string;
  email: string;
  password_hash: string;
  display_name: string;
  institution_name: string;
  course_stream: string;
  academic_year: string;
  city_location: string;
  learning_goal: string;
  preferred_language: string;
  enabled_languages: string;
  skill_level: string;
  appearance: string;
  mentor_detail: string;
  mentor_difficulty: string;
  notify_reminders: number;
  notify_challenges: number;
  notify_ai_tips: number;
  onboarding_completed: number;
  reset_token_hash: string | null;
  reset_token_expires: number | null;
  created_at: string;
}

export interface LearningPathRow {
  id: string;
  student_id: string;
  title: string;
  target_topic: string;
  language: string;
  explanation_language: string;
  status: 'active' | 'completed';
  current_step_index: number;
  created_at: string;
  updated_at: string;
}

export interface LearningPathStepRow {
  id: string;
  path_id: string;
  sequence: number;
  topic: string;
  activity: string;
  explanation: string;
  code_example: string;
  analogy: string;
  check_question: string;
  check_options: string;
  check_correct_index: number;
  check_explanation: string;
  status: 'locked' | 'current' | 'completed' | 'needs_review';
  attempts: number;
  last_answer_correct: number | null;
}

export interface MentorMessageRow {
  id: string;
  student_id: string;
  path_id: string | null;
  role: 'student' | 'mentor';
  content: string;
  created_at: string;
}

export interface CodeRunRow {
  id: string;
  student_id: string;
  language: string;
  source_code: string;
  stdin: string;
  status: string;
  stdout: string;
  stderr: string;
  exit_code: number | null;
  duration_ms: number;
  diagnostics_json: string;
  created_at: string;
}

export interface MistakeRecordRow {
  id: string;
  student_id: string;
  run_id: string;
  language: string;
  source_code: string;
  stderr: string;
  category: string;
  likely_concept: string;
  concept_id: string;
  confidence: string;
  observed_issue: string;
  why_it_happened: string;
  analogy: string;
  visual_trace_json: string;
  hint: string;
  clarifying_question: string | null;
  question_json: string;
  quiz_answered: number;
  quiz_correct: number | null;
  retried_and_fixed: number;
  created_at: string;
}

export interface PracticeAttemptRow {
  id: string;
  student_id: string;
  problem_id: string;
  problem_title: string;
  concept_id: string;
  language: string;
  source_code: string;
  passed_tests: number;
  total_tests: number;
  passed: number;
  duration_ms: number;
  created_at: string;
}

export interface QuizAttemptRow {
  id: string;
  student_id: string;
  source_type: string;
  related_id: string;
  concept_id: string;
  question: string;
  selected_index: number;
  correct_index: number;
  is_correct: number;
  explanation: string;
  created_at: string;
}

export interface ConceptProgressRow {
  student_id: string;
  concept_id: string;
  concept_label: string;
  evidence_count: number;
  correct_count: number;
  last_practiced_at: string;
}

export interface NotificationRow {
  id: string;
  student_id: string;
  type: string;
  title: string;
  message: string;
  action_view: string | null;
  is_read: number;
  created_at: string;
}

export interface ExecutionTraceRow {
  id: string;
  student_id: string;
  programming_language: string;
  source_code: string;
  stdin: string;
  execution_status: string;
  total_steps: number;
  final_output: string;
  error_json: string | null;
  duration_ms: number;
  truncated: number;
  limit_reason: string | null;
  created_at: string;
}

export interface TraceStepRow {
  id: string;
  trace_id: string;
  student_id: string;
  step_number: number;
  source_line: number | null;
  event_type: string;
  variable_snapshot_json: string;
  output_snapshot: string;
  metadata_json: string;
  created_at: string;
}

export interface TargetedAssessmentRow {
  id: string;
  student_id: string;
  run_id: string | null;
  mistake_id: string | null;
  programming_language: string;
  primary_concept_id: string;
  primary_concept_label: string;
  concepts_assessed_json: string;
  explanation_languages_json: string;
  total_questions: number;
  correct_answers: number;
  incorrect_answers: number;
  score_percent: number;
  status: string;
  concepts_understood_json: string;
  concepts_needing_revision_json: string;
  recommended_next_practice: string;
  adaptive_summary: string;
  completed_at: string | null;
  created_at: string;
}

export interface TargetedAssessmentQuestionRow {
  id: string;
  assessment_id: string;
  student_id: string;
  position: number;
  concept_id: string;
  concept_label: string;
  question_type: string;
  difficulty: string;
  question: string;
  code_snippet: string;
  options_json: string;
  correct_answer: string;
  correct_index: number | null;
  explanation: string;
  hint: string;
  adaptive_example: string;
  submitted_answer: string | null;
  submitted_index: number | null;
  is_correct: number | null;
  hints_used: number;
  answered_at: string | null;
  created_at: string;
}

export interface ChallengeSessionRow {
  id: string;
  student_id: string;
  challenge_id: string;
  challenge_attempt_id: string;
  programming_language: string;
  status: string;
  code_versions_json: string;
  execution_attempts: number;
  blocked_attempt_count: number;
  flagged_for_review: number;
  started_at: string;
  ended_at: string | null;
}

export interface ChallengeIntegrityEventRow {
  id: string;
  user_id: string;
  challenge_attempt_id: string;
  challenge_session_id: string;
  event_type: string;
  timestamp: string;
  metadata_json: string;
}

/** Ephemeral in-memory store with no database persistence. */
export const store = {
  students: new Map<string, StudentRow>(),
  learningPaths: new Map<string, LearningPathRow>(),
  learningPathSteps: new Map<string, LearningPathStepRow>(),
  mentorMessages: [] as MentorMessageRow[],
  codeRuns: [] as CodeRunRow[],
  mistakeRecords: [] as MistakeRecordRow[],
  practiceAttempts: [] as PracticeAttemptRow[],
  quizAttempts: [] as QuizAttemptRow[],
  conceptProgress: new Map<string, ConceptProgressRow>(),
  notifications: [] as NotificationRow[],
  translationCache: new Map<string, string>(),
  executionTraces: new Map<string, ExecutionTraceRow>(),
  traceSteps: [] as TraceStepRow[],
  targetedAssessments: new Map<string, TargetedAssessmentRow>(),
  targetedAssessmentQuestions: [] as TargetedAssessmentQuestionRow[],
  challengeSessions: new Map<string, ChallengeSessionRow>(),
  challengeIntegrityEvents: [] as ChallengeIntegrityEventRow[],
};

export function createStudentRecord(
  input: Partial<StudentRow> & {
    id: string;
    email: string;
    password_hash: string;
    display_name: string;
    created_at: string;
  }
): StudentRow {
  const row: StudentRow = {
    institution_name: '',
    course_stream: '',
    academic_year: '',
    city_location: '',
    learning_goal: 'Build strong programming fundamentals',
    preferred_language: 'English',
    enabled_languages: '["python","javascript","c","cpp","java"]',
    skill_level: 'beginner',
    appearance: 'dark',
    mentor_detail: 'balanced',
    mentor_difficulty: 'beginner',
    notify_reminders: 1,
    notify_challenges: 1,
    notify_ai_tips: 1,
    onboarding_completed: 0,
    reset_token_hash: null,
    reset_token_expires: null,
    ...input,
  };
  store.students.set(row.id, row);
  return row;
}

export function findStudentByEmail(email: string): StudentRow | undefined {
  const target = email.trim().toLowerCase();
  for (const row of store.students.values()) {
    if (row.email === target) return row;
  }
  return undefined;
}

export function mapStudentRow(row: StudentRow) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    institutionName: row.institution_name || '',
    courseStream: row.course_stream || '',
    academicYear: row.academic_year || '',
    cityLocation: row.city_location || '',
    learningGoal: row.learning_goal,
    preferredLanguage: row.preferred_language,
    enabledLanguages: JSON.parse(
      row.enabled_languages || '["python","javascript","c","cpp","java"]'
    ),
    skillLevel: row.skill_level,
    appearance: row.appearance,
    mentorDetail: row.mentor_detail,
    mentorDifficulty: row.mentor_difficulty,
    notifyReminders: Boolean(row.notify_reminders),
    notifyChallenges: Boolean(row.notify_challenges),
    notifyAiTips: Boolean(row.notify_ai_tips),
    onboardingCompleted: Boolean(row.onboarding_completed),
    createdAt: row.created_at,
  };
}

export function recordConceptEvidence(
  studentId: string,
  conceptId: string,
  conceptLabel: string,
  isCorrect: boolean
) {
  const now = new Date().toISOString();
  const key = `${studentId}:${conceptId}`;
  const existing = store.conceptProgress.get(key);

  if (!existing) {
    store.conceptProgress.set(key, {
      student_id: studentId,
      concept_id: conceptId,
      concept_label: conceptLabel,
      evidence_count: 1,
      correct_count: isCorrect ? 1 : 0,
      last_practiced_at: now,
    });
  } else {
    existing.concept_label = conceptLabel;
    existing.evidence_count += 1;
    existing.correct_count += isCorrect ? 1 : 0;
    existing.last_practiced_at = now;
  }
}

export function addNotification(
  studentId: string,
  type: 'reminder' | 'challenge' | 'ai_tip' | 'milestone',
  title: string,
  message: string,
  actionView: string | null = null
) {
  store.notifications.push({
    id: crypto.randomUUID(),
    student_id: studentId,
    type,
    title,
    message,
    action_view: actionView,
    is_read: 0,
    created_at: new Date().toISOString(),
  });
}

export function deleteTraceById(traceId: string, studentId: string): boolean {
  const trace = store.executionTraces.get(traceId);
  if (!trace || trace.student_id !== studentId) return false;
  store.executionTraces.delete(traceId);
  store.traceSteps = store.traceSteps.filter((s) => s.trace_id !== traceId);
  return true;
}

export function clearStudentTraces(studentId: string): void {
  const traceIds = new Set<string>();
  for (const [id, t] of store.executionTraces.entries()) {
    if (t.student_id === studentId) {
      traceIds.add(id);
      store.executionTraces.delete(id);
    }
  }
  store.traceSteps = store.traceSteps.filter(
    (s) => s.student_id !== studentId && !traceIds.has(s.trace_id)
  );
}

export function clearStudentHistory(studentId: string): void {
  clearStudentTraces(studentId);
  store.mistakeRecords = store.mistakeRecords.filter((m) => m.student_id !== studentId);
  store.codeRuns = store.codeRuns.filter((r) => r.student_id !== studentId);
  store.practiceAttempts = store.practiceAttempts.filter((p) => p.student_id !== studentId);
  store.quizAttempts = store.quizAttempts.filter((q) => q.student_id !== studentId);
  for (const [key, val] of store.conceptProgress.entries()) {
    if (val.student_id === studentId) store.conceptProgress.delete(key);
  }
  store.mentorMessages = store.mentorMessages.filter((m) => m.student_id !== studentId);
  const pathIds = new Set<string>();
  for (const [id, p] of store.learningPaths.entries()) {
    if (p.student_id === studentId) {
      pathIds.add(id);
      store.learningPaths.delete(id);
    }
  }
  for (const [id, s] of store.learningPathSteps.entries()) {
    if (pathIds.has(s.path_id)) store.learningPathSteps.delete(id);
  }
  store.notifications = store.notifications.filter((n) => n.student_id !== studentId);
}
