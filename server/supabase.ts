import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { store, type StudentRow } from './store.ts';

let adminClient: SupabaseClient | null | undefined;

export function getSupabaseAdminClient(): SupabaseClient | null {
  if (adminClient !== undefined) return adminClient;
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const secretKey = (process.env.SUPABASE_SECRET_KEY || '').trim();
  if (!url || !secretKey) {
    adminClient = null;
    return null;
  }
  adminClient = createClient(url, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  return adminClient;
}

export function getSupabaseStatus() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const hasPublishable = Boolean(
    (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim()
  );
  const hasSecretKey = Boolean((process.env.SUPABASE_SECRET_KEY || '').trim());
  return {
    configured: Boolean(url && hasPublishable),
    serverWriteEnabled: Boolean(url && hasSecretKey),
    url: url || null,
    missingVars: [
      ...(!url ? ['SUPABASE_URL'] : []),
      ...(!hasPublishable ? ['SUPABASE_PUBLISHABLE_KEY'] : []),
      ...(!hasSecretKey ? ['SUPABASE_SECRET_KEY'] : []),
    ],
  };
}

function isGuestEmail(email: string): boolean {
  return email.trim().toLowerCase().endsWith('@guest.beyondsyntax.local');
}

function mapSupabaseStudentToRow(data: Record<string, unknown>): StudentRow {
  return {
    id: String(data.id),
    email: String(data.email).trim().toLowerCase(),
    password_hash: String(data.password_hash),
    display_name: String(data.display_name || ''),
    institution_name: String(data.institution_name || ''),
    course_stream: String(data.course_stream || ''),
    academic_year: String(data.academic_year || ''),
    city_location: String(data.city_location || ''),
    learning_goal: String(data.learning_goal || 'Build strong programming fundamentals'),
    preferred_language: String(data.preferred_language || 'English'),
    enabled_languages:
      typeof data.enabled_languages === 'string'
        ? data.enabled_languages
        : JSON.stringify(data.enabled_languages || ['python', 'javascript', 'c', 'cpp', 'java']),
    skill_level: String(data.skill_level || 'beginner'),
    appearance: String(data.appearance || 'dark'),
    mentor_detail: String(data.mentor_detail || 'balanced'),
    mentor_difficulty: String(data.mentor_difficulty || 'beginner'),
    notify_reminders: data.notify_reminders === false ? 0 : 1,
    notify_challenges: data.notify_challenges === false ? 0 : 1,
    notify_ai_tips: data.notify_ai_tips === false ? 0 : 1,
    onboarding_completed: data.onboarding_completed ? 1 : 0,
    reset_token_hash: (data.reset_token_hash as string | null) ?? null,
    reset_token_expires:
      data.reset_token_expires === null || data.reset_token_expires === undefined
        ? null
        : Number(data.reset_token_expires),
    created_at: String(data.created_at || new Date().toISOString()),
  };
}

export async function loadStudentByEmailFromSupabase(
  email: string
): Promise<StudentRow | undefined> {
  const client = getSupabaseAdminClient();
  if (!client) return undefined;
  const target = email.trim().toLowerCase();
  if (!target || isGuestEmail(target)) return undefined;

  const { data, error } = await client
    .from('students')
    .select('*')
    .eq('email', target)
    .maybeSingle();

  if (error || !data) return undefined;
  const row = mapSupabaseStudentToRow(data as Record<string, unknown>);
  store.students.set(row.id, row);
  return row;
}

export async function loadStudentByIdFromSupabase(
  id: string
): Promise<StudentRow | undefined> {
  const client = getSupabaseAdminClient();
  if (!client || !id) return undefined;

  const { data, error } = await client
    .from('students')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error || !data) return undefined;
  const row = mapSupabaseStudentToRow(data as Record<string, unknown>);
  store.students.set(row.id, row);
  return row;
}

export async function hydrateStudentWorkspaceFromSupabase(studentId: string): Promise<void> {
  const client = getSupabaseAdminClient();
  if (!client) return;
  const student = store.students.get(studentId);
  if (!student || isGuestEmail(student.email)) return;

  try {
    const [
      pathsRes,
      runsRes,
      mistakesRes,
      practiceRes,
      quizzesRes,
      conceptsRes,
      mentorRes,
      notifRes,
    ] = await Promise.all([
      client.from('learning_paths').select('*').eq('student_id', studentId),
      client.from('code_runs').select('*').eq('student_id', studentId),
      client.from('mistake_records').select('*').eq('student_id', studentId),
      client.from('practice_attempts').select('*').eq('student_id', studentId),
      client.from('quiz_attempts').select('*').eq('student_id', studentId),
      client.from('concept_progress').select('*').eq('student_id', studentId),
      client.from('mentor_messages').select('*').eq('student_id', studentId),
      client.from('notifications').select('*').eq('student_id', studentId),
    ]);

    if (pathsRes.data && pathsRes.data.length > 0) {
      const pathIds: string[] = [];
      for (const p of pathsRes.data as Record<string, unknown>[]) {
        const id = String(p.id);
        pathIds.push(id);
        store.learningPaths.set(id, {
          id,
          student_id: studentId,
          title: String(p.title),
          target_topic: String(p.target_topic),
          language: String(p.language),
          explanation_language: String(p.explanation_language || 'English'),
          status: p.status === 'completed' ? 'completed' : 'active',
          current_step_index: Number(p.current_step_index || 0),
          created_at: String(p.created_at),
          updated_at: String(p.updated_at),
        });
      }
      const stepsRes = await client.from('learning_path_steps').select('*').in('path_id', pathIds);
      if (stepsRes.data) {
        for (const s of stepsRes.data as Record<string, unknown>[]) {
          const id = String(s.id);
          store.learningPathSteps.set(id, {
            id,
            path_id: String(s.path_id),
            sequence: Number(s.sequence),
            topic: String(s.topic),
            activity: String(s.activity),
            explanation: String(s.explanation),
            code_example: String(s.code_example),
            analogy: String(s.analogy),
            check_question: String(s.check_question),
            check_options:
              typeof s.check_options === 'string'
                ? s.check_options
                : JSON.stringify(s.check_options || []),
            check_correct_index: Number(s.check_correct_index),
            check_explanation: String(s.check_explanation),
            status: s.status as 'locked' | 'current' | 'completed' | 'needs_review',
            attempts: Number(s.attempts || 0),
            last_answer_correct:
              s.last_answer_correct === null || s.last_answer_correct === undefined
                ? null
                : s.last_answer_correct
                ? 1
                : 0,
          });
        }
      }
    }

    if (runsRes.data) {
      const existing = new Set(store.codeRuns.map((r) => r.id));
      for (const r of runsRes.data as Record<string, unknown>[]) {
        const id = String(r.id);
        if (existing.has(id)) continue;
        store.codeRuns.push({
          id,
          student_id: studentId,
          language: String(r.language),
          source_code: String(r.source_code),
          stdin: String(r.stdin || ''),
          status: String(r.status),
          stdout: String(r.stdout || ''),
          stderr: String(r.stderr || ''),
          exit_code: r.exit_code === null ? null : Number(r.exit_code),
          duration_ms: Number(r.duration_ms || 0),
          diagnostics_json:
            typeof r.diagnostics_json === 'string'
              ? r.diagnostics_json
              : JSON.stringify(r.diagnostics_json || []),
          created_at: String(r.created_at),
        });
      }
    }

    if (mistakesRes.data) {
      const existing = new Set(store.mistakeRecords.map((m) => m.id));
      for (const m of mistakesRes.data as Record<string, unknown>[]) {
        const id = String(m.id);
        if (existing.has(id)) continue;
        store.mistakeRecords.push({
          id,
          student_id: studentId,
          run_id: String(m.run_id),
          language: String(m.language),
          source_code: String(m.source_code),
          stderr: String(m.stderr),
          category: String(m.category),
          likely_concept: String(m.likely_concept),
          concept_id: String(m.concept_id),
          confidence: String(m.confidence),
          observed_issue: String(m.observed_issue),
          why_it_happened: String(m.why_it_happened),
          analogy: String(m.analogy),
          visual_trace_json:
            typeof m.visual_trace_json === 'string'
              ? m.visual_trace_json
              : JSON.stringify(m.visual_trace_json || []),
          hint: String(m.hint),
          clarifying_question: (m.clarifying_question as string | null) ?? null,
          question_json:
            typeof m.question_json === 'string'
              ? m.question_json
              : JSON.stringify(m.question_json || {}),
          quiz_answered: m.quiz_answered ? 1 : 0,
          quiz_correct:
            m.quiz_correct === null || m.quiz_correct === undefined
              ? null
              : m.quiz_correct
              ? 1
              : 0,
          retried_and_fixed: m.retried_and_fixed ? 1 : 0,
          created_at: String(m.created_at),
        });
      }
    }

    if (practiceRes.data) {
      const existing = new Set(store.practiceAttempts.map((p) => p.id));
      for (const p of practiceRes.data as Record<string, unknown>[]) {
        const id = String(p.id);
        if (existing.has(id)) continue;
        store.practiceAttempts.push({
          id,
          student_id: studentId,
          problem_id: String(p.problem_id),
          problem_title: String(p.problem_title),
          concept_id: String(p.concept_id),
          language: String(p.language),
          source_code: String(p.source_code),
          passed_tests: Number(p.passed_tests || 0),
          total_tests: Number(p.total_tests || 0),
          passed: p.passed ? 1 : 0,
          duration_ms: Number(p.duration_ms || 0),
          created_at: String(p.created_at),
        });
      }
    }

    if (quizzesRes.data) {
      const existing = new Set(store.quizAttempts.map((q) => q.id));
      for (const q of quizzesRes.data as Record<string, unknown>[]) {
        const id = String(q.id);
        if (existing.has(id)) continue;
        store.quizAttempts.push({
          id,
          student_id: studentId,
          source_type: String(q.source_type),
          related_id: String(q.related_id),
          concept_id: String(q.concept_id),
          question: String(q.question),
          selected_index: Number(q.selected_index),
          correct_index: Number(q.correct_index),
          is_correct: q.is_correct ? 1 : 0,
          explanation: String(q.explanation || ''),
          created_at: String(q.created_at),
        });
      }
    }

    if (conceptsRes.data) {
      for (const c of conceptsRes.data as Record<string, unknown>[]) {
        const conceptId = String(c.concept_id);
        store.conceptProgress.set(`${studentId}:${conceptId}`, {
          student_id: studentId,
          concept_id: conceptId,
          concept_label: String(c.concept_label),
          evidence_count: Number(c.evidence_count || 0),
          correct_count: Number(c.correct_count || 0),
          last_practiced_at: String(c.last_practiced_at),
        });
      }
    }

    if (mentorRes.data) {
      const existing = new Set(store.mentorMessages.map((m) => m.id));
      for (const m of mentorRes.data as Record<string, unknown>[]) {
        const id = String(m.id);
        if (existing.has(id)) continue;
        store.mentorMessages.push({
          id,
          student_id: studentId,
          path_id: (m.path_id as string | null) ?? null,
          role: m.role === 'mentor' ? 'mentor' : 'student',
          content: String(m.content),
          created_at: String(m.created_at),
        });
      }
    }

    if (notifRes.data) {
      const existing = new Set(store.notifications.map((n) => n.id));
      for (const n of notifRes.data as Record<string, unknown>[]) {
        const id = String(n.id);
        if (existing.has(id)) continue;
        store.notifications.push({
          id,
          student_id: studentId,
          type: String(n.type),
          title: String(n.title),
          message: String(n.message),
          action_view: (n.action_view as string | null) ?? null,
          is_read: n.is_read ? 1 : 0,
          created_at: String(n.created_at),
        });
      }
    }
  } catch (err) {
    console.warn(
      'Supabase workspace hydrate failed:',
      err instanceof Error ? err.message : err
    );
  }
}

export async function syncStudentToSupabase(student: StudentRow): Promise<void> {
  if (isGuestEmail(student.email)) return;
  const client = getSupabaseAdminClient();
  if (!client) return;

  try {
    await client.from('students').upsert(
      {
        id: student.id,
        email: student.email,
        password_hash: student.password_hash,
        display_name: student.display_name,
        institution_name: student.institution_name,
        course_stream: student.course_stream,
        academic_year: student.academic_year,
        city_location: student.city_location,
        learning_goal: student.learning_goal,
        preferred_language: student.preferred_language,
        enabled_languages: JSON.parse(
          student.enabled_languages || '["python","javascript","c","cpp","java"]'
        ),
        skill_level: student.skill_level,
        appearance: student.appearance,
        mentor_detail: student.mentor_detail,
        mentor_difficulty: student.mentor_difficulty,
        notify_reminders: Boolean(student.notify_reminders),
        notify_challenges: Boolean(student.notify_challenges),
        notify_ai_tips: Boolean(student.notify_ai_tips),
        onboarding_completed: Boolean(student.onboarding_completed),
        reset_token_hash: student.reset_token_hash,
        reset_token_expires: student.reset_token_expires,
        created_at: student.created_at,
      },
      { onConflict: 'id' }
    );
  } catch (err) {
    console.warn('Supabase student sync failed:', err instanceof Error ? err.message : err);
  }
}

export async function syncStudentWorkspaceToSupabase(studentId: string): Promise<void> {
  const client = getSupabaseAdminClient();
  if (!client) return;
  const student = store.students.get(studentId);
  if (!student || isGuestEmail(student.email)) return;

  try {
    await syncStudentToSupabase(student);

    const paths = Array.from(store.learningPaths.values()).filter(
      (p) => p.student_id === studentId
    );
    if (paths.length > 0) {
      await client.from('learning_paths').upsert(paths, { onConflict: 'id' });
      const pathIds = new Set(paths.map((p) => p.id));
      const steps = Array.from(store.learningPathSteps.values())
        .filter((s) => pathIds.has(s.path_id))
        .map((s) => ({
          ...s,
          check_options: JSON.parse(s.check_options || '[]'),
          last_answer_correct:
            s.last_answer_correct === null ? null : Boolean(s.last_answer_correct),
        }));
      if (steps.length > 0) {
        await client.from('learning_path_steps').upsert(steps, { onConflict: 'id' });
      }
    }

    const runs = store.codeRuns
      .filter((r) => r.student_id === studentId)
      .map((r) => ({ ...r, diagnostics_json: JSON.parse(r.diagnostics_json || '[]') }));
    if (runs.length > 0) {
      await client.from('code_runs').upsert(runs, { onConflict: 'id' });
    }

    const mistakes = store.mistakeRecords
      .filter((m) => m.student_id === studentId)
      .map((m) => ({
        ...m,
        visual_trace_json: JSON.parse(m.visual_trace_json || '[]'),
        question_json: JSON.parse(m.question_json || '{}'),
        quiz_answered: Boolean(m.quiz_answered),
        quiz_correct: m.quiz_correct === null ? null : Boolean(m.quiz_correct),
        retried_and_fixed: Boolean(m.retried_and_fixed),
      }));
    if (mistakes.length > 0) {
      await client.from('mistake_records').upsert(mistakes, { onConflict: 'id' });
    }

    const practice = store.practiceAttempts
      .filter((p) => p.student_id === studentId)
      .map((p) => ({ ...p, passed: Boolean(p.passed) }));
    if (practice.length > 0) {
      await client.from('practice_attempts').upsert(practice, { onConflict: 'id' });
    }

    const quizzes = store.quizAttempts
      .filter((q) => q.student_id === studentId)
      .map((q) => ({ ...q, is_correct: Boolean(q.is_correct) }));
    if (quizzes.length > 0) {
      await client.from('quiz_attempts').upsert(quizzes, { onConflict: 'id' });
    }

    const concepts = Array.from(store.conceptProgress.values()).filter(
      (c) => c.student_id === studentId
    );
    if (concepts.length > 0) {
      await client
        .from('concept_progress')
        .upsert(concepts, { onConflict: 'student_id,concept_id' });
    }

    const messages = store.mentorMessages.filter((m) => m.student_id === studentId);
    if (messages.length > 0) {
      await client.from('mentor_messages').upsert(messages, { onConflict: 'id' });
    }

    const notifications = store.notifications
      .filter((n) => n.student_id === studentId)
      .map((n) => ({ ...n, is_read: Boolean(n.is_read) }));
    if (notifications.length > 0) {
      await client.from('notifications').upsert(notifications, { onConflict: 'id' });
    }
  } catch (err) {
    console.warn(
      'Supabase workspace sync failed:',
      err instanceof Error ? err.message : err
    );
  }
}
