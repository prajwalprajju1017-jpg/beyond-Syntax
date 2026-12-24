import dotenv from 'dotenv';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';

dotenv.config();
const envLocalPath = path.resolve(process.cwd(), '.env.local');
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath, override: true });
}
import {
  addNotification,
  clearStudentHistory,
  clearStudentTraces,
  createStudentRecord,
  deleteTraceById,
  findStudentByEmail,
  mapStudentRow,
  recordConceptEvidence,
  store,
  type StudentRow,
} from './server/store.ts';
import {
  clearSessionCookie,
  hashPassword,
  requireAuth,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  createConcurrencyLimiter,
  createRateLimiter,
  getAllowedOrigins,
  isTrustedOrigin,
  securityHeaders,
} from './server/security.ts';
import {
  analyzeCodeUniversallyInSandbox,
  analyzePythonSyntaxInSandbox,
  capturePythonTraceSummary,
  executeCodeTraceInSandbox,
  executeInSandbox,
  extractPythonAstTree,
  getRuntimeCapabilities,
  outputsMatchExpected,
  renderProgressReportPdf,
} from './server/sandbox.ts';
import {
  buildStudentConceptMap,
  emitStudentProgressUpdate,
  registerProgressStreamClient,
} from './server/conceptMap.ts';
import {
  getSupabaseStatus,
  hydrateStudentWorkspaceFromSupabase,
  loadStudentByEmailFromSupabase,
  syncStudentToSupabase,
  syncStudentWorkspaceToSupabase,
} from './server/supabase.ts';
import {
  analyzeCodeWithGemini,
  analyzeLogicWithGemini,
  chatWithMentorGemini,
  evaluateCodeCompletionWithGemini,
  explainSyntaxIssueWithGemini,
  explainTraceStepWithGemini,
  explainUniversalDiagnosticWithGemini,
  generateAdaptiveAssessmentSummaryWithGemini,
  generateLearningPathWithGemini,
  generateMistakeQuizWithGemini,
  generateTargetedAssessmentWithGemini,
  getGeminiStatus,
  normalizeExplanationLanguages,
  testGeminiConnection,
} from './server/gemini.ts';
import {
  getTranslationBundle,
  resolveLanguage,
  SUPPORTED_LANGUAGES,
  translateTextDynamic,
} from './server/i18n.ts';
import {
  CODING_CHALLENGES,
  STARTER_CODE,
  TOPIC_PRACTICE_QUESTIONS,
} from './server/challenges.ts';
import type {
  AppearanceMode,
  ExplanationLanguage,
  LearningPath,
  LearningPathStep,
  MentorDetail,
  ProgrammingLanguage,
  SkillLevel,
} from './src/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_EXPLANATION_LANGS: ExplanationLanguage[] = [
  'English',
  'Kannada',
  'Hindi',
  'Telugu',
  'Tamil',
  'Malayalam',
  'Bengali',
];
const ALLOWED_PROG_LANGS: ProgrammingLanguage[] = ['python', 'javascript', 'c', 'cpp', 'java'];
const ALLOWED_SKILL_LEVELS: SkillLevel[] = ['beginner', 'intermediate', 'advanced'];

function isProgrammingLanguage(v: unknown): v is ProgrammingLanguage {
  return typeof v === 'string' && ALLOWED_PROG_LANGS.includes(v as ProgrammingLanguage);
}

function getStudentPaths(studentId: string): LearningPath[] {
  const pathRows = Array.from(store.learningPaths.values())
    .filter((p) => p.student_id === studentId)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));

  return pathRows.map((p) => {
    const stepRows = Array.from(store.learningPathSteps.values())
      .filter((s) => s.path_id === p.id)
      .sort((a, b) => a.sequence - b.sequence);

    return {
      id: p.id,
      title: p.title,
      targetTopic: p.target_topic,
      language: p.language as ProgrammingLanguage,
      explanationLanguage: p.explanation_language as ExplanationLanguage,
      status: p.status,
      currentStepIndex: p.current_step_index,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
      steps: stepRows.map((s) => ({
        id: s.id,
        sequence: s.sequence,
        topic: s.topic,
        activity: s.activity,
        explanation: s.explanation,
        codeExample: s.code_example,
        analogy: s.analogy,
        checkQuestion: s.check_question,
        checkOptions: JSON.parse(s.check_options || '[]'),
        checkCorrectIndex: s.check_correct_index,
        checkExplanation: s.check_explanation,
        status: s.status,
        attempts: s.attempts,
        lastAnswerCorrect:
          s.last_answer_correct === null ? null : Boolean(s.last_answer_correct),
      })),
    };
  });
}

function persistGeminiKeyToEnv(apiKey: string) {
  const envPath = path.resolve(process.cwd(), '.env');
  const escaped = apiKey.replace(/["\r\n]/g, '');
  let lines: string[] = [];
  if (fs.existsSync(envPath)) {
    lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  }
  let replaced = false;
  const nextLines = lines
    .filter((line, idx) => !(idx === lines.length - 1 && line === ''))
    .map((line) => {
      if (/^\s*GEMINI_API_KEY\s*=/.test(line)) {
        replaced = true;
        return `GEMINI_API_KEY="${escaped}"`;
      }
      return line;
    });
  if (!replaced) {
    nextLines.unshift(`GEMINI_API_KEY="${escaped}"`);
  }
  fs.writeFileSync(envPath, nextLines.join('\n') + '\n', 'utf8');
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeaders);

  const allowedOrigins = getAllowedOrigins();
  app.use((req, res, next) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (origin && isTrustedOrigin(origin, allowedOrigins)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, Accept'
      );
      res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Retry-After');
    }
    if (req.method === 'OPTIONS') {
      if (origin && !isTrustedOrigin(origin, allowedOrigins)) {
        res.status(403).end();
        return;
      }
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '200kb' }));

  // Tiered rate limiting (per-process; recommend Redis for multi-instance deployments)
  const generalLimiter = createRateLimiter({
    name: 'general',
    windowMs: 60_000,
    max: 180,
    message: 'Too many API requests. Please slow down and try again shortly.',
  });
  const authLimiter = createRateLimiter({
    name: 'auth',
    windowMs: 15 * 60_000,
    max: 20,
    message: 'Too many authentication attempts. Please wait a few minutes before retrying.',
  });
  const aiLimiter = createRateLimiter({
    name: 'ai',
    windowMs: 60_000,
    max: 20,
    keyBy: 'userOrIp',
    message: 'AI request rate limit reached. Please wait a moment before sending another prompt.',
  });
  const sandboxLimiter = createRateLimiter({
    name: 'sandbox',
    windowMs: 60_000,
    max: 15,
    keyBy: 'userOrIp',
    message: 'Code execution rate limit reached. Please wait a moment before running code again.',
  });
  const sandboxConcurrency = createConcurrencyLimiter(3, 'code execution');

  app.use('/api', generalLimiter);
  app.use(
    [
      '/api/auth/login',
      '/api/auth/register',
      '/api/auth/forgot-password',
      '/api/auth/reset-password',
      '/api/auth/guest',
    ],
    authLimiter
  );
  // Note: aiLimiter and sandboxLimiter/sandboxConcurrency are attached
  // directly on their routes AFTER `requireAuth` so rate-limit buckets key
  // by authenticated studentId (preventing shared NAT/campus IP collisions).

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'beyond-syntax',
      storage: 'in-memory',
      supabase: getSupabaseStatus(),
      ai: getGeminiStatus(),
      i18n: {
        supportedLanguages: SUPPORTED_LANGUAGES.length,
        languages: SUPPORTED_LANGUAGES.map((l) => l.id),
      },
    });
  });

  // ==========================================
  // Multi-Language API (UI Bundles & Dynamic Translation)
  // ==========================================
  app.get('/api/i18n/languages', (_req, res) => {
    res.json({ languages: SUPPORTED_LANGUAGES });
  });

  app.get('/api/i18n/translations', (req, res) => {
    const langParam = typeof req.query.lang === 'string' ? req.query.lang : 'English';
    res.json(getTranslationBundle(langParam));
  });

  app.get('/api/i18n/translations/:lang', (req, res) => {
    res.json(getTranslationBundle(req.params.lang));
  });

  app.post('/api/i18n/translate', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
    const { text, targetLanguage } = req.body ?? {};
    if (typeof text !== 'string' || !text.trim() || text.length > 4000) {
      res.status(400).json({ error: 'Provide non-empty text (max 4000 chars) to translate.' });
      return;
    }
    const target = resolveLanguage(
      typeof targetLanguage === 'string' ? targetLanguage : req.student!.preferredLanguage
    );
    try {
      const result = await translateTextDynamic(text, target);
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to translate text.',
      });
    }
  });

  app.put('/api/profile/language', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const { preferredLanguage } = req.body ?? {};
    const lang = resolveLanguage(typeof preferredLanguage === 'string' ? preferredLanguage : 'English');

    const updatedRow = store.students.get(studentId)!;
    updatedRow.preferred_language = lang;
    void syncStudentToSupabase(updatedRow);

    res.json({
      student: mapStudentRow(updatedRow),
      bundle: getTranslationBundle(lang),
    });
  });

  app.get('/api/ai/status', requireAuth, (_req, res) => {
    res.json(getGeminiStatus());
  });

  app.post('/api/ai/config', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (process.env.NODE_ENV === 'production') {
      res.status(403).json({
        ok: false,
        error: 'Runtime API key configuration is disabled in production.',
      });
      return;
    }

    const { apiKey } = req.body ?? {};
    if (
      typeof apiKey !== 'string' ||
      apiKey.trim().length < 10 ||
      apiKey.trim() === 'MY_GEMINI_API_KEY'
    ) {
      res.status(400).json({
        ok: false,
        error: 'Please enter a valid Gemini API key.',
      });
      return;
    }

    const cleanKey = apiKey.trim();
    try {
      const testResult = await testGeminiConnection(cleanKey);
      process.env.GEMINI_API_KEY = cleanKey;
      persistGeminiKeyToEnv(cleanKey);
      res.json({
        ok: true,
        configured: true,
        model: testResult.model,
        reply: testResult.reply,
        maskedKey: testResult.maskedKey,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        model: getGeminiStatus().model,
        error:
          err instanceof Error
            ? err.message
            : 'Gemini rejected this API key. Please double-check and try again.',
      });
    }
  });

  app.post('/api/ai/test', requireAuth, aiLimiter, async (_req, res) => {
    try {
      const result = await testGeminiConnection();
      res.json(result);
    } catch (err) {
      res.status(502).json({
        ok: false,
        model: getGeminiStatus().model,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to reach Gemini API.',
      });
    }
  });

  // ==========================================
  // Authentication & Onboarding
  // ==========================================
  app.post('/api/auth/register', async (req, res) => {
    const {
      email,
      password,
      displayName,
      institutionName,
      courseStream,
      academicYear,
      cityLocation,
      skillLevel,
      preferredLanguage,
      learningGoal,
    } = req.body ?? {};
    if (
      typeof email !== 'string' ||
      !email.includes('@') ||
      email.trim().length > 160
    ) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    const cleanName =
      typeof displayName === 'string' && displayName.trim().length >= 2
        ? displayName.trim().slice(0, 80)
        : cleanEmail.split('@')[0];
    const cleanInstitution =
      typeof institutionName === 'string' ? institutionName.trim().slice(0, 140) : '';
    const cleanCourse =
      typeof courseStream === 'string' ? courseStream.trim().slice(0, 100) : '';
    const cleanYear =
      typeof academicYear === 'string' ? academicYear.trim().slice(0, 60) : '';
    const cleanCity =
      typeof cityLocation === 'string' ? cityLocation.trim().slice(0, 100) : '';
    const cleanGoal =
      typeof learningGoal === 'string' && learningGoal.trim().length > 0
        ? learningGoal.trim().slice(0, 200)
        : 'Build strong programming fundamentals';
    const safeSkill: SkillLevel = ALLOWED_SKILL_LEVELS.includes(skillLevel)
      ? skillLevel
      : 'beginner';
    const safeLang: ExplanationLanguage = ALLOWED_EXPLANATION_LANGS.includes(preferredLanguage)
      ? preferredLanguage
      : 'English';
    const skipExtraOnboarding = cleanInstitution.length > 0 ? 1 : 0;

    const existing =
      findStudentByEmail(cleanEmail) || (await loadStudentByEmailFromSupabase(cleanEmail));
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
      return;
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);

    const row = createStudentRecord({
      id,
      email: cleanEmail,
      password_hash: passwordHash,
      display_name: cleanName,
      institution_name: cleanInstitution,
      course_stream: cleanCourse,
      academic_year: cleanYear,
      city_location: cleanCity,
      learning_goal: cleanGoal,
      preferred_language: safeLang,
      skill_level: safeSkill,
      mentor_difficulty: safeSkill,
      onboarding_completed: skipExtraOnboarding,
      created_at: now,
    });

    void syncStudentToSupabase(row);

    const token = signSessionToken(id);
    setSessionCookie(res, token);
    res.status(201).json({ token, student: mapStudentRow(row) });
  });

  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    const row =
      findStudentByEmail(cleanEmail) || (await loadStudentByEmailFromSupabase(cleanEmail));

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    await hydrateStudentWorkspaceFromSupabase(row.id);

    const token = signSessionToken(row.id);
    setSessionCookie(res, token);
    res.json({ token, student: mapStudentRow(row) });
  });

  app.post('/api/auth/guest', (_req, res) => {
    const id = crypto.randomUUID();
    const shortId = id.slice(0, 6);
    const email = `student-${shortId}@guest.beyondsyntax.local`;
    const now = new Date().toISOString();
    const passwordHash = hashPassword(crypto.randomBytes(16).toString('hex'));

    const row = createStudentRecord({
      id,
      email,
      password_hash: passwordHash,
      display_name: 'Aarav Sharma',
      created_at: now,
    });

    const token = signSessionToken(id);
    setSessionCookie(res, token);
    res.status(201).json({ token, student: mapStudentRow(row) });
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    const { email } = req.body ?? {};
    if (typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    const genericMessage =
      'If an account matches that email, a 6-digit password reset code has been issued (valid for 15 minutes).';

    const cleanEmail = email.trim().toLowerCase();
    const row =
      findStudentByEmail(cleanEmail) || (await loadStudentByEmailFromSupabase(cleanEmail));

    if (!row) {
      res.json({ message: genericMessage });
      return;
    }

    const resetCode = String(crypto.randomInt(100000, 999999));
    const codeHash = crypto.createHash('sha256').update(resetCode).digest('hex');
    const expires = Date.now() + 15 * 60 * 1000;

    row.reset_token_hash = codeHash;
    row.reset_token_expires = expires;
    void syncStudentToSupabase(row);

    // SECURITY: Never expose reset codes in production responses.
    // Only allow dev preview code when explicitly opted in outside production.
    if (
      process.env.NODE_ENV !== 'production' &&
      process.env.ALLOW_DEV_RESET_CODE === 'true'
    ) {
      res.json({
        message: genericMessage,
        previewResetCode: resetCode,
      });
      return;
    }

    res.json({ message: genericMessage });
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    const { email, code, newPassword } = req.body ?? {};
    if (
      typeof email !== 'string' ||
      typeof code !== 'string' ||
      typeof newPassword !== 'string' ||
      newPassword.length < 6
    ) {
      res.status(400).json({ error: 'Valid email, 6-digit code, and new password (6+ chars) required.' });
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const row =
      findStudentByEmail(cleanEmail) || (await loadStudentByEmailFromSupabase(cleanEmail));

    if (!row || !row.reset_token_hash || !row.reset_token_expires || row.reset_token_expires < Date.now()) {
      res.status(400).json({ error: 'Reset code is invalid or expired.' });
      return;
    }

    const submittedHash = crypto.createHash('sha256').update(code.trim()).digest('hex');
    if (
      !crypto.timingSafeEqual(
        Buffer.from(submittedHash),
        Buffer.from(row.reset_token_hash)
      )
    ) {
      res.status(400).json({ error: 'Incorrect reset code.' });
      return;
    }

    row.password_hash = hashPassword(newPassword);
    row.reset_token_hash = null;
    row.reset_token_expires = null;
    void syncStudentToSupabase(row);

    res.json({ message: 'Password updated. You can now sign in.' });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ student: req.student });
  });

  app.put('/api/profile/onboarding', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const { preferredLanguage, enabledLanguages, skillLevel, displayName, learningGoal } =
      req.body ?? {};

    const lang: ExplanationLanguage = ALLOWED_EXPLANATION_LANGS.includes(preferredLanguage)
      ? preferredLanguage
      : 'English';
    const progLangs: ProgrammingLanguage[] = Array.isArray(enabledLanguages)
      ? enabledLanguages.filter(isProgrammingLanguage)
      : ['python'];
    if (progLangs.length === 0) progLangs.push('python');
    const level: SkillLevel = ALLOWED_SKILL_LEVELS.includes(skillLevel)
      ? skillLevel
      : 'beginner';

    const cleanName =
      typeof displayName === 'string' && displayName.trim().length >= 2
        ? displayName.trim().slice(0, 80)
        : req.student!.displayName;
    const cleanGoal =
      typeof learningGoal === 'string' && learningGoal.trim().length > 0
        ? learningGoal.trim().slice(0, 200)
        : req.student!.learningGoal;

    const row = store.students.get(studentId)!;
    row.display_name = cleanName;
    row.learning_goal = cleanGoal;
    row.preferred_language = lang;
    row.enabled_languages = JSON.stringify(progLangs);
    row.skill_level = level;
    row.mentor_difficulty = level;
    row.onboarding_completed = 1;

    addNotification(
      studentId,
      'milestone',
      'Workspace Ready',
      `Your workspace is tuned for ${lang} explanations at the ${level} level. Try running a program in Code Studio or starting a topic in AI Learning Mentor.`,
      'studio'
    );
    void syncStudentWorkspaceToSupabase(studentId);

    res.json({ student: mapStudentRow(row) });
  });

  app.put('/api/profile/settings', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const current = req.student!;
    const body = req.body ?? {};

    const displayName =
      typeof body.displayName === 'string' && body.displayName.trim().length >= 2
        ? body.displayName.trim().slice(0, 80)
        : current.displayName;
    const institutionName =
      typeof body.institutionName === 'string'
        ? body.institutionName.trim().slice(0, 140)
        : current.institutionName;
    const courseStream =
      typeof body.courseStream === 'string'
        ? body.courseStream.trim().slice(0, 100)
        : current.courseStream;
    const academicYear =
      typeof body.academicYear === 'string'
        ? body.academicYear.trim().slice(0, 60)
        : current.academicYear;
    const cityLocation =
      typeof body.cityLocation === 'string'
        ? body.cityLocation.trim().slice(0, 100)
        : current.cityLocation;
    const learningGoal =
      typeof body.learningGoal === 'string' && body.learningGoal.trim().length > 0
        ? body.learningGoal.trim().slice(0, 200)
        : current.learningGoal;
    const preferredLanguage = ALLOWED_EXPLANATION_LANGS.includes(body.preferredLanguage)
      ? body.preferredLanguage
      : current.preferredLanguage;
    const enabledLanguages = Array.isArray(body.enabledLanguages)
      ? body.enabledLanguages.filter(isProgrammingLanguage)
      : current.enabledLanguages;
    const safeEnabled = enabledLanguages.length > 0 ? enabledLanguages : current.enabledLanguages;
    const skillLevel = ALLOWED_SKILL_LEVELS.includes(body.skillLevel)
      ? body.skillLevel
      : current.skillLevel;
    const appearance: AppearanceMode = ['dark', 'light', 'system'].includes(body.appearance)
      ? body.appearance
      : (current.appearance as AppearanceMode);
    const mentorDetail: MentorDetail = ['concise', 'balanced', 'detailed'].includes(
      body.mentorDetail
    )
      ? body.mentorDetail
      : (current.mentorDetail as MentorDetail);
    const mentorDifficulty = ALLOWED_SKILL_LEVELS.includes(body.mentorDifficulty)
      ? body.mentorDifficulty
      : current.mentorDifficulty;
    const notifyReminders =
      typeof body.notifyReminders === 'boolean' ? (body.notifyReminders ? 1 : 0) : current.notifyReminders ? 1 : 0;
    const notifyChallenges =
      typeof body.notifyChallenges === 'boolean' ? (body.notifyChallenges ? 1 : 0) : current.notifyChallenges ? 1 : 0;
    const notifyAiTips =
      typeof body.notifyAiTips === 'boolean' ? (body.notifyAiTips ? 1 : 0) : current.notifyAiTips ? 1 : 0;

    const row = store.students.get(studentId)!;
    row.display_name = displayName;
    row.institution_name = institutionName;
    row.course_stream = courseStream;
    row.academic_year = academicYear;
    row.city_location = cityLocation;
    row.learning_goal = learningGoal;
    row.preferred_language = preferredLanguage;
    row.enabled_languages = JSON.stringify(safeEnabled);
    row.skill_level = skillLevel;
    row.appearance = appearance;
    row.mentor_detail = mentorDetail;
    row.mentor_difficulty = mentorDifficulty;
    row.notify_reminders = notifyReminders;
    row.notify_challenges = notifyChallenges;
    row.notify_ai_tips = notifyAiTips;
    void syncStudentToSupabase(row);

    res.json({ student: mapStudentRow(row) });
  });

  app.get('/api/profile/export', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const mistakes = store.mistakeRecords
      .filter((m) => m.student_id === studentId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const conceptProgress = Array.from(store.conceptProgress.values()).filter(
      (c) => c.student_id === studentId
    );
    const practiceAttempts = store.practiceAttempts
      .filter((p) => p.student_id === studentId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const learningPaths = getStudentPaths(studentId);

    res.json({
      exportedAt: new Date().toISOString(),
      profile: req.student,
      learningPaths,
      conceptProgress,
      mistakeHistory: mistakes,
      practiceAttempts,
    });
  });

  app.get('/api/progress/export/pdf', requireAuth, async (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const student = req.student!;
    const rawStudent = store.students.get(studentId);

    const dateRangeParam = String(req.query.dateRange || req.query.date_range || 'all')
      .trim()
      .toLowerCase();
    const rawStart = String(req.query.startDate || req.query.start_date || '').trim();
    const rawEnd = String(req.query.endDate || req.query.end_date || '').trim();
    const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;

    let startIso: string | null = null;
    let endIso: string | null = null;
    let dateRangeLabel = 'All Time';

    const nowDate = new Date();
    const todayYmd = nowDate.toISOString().slice(0, 10);

    if (dateRangeParam === '30d' || dateRangeParam === 'last_30_days') {
      const d = new Date(nowDate);
      d.setUTCDate(d.getUTCDate() - 30);
      startIso = d.toISOString().slice(0, 10);
      endIso = todayYmd;
      dateRangeLabel = 'Last 30 Days';
    } else if (dateRangeParam === '90d' || dateRangeParam === 'last_90_days') {
      const d = new Date(nowDate);
      d.setUTCDate(d.getUTCDate() - 90);
      startIso = d.toISOString().slice(0, 10);
      endIso = todayYmd;
      dateRangeLabel = 'Last 90 Days';
    } else if (rawStart || rawEnd || dateRangeParam === 'custom') {
      if (rawStart && !isoDateRe.test(rawStart)) {
        res.status(400).json({ error: 'Invalid startDate format. Expected YYYY-MM-DD.' });
        return;
      }
      if (rawEnd && !isoDateRe.test(rawEnd)) {
        res.status(400).json({ error: 'Invalid endDate format. Expected YYYY-MM-DD.' });
        return;
      }
      startIso = rawStart || null;
      endIso = rawEnd || null;
      if (startIso && endIso && startIso > endIso) {
        res.status(400).json({ error: 'startDate cannot be after endDate.' });
        return;
      }
      dateRangeLabel = 'Custom Date Range';
    }

    const inWindow = (isoTs: string | null | undefined): boolean => {
      if (!startIso && !endIso) return true;
      if (!isoTs) return false;
      const day = String(isoTs).slice(0, 10);
      if (startIso && day < startIso) return false;
      if (endIso && day > endIso) return false;
      return true;
    };

    const rawSectionsParam = req.query.sections;
    const requestedSections = Array.isArray(rawSectionsParam)
      ? rawSectionsParam.flatMap((s) => String(s).split(','))
      : typeof rawSectionsParam === 'string' && rawSectionsParam.trim()
      ? rawSectionsParam.split(',')
      : [];
    const cleanSections = requestedSections.map((s) => s.trim()).filter(Boolean);

    const codeRunsAll = store.codeRuns
      .filter((r) => r.student_id === studentId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const codeRuns = codeRunsAll.filter((r) => inWindow(r.created_at));

    const mistakesAll = store.mistakeRecords
      .filter((m) => m.student_id === studentId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const mistakes = mistakesAll.filter((m) => inWindow(m.created_at));

    const practiceAll = store.practiceAttempts
      .filter((p) => p.student_id === studentId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const practiceAttempts = practiceAll.filter((p) => inWindow(p.created_at));

    const quizAll = store.quizAttempts
      .filter((q) => q.student_id === studentId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const quizAttempts = quizAll.filter((q) => inWindow(q.created_at));

    const targetedAll = Array.from(store.targetedAssessments.values())
      .filter((t) => t.student_id === studentId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const targetedAssessments = targetedAll.filter((t) => inWindow(t.completed_at || t.created_at));

    const tracesAll = Array.from(store.executionTraces.values())
      .filter((t) => t.student_id === studentId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const traces = tracesAll.filter((t) => inWindow(t.created_at));

    const pathsAll = getStudentPaths(studentId);
    const paths = pathsAll.filter((p) => inWindow(p.updatedAt || p.createdAt));

    const mentorAll = store.mentorMessages.filter(
      (m) => m.student_id === studentId && m.role === 'student'
    );
    const mentorMsgs = mentorAll.filter((m) => inWindow(m.created_at));

    const conceptRows = Array.from(store.conceptProgress.values()).filter(
      (c) => c.student_id === studentId
    );
    const filteredConcepts = conceptRows.filter((c) => inWindow(c.last_practiced_at));
    const conceptMastery = filteredConcepts
      .map((c) => ({
        conceptId: c.concept_id,
        conceptLabel: c.concept_label,
        evidenceCount: c.evidence_count,
        correctCount: c.correct_count,
        masteryPercent: c.evidence_count > 0 ? Math.round((c.correct_count / c.evidence_count) * 1000) / 10 : 0,
      }))
      .sort((a, b) => a.masteryPercent - b.masteryPercent);

    const averageMasteryPercent =
      conceptMastery.length > 0
        ? Math.round(
            conceptMastery.reduce((acc, c) => acc + c.masteryPercent, 0) / conceptMastery.length
          )
        : 0;

    // Language breakdown from real code_runs & mistake_records
    const langMap = new Map<string, { attempts: number; successes: number; mistakes: number }>();
    for (const run of codeRuns) {
      const key = String(run.language || 'unknown').toLowerCase();
      const entry = langMap.get(key) || { attempts: 0, successes: 0, mistakes: 0 };
      entry.attempts += 1;
      if (run.status === 'success') entry.successes += 1;
      langMap.set(key, entry);
    }
    for (const m of mistakes) {
      const key = String(m.language || 'unknown').toLowerCase();
      const entry = langMap.get(key) || { attempts: 0, successes: 0, mistakes: 0 };
      entry.mistakes += 1;
      langMap.set(key, entry);
    }
    const languageBreakdown = Array.from(langMap.entries())
      .map(([language, stats]) => ({ language, ...stats }))
      .sort((a, b) => b.attempts - a.attempts);

    // Recent daily activity breakdown (up to 10 most recent dates in range or last 7 days)
    const dayCounts = new Map<string, { codeRuns: number; quizzes: number; practice: number }>();
    const bumpDay = (ts: string, key: 'codeRuns' | 'quizzes' | 'practice') => {
      const d = ts.slice(0, 10);
      const cur = dayCounts.get(d) || { codeRuns: 0, quizzes: 0, practice: 0 };
      cur[key] += 1;
      dayCounts.set(d, cur);
    };
    codeRuns.forEach((r) => bumpDay(r.created_at, 'codeRuns'));
    quizAttempts.forEach((q) => bumpDay(q.created_at, 'quizzes'));
    practiceAttempts.forEach((p) => bumpDay(p.created_at, 'practice'));

    const weeklyActivity = Array.from(dayCounts.entries())
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .slice(-10)
      .map(([date, counts]) => ({
        date,
        label: date.slice(5),
        ...counts,
      }));

    // Streak & active days within window
    const activeDaySet = new Set<string>();
    codeRuns.forEach((r) => activeDaySet.add(r.created_at.slice(0, 10)));
    quizAttempts.forEach((q) => activeDaySet.add(q.created_at.slice(0, 10)));
    practiceAttempts.forEach((p) => activeDaySet.add(p.created_at.slice(0, 10)));
    mentorMsgs.forEach((m) => activeDaySet.add(m.created_at.slice(0, 10)));

    const sortedDays = Array.from(activeDaySet).sort();
    let longestStreakDays = 0;
    let runStreak = 0;
    let prevDayMs: number | null = null;
    for (const d of sortedDays) {
      const ms = Date.parse(`${d}T00:00:00Z`);
      if (prevDayMs !== null && ms - prevDayMs === 86400000) {
        runStreak += 1;
      } else {
        runStreak = 1;
      }
      if (runStreak > longestStreakDays) longestStreakDays = runStreak;
      prevDayMs = ms;
    }
    let currentStreakDays = 0;
    if (sortedDays.length > 0) {
      const lastDay = sortedDays[sortedDays.length - 1];
      const todayMs = Date.parse(`${todayYmd}T00:00:00Z`);
      const lastMs = Date.parse(`${lastDay}T00:00:00Z`);
      if (todayMs - lastMs <= 86400000) {
        currentStreakDays = 1;
        for (let idx = sortedDays.length - 2; idx >= 0; idx--) {
          const curMs = Date.parse(`${sortedDays[idx]}T00:00:00Z`);
          const nextMs = Date.parse(`${sortedDays[idx + 1]}T00:00:00Z`);
          if (nextMs - curMs === 86400000) currentStreakDays += 1;
          else break;
        }
      }
    }

    const categoryMap = new Map<string, number>();
    for (const m of mistakes) {
      const cat = m.category || 'Other';
      categoryMap.set(cat, (categoryMap.get(cat) || 0) + 1);
    }

    const traceLangMap = new Map<string, number>();
    for (const t of traces) {
      const lang = t.programming_language || 'python';
      traceLangMap.set(lang, (traceLangMap.get(lang) || 0) + 1);
    }

    const totalLessons = paths.reduce((acc, p) => acc + p.steps.length, 0);
    const completedLessons = paths.reduce(
      (acc, p) => acc + p.steps.filter((s) => s.status === 'completed').length,
      0
    );
    const quizCorrect = quizAttempts.filter((q) => Boolean(q.is_correct)).length;
    const quizAccuracyPercent =
      quizAttempts.length > 0 ? Math.round((quizCorrect / quizAttempts.length) * 100) : 0;
    const solvedChallenges = new Set(
      practiceAttempts.filter((p) => Boolean(p.passed)).map((p) => p.problem_id)
    ).size;

    const recommendations: string[] = [];
    const weakConcepts = conceptMastery.filter((c) => c.masteryPercent < 60).slice(0, 3);
    if (weakConcepts.length > 0) {
      recommendations.push(
        `Focus on strengthening ${weakConcepts.map((c) => `${c.conceptLabel} (${c.masteryPercent}%)`).join(', ')}.`
      );
    }
    const openMistakes = mistakes.filter((m) => !m.retried_and_fixed);
    if (openMistakes.length > 0) {
      recommendations.push(
        `Revisit ${openMistakes.length} unresolved mistake diagnostic(s) in Code Studio and re-test using Quick Fix verification.`
      );
    }
    if (paths.length > 0 && completedLessons < totalLessons) {
      recommendations.push(
        `Continue your active Learning Path (${completedLessons}/${totalLessons} lessons completed).`
      );
    }
    if (codeRuns.length > 0 && traces.length === 0) {
      recommendations.push(
        `Use Visual Code Thinking in Code Studio to inspect variables and loop flow step by step.`
      );
    }

    const reportPayload = {
      generatedAt: todayYmd,
      dateRangeLabel,
      startDate: startIso,
      endDate: endIso,
      sections: cleanSections.length > 0 ? cleanSections : undefined,
      student: {
        id: student.id,
        displayName: student.displayName,
        email: student.email,
        institutionName: rawStudent?.institution_name || student.institutionName || '',
        skillLevel: student.skillLevel,
        preferredLanguage: student.preferredLanguage,
        enabledLanguages: student.enabledLanguages,
      },
      overview: {
        totalCodeRuns: codeRuns.length,
        successfulRuns: codeRuns.filter((r) => r.status === 'success').length,
        averageMasteryPercent,
        completedLessons,
        totalLessons,
        currentStreakDays,
        longestStreakDays,
        practiceAttempts: practiceAttempts.length,
        quizAttempts: quizAttempts.length,
        solvedChallenges,
        quizAccuracyPercent,
      },
      languageBreakdown,
      weeklyActivity,
      conceptMastery,
      mistakes: {
        total: mistakes.length,
        fixed: mistakes.filter((m) => Boolean(m.retried_and_fixed)).length,
        byCategory: Array.from(categoryMap.entries())
          .map(([category, count]) => ({ category, count }))
          .sort((a, b) => b.count - a.count),
        recent: mistakes.slice(0, 15).map((m) => ({
          createdAt: m.created_at,
          language: m.language,
          category: m.category,
          concept: m.likely_concept,
          issue: m.observed_issue,
          fixed: Boolean(m.retried_and_fixed),
        })),
      },
      assessments: {
        targetedChecks: targetedAssessments.slice(0, 15).map((a) => ({
          createdAt: a.completed_at || a.created_at,
          language: a.programming_language,
          conceptId: a.primary_concept_id,
          conceptLabel: a.primary_concept_label,
          correctAnswers: a.correct_answers,
          totalQuestions: a.total_questions,
          scorePercent: a.score_percent,
          status: a.status,
        })),
      },
      learningPaths: paths.map((p) => ({
        title: p.title,
        language: p.language,
        completedSteps: p.steps.filter((s) => s.status === 'completed').length,
        totalSteps: p.steps.length,
        status: p.status,
      })),
      visualThinking: {
        totalTraces: traces.length,
        byLanguage: Array.from(traceLangMap.entries()).map(([language, count]) => ({
          language,
          count,
        })),
      },
      recommendations,
    };

    try {
      const { pdfBase64 } = await renderProgressReportPdf(reportPayload);
      const pdfBuffer = Buffer.from(pdfBase64, 'base64');
      const fileName = `Beyond_Syntax_Progress_Report_${todayYmd}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(pdfBuffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to generate PDF progress report.',
      });
    }
  });

  app.delete('/api/profile/history', requireAuth, (req: AuthenticatedRequest, res) => {
    clearStudentHistory(req.studentId!);
    emitStudentProgressUpdate(req.studentId!, 'history_cleared');
    res.json({ ok: true });
  });

  // ==========================================
  // Code Studio — Isolated Execution & Mistake Analysis
  // ==========================================
  app.get('/api/studio/starter', requireAuth, (_req, res) => {
    res.json({ starters: STARTER_CODE });
  });

  app.get('/api/studio/runtimes', requireAuth, (req, res) => {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    res.json({ runtimes: getRuntimeCapabilities(forceRefresh) });
  });

  // ==========================================
  // Visual Code Thinking — Execution Tracing & Step Explanations
  // ==========================================
  app.post('/api/visualizer/trace', requireAuth, sandboxLimiter, sandboxConcurrency, async (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const { language = 'python', code, stdin = '', max_frames = 300 } = req.body ?? {};
    const lang = typeof language === 'string' ? language.toLowerCase().trim() : 'python';

    if (!['python', 'c', 'cpp', 'java'].includes(lang)) {
      res.status(400).json({
        error: `Visual Code Thinking supports Python, C, C++, and Java. Execution tracing is not available for '${lang}' yet.`,
      });
      return;
    }

    if (typeof code !== 'string' || code.trim().length === 0) {
      res.status(400).json({ error: `Please write ${lang.toUpperCase()} code before starting visualization.` });
      return;
    }
    if (code.length > 25000) {
      res.status(400).json({ error: 'Code exceeds the 25,000 character limit.' });
      return;
    }

    const cleanStdin = typeof stdin === 'string' ? stdin.slice(0, 8000) : '';
    const requestedMaxFrames = Math.max(1, Math.min(300, Number(max_frames) || 300));
    const traceResult = await executeCodeTraceInSandbox(
      lang as ProgrammingLanguage,
      code,
      cleanStdin,
      requestedMaxFrames
    );

    const traceId = crypto.randomUUID();
    const now = new Date().toISOString();

    store.executionTraces.set(traceId, {
      id: traceId,
      student_id: studentId,
      programming_language: lang,
      source_code: code,
      stdin: cleanStdin,
      execution_status: traceResult.status,
      total_steps: traceResult.total_steps,
      final_output: traceResult.final_output,
      error_json: traceResult.error ? JSON.stringify(traceResult.error) : null,
      duration_ms: traceResult.duration_ms,
      truncated: traceResult.truncated ? 1 : 0,
      limit_reason: traceResult.limit_reason,
      created_at: now,
    });

    for (const rawFrame of traceResult.frames.slice(0, 300)) {
      const f = rawFrame as Record<string, unknown>;
      store.traceSteps.push({
        id: crypto.randomUUID(),
        trace_id: traceId,
        student_id: studentId,
        step_number: Number(f.step ?? 1),
        source_line: f.line === null || f.line === undefined ? null : Number(f.line),
        event_type: String(f.event ?? 'line'),
        variable_snapshot_json: JSON.stringify(f.variables ?? {}),
        output_snapshot: String(f.output ?? '').slice(0, 8000),
        metadata_json: JSON.stringify({
          sourceLineText: f.sourceLineText ?? '',
          changedVariables: f.changedVariables ?? [],
          outputDelta: f.outputDelta ?? '',
          status: f.status ?? 'running',
          functionName: f.functionName ?? '<module>',
          callStack: f.callStack ?? [],
          loopInfo: f.loopInfo ?? null,
          conditionInfo: f.conditionInfo ?? null,
          arrayAccesses: f.arrayAccesses ?? [],
          returnInfo: f.returnInfo ?? null,
          exception: f.exception ?? null,
          note: f.note ?? '',
        }),
        created_at: now,
      });
    }

    // Keep trace history bounded (latest 40 per student)
    const oldRows = Array.from(store.executionTraces.values())
      .filter((t) => t.student_id === studentId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(40);
    for (const old of oldRows) {
      deleteTraceById(old.id, studentId);
    }

    res.json({
      trace_id: traceId,
      language: lang,
      ...traceResult,
      created_at: now,
    });
  });

  app.post('/api/visualizer/trace/:traceId/explain', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const student = req.student!;
    const { traceId } = req.params;
    const { step, preferred_language, explanation_languages } = req.body ?? {};

    const trace = store.executionTraces.get(traceId);
    if (!trace || trace.student_id !== studentId) {
      res.status(404).json({ error: 'Execution trace not found.' });
      return;
    }

    const stepNumber = Number(step);
    const stepRow = store.traceSteps.find(
      (s) => s.trace_id === traceId && s.student_id === studentId && s.step_number === stepNumber
    );

    if (!stepRow) {
      res.status(404).json({ error: 'Execution step not found in trace.' });
      return;
    }

    const prevRow = store.traceSteps.find(
      (s) => s.trace_id === traceId && s.student_id === studentId && s.step_number === stepNumber - 1
    );

    const currentVars = JSON.parse(stepRow.variable_snapshot_json || '{}');
    const previousVars = prevRow ? JSON.parse(prevRow.variable_snapshot_json || '{}') : {};
    const meta = JSON.parse(stepRow.metadata_json || '{}') as {
      outputDelta?: string;
      note?: string;
    };

    const srcLines = (trace.source_code || '').split(/\r?\n/);
    const lineNum = stepRow.source_line || 1;
    const startIdx = Math.max(0, lineNum - 4);
    const endIdx = Math.min(srcLines.length, lineNum + 3);
    const codeWindow = srcLines
      .slice(startIdx, endIdx)
      .map((txt, idx) => `${startIdx + idx + 1}: ${txt}`)
      .join('\n');

    const targetLanguages = normalizeExplanationLanguages(
      explanation_languages || preferred_language,
      student.preferredLanguage as ExplanationLanguage
    );

    try {
      const explanations = await explainTraceStepWithGemini({
        language: trace.programming_language as ProgrammingLanguage,
        codeWindow,
        stepNumber,
        sourceLine: stepRow.source_line,
        eventType: stepRow.event_type,
        currentVariables: currentVars,
        previousVariables: previousVars,
        outputSnapshot: stepRow.output_snapshot || '',
        outputDelta: String(meta.outputDelta || ''),
        executionNote: String(meta.note || ''),
        explanationLanguages: targetLanguages,
        skillLevel: student.skillLevel as SkillLevel,
      });

      res.json({
        trace_id: traceId,
        step: stepNumber,
        explanations,
      });
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Unable to generate step explanation right now.',
      });
    }
  });

  app.get('/api/visualizer/history', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const rows = Array.from(store.executionTraces.values())
      .filter((t) => t.student_id === studentId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 20);

    res.json({
      traces: rows.map((r) => {
        let errorMessage: string | null = null;
        if (r.error_json) {
          try {
            errorMessage = (JSON.parse(r.error_json) as { message?: string }).message ?? null;
          } catch {
            errorMessage = null;
          }
        }
        return {
          trace_id: r.id,
          language: r.programming_language,
          execution_status: r.execution_status,
          total_steps: r.total_steps,
          final_output: r.final_output,
          source_code: r.source_code,
          error_message: errorMessage,
          created_at: r.created_at,
        };
      }),
    });
  });

  app.get('/api/visualizer/trace/:traceId', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const { traceId } = req.params;
    const trace = store.executionTraces.get(traceId);

    if (!trace || trace.student_id !== studentId) {
      res.status(404).json({ error: 'Execution trace not found.' });
      return;
    }

    const stepRows = store.traceSteps
      .filter((s) => s.trace_id === traceId && s.student_id === studentId)
      .sort((a, b) => a.step_number - b.step_number);

    const frames = stepRows.map((s) => {
      const meta = JSON.parse(s.metadata_json || '{}') as Record<string, unknown>;
      return {
        step: s.step_number,
        line: s.source_line,
        sourceLineText: String(meta.sourceLineText ?? ''),
        event: s.event_type,
        variables: JSON.parse(s.variable_snapshot_json || '{}'),
        changedVariables: (meta.changedVariables as string[]) || [],
        output: s.output_snapshot,
        outputDelta: String(meta.outputDelta ?? ''),
        status: String(meta.status ?? 'running'),
        functionName: String(meta.functionName ?? '<module>'),
        callStack: (meta.callStack as unknown[]) || [],
        loopInfo: meta.loopInfo ?? null,
        conditionInfo: meta.conditionInfo ?? null,
        arrayAccesses: (meta.arrayAccesses as unknown[]) || [],
        returnInfo: meta.returnInfo ?? null,
        exception: meta.exception ?? null,
        note: String(meta.note ?? ''),
      };
    });

    res.json({
      trace_id: trace.id,
      language: trace.programming_language,
      source_code: trace.source_code,
      status: trace.execution_status,
      total_steps: trace.total_steps,
      frames,
      final_output: trace.final_output,
      error: trace.error_json ? JSON.parse(trace.error_json) : null,
      duration_ms: trace.duration_ms,
      truncated: Boolean(trace.truncated),
      limit_reason: trace.limit_reason,
      max_frames: 300,
      created_at: trace.created_at,
    });
  });

  app.delete('/api/visualizer/trace/:traceId', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!deleteTraceById(req.params.traceId, req.studentId!)) {
      res.status(404).json({ error: 'Execution trace not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.delete('/api/visualizer/history', requireAuth, (req: AuthenticatedRequest, res) => {
    clearStudentTraces(req.studentId!);
    res.json({ ok: true });
  });

  app.post('/api/studio/syntax-check', requireAuth, sandboxLimiter, sandboxConcurrency, async (req: AuthenticatedRequest, res) => {
    const { language = 'python', sourceCode = '' } = req.body ?? {};
    if (typeof sourceCode !== 'string') {
      res.status(400).json({ error: 'sourceCode must be a string.' });
      return;
    }
    if (sourceCode.length > 25000) {
      res.status(400).json({ error: 'Code exceeds 25,000 character limit.' });
      return;
    }
    if (language !== 'python') {
      res.json({ valid: true, issues: [], astSummary: 'Live syntax inspection active for Python.' });
      return;
    }
    const result = await analyzePythonSyntaxInSandbox(sourceCode);
    res.json(result);
  });

  app.post('/api/studio/analyze', requireAuth, sandboxLimiter, sandboxConcurrency, async (req: AuthenticatedRequest, res) => {
    const {
      language = 'python',
      sourceCode = '',
      stderr = '',
      stdout = null,
      expectedOutput = null,
      execStatus = null,
      problemDescription = null,
    } = req.body ?? {};
    if (!isProgrammingLanguage(language)) {
      res.status(400).json({ error: 'Selected programming language is not supported.' });
      return;
    }
    if (typeof sourceCode !== 'string' || sourceCode.length > 25000) {
      res.status(400).json({ error: 'Invalid source code payload.' });
      return;
    }
    const report = await analyzeCodeUniversallyInSandbox({
      language,
      sourceCode,
      stderr: typeof stderr === 'string' ? stderr : '',
      stdout: typeof stdout === 'string' ? stdout : null,
      expectedOutput: typeof expectedOutput === 'string' ? expectedOutput : null,
      execStatus: typeof execStatus === 'string' ? execStatus : null,
      problemDescription: typeof problemDescription === 'string' ? problemDescription : null,
    });
    res.json(report);
  });

  app.post('/api/studio/explain-diagnostic', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
    const student = req.student!;
    const {
      language = 'python',
      sourceCode = '',
      diagnostic = {},
      problemDescription = '',
      explanationLanguages,
    } = req.body ?? {};
    if (!isProgrammingLanguage(language)) {
      res.status(400).json({ error: 'Unsupported language.' });
      return;
    }
    if (typeof sourceCode !== 'string' || !sourceCode.trim()) {
      res.status(400).json({ error: 'Source code is required.' });
      return;
    }
    const d = diagnostic && typeof diagnostic === 'object' ? (diagnostic as Record<string, unknown>) : {};
    const lineNum = typeof d.line === 'number' ? d.line : null;
    const colNum = typeof d.column === 'number' ? d.column : null;
    const lines = sourceCode.split(/\r?\n/);
    const anchor = lineNum ? Math.max(1, lineNum) : 1;
    const startIdx = Math.max(0, anchor - 5);
    const endIdx = Math.min(lines.length, anchor + 4);
    const codeWindow = lines
      .slice(startIdx, endIdx)
      .map((l, idx) => `${startIdx + idx + 1}: ${l}`)
      .join('\n');

    const langs = normalizeExplanationLanguages(
      explanationLanguages,
      student.preferredLanguage as ExplanationLanguage
    );

    try {
      const explanations = await explainUniversalDiagnosticWithGemini({
        language,
        codeWindow,
        errorType: String(d.errorType || 'Error'),
        category: String(d.category || 'Diagnostic'),
        line: lineNum,
        column: colNum,
        actualEvidence: String(d.actualEvidence || 'No raw evidence recorded.'),
        incorrectToken: d.incorrectToken ? String(d.incorrectToken) : null,
        suggestedCorrection: d.suggestedCorrection ? String(d.suggestedCorrection) : null,
        contextualAnalysis: String(d.contextualAnalysis || ''),
        actualOutput: d.actualOutput != null ? String(d.actualOutput) : null,
        expectedOutput: d.expectedOutput != null ? String(d.expectedOutput) : null,
        actualBehaviour: d.actualBehaviour != null ? String(d.actualBehaviour) : null,
        expectedBehaviour: d.expectedBehaviour != null ? String(d.expectedBehaviour) : null,
        problemDescription: typeof problemDescription === 'string' && problemDescription.trim()
          ? problemDescription.trim()
          : null,
        explanationLanguages: langs,
        skillLevel: student.skillLevel as SkillLevel,
      });
      res.json({ explanations });
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Unable to generate AI diagnostic explanation.',
      });
    }
  });

  app.post('/api/studio/explain-syntax', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
    const student = req.student!;
    const {
      sourceCode = '',
      line = 1,
      column = 1,
      parserMessage = 'invalid syntax',
      incorrectToken = '',
      suggestedCorrection = null,
      explanationLanguages,
    } = req.body ?? {};

    if (typeof sourceCode !== 'string' || !sourceCode.trim()) {
      res.status(400).json({ error: 'Source code is required.' });
      return;
    }
    const lineNum = Math.max(1, Number(line) || 1);
    const colNum = Math.max(1, Number(column) || 1);
    const lines = sourceCode.split(/\r?\n/);
    const startIdx = Math.max(0, lineNum - 4);
    const endIdx = Math.min(lines.length, lineNum + 3);
    const codeWindow = lines
      .slice(startIdx, endIdx)
      .map((l, idx) => `${startIdx + idx + 1}: ${l}`)
      .join('\n');

    const langs = normalizeExplanationLanguages(
      explanationLanguages,
      student.preferredLanguage as ExplanationLanguage
    );

    try {
      const explanations = await explainSyntaxIssueWithGemini({
        codeWindow,
        line: lineNum,
        column: colNum,
        parserMessage: String(parserMessage),
        incorrectToken: String(incorrectToken),
        suggestedCorrection: suggestedCorrection === null ? null : String(suggestedCorrection),
        explanationLanguages: langs,
        skillLevel: student.skillLevel as SkillLevel,
      });
      res.json({ explanations });
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Unable to generate syntax explanation right now.',
      });
    }
  });

  interface LogicalTestCaseInput {
    label?: string;
    category?: string;
    stdin?: string;
    expectedOutput?: string;
  }

  interface ExecutedLogicalTestResult {
    label: string;
    category: string;
    stdin: string;
    expectedOutput: string;
    actualOutput: string;
    status: string;
    passed: boolean;
  }

  async function runLogicalAnalysisAndTests(params: {
    language: ProgrammingLanguage;
    sourceCode: string;
    stdin: string;
    actualOutput: string;
    execStatus: string;
    astSummary: string;
    problemDescription: string;
    additionalRequirements?: string;
    expectedOutput: string;
    testCases: LogicalTestCaseInput[];
    generateEdgeTests: boolean;
    baseReport: Awaited<ReturnType<typeof analyzeCodeUniversallyInSandbox>>;
    explanationLanguages: ExplanationLanguage[];
    skillLevel: SkillLevel;
    enableAiLogic: boolean;
  }) {
    const report = params.baseReport;
    const executedTests: ExecutedLogicalTestResult[] = [];
    const lines = params.sourceCode.split(/\r?\n/);
    const cleanAdditional = (params.additionalRequirements || '').trim();
    const hasRequirements = Boolean(
      params.problemDescription.trim() || params.expectedOutput.trim() || cleanAdditional
    );

    // 1. Run student-provided additional test cases safely in sandbox
    const validManualTests = params.testCases
      .filter((tc) => typeof tc?.expectedOutput === 'string' && tc.expectedOutput.trim().length > 0)
      .slice(0, 6);

    for (let i = 0; i < validManualTests.length; i++) {
      const tc = validManualTests[i];
      const tcStdin = typeof tc.stdin === 'string' ? tc.stdin.slice(0, 4000) : '';
      const tcExpected = String(tc.expectedOutput || '').trim();
      const tcRes = await executeInSandbox(
        params.language,
        params.sourceCode,
        tcStdin,
        tcExpected,
        params.problemDescription.trim() || null
      );
      const passed = tcRes.status === 'success' && outputsMatchExpected(tcRes.stdout, tcExpected);
      executedTests.push({
        label: String(tc.label || `Test Case ${i + 1}`),
        category: String(tc.category || 'custom'),
        stdin: tcStdin,
        expectedOutput: tcExpected,
        actualOutput: tcRes.stdout.trim(),
        status: tcRes.status,
        passed,
      });
    }

    const hasFailedManualTest = executedTests.some((t) => !t.passed);
    const hasExpectedMismatch =
      Boolean(params.expectedOutput.trim()) &&
      params.execStatus === 'success' &&
      !outputsMatchExpected(params.actualOutput, params.expectedOutput);

    const hasExpectedMatch =
      Boolean(params.expectedOutput.trim()) &&
      params.execStatus === 'success' &&
      outputsMatchExpected(params.actualOutput, params.expectedOutput);

    // 2. Method C + Layer 5: AI-assisted logical analysis + dynamic trace evidence + edge-case generation
    const shouldRunAiLogic =
      params.enableAiLogic &&
      params.execStatus === 'success' &&
      !hasExpectedMatch &&
      (hasExpectedMismatch ||
        hasFailedManualTest ||
        report.diagnostics.length > 0 ||
        hasRequirements ||
        params.generateEdgeTests);

    if (shouldRunAiLogic) {
      try {
        const dynamicTraceSummary =
          params.language === 'python'
            ? await capturePythonTraceSummary(params.sourceCode, params.stdin)
            : '';

        const aiLogic = await Promise.race([
          analyzeLogicWithGemini({
            language: params.language,
            sourceCode: params.sourceCode,
            problemDescription: params.problemDescription,
            additionalRequirements: cleanAdditional,
            expectedOutput: params.expectedOutput,
            testInput: params.stdin,
            actualOutput: params.actualOutput,
            executionStatus: params.execStatus,
            astSummary: params.astSummary,
            dynamicTraceSummary,
            staticFindings: report.diagnostics.map((d) => ({
              errorType: d.errorType,
              line: d.line,
              actualEvidence: d.actualEvidence,
              incorrectToken: d.incorrectToken,
              suggestedCorrection: d.suggestedCorrection,
            })),
            testCaseResults: executedTests.map((t) => ({
              label: t.label,
              stdin: t.stdin,
              expectedOutput: t.expectedOutput,
              actualOutput: t.actualOutput,
              passed: t.passed,
            })),
            explanationLanguages: params.explanationLanguages,
            skillLevel: params.skillLevel,
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Logical AI analysis timeout')), 18000)
          ),
        ]);

        // Execute Gemini-generated edge-case tests safely when requested & explicitly grounded
        if (
          params.generateEdgeTests &&
          validManualTests.length === 0 &&
          aiLogic.generatedEdgeTests.length > 0
        ) {
          for (const edge of aiLogic.generatedEdgeTests.slice(0, 4)) {
            const eRes = await executeInSandbox(
              params.language,
              params.sourceCode,
              edge.stdin || '',
              edge.expectedOutput,
              params.problemDescription.trim() || null
            );
            const passed =
              eRes.status === 'success' && outputsMatchExpected(eRes.stdout, edge.expectedOutput);
            executedTests.push({
              label: edge.label,
              category: edge.category,
              stdin: edge.stdin || '',
              expectedOutput: edge.expectedOutput,
              actualOutput: eRes.stdout.trim(),
              status: eRes.status,
              passed,
            });
          }
        }

        const anyTestFailedNow = executedTests.some((t) => !t.passed);

        for (let idx = 0; idx < aiLogic.findings.length; idx++) {
          const f = aiLogic.findings[idx];
          const isDuplicateLine = report.diagnostics.some(
            (existing) =>
              existing.line !== null &&
              f.line !== null &&
              existing.line === f.line &&
              (existing.incorrectToken === f.actualExpression ||
                existing.category === 'Logical Error')
          );

          // If static analyzer already caught this exact line, enrich it cleanly instead of duplicating!
          if (isDuplicateLine) {
            const match = report.diagnostics.find(
              (existing) => existing.line === f.line && existing.category === 'Logical Error'
            );
            if (match && (hasExpectedMismatch || anyTestFailedNow)) {
              match.severity = 'error';
              match.statusBadge = 'CONFIRMED LOGICAL ERROR';
              if (params.expectedOutput.trim() && !match.expectedOutput) {
                match.expectedOutput = params.expectedOutput.trim();
                match.actualOutput = params.actualOutput.trim();
              }
              if (f.expectedBehaviour && !match.expectedBehaviour) {
                match.expectedBehaviour = f.expectedBehaviour;
              }
              if (f.actualBehaviour && !match.actualBehaviour) {
                match.actualBehaviour = f.actualBehaviour;
              }
            }
            continue;
          }

          const lineText = f.line && f.line >= 1 && f.line <= lines.length ? lines[f.line - 1] : '';
          let quickFix = null;
          let col: number | null = f.line ? 1 : null;
          let endCol: number | null = lineText ? lineText.length + 1 : null;

          if (f.line && lineText && f.actualExpression && lineText.includes(f.actualExpression)) {
            const startIdx = lineText.indexOf(f.actualExpression);
            col = startIdx + 1;
            endCol = startIdx + f.actualExpression.length + 1;
            if (hasRequirements && f.replacementText) {
              quickFix = {
                title: `Replace '${f.actualExpression}' with '${f.replacementText}'`,
                line: f.line,
                column: col,
                endLine: f.line,
                endColumn: endCol,
                beforeCode: lineText,
                afterCode: lineText.replace(f.actualExpression, f.replacementText),
                replacementText: f.replacementText,
              };
            }
          }

          const isConfirmed = Boolean(
            f.confirmed && (hasExpectedMismatch || anyTestFailedNow || hasRequirements)
          );

          report.diagnostics.push({
            id: `ai-logic-${f.line || 0}-${idx}`,
            errorType: isConfirmed ? 'Logical Error' : f.errorType || 'Possible Logical Issue',
            category: 'Logical Error',
            severity: isConfirmed ? 'error' : 'potential_issue',
            priority: isConfirmed ? 2 : 3,
            source: isConfirmed ? 'runtime_evidence' : 'static_analyzer',
            line: f.line,
            column: col,
            endLine: f.line,
            endColumn: endCol,
            actualEvidence: f.evidence,
            codeLine: lineText,
            incorrectToken: f.actualExpression || null,
            suggestedCorrection: hasRequirements ? (f.suggestedCorrection || null) : null,
            confidence: f.confidence,
            confidenceLabel: f.confidence >= 0.85 ? 'high' : f.confidence >= 0.65 ? 'moderate' : 'uncertain',
            contextualAnalysis: f.contextualAnalysis,
            alternatives: [],
            quickFix,
            technicalDetails: `Method: 7-Layer AI + AST/Trace Logical Inspection\nEvidence: ${f.evidence}`,
            actualOutput: isConfirmed && params.expectedOutput.trim() ? params.actualOutput.trim() : null,
            expectedOutput: isConfirmed && params.expectedOutput.trim() ? params.expectedOutput.trim() : null,
            actualBehaviour: f.actualBehaviour || (params.actualOutput.trim() ? `Actual output: ${params.actualOutput.trim()}` : null),
            expectedBehaviour: f.expectedBehaviour || (params.expectedOutput.trim() ? `Expected output: ${params.expectedOutput.trim()}` : params.problemDescription.trim() || null),
            statusBadge: isConfirmed ? 'CONFIRMED LOGICAL ERROR' : 'POTENTIAL LOGICAL ISSUE',
          });
        }
      } catch {
        // Keep Method A + Method B findings intact if Gemini call fails transiently
      }
    }

    // Ensure failed test cases surface a confirmed diagnostic if none already exists
    const failedTest = executedTests.find((t) => !t.passed);
    if (failedTest && !report.diagnostics.some((d) => d.severity === 'error')) {
      report.diagnostics.push({
        id: 'logic-test-case-mismatch',
        errorType: 'Logical Error',
        category: 'Logical Error',
        severity: 'error',
        priority: 2,
        source: 'runtime_evidence',
        line: report.diagnostics[0]?.line || null,
        column: report.diagnostics[0]?.column || null,
        endLine: report.diagnostics[0]?.endLine || null,
        endColumn: report.diagnostics[0]?.endColumn || null,
        actualEvidence: `${failedTest.label} failed: expected ${JSON.stringify(failedTest.expectedOutput)} but got ${JSON.stringify(failedTest.actualOutput)}.`,
        codeLine: report.diagnostics[0]?.codeLine || '',
        incorrectToken: report.diagnostics[0]?.incorrectToken || null,
        suggestedCorrection: report.diagnostics[0]?.suggestedCorrection || 'Review calculation and boundary logic for this test case.',
        confidence: 0.96,
        confidenceLabel: 'high',
        contextualAnalysis: `When executed with input ${JSON.stringify(failedTest.stdin || '(empty)')}, the program produced ${JSON.stringify(failedTest.actualOutput)} instead of ${JSON.stringify(failedTest.expectedOutput)}.`,
        alternatives: [],
        quickFix: report.diagnostics[0]?.quickFix || null,
        technicalDetails: `Failed Test Case: ${failedTest.label}`,
        actualOutput: failedTest.actualOutput,
        expectedOutput: failedTest.expectedOutput,
        actualBehaviour: `Produced ${JSON.stringify(failedTest.actualOutput)} for input ${JSON.stringify(failedTest.stdin || '(none)')}.`,
        expectedBehaviour: `Expected ${JSON.stringify(failedTest.expectedOutput)} (${failedTest.label}).`,
        statusBadge: 'CONFIRMED LOGICAL ERROR',
      });
    }

    report.summary = {
      totalDiagnostics: report.diagnostics.length,
      confirmedErrors: report.diagnostics.filter((d) => d.severity === 'error').length,
      potentialIssues: report.diagnostics.filter((d) => d.severity === 'potential_issue').length,
      warnings: report.diagnostics.filter((d) => d.severity === 'warning').length,
      suggestions: report.diagnostics.filter((d) => d.severity === 'suggestion').length,
    };
    report.valid = report.summary.confirmedErrors === 0;

    // Recompute three separate status indicators after all 7 layers finish
    const syntaxDiags = report.diagnostics.filter((d) =>
      d.category === 'Syntax Error' || d.category === 'Indentation Error' || d.category === 'Compilation Error'
    );
    const runtimeDiags = report.diagnostics.filter((d) =>
      ['Runtime Error', 'Name Error', 'Type Error', 'Collection Error', 'Function Error', 'Import Error'].includes(d.category)
    );
    const logicalDiags = report.diagnostics.filter((d) => d.category === 'Logical Error');
    const hasConfirmedLogical = logicalDiags.some((d) => d.severity === 'error');
    const hasPotentialLogical = logicalDiags.some((d) => d.severity === 'potential_issue');

    let logicalStatusObj: { status: 'verified' | 'confirmed_error' | 'potential_issue' | 'not_verified'; label: string; reason: string };
    if (hasConfirmedLogical) {
      logicalStatusObj = {
        status: 'confirmed_error',
        label: 'CONFIRMED LOGICAL ERROR',
        reason: 'Actual execution output or behaviour conflicts with the specified requirements.',
      };
    } else if (hasPotentialLogical) {
      logicalStatusObj = {
        status: 'potential_issue',
        label: 'POTENTIAL LOGICAL ISSUE',
        reason: hasRequirements
          ? 'Suspicious AST/control-flow pattern detected; verify against all test cases.'
          : 'Suspicious pattern detected, but intended requirements were not provided to confirm.',
      };
    } else if (hasExpectedMatch || (hasRequirements && executedTests.length > 0 && !hasFailedManualTest)) {
      logicalStatusObj = {
        status: 'verified',
        label: 'Verified',
        reason: 'Output matches specified expected behaviour and executed tests passed.',
      };
    } else {
      logicalStatusObj = {
        status: 'not_verified',
        label: 'LOGICAL ANALYSIS NOT VERIFIED',
        reason: hasRequirements
          ? 'Code executed without failing static checks; provide Expected Output or Test Cases to verify logic.'
          : 'No expected output or test cases supplied — successful execution does not confirm correct logic.',
      };
    }

    report.analysisStatuses = {
      syntax: syntaxDiags.some((d) => d.severity === 'error')
        ? { status: 'error', label: 'Syntax Errors Detected' }
        : { status: 'clean', label: 'No Syntax Errors' },
      runtime: params.execStatus === 'timeout'
        ? { status: 'timeout', label: 'Execution Timed Out' }
        : params.execStatus === 'missing_runtime'
        ? { status: 'missing_runtime', label: 'Runtime Unavailable' }
        : params.execStatus === 'runtime_error' || runtimeDiags.some((d) => d.severity === 'error')
        ? { status: 'error', label: 'Runtime Error' }
        : { status: 'passed', label: 'Executed (Exit 0)' },
      logical: logicalStatusObj,
    };

    return { report, executedTests };
  }

  app.post('/api/studio/logical-analyze', requireAuth, sandboxLimiter, sandboxConcurrency, async (req: AuthenticatedRequest, res) => {
    const student = req.student!;
    const {
      language = 'python',
      sourceCode = '',
      stdin = '',
      problemDescription = '',
      additionalRequirements = '',
      expectedOutput = '',
      testCases = [],
      generateEdgeTests = false,
      explanationLanguages,
    } = req.body ?? {};

    if (!isProgrammingLanguage(language)) {
      res.status(400).json({ error: 'Selected programming language is not supported.' });
      return;
    }
    if (typeof sourceCode !== 'string' || !sourceCode.trim()) {
      res.status(400).json({ error: 'Source code is required.' });
      return;
    }

    const cleanStdin = typeof stdin === 'string' ? stdin.slice(0, 8000) : '';
    const cleanExpected = typeof expectedOutput === 'string' ? expectedOutput.slice(0, 4000) : '';
    const cleanDesc = typeof problemDescription === 'string' ? problemDescription.slice(0, 2000) : '';
    const cleanAdditional = typeof additionalRequirements === 'string' ? additionalRequirements.slice(0, 2000) : '';
    const combinedDesc = [cleanDesc, cleanAdditional].filter(Boolean).join('\n');
    const langs = normalizeExplanationLanguages(
      explanationLanguages,
      student.preferredLanguage as ExplanationLanguage
    );

    const execResult = await executeInSandbox(
      language,
      sourceCode,
      cleanStdin,
      cleanExpected.trim() ? cleanExpected : null,
      combinedDesc.trim() ? combinedDesc : null
    );

    let testResults: ExecutedLogicalTestResult[] = [];
    if (execResult.universalReport) {
      const merged = await runLogicalAnalysisAndTests({
        language,
        sourceCode,
        stdin: cleanStdin,
        actualOutput: execResult.stdout,
        execStatus: execResult.status,
        astSummary: execResult.astSummary,
        problemDescription: cleanDesc,
        additionalRequirements: cleanAdditional,
        expectedOutput: cleanExpected,
        testCases: Array.isArray(testCases) ? testCases : [],
        generateEdgeTests: Boolean(generateEdgeTests),
        baseReport: execResult.universalReport,
        explanationLanguages: langs,
        skillLevel: student.skillLevel as SkillLevel,
        enableAiLogic: true,
      });
      execResult.universalReport = merged.report;
      testResults = merged.executedTests;
    }

    res.json({
      execution: {
        runId: crypto.randomUUID(),
        language,
        ...execResult,
        testResults,
      },
    });
  });

  app.post('/api/studio/run', requireAuth, sandboxLimiter, sandboxConcurrency, async (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const student = req.student!;
    const {
      language,
      sourceCode,
      stdin,
      analyzeAlways,
      explanationLanguages,
      problemDescription = '',
      additionalRequirements = '',
      expectedOutput = '',
      testCases = [],
      generateEdgeTests = false,
    } = req.body ?? {};
    const targetLanguages = normalizeExplanationLanguages(
      explanationLanguages,
      student.preferredLanguage as ExplanationLanguage
    );

    if (!isProgrammingLanguage(language)) {
      res.status(400).json({ error: 'Selected programming language is not supported.' });
      return;
    }
    if (typeof sourceCode !== 'string' || sourceCode.trim().length === 0) {
      res.status(400).json({ error: 'Please write some code before running.' });
      return;
    }
    if (sourceCode.length > 25000) {
      res.status(400).json({ error: 'Code exceeds the 25,000 character limit.' });
      return;
    }
    const cleanStdin = typeof stdin === 'string' ? stdin.slice(0, 8000) : '';
    const cleanExpected = typeof expectedOutput === 'string' ? expectedOutput.slice(0, 4000) : '';
    const cleanDesc = typeof problemDescription === 'string' ? problemDescription.slice(0, 2000) : '';
    const cleanAdditional = typeof additionalRequirements === 'string' ? additionalRequirements.slice(0, 2000) : '';
    const combinedDesc = [cleanDesc, cleanAdditional].filter(Boolean).join('\n');

    const execResult = await executeInSandbox(
      language,
      sourceCode,
      cleanStdin,
      cleanExpected.trim() ? cleanExpected : null,
      combinedDesc.trim() ? combinedDesc : null
    );
    let logicalTestResults: ExecutedLogicalTestResult[] = [];
    if (execResult.universalReport && execResult.status === 'success') {
      const merged = await runLogicalAnalysisAndTests({
        language,
        sourceCode,
        stdin: cleanStdin,
        actualOutput: execResult.stdout,
        execStatus: execResult.status,
        astSummary: execResult.astSummary,
        problemDescription: cleanDesc,
        additionalRequirements: cleanAdditional,
        expectedOutput: cleanExpected,
        testCases: Array.isArray(testCases) ? testCases : [],
        generateEdgeTests: Boolean(generateEdgeTests),
        baseReport: execResult.universalReport,
        explanationLanguages: targetLanguages,
        skillLevel: student.skillLevel as SkillLevel,
        enableAiLogic: Boolean(
          analyzeAlways || cleanDesc.trim() || cleanAdditional.trim() || cleanExpected.trim() || (Array.isArray(testCases) && testCases.length > 0) || generateEdgeTests
        ),
      });
      execResult.universalReport = merged.report;
      logicalTestResults = merged.executedTests;
    }
    const hasConfirmedLogicalMismatch = Boolean(
      execResult.universalReport &&
        execResult.universalReport.diagnostics.some(
          (d) => d.severity === 'error' && d.category === 'Logical Error'
        )
    );
    const runId = crypto.randomUUID();
    const now = new Date().toISOString();

    store.codeRuns.push({
      id: runId,
      student_id: studentId,
      language,
      source_code: sourceCode,
      stdin: cleanStdin,
      status: execResult.status,
      stdout: execResult.stdout,
      stderr: execResult.stderr,
      exit_code: execResult.exitCode,
      duration_ms: execResult.durationMs,
      diagnostics_json: JSON.stringify(execResult.diagnostics),
      created_at: now,
    });

    // If this run succeeded cleanly without logical mismatch, resolve recent unfixed mistake
    let resolvedPreviousMistake = false;
    if (execResult.status === 'success' && !hasConfirmedLogicalMismatch) {
      const pendingMistake = store.mistakeRecords
        .filter((m) => m.student_id === studentId && m.language === language && m.retried_and_fixed === 0)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];

      if (pendingMistake) {
        pendingMistake.retried_and_fixed = 1;
        resolvedPreviousMistake = true;
        addNotification(
          studentId,
          'milestone',
          'Error Fixed Independently',
          `You resolved your previous ${pendingMistake.likely_concept} issue in ${language.toUpperCase()}!`,
          'progress'
        );
      }
    }

    let diagnosis = null;
    let aiError: string | null = null;

    if (
      (execResult.status !== 'success' && execResult.status !== 'missing_runtime') ||
      hasConfirmedLogicalMismatch ||
      analyzeAlways === true
    ) {
      try {
        const logicalEvidenceStderr = hasConfirmedLogicalMismatch
          ? execResult.universalReport!.diagnostics
              .filter((d) => d.category === 'Logical Error')
              .map((d) => d.actualEvidence)
              .join('\n')
          : execResult.stderr;
        const aiResult = await analyzeCodeWithGemini({
          language,
          sourceCode,
          stdin: cleanStdin,
          status: hasConfirmedLogicalMismatch ? 'logical_mismatch' : execResult.status,
          stdout: execResult.stdout,
          stderr: logicalEvidenceStderr || execResult.stderr,
          diagnostics: execResult.diagnostics,
          astSummary: execResult.astSummary,
          explanationLanguage: targetLanguages[0],
          explanationLanguages: targetLanguages,
          skillLevel: student.skillLevel as SkillLevel,
          detailPreference: student.mentorDetail as MentorDetail,
        });

        const mistakeId = crypto.randomUUID();
        if (
          (execResult.status !== 'success' && execResult.status !== 'missing_runtime') ||
          hasConfirmedLogicalMismatch
        ) {
          store.mistakeRecords.push({
            id: mistakeId,
            student_id: studentId,
            run_id: runId,
            language,
            source_code: sourceCode,
            stderr: logicalEvidenceStderr || execResult.stderr,
            category: aiResult.category,
            likely_concept: aiResult.conceptLabel,
            concept_id: aiResult.conceptId,
            confidence: aiResult.confidence,
            observed_issue: aiResult.observedIssue,
            why_it_happened: aiResult.whyItHappened,
            analogy: aiResult.realLifeAnalogy,
            visual_trace_json: JSON.stringify(aiResult.visualTrace),
            hint: aiResult.hint,
            clarifying_question: aiResult.clarifyingQuestion ?? null,
            question_json: JSON.stringify(aiResult.targetedQuestion),
            quiz_answered: 0,
            quiz_correct: null,
            retried_and_fixed: 0,
            created_at: now,
          });
        }

        diagnosis = {
          mistakeId,
          ...aiResult,
        };
      } catch (err) {
        aiError =
          err instanceof Error
            ? err.message
            : 'Unable to generate AI explanation right now.';
      }
    }

    void syncStudentWorkspaceToSupabase(studentId);
    emitStudentProgressUpdate(studentId, resolvedPreviousMistake ? 'mistake_fixed' : 'code_run');

    res.json({
      execution: {
        runId,
        language,
        ...execResult,
        testResults: logicalTestResults,
      },
      diagnosis,
      aiError,
      resolvedPreviousMistake,
    });
  });

  app.post('/api/studio/explain', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
    const student = req.student!;
    const { language, sourceCode, stdin, execution, explanationLanguages } = req.body ?? {};

    if (!isProgrammingLanguage(language)) {
      res.status(400).json({ error: 'Selected programming language is not supported.' });
      return;
    }
    if (typeof sourceCode !== 'string' || sourceCode.trim().length === 0) {
      res.status(400).json({ error: 'Please write some code before explaining.' });
      return;
    }

    const targetLanguages = normalizeExplanationLanguages(
      explanationLanguages,
      student.preferredLanguage as ExplanationLanguage
    );
    const cleanStdin = typeof stdin === 'string' ? stdin.slice(0, 8000) : '';
    const execEvidence =
      execution && typeof execution === 'object'
        ? {
            runId: typeof execution.runId === 'string' ? execution.runId : crypto.randomUUID(),
            status: typeof execution.status === 'string' ? execution.status : 'success',
            stdout: typeof execution.stdout === 'string' ? execution.stdout : '',
            stderr: typeof execution.stderr === 'string' ? execution.stderr : '',
            diagnostics: Array.isArray(execution.diagnostics) ? execution.diagnostics : [],
            astSummary: typeof execution.astSummary === 'string' ? execution.astSummary : '',
          }
        : {
            runId: crypto.randomUUID(),
            ...(await executeInSandbox(language, sourceCode, cleanStdin)),
          };

    try {
      const aiResult = await analyzeCodeWithGemini({
        language,
        sourceCode: sourceCode.slice(0, 25000),
        stdin: cleanStdin,
        status: execEvidence.status,
        stdout: execEvidence.stdout,
        stderr: execEvidence.stderr,
        diagnostics: execEvidence.diagnostics,
        astSummary: execEvidence.astSummary,
        explanationLanguage: targetLanguages[0],
        explanationLanguages: targetLanguages,
        skillLevel: student.skillLevel as SkillLevel,
        detailPreference: student.mentorDetail as MentorDetail,
      });

      res.json({
        diagnosis: {
          mistakeId: crypto.randomUUID(),
          ...aiResult,
        },
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to generate AI explanation right now.',
      });
    }
  });

  app.post('/api/studio/quiz-answer', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const { mistakeId, selectedIndex, questionData } = req.body ?? {};
    if (typeof selectedIndex !== 'number') {
      res.status(400).json({ error: 'Please select an answer option.' });
      return;
    }

    let qData = questionData;
    const mistakeRow = mistakeId
      ? store.mistakeRecords.find((m) => m.id === mistakeId && m.student_id === studentId)
      : undefined;

    if (mistakeRow) {
      qData = JSON.parse(mistakeRow.question_json);
    }

    if (!qData || typeof qData.correctIndex !== 'number') {
      res.status(400).json({ error: 'Targeted question details not found.' });
      return;
    }

    const isCorrect = selectedIndex === qData.correctIndex;
    const now = new Date().toISOString();

    if (mistakeRow) {
      mistakeRow.quiz_answered = 1;
      mistakeRow.quiz_correct = isCorrect ? 1 : 0;
    }

    store.quizAttempts.push({
      id: crypto.randomUUID(),
      student_id: studentId,
      source_type: 'mistake',
      related_id: mistakeRow ? mistakeRow.id : 'inline-studio',
      concept_id: qData.conceptId || 'general',
      question: qData.question || '',
      selected_index: selectedIndex,
      correct_index: qData.correctIndex,
      is_correct: isCorrect ? 1 : 0,
      explanation: qData.explanation || '',
      created_at: now,
    });

    recordConceptEvidence(
      studentId,
      qData.conceptId || 'general',
      qData.conceptLabel || 'Programming Concept',
      isCorrect
    );
    void syncStudentWorkspaceToSupabase(studentId);
    emitStudentProgressUpdate(studentId, 'quiz_answered');

    res.json({
      isCorrect,
      correctIndex: qData.correctIndex,
      explanation: qData.explanation,
    });
  });

  function extractCodeConcepts(language: ProgrammingLanguage, sourceCode: string): string[] {
    const concepts: string[] = [];
    const codeLower = sourceCode;
    if (/\[[^\]]*\]/.test(codeLower)) concepts.push('Arrays / Lists & Indexing');
    if (/\bfor\b/.test(codeLower)) concepts.push('For Loops & Iteration');
    if (/\bwhile\b/.test(codeLower)) concepts.push('While Loops & Termination Conditions');
    if (/\brange\s*\(/.test(codeLower)) concepts.push('range() Start and Stop Behaviour');
    if (/\blen\s*\(|\.length|\.size\s*\(/.test(codeLower)) concepts.push('Collection Length & Boundary Checks');
    if (/\b(if|elif|else|switch)\b/.test(codeLower)) concepts.push('Conditionals & Boolean Logic');
    if (/\bdef\b|\bfunction\b|\bvoid\b|\bint\s+\w+\s*\(/.test(codeLower)) concepts.push('Functions, Parameters & Return Values');
    if (/\{[^:]+:[^}]+\}|\bdict\b/.test(codeLower)) concepts.push('Dictionaries / Key-Value Lookup');
    if (/\b(print|console\.log|printf|cout|System\.out)\b/.test(codeLower)) concepts.push('Program Output & Formatting');
    if (/\bclass\b/.test(codeLower)) concepts.push('Classes & Object-Oriented Design');
    if (/\binput\s*\(|scanf\b|cin\b|Scanner\b/.test(codeLower)) concepts.push('User Input & Type Conversion');
    if (concepts.length === 0) concepts.push(`${language.toUpperCase()} Core Statements & Execution Flow`);
    return concepts.slice(0, 8);
  }

  function sanitizeAssessmentQuestionRow(q: {
    id: string;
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
  }) {
    const answered = Boolean(q.answered_at);
    return {
      id: q.id,
      position: q.position,
      conceptId: q.concept_id,
      conceptLabel: q.concept_label,
      questionType: q.question_type,
      difficulty: q.difficulty,
      question: q.question,
      codeSnippet: q.code_snippet,
      options: JSON.parse(q.options_json || '[]') as string[],
      hasHint: Boolean(q.hint && q.hint.trim()),
      hint: q.hint || '',
      answered,
      submittedIndex: answered ? q.submitted_index : null,
      submittedAnswer: answered ? q.submitted_answer : null,
      isCorrect: answered ? Boolean(q.is_correct) : null,
      // Answer key & explanation stay hidden until the student submits an answer
      correctIndex: answered ? q.correct_index : null,
      correctAnswer: answered ? q.correct_answer : null,
      explanation: answered ? q.explanation : null,
      adaptiveExample: answered ? q.adaptive_example : null,
    };
  }

  app.post('/api/studio/concept-check/generate', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const student = req.student!;
    const {
      runId = null,
      mistakeId = null,
      language = 'python',
      sourceCode = '',
      executionStatus = 'success',
      stdout = '',
      stderr = '',
      diagnostics = [],
      explanationSummary = null,
      explanationLanguages,
    } = req.body ?? {};

    if (!isProgrammingLanguage(language)) {
      res.status(400).json({ error: 'Selected programming language is not supported.' });
      return;
    }
    if (typeof sourceCode !== 'string' || !sourceCode.trim()) {
      res.status(400).json({ error: 'Source code is required to generate a Targeted Concept Check.' });
      return;
    }

    const targetLanguages = normalizeExplanationLanguages(
      explanationLanguages,
      student.preferredLanguage as ExplanationLanguage
    );

    const previousMastery = Array.from(store.conceptProgress.values())
      .filter((m) => m.student_id === studentId)
      .sort((a, b) => b.last_practiced_at.localeCompare(a.last_practiced_at))
      .slice(0, 10)
      .map((m) => ({
        conceptId: m.concept_id,
        conceptLabel: m.concept_label,
        evidenceCount: m.evidence_count,
        accuracy: m.evidence_count > 0 ? Math.round((m.correct_count / m.evidence_count) * 100) : 0,
      }));

    const recentQuestions = store.targetedAssessmentQuestions
      .filter((q) => q.student_id === studentId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 12)
      .map((r) => r.question);

    const detectedErrors = Array.isArray(diagnostics)
      ? diagnostics.slice(0, 6).map((d: Record<string, unknown>) => ({
          errorType: String(d.errorType || d.type || 'Diagnostic'),
          category: String(d.category || 'Analysis'),
          line: typeof d.line === 'number' ? d.line : null,
          actualEvidence: String(d.actualEvidence || d.message || ''),
          contextualAnalysis: String(d.contextualAnalysis || ''),
        }))
      : [];

    const expObj =
      explanationSummary && typeof explanationSummary === 'object'
        ? (explanationSummary as Record<string, unknown>)
        : {};
    const safeSummary = {
      conceptId: String(expObj.conceptId || 'programming_concepts'),
      conceptLabel: String(expObj.conceptLabel || 'Core Programming Concepts'),
      observedIssue: String(expObj.observedIssue || ''),
      whyItHappened: String(expObj.whyItHappened || ''),
      likelyConceptGap: String(expObj.likelyConceptGap || ''),
    };

    const identifiedConcepts = extractCodeConcepts(language, sourceCode);

    try {
      const generated = await generateTargetedAssessmentWithGemini({
        language,
        sourceCode: sourceCode.slice(0, 12000),
        executionStatus: String(executionStatus || 'success'),
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
        identifiedConcepts,
        detectedErrors,
        explanationSummary: safeSummary,
        previousMastery,
        recentQuestionsAsked: recentQuestions,
        explanationLanguage: targetLanguages[0],
        explanationLanguages: targetLanguages,
        skillLevel: student.skillLevel as SkillLevel,
      });

      const cappedQuestions = generated.questions.slice(0, 5);
      const assessmentId = crypto.randomUUID();
      const now = new Date().toISOString();

      let validRunId: string | null = null;
      if (typeof runId === 'string' && runId) {
        const existsRun = store.codeRuns.find((r) => r.id === runId && r.student_id === studentId);
        if (existsRun) validRunId = existsRun.id;
      }

      let validMistakeId: string | null = null;
      if (typeof mistakeId === 'string' && mistakeId) {
        const existsMistake = store.mistakeRecords.find(
          (m) => m.id === mistakeId && m.student_id === studentId
        );
        if (existsMistake) validMistakeId = existsMistake.id;
      }

      store.targetedAssessments.set(assessmentId, {
        id: assessmentId,
        student_id: studentId,
        run_id: validRunId,
        mistake_id: validMistakeId,
        programming_language: language,
        primary_concept_id: generated.primaryConceptId,
        primary_concept_label: generated.primaryConceptLabel,
        concepts_assessed_json: JSON.stringify(generated.conceptsAssessed),
        explanation_languages_json: JSON.stringify(targetLanguages),
        total_questions: cappedQuestions.length,
        correct_answers: 0,
        incorrect_answers: 0,
        score_percent: 0,
        status: 'in_progress',
        concepts_understood_json: '[]',
        concepts_needing_revision_json: '[]',
        recommended_next_practice: '',
        adaptive_summary: '',
        completed_at: null,
        created_at: now,
      });

      const storedRows: Parameters<typeof sanitizeAssessmentQuestionRow>[0][] = [];
      for (let i = 0; i < cappedQuestions.length; i++) {
        const q = cappedQuestions[i];
        const qUuid = crypto.randomUUID();
        const optsJson = JSON.stringify(q.options || []);
        store.targetedAssessmentQuestions.push({
          id: qUuid,
          assessment_id: assessmentId,
          student_id: studentId,
          position: i + 1,
          concept_id: q.conceptIdentifier,
          concept_label: q.conceptLabel,
          question_type: q.questionType,
          difficulty: q.difficulty,
          question: q.question,
          code_snippet: q.codeSnippet || '',
          options_json: optsJson,
          correct_answer: q.correctAnswer,
          correct_index: q.correctIndex,
          explanation: q.explanation,
          hint: q.hint,
          adaptive_example: q.adaptiveExample,
          submitted_answer: null,
          submitted_index: null,
          is_correct: null,
          hints_used: 0,
          answered_at: null,
          created_at: now,
        });
        storedRows.push({
          id: qUuid,
          position: i + 1,
          concept_id: q.conceptIdentifier,
          concept_label: q.conceptLabel,
          question_type: q.questionType,
          difficulty: q.difficulty,
          question: q.question,
          code_snippet: q.codeSnippet || '',
          options_json: optsJson,
          correct_answer: q.correctAnswer,
          correct_index: q.correctIndex,
          explanation: q.explanation,
          hint: q.hint,
          adaptive_example: q.adaptiveExample,
          submitted_answer: null,
          submitted_index: null,
          is_correct: null,
          hints_used: 0,
          answered_at: null,
        });
      }

      res.status(201).json({
        assessmentId,
        assessmentTitle: generated.assessmentTitle,
        primaryConceptId: generated.primaryConceptId,
        primaryConceptLabel: generated.primaryConceptLabel,
        conceptsAssessed: generated.conceptsAssessed,
        programmingLanguage: language,
        explanationLanguages: targetLanguages,
        totalQuestions: storedRows.length,
        status: 'in_progress',
        questions: storedRows.map(sanitizeAssessmentQuestionRow),
        summary: null,
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to generate Targeted Concept Check right now.',
      });
    }
  });

  app.post(
    '/api/studio/concept-check/:assessmentId/answer',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const studentId = req.studentId!;
      const { assessmentId } = req.params;
      const { questionId, selectedIndex = null, submittedAnswer = '', hintUsed = false } = req.body ?? {};

      const assessRow = store.targetedAssessments.get(assessmentId);

      if (!assessRow || assessRow.student_id !== studentId) {
        res.status(404).json({ error: 'Targeted assessment not found.' });
        return;
      }

      const qRow = store.targetedAssessmentQuestions.find(
        (q) => q.id === questionId && q.assessment_id === assessmentId && q.student_id === studentId
      );

      if (!qRow) {
        res.status(404).json({ error: 'Question not found for this assessment.' });
        return;
      }

      if (qRow.answered_at) {
        res.json({
          questionId: qRow.id,
          isCorrect: Boolean(qRow.is_correct),
          submittedIndex: qRow.submitted_index,
          submittedAnswer: qRow.submitted_answer,
          correctIndex: qRow.correct_index,
          correctAnswer: qRow.correct_answer,
          explanation: qRow.explanation,
          adaptiveExample: qRow.adaptive_example,
        });
        return;
      }

      const options = JSON.parse(qRow.options_json || '[]') as string[];
      let isCorrect = false;
      let cleanSubmittedAnswer = String(submittedAnswer || '').trim();
      let cleanSubmittedIndex: number | null =
        typeof selectedIndex === 'number' ? selectedIndex : null;

      if (options.length >= 2) {
        if (cleanSubmittedIndex === null || cleanSubmittedIndex < 0 || cleanSubmittedIndex >= options.length) {
          res.status(400).json({ error: 'Please select a valid answer option.' });
          return;
        }
        isCorrect = cleanSubmittedIndex === qRow.correct_index;
        cleanSubmittedAnswer = options[cleanSubmittedIndex];
      } else {
        if (!cleanSubmittedAnswer) {
          res.status(400).json({ error: 'Please enter your code completion answer before submitting.' });
          return;
        }
        const normStudent = cleanSubmittedAnswer.replace(/\s+/g, '').toLowerCase();
        const normExpected = qRow.correct_answer.replace(/\s+/g, '').toLowerCase();
        if (normStudent === normExpected) {
          isCorrect = true;
        } else {
          try {
            const evalRes = await evaluateCodeCompletionWithGemini({
              language: assessRow.programming_language as ProgrammingLanguage,
              question: qRow.question,
              codeSnippet: qRow.code_snippet,
              expectedAnswer: qRow.correct_answer,
              studentAnswer: cleanSubmittedAnswer,
              explanationLanguages: JSON.parse(
                assessRow.explanation_languages_json || '["English"]'
              ) as ExplanationLanguage[],
            });
            isCorrect = evalRes.isCorrect;
          } catch {
            isCorrect = false;
          }
        }
      }

      const now = new Date().toISOString();
      const hintsUsedCount = hintUsed ? 1 : 0;

      qRow.submitted_answer = cleanSubmittedAnswer;
      qRow.submitted_index = cleanSubmittedIndex;
      qRow.is_correct = isCorrect ? 1 : 0;
      qRow.hints_used = hintsUsedCount;
      qRow.answered_at = now;

      store.quizAttempts.push({
        id: crypto.randomUUID(),
        student_id: studentId,
        source_type: 'targeted_assessment',
        related_id: assessmentId,
        concept_id: qRow.concept_id,
        question: qRow.question,
        selected_index: cleanSubmittedIndex ?? 0,
        correct_index: qRow.correct_index ?? 0,
        is_correct: isCorrect ? 1 : 0,
        explanation: qRow.explanation,
        created_at: now,
      });

      recordConceptEvidence(studentId, qRow.concept_id, qRow.concept_label, isCorrect);
      void syncStudentWorkspaceToSupabase(studentId);
      emitStudentProgressUpdate(studentId, 'concept_check_answered');

      if (assessRow.mistake_id && qRow.position === 1) {
        const linkedMistake = store.mistakeRecords.find(
          (m) => m.id === assessRow.mistake_id && m.student_id === studentId
        );
        if (linkedMistake) {
          linkedMistake.quiz_answered = 1;
          linkedMistake.quiz_correct = isCorrect ? 1 : 0;
        }
      }

      const answeredForAssessment = store.targetedAssessmentQuestions.filter(
        (q) => q.assessment_id === assessmentId && q.answered_at !== null
      );
      const correctCnt = answeredForAssessment.filter((q) => q.is_correct === 1).length;
      const incorrectCnt = answeredForAssessment.filter((q) => q.is_correct === 0).length;
      const livePct =
        assessRow.total_questions > 0
          ? Math.round((correctCnt / assessRow.total_questions) * 100)
          : 0;

      assessRow.correct_answers = correctCnt;
      assessRow.incorrect_answers = incorrectCnt;
      assessRow.score_percent = livePct;

      const updatedMastery = store.conceptProgress.get(`${studentId}:${qRow.concept_id}`);

      res.json({
        questionId: qRow.id,
        isCorrect,
        submittedIndex: cleanSubmittedIndex,
        submittedAnswer: cleanSubmittedAnswer,
        correctIndex: qRow.correct_index,
        correctAnswer: qRow.correct_answer,
        explanation: qRow.explanation,
        adaptiveExample: qRow.adaptive_example,
        conceptMastery: updatedMastery
          ? {
              conceptId: updatedMastery.concept_id,
              conceptLabel: updatedMastery.concept_label,
              evidenceCount: updatedMastery.evidence_count,
              accuracy:
                updatedMastery.evidence_count > 0
                  ? Math.round((updatedMastery.correct_count / updatedMastery.evidence_count) * 100)
                  : 0,
            }
          : null,
      });
    }
  );

  app.post(
    '/api/studio/concept-check/:assessmentId/complete',
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const studentId = req.studentId!;
      const student = req.student!;
      const { assessmentId } = req.params;

      const assessRow = store.targetedAssessments.get(assessmentId);

      if (!assessRow || assessRow.student_id !== studentId) {
        res.status(404).json({ error: 'Targeted assessment not found.' });
        return;
      }

      const qRows = store.targetedAssessmentQuestions
        .filter((q) => q.assessment_id === assessmentId)
        .sort((a, b) => a.position - b.position);

      const answeredRows = qRows.filter((q) => q.answered_at !== null);
      if (answeredRows.length === 0) {
        res.status(400).json({ error: 'Answer at least one question before viewing assessment results.' });
        return;
      }

      const totalQuestions = qRows.length;
      const correctAnswers = answeredRows.filter((q) => q.is_correct === 1).length;
      const incorrectAnswers = answeredRows.filter((q) => q.is_correct === 0).length;
      const scorePercent =
        totalQuestions > 0 ? Math.round((correctAnswers / totalQuestions) * 100) : 0;

      const conceptStats = new Map<string, { label: string; correct: number; incorrect: number }>();
      for (const q of answeredRows) {
        const cur = conceptStats.get(q.concept_label) || {
          label: q.concept_label,
          correct: 0,
          incorrect: 0,
        };
        if (q.is_correct === 1) cur.correct += 1;
        else cur.incorrect += 1;
        conceptStats.set(q.concept_label, cur);
      }

      const conceptsUnderstood: string[] = [];
      const conceptsNeedingRevision: string[] = [];
      for (const stat of conceptStats.values()) {
        if (stat.incorrect > 0) {
          conceptsNeedingRevision.push(stat.label);
        } else if (stat.correct > 0) {
          conceptsUnderstood.push(stat.label);
        }
      }

      const understandingLevel =
        scorePercent >= 85
          ? 'Excellent'
          : scorePercent >= 70
          ? 'Good'
          : scorePercent >= 50
          ? 'Developing'
          : 'Needs Revision';

      let recommendedNextPractice =
        conceptsNeedingRevision.length > 0
          ? `Practise ${conceptsNeedingRevision.join(', ')} with guided step-by-step tracing and Code Studio exercises.`
          : `Great grasp of ${assessRow.primary_concept_label}. Try an intermediate coding challenge or edge-case problem next.`;
      let adaptiveSummary = `You answered ${correctAnswers} out of ${totalQuestions} questions correctly (${scorePercent}%).`;

      try {
        const aiCoach = await generateAdaptiveAssessmentSummaryWithGemini({
          language: assessRow.programming_language as ProgrammingLanguage,
          primaryConceptLabel: assessRow.primary_concept_label,
          correctAnswers,
          totalQuestions,
          conceptsUnderstood,
          conceptsNeedingRevision,
          explanationLanguages: JSON.parse(
            assessRow.explanation_languages_json || '["English"]'
          ) as ExplanationLanguage[],
          skillLevel: student.skillLevel as SkillLevel,
        });
        if (aiCoach.recommendedNextPractice) {
          recommendedNextPractice = aiCoach.recommendedNextPractice;
        }
        if (aiCoach.adaptiveSummary) {
          adaptiveSummary = aiCoach.adaptiveSummary;
        }
      } catch {
        // Keep deterministic coaching grounded strictly in actual results
      }

      const completedAt = assessRow.completed_at || new Date().toISOString();
      const firstCompletion = assessRow.status !== 'completed';

      assessRow.status = 'completed';
      assessRow.correct_answers = correctAnswers;
      assessRow.incorrect_answers = incorrectAnswers;
      assessRow.score_percent = scorePercent;
      assessRow.concepts_understood_json = JSON.stringify(conceptsUnderstood);
      assessRow.concepts_needing_revision_json = JSON.stringify(conceptsNeedingRevision);
      assessRow.recommended_next_practice = recommendedNextPractice;
      assessRow.adaptive_summary = adaptiveSummary;
      assessRow.completed_at = completedAt;

      if (firstCompletion && correctAnswers >= Math.ceil(totalQuestions * 0.8)) {
        addNotification(
          studentId,
          'milestone',
          `Concept Check Completed (${correctAnswers}/${totalQuestions})`,
          `You scored ${scorePercent}% on ${assessRow.primary_concept_label}.`,
          'progress'
        );
      }
      void syncStudentWorkspaceToSupabase(studentId);
      emitStudentProgressUpdate(studentId, 'concept_check_completed');

      res.json({
        assessmentId,
        primaryConceptId: assessRow.primary_concept_id,
        primaryConceptLabel: assessRow.primary_concept_label,
        totalQuestions,
        correctAnswers,
        incorrectAnswers,
        scorePercent,
        understandingLevel,
        conceptsUnderstood,
        conceptsNeedingRevision,
        recommendedNextPractice,
        adaptiveSummary,
        completedAt,
      });
    }
  );

  // ==========================================
  // AI Learning Mentor
  // ==========================================
  app.get('/api/mentor/overview', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const paths = getStudentPaths(studentId);
    const messages = store.mentorMessages
      .filter((m) => m.student_id === studentId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .slice(0, 60)
      .map((m) => ({
        id: m.id,
        pathId: m.path_id,
        role: m.role,
        content: m.content,
        createdAt: m.created_at,
      }));
    res.json({ paths, messages });
  });

  app.post('/api/mentor/paths', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const student = req.student!;
    const { topic, language, explanationLanguages } = req.body ?? {};

    if (typeof topic !== 'string' || topic.trim().length < 2) {
      res.status(400).json({ error: 'Please tell the mentor what topic you want to learn.' });
      return;
    }

    const progLang: ProgrammingLanguage = isProgrammingLanguage(language)
      ? language
      : (student.enabledLanguages[0] as ProgrammingLanguage) || 'python';
    const targetLanguages = normalizeExplanationLanguages(
      explanationLanguages,
      student.preferredLanguage as ExplanationLanguage
    );
    const languagesLabel = targetLanguages.join(' + ');

    try {
      const generated = await generateLearningPathWithGemini({
        topic: topic.trim().slice(0, 160),
        programmingLanguage: progLang,
        explanationLanguage: targetLanguages[0],
        explanationLanguages: targetLanguages,
        skillLevel: student.skillLevel as SkillLevel,
      });

      const pathId = crypto.randomUUID();
      const now = new Date().toISOString();

      store.learningPaths.set(pathId, {
        id: pathId,
        student_id: studentId,
        title: generated.title,
        target_topic: topic.trim().slice(0, 160),
        language: progLang,
        explanation_language: languagesLabel,
        status: 'active',
        current_step_index: 0,
        created_at: now,
        updated_at: now,
      });

      for (let i = 0; i < generated.steps.length; i++) {
        const s = generated.steps[i];
        const stepId = crypto.randomUUID();
        store.learningPathSteps.set(stepId, {
          id: stepId,
          path_id: pathId,
          sequence: s.sequence,
          topic: s.topic,
          activity: s.activity,
          explanation: s.explanation,
          code_example: s.codeExample,
          analogy: s.analogy,
          check_question: s.checkQuestion,
          check_options: JSON.stringify(s.checkOptions),
          check_correct_index: s.checkCorrectIndex,
          check_explanation: s.checkExplanation,
          status: i === 0 ? 'current' : 'locked',
          attempts: 0,
          last_answer_correct: null,
        });
      }

      store.mentorMessages.push({
        id: crypto.randomUUID(),
        student_id: studentId,
        path_id: pathId,
        role: 'mentor',
        content: `I built a ${generated.steps.length}-step learning path for "${generated.title}" in ${languagesLabel}. Review Step 1 (${generated.steps[0].topic}) and answer the quick check when ready.`,
        created_at: now,
      });

      const paths = getStudentPaths(studentId);
      const created = paths.find((p) => p.id === pathId);
      void syncStudentWorkspaceToSupabase(studentId);
      emitStudentProgressUpdate(studentId, 'learning_path_created');
      res.status(201).json({ path: created, paths });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to create learning path via Gemini.',
      });
    }
  });

  app.post(
    '/api/mentor/paths/:pathId/steps/:stepId/check',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const studentId = req.studentId!;
      const { pathId, stepId } = req.params;
      const { selectedIndex } = req.body ?? {};

      if (typeof selectedIndex !== 'number') {
        res.status(400).json({ error: 'Please choose an answer option.' });
        return;
      }

      const pathRow = store.learningPaths.get(pathId);

      if (!pathRow || pathRow.student_id !== studentId) {
        res.status(404).json({ error: 'Learning path not found.' });
        return;
      }

      const stepRow = store.learningPathSteps.get(stepId);

      if (!stepRow || stepRow.path_id !== pathId) {
        res.status(404).json({ error: 'Lesson step not found.' });
        return;
      }

      const isCorrect = selectedIndex === stepRow.check_correct_index;
      const now = new Date().toISOString();

      if (isCorrect) {
        stepRow.status = 'completed';
        stepRow.attempts += 1;
        stepRow.last_answer_correct = 1;

        const nextStep = Array.from(store.learningPathSteps.values()).find(
          (s) => s.path_id === pathId && s.sequence === stepRow.sequence + 1
        );

        if (nextStep) {
          if (nextStep.status === 'locked') {
            nextStep.status = 'current';
          }
          pathRow.current_step_index = stepRow.sequence;
          pathRow.updated_at = now;
        } else {
          pathRow.status = 'completed';
          pathRow.updated_at = now;
          addNotification(
            studentId,
            'milestone',
            'Learning Path Completed',
            `You finished every lesson in "${pathRow.title}"!`,
            'progress'
          );
        }
      } else {
        stepRow.status = 'needs_review';
        stepRow.attempts += 1;
        stepRow.last_answer_correct = 0;
        pathRow.updated_at = now;
      }

      const conceptId = stepRow.topic
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 40) || 'lesson_concept';

      store.quizAttempts.push({
        id: crypto.randomUUID(),
        student_id: studentId,
        source_type: 'lesson',
        related_id: stepId,
        concept_id: conceptId,
        question: stepRow.check_question,
        selected_index: selectedIndex,
        correct_index: stepRow.check_correct_index,
        is_correct: isCorrect ? 1 : 0,
        explanation: stepRow.check_explanation,
        created_at: now,
      });

      recordConceptEvidence(studentId, conceptId, stepRow.topic, isCorrect);
      void syncStudentWorkspaceToSupabase(studentId);
      emitStudentProgressUpdate(studentId, isCorrect ? 'lesson_completed' : 'lesson_attempted');

      const paths = getStudentPaths(studentId);
      res.json({
        isCorrect,
        correctIndex: stepRow.check_correct_index,
        explanation: stepRow.check_explanation,
        paths,
      });
    }
  );

  app.post('/api/mentor/chat', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const student = req.student!;
    const { message, pathId, explanationLanguages } = req.body ?? {};
    const targetLanguages = normalizeExplanationLanguages(
      explanationLanguages,
      student.preferredLanguage as ExplanationLanguage
    );

    if (typeof message !== 'string' || message.trim().length === 0) {
      res.status(400).json({ error: 'Please type a question for the AI Learning Mentor.' });
      return;
    }

    const cleanMsg = message.trim().slice(0, 1500);
    const now = new Date().toISOString();

    let activeStepContext = '';
    if (typeof pathId === 'string' && pathId) {
      const ownedPath = store.learningPaths.get(pathId);
      if (ownedPath && ownedPath.student_id === studentId) {
        const currentStep = Array.from(store.learningPathSteps.values())
          .filter(
            (s) =>
              s.path_id === ownedPath.id &&
              (s.status === 'current' || s.status === 'needs_review')
          )
          .sort((a, b) => a.sequence - b.sequence)[0];
        activeStepContext = currentStep
          ? `Path "${ownedPath.title}", Step ${currentStep.sequence}: ${currentStep.topic} (${currentStep.activity})`
          : `Path "${ownedPath.title}"`;
      }
    }

    const recentMessages = store.mentorMessages
      .filter((m) => m.student_id === studentId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 8)
      .reverse()
      .map((m) => ({ role: m.role, content: m.content }));

    const weakConcepts = Array.from(store.conceptProgress.values())
      .filter((c) => c.student_id === studentId && c.evidence_count >= 1)
      .sort(
        (a, b) =>
          a.correct_count / a.evidence_count - b.correct_count / b.evidence_count
      )
      .slice(0, 3)
      .map((r) => r.concept_label);

    store.mentorMessages.push({
      id: crypto.randomUUID(),
      student_id: studentId,
      path_id: pathId || null,
      role: 'student',
      content: cleanMsg,
      created_at: now,
    });

    try {
      const reply = await chatWithMentorGemini({
        message: cleanMsg,
        history: recentMessages,
        activeStepContext,
        weakConcepts,
        explanationLanguage: targetLanguages[0],
        explanationLanguages: targetLanguages,
        skillLevel: student.skillLevel as SkillLevel,
        detailPreference: student.mentorDetail as MentorDetail,
      });

      const replyId = crypto.randomUUID();
      const replyTime = new Date().toISOString();
      store.mentorMessages.push({
        id: replyId,
        student_id: studentId,
        path_id: pathId || null,
        role: 'mentor',
        content: reply,
        created_at: replyTime,
      });

      const messages = store.mentorMessages
        .filter((m) => m.student_id === studentId)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .slice(0, 60)
        .map((m) => ({
          id: m.id,
          pathId: m.path_id,
          role: m.role,
          content: m.content,
          createdAt: m.created_at,
        }));

      res.json({ reply, messages });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'AI Learning Mentor failed to respond.',
      });
    }
  });

  // ==========================================
  // Practice & Assessment
  // ==========================================
  app.get('/api/practice/overview', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const mistakeCount = store.mistakeRecords.filter((m) => m.student_id === studentId).length;

    const solvedIds = Array.from(
      new Set(
        store.practiceAttempts
          .filter((p) => p.student_id === studentId && p.passed === 1)
          .map((p) => p.problem_id)
      )
    );

    res.json({
      challenges: CODING_CHALLENGES,
      topicQuestions: TOPIC_PRACTICE_QUESTIONS,
      mistakeCount,
      solvedChallengeIds: solvedIds,
    });
  });

  app.post('/api/practice/mistake-quiz', requireAuth, aiLimiter, async (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const student = req.student!;
    const { explanationLanguages } = req.body ?? {};
    const targetLanguages = normalizeExplanationLanguages(
      explanationLanguages,
      student.preferredLanguage as ExplanationLanguage
    );

    const recentMistakes = store.mistakeRecords
      .filter((m) => m.student_id === studentId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 6);

    if (recentMistakes.length === 0) {
      res.status(400).json({
        error:
          'No recorded mistakes yet. Run some code with an error in Code Studio first so we can generate a quiz from your real diagnoses.',
      });
      return;
    }

    try {
      const questions = await generateMistakeQuizWithGemini({
        mistakes: recentMistakes.map((m) => ({
          conceptId: m.concept_id,
          conceptLabel: m.likely_concept,
          observedIssue: m.observed_issue,
          language: m.language,
        })),
        explanationLanguage: targetLanguages[0],
        explanationLanguages: targetLanguages,
        skillLevel: student.skillLevel as SkillLevel,
      });

      res.json({
        questions: questions.map((q) => ({
          id: crypto.randomUUID(),
          ...q,
        })),
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to generate mistake-based quiz.',
      });
    }
  });

  app.post('/api/practice/quiz-submit', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const {
      sourceType,
      questionId,
      conceptId,
      conceptLabel,
      question,
      selectedIndex,
      correctIndex,
      explanation,
    } = req.body ?? {};

    if (typeof selectedIndex !== 'number' || typeof correctIndex !== 'number') {
      res.status(400).json({ error: 'Invalid quiz submission.' });
      return;
    }

    // If questionId belongs to static TOPIC_PRACTICE_QUESTIONS, verify against server authoritative answer key
    const staticQ = TOPIC_PRACTICE_QUESTIONS.find((q) => q.id === questionId);
    const authoritativeCorrect = staticQ ? staticQ.correctIndex : correctIndex;
    const authoritativeExp = staticQ ? staticQ.explanation : explanation || '';
    const authoritativeConceptId = staticQ ? staticQ.conceptId : conceptId || 'general';
    const authoritativeConceptLabel = staticQ
      ? staticQ.conceptLabel
      : conceptLabel || 'Programming Concept';

    const isCorrect = selectedIndex === authoritativeCorrect;
    const now = new Date().toISOString();

    store.quizAttempts.push({
      id: crypto.randomUUID(),
      student_id: studentId,
      source_type: sourceType === 'mistake_quiz' ? 'mistake_quiz' : 'topic',
      related_id: String(questionId || 'practice'),
      concept_id: authoritativeConceptId,
      question: String(question || staticQ?.question || ''),
      selected_index: selectedIndex,
      correct_index: authoritativeCorrect,
      is_correct: isCorrect ? 1 : 0,
      explanation: authoritativeExp,
      created_at: now,
    });

    recordConceptEvidence(
      studentId,
      authoritativeConceptId,
      authoritativeConceptLabel,
      isCorrect
    );
    void syncStudentWorkspaceToSupabase(studentId);
    emitStudentProgressUpdate(studentId, 'quiz_answered');

    res.json({
      isCorrect,
      correctIndex: authoritativeCorrect,
      explanation: authoritativeExp,
    });
  });

  app.post('/api/practice/challenge-session/start', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const { challengeId, language = 'python', starterCode = '' } = req.body ?? {};
    const challenge = CODING_CHALLENGES.find((c) => c.id === challengeId);
    if (!challenge) {
      res.status(404).json({ error: 'Coding challenge not found.' });
      return;
    }
    if (!isProgrammingLanguage(language)) {
      res.status(400).json({ error: 'Selected programming language is not supported.' });
      return;
    }

    const now = new Date().toISOString();
    // Close any prior dangling active session for this student
    for (const s of store.challengeSessions.values()) {
      if (s.student_id === studentId && s.status === 'active') {
        s.status = 'exited';
        s.ended_at = now;
      }
    }

    const sessionId = crypto.randomUUID();
    const challengeAttemptId = crypto.randomUUID();
    const initialVersions = [
      {
        version: 1,
        trigger: 'start',
        timestamp: now,
        lineCount: String(starterCode || '').split(/\r?\n/).length,
        charCount: String(starterCode || '').length,
        code: String(starterCode || '').slice(0, 25000),
      },
    ];

    store.challengeSessions.set(sessionId, {
      id: sessionId,
      student_id: studentId,
      challenge_id: challenge.id,
      challenge_attempt_id: challengeAttemptId,
      programming_language: language,
      status: 'active',
      code_versions_json: JSON.stringify(initialVersions),
      execution_attempts: 0,
      blocked_attempt_count: 0,
      flagged_for_review: 0,
      started_at: now,
      ended_at: null,
    });

    res.status(201).json({
      sessionId,
      challengeAttemptId,
      challengeId: challenge.id,
      language,
      status: 'active',
      startedAt: now,
      blockedAttemptCount: 0,
      flaggedForReview: false,
    });
  });

  app.post(
    '/api/practice/challenge-session/:sessionId/integrity-event',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const studentId = req.studentId!;
      const { sessionId } = req.params;
      const { eventType = 'paste_blocked', metadata = {} } = req.body ?? {};

      const sessionRow = store.challengeSessions.get(sessionId);

      if (!sessionRow || sessionRow.student_id !== studentId) {
        res.status(404).json({ error: 'Challenge session not found.' });
        return;
      }

      const nextCount = Number(sessionRow.blocked_attempt_count || 0) + 1;
      const flagged = nextCount >= 3 ? 1 : Number(sessionRow.flagged_for_review || 0);
      const warningLevel = nextCount === 1 ? 'warning' : 'strong_warning';
      const now = new Date().toISOString();

      // Strictly allowlist non-clipboard metadata — NEVER record clipboard contents
      const rawMeta = metadata && typeof metadata === 'object' ? (metadata as Record<string, unknown>) : {};
      const safeMetadata = {
        challengeId: sessionRow.challenge_id,
        shortcut: typeof rawMeta.shortcut === 'string' ? rawMeta.shortcut.slice(0, 40) : null,
        trigger: typeof rawMeta.trigger === 'string' ? rawMeta.trigger.slice(0, 40) : null,
        attemptCount: nextCount,
        warningLevel,
        flaggedForReview: Boolean(flagged),
      };

      const cleanEventType = String(eventType || 'paste_blocked')
        .replace(/[^a-zA-Z0-9_:-]/g, '_')
        .slice(0, 60);

      sessionRow.blocked_attempt_count = nextCount;
      sessionRow.flagged_for_review = flagged;

      store.challengeIntegrityEvents.push({
        id: crypto.randomUUID(),
        user_id: studentId,
        challenge_attempt_id: sessionRow.challenge_attempt_id,
        challenge_session_id: sessionId,
        event_type: cleanEventType,
        timestamp: now,
        metadata_json: JSON.stringify(safeMetadata),
      });

      res.status(201).json({
        blockedCount: nextCount,
        warningLevel,
        flaggedForReview: Boolean(flagged),
        message:
          nextCount === 1
            ? 'Clipboard Restricted — Copying and pasting are disabled during this challenge. Please write your own solution.'
            : nextCount >= 3
            ? `Clipboard Restricted — Repeated clipboard attempt #${nextCount} blocked and logged for review. Please type your solution manually.`
            : `Clipboard Restricted — Attempt #${nextCount} blocked. Copying and pasting are disabled during this challenge; write your own solution.`,
      });
    }
  );

  app.post(
    '/api/practice/challenge-session/:sessionId/end',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const studentId = req.studentId!;
      const { sessionId } = req.params;
      const { status = 'exited', sourceCode } = req.body ?? {};
      const finalStatus = status === 'completed' ? 'completed' : 'exited';

      const sessionRow = store.challengeSessions.get(sessionId);

      if (!sessionRow || sessionRow.student_id !== studentId) {
        res.status(404).json({ error: 'Challenge session not found.' });
        return;
      }

      const now = new Date().toISOString();
      const versions = JSON.parse(sessionRow.code_versions_json || '[]') as Record<string, unknown>[];
      if (typeof sourceCode === 'string') {
        versions.push({
          version: versions.length + 1,
          trigger: finalStatus,
          timestamp: now,
          lineCount: sourceCode.split(/\r?\n/).length,
          charCount: sourceCode.length,
          code: sourceCode.slice(0, 25000),
        });
      }

      sessionRow.status = finalStatus;
      sessionRow.code_versions_json = JSON.stringify(versions.slice(-20));
      sessionRow.ended_at = now;

      res.json({ ok: true, sessionId, status: finalStatus, endedAt: now });
    }
  );

  app.get('/api/practice/challenge-history', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const sessions = Array.from(store.challengeSessions.values())
      .filter((s) => s.student_id === studentId)
      .sort((a, b) => b.started_at.localeCompare(a.started_at))
      .slice(0, 25)
      .map((s) => ({
        id: s.id,
        challengeId: s.challenge_id,
        challengeAttemptId: s.challenge_attempt_id,
        language: s.programming_language,
        status: s.status,
        executionAttempts: s.execution_attempts,
        blockedAttemptCount: s.blocked_attempt_count,
        flaggedForReview: s.flagged_for_review,
        startedAt: s.started_at,
        endedAt: s.ended_at,
      }));
    res.json({ sessions });
  });

  app.post('/api/practice/challenge-submit', requireAuth, sandboxLimiter, sandboxConcurrency, async (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const { challengeId, language, sourceCode, sessionId = null, mode = 'submit' } = req.body ?? {};
    const isFinalSubmit = mode !== 'run';

    const challenge = CODING_CHALLENGES.find((c) => c.id === challengeId);
    if (!challenge) {
      res.status(404).json({ error: 'Coding challenge not found.' });
      return;
    }
    if (!isProgrammingLanguage(language) || typeof sourceCode !== 'string' || !sourceCode.trim()) {
      res.status(400).json({ error: 'Valid language and non-empty source code required.' });
      return;
    }

    const testResults = [];
    let passedCount = 0;
    let totalDuration = 0;

    for (const tc of challenge.testCases) {
      const run = await executeInSandbox(language, sourceCode, tc.stdin);
      totalDuration += run.durationMs;
      const actual = run.stdout.trim();
      const expected = tc.expectedStdout.trim();
      const passed = run.status === 'success' && actual === expected;
      if (passed) passedCount++;
      testResults.push({
        label: tc.label,
        passed,
        status: run.status,
        actualStdout: actual,
        expectedStdout: expected,
        stderr: run.stderr,
      });
    }

    const allPassed = passedCount === challenge.testCases.length;
    const now = new Date().toISOString();
    let attemptId: string = crypto.randomUUID();
    let executionAttempts = 1;

    if (typeof sessionId === 'string' && sessionId) {
      const sessionRow = store.challengeSessions.get(sessionId);
      if (sessionRow && sessionRow.student_id === studentId) {
        attemptId = sessionRow.challenge_attempt_id || attemptId;
        executionAttempts = Number(sessionRow.execution_attempts || 0) + 1;
        const versions = JSON.parse(sessionRow.code_versions_json || '[]') as Record<string, unknown>[];
        versions.push({
          version: versions.length + 1,
          trigger: isFinalSubmit ? 'submit' : 'run',
          timestamp: now,
          passedCount,
          totalTests: challenge.testCases.length,
          lineCount: sourceCode.split(/\r?\n/).length,
          charCount: sourceCode.length,
          code: sourceCode.slice(0, 25000),
        });
        sessionRow.execution_attempts = executionAttempts;
        sessionRow.code_versions_json = JSON.stringify(versions.slice(-20));
        if (isFinalSubmit) {
          sessionRow.status = 'completed';
          sessionRow.ended_at = now;
        }
      }
    }

    if (isFinalSubmit) {
      store.practiceAttempts.push({
        id: attemptId,
        student_id: studentId,
        problem_id: challenge.id,
        problem_title: challenge.title,
        concept_id: challenge.conceptId,
        language,
        source_code: sourceCode,
        passed_tests: passedCount,
        total_tests: challenge.testCases.length,
        passed: allPassed ? 1 : 0,
        duration_ms: totalDuration,
        created_at: now,
      });

      recordConceptEvidence(
        studentId,
        challenge.conceptId,
        challenge.conceptLabel,
        allPassed
      );

      if (allPassed) {
        addNotification(
          studentId,
          'milestone',
          'Challenge Solved',
          `All ${challenge.testCases.length} test cases passed for "${challenge.title}".`,
          'practice'
        );
      }
    }

    void syncStudentWorkspaceToSupabase(studentId);
    emitStudentProgressUpdate(
      studentId,
      isFinalSubmit && allPassed ? 'challenge_completed' : 'challenge_attempted'
    );

    res.json({
      mode: isFinalSubmit ? 'submit' : 'run',
      sessionId,
      challengeAttemptId: attemptId,
      executionAttempts,
      allPassed,
      passedCount,
      totalTests: challenge.testCases.length,
      durationMs: totalDuration,
      testResults,
    });
  });

  // ==========================================
  // Real-Time 3D Concept Map & SSE Stream
  // ==========================================
  app.get('/api/concept-map', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json(buildStudentConceptMap(req.studentId!));
  });

  app.get('/api/ast/latest', requireAuth, async (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const latestPythonRun = store.codeRuns
      .filter((r) => r.student_id === studentId && r.language === 'python')
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];

    if (!latestPythonRun) {
      res.json({
        hasCode: false,
        sourceCode: '',
        language: 'python',
        runId: null,
        createdAt: null,
        tree: { valid: false, error: null, nodes: [], edges: [], totalAstNodes: 0 },
      });
      return;
    }

    const tree = await extractPythonAstTree(latestPythonRun.source_code);
    res.json({
      hasCode: true,
      sourceCode: latestPythonRun.source_code,
      language: 'python',
      runId: latestPythonRun.id,
      createdAt: latestPythonRun.created_at,
      tree,
    });
  });

  app.post('/api/ast/tree', requireAuth, sandboxLimiter, sandboxConcurrency, async (req: AuthenticatedRequest, res) => {
    const { code } = req.body ?? {};
    if (typeof code !== 'string' || !code.trim()) {
      res.status(400).json({ error: 'Provide Python source code to build its AST tree.' });
      return;
    }
    const tree = await extractPythonAstTree(code.slice(0, 25000));
    res.json({ tree });
  });

  app.get('/api/concept-map/stream', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    // Send initial real snapshot immediately
    const initial = buildStudentConceptMap(studentId);
    res.write(
      `data: ${JSON.stringify({
        type: 'connected',
        timestamp: new Date().toISOString(),
        conceptMap: initial,
      })}\n\n`
    );

    const unregister = registerProgressStreamClient(studentId, res);
    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
        unregister();
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unregister();
    });
  });

  // ==========================================
  // Dashboard, Progress Analytics & Mistake History
  // ==========================================
  app.get('/api/analytics', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const paths = getStudentPaths(studentId);
    const activePath = paths.find((p) => p.status === 'active') || paths[0] || null;

    // Milestones: completed learning path steps + solved challenges
    const totalSteps = paths.reduce((acc, p) => acc + p.steps.length, 0);
    const completedSteps = paths.reduce(
      (acc, p) => acc + p.steps.filter((s) => s.status === 'completed').length,
      0
    );

    const studentPractice = store.practiceAttempts.filter((p) => p.student_id === studentId);
    const solvedChallenges = new Set(
      studentPractice.filter((p) => p.passed === 1).map((p) => p.problem_id)
    ).size;

    const attemptedChallenges = new Set(studentPractice.map((p) => p.problem_id)).size;

    const totalMilestones = totalSteps + CODING_CHALLENGES.length;
    const completedMilestones = completedSteps + solvedChallenges;
    const learningProgressPercent =
      totalMilestones > 0 ? Math.round((completedMilestones / totalMilestones) * 100) : 0;

    const studentRuns = store.codeRuns.filter((r) => r.student_id === studentId);
    const totalCodeRuns = studentRuns.length;

    const studentMistakes = store.mistakeRecords.filter((m) => m.student_id === studentId);
    const totalMistakes = studentMistakes.length;
    const mistakesFixed = studentMistakes.filter((m) => m.retried_and_fixed === 1).length;

    // Weekly activity over last 7 days from real recorded activity
    const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const weeklyActivity = [];
    const today = new Date();
    const runsByDate = new Map<string, number>();
    const quizzesByDate = new Map<string, { total: number; correct: number }>();

    const allRuns = [...studentRuns].sort((a, b) => a.created_at.localeCompare(b.created_at));
    for (const r of allRuns) {
      const d = r.created_at.slice(0, 10);
      runsByDate.set(d, (runsByDate.get(d) || 0) + 1);
    }

    const allQuizzes = store.quizAttempts
      .filter((q) => q.student_id === studentId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    for (const q of allQuizzes) {
      const d = q.created_at.slice(0, 10);
      const cur = quizzesByDate.get(d) || { total: 0, correct: 0 };
      cur.total += 1;
      cur.correct += q.is_correct ? 1 : 0;
      quizzesByDate.set(d, cur);
    }

    const practiceByDate = new Map<string, number>();
    for (const p of studentPractice) {
      const d = p.created_at.slice(0, 10);
      practiceByDate.set(d, (practiceByDate.get(d) || 0) + 1);
    }

    const mentorByDate = new Map<string, number>();
    const allMentor = store.mentorMessages.filter(
      (m) => m.student_id === studentId && m.role === 'student'
    );
    for (const m of allMentor) {
      const d = m.created_at.slice(0, 10);
      mentorByDate.set(d, (mentorByDate.get(d) || 0) + 1);
    }

    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(today);
      d.setDate(today.getDate() - offset);
      const isoDate = d.toISOString().slice(0, 10);
      const codeRuns = runsByDate.get(isoDate) || 0;
      const quizzes = quizzesByDate.get(isoDate)?.total || 0;
      const prac = practiceByDate.get(isoDate) || 0;
      weeklyActivity.push({
        day: dayLabels[d.getDay()],
        date: isoDate,
        sessions: codeRuns + quizzes + prac,
        codeRuns,
        quizzes,
      });
    }

    // GitHub-style 52+ week Daily Streak & Contribution Grid (UTC Sunday-aligned through today)
    const gridEnd = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
    );
    const gridStart = new Date(gridEnd);
    gridStart.setUTCDate(gridEnd.getUTCDate() - 364);
    // Align start back to Sunday so every column in the heatmap starts on Sunday
    gridStart.setUTCDate(gridStart.getUTCDate() - gridStart.getUTCDay());

    const streakDays: {
      date: string;
      count: number;
      level: 0 | 1 | 2 | 3 | 4;
      codeRuns: number;
      quizzes: number;
      practice: number;
      mentorChats: number;
    }[] = [];

    let totalYearActions = 0;
    let activeDaysCount = 0;
    let longestStreak = 0;
    let longestStreakStart: string | null = null;
    let longestStreakEnd: string | null = null;
    let runningLen = 0;
    let runningStart: string | null = null;

    const cursor = new Date(gridStart);
    while (cursor <= gridEnd) {
      const isoDate = cursor.toISOString().slice(0, 10);
      const codeRuns = runsByDate.get(isoDate) || 0;
      const quizzes = quizzesByDate.get(isoDate)?.total || 0;
      const practice = practiceByDate.get(isoDate) || 0;
      const mentorChats = mentorByDate.get(isoDate) || 0;
      const count = codeRuns + quizzes + practice + mentorChats;

      const level: 0 | 1 | 2 | 3 | 4 =
        count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : count <= 6 ? 3 : 4;

      streakDays.push({
        date: isoDate,
        count,
        level,
        codeRuns,
        quizzes,
        practice,
        mentorChats,
      });

      totalYearActions += count;
      if (count > 0) {
        activeDaysCount += 1;
        if (runningLen === 0) runningStart = isoDate;
        runningLen += 1;
        if (runningLen >= longestStreak) {
          longestStreak = runningLen;
          longestStreakStart = runningStart;
          longestStreakEnd = isoDate;
        }
      } else {
        runningLen = 0;
        runningStart = null;
      }

      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    const todayDay = streakDays[streakDays.length - 1];
    const yesterdayDay = streakDays.length >= 2 ? streakDays[streakDays.length - 2] : null;
    const activeToday = Boolean(todayDay && todayDay.count > 0);
    let currentStreak = 0;
    let currentStreakStart: string | null = null;
    let currentStreakEnd: string | null = null;

    let streakAnchorIdx = -1;
    if (todayDay && todayDay.count > 0) {
      streakAnchorIdx = streakDays.length - 1;
    } else if (yesterdayDay && yesterdayDay.count > 0) {
      streakAnchorIdx = streakDays.length - 2;
    }

    if (streakAnchorIdx >= 0) {
      currentStreakEnd = streakDays[streakAnchorIdx].date;
      for (let idx = streakAnchorIdx; idx >= 0; idx--) {
        if (streakDays[idx].count > 0) {
          currentStreak += 1;
          currentStreakStart = streakDays[idx].date;
        } else {
          break;
        }
      }
    }

    const dailyStreak = {
      totalActions: totalYearActions,
      activeDays: activeDaysCount,
      startDate: streakDays[0]?.date || '',
      endDate: streakDays[streakDays.length - 1]?.date || '',
      longestStreak,
      longestStreakStart,
      longestStreakEnd,
      currentStreak,
      currentStreakStart,
      currentStreakEnd,
      activeToday,
      days: streakDays,
    };

    // Quiz performance timeline & learning growth from real records
    const quizPerformance = Array.from(quizzesByDate.entries()).map(([date, stat]) => ({
      date: date.slice(5),
      accuracy: Math.round((stat.correct / stat.total) * 100),
      attempts: stat.total,
    }));

    let cumulativeRight = 0;
    let cumulativeTotal = 0;
    const learningGrowth = Array.from(quizzesByDate.entries()).map(([date, stat]) => {
      cumulativeRight += stat.correct;
      cumulativeTotal += stat.total;
      const accuracy = Math.round((cumulativeRight / cumulativeTotal) * 100);
      return {
        date,
        label: date.slice(5),
        masteryIndex: Math.min(100, Math.round(accuracy * 0.7 + Math.min(30, cumulativeTotal * 3))),
        accuracy,
      };
    });

    // Concept mastery with strict transparent evidence thresholds
    const conceptRows = Array.from(store.conceptProgress.values())
      .filter((c) => c.student_id === studentId)
      .sort((a, b) => b.last_practiced_at.localeCompare(a.last_practiced_at));

    const conceptProgress = conceptRows.map((c) => {
      const accuracy =
        c.evidence_count > 0 ? Math.round((c.correct_count / c.evidence_count) * 100) : 0;
      let masteryState:
        | 'insufficient_evidence'
        | 'developing'
        | 'proficient'
        | 'mastered' = 'insufficient_evidence';

      if (c.evidence_count < 2) {
        masteryState = 'insufficient_evidence';
      } else if (c.evidence_count >= 3 && accuracy >= 80) {
        masteryState = 'mastered';
      } else if (accuracy >= 60) {
        masteryState = 'proficient';
      } else {
        masteryState = 'developing';
      }

      return {
        conceptId: c.concept_id,
        conceptLabel: c.concept_label,
        evidenceCount: c.evidence_count,
        correctCount: c.correct_count,
        accuracy,
        masteryState,
        lastPracticedAt: c.last_practiced_at,
      };
    });

    // Mistake trends
    const trendMap = new Map<
      string,
      { concept_id: string; likely_concept: string; total_count: number; fixed_count: number }
    >();
    for (const m of studentMistakes) {
      const key = `${m.concept_id}:${m.likely_concept}`;
      const entry = trendMap.get(key) || {
        concept_id: m.concept_id,
        likely_concept: m.likely_concept,
        total_count: 0,
        fixed_count: 0,
      };
      entry.total_count += 1;
      if (m.retried_and_fixed === 1) entry.fixed_count += 1;
      trendMap.set(key, entry);
    }
    const mistakeTrendRows = Array.from(trendMap.values()).sort(
      (a, b) => b.total_count - a.total_count
    );

    const mistakeTrends = mistakeTrendRows.map((m) => ({
      conceptId: m.concept_id,
      conceptLabel: m.likely_concept,
      totalCount: m.total_count,
      fixedCount: m.fixed_count,
      recentTrend:
        m.fixed_count > 0 && m.fixed_count >= Math.ceil(m.total_count / 2)
          ? ('improving' as const)
          : m.total_count >= 2
          ? ('recurring' as const)
          : ('new' as const),
    }));

    // Evidence-based AI recommendation
    const weakestConcept = [...conceptProgress]
      .filter((c) => c.evidenceCount >= 1 && c.accuracy < 75)
      .sort((a, b) => a.accuracy - b.accuracy)[0];

    const unfixedMistake = [...studentMistakes]
      .filter((m) => m.retried_and_fixed === 0)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];

    let aiRecommendation: {
      title: string;
      reason: string;
      actionLabel: string;
      targetView: 'studio' | 'mentor' | 'practice';
      topicPrompt?: string;
    };

    if (unfixedMistake) {
      aiRecommendation = {
        title: `Revisit ${unfixedMistake.likely_concept}`,
        reason: `You have an unfixed ${unfixedMistake.language.toUpperCase()} error tied to ${unfixedMistake.likely_concept}. Retry fixing it in Code Studio to lock in the concept.`,
        actionLabel: 'Open Code Studio',
        targetView: 'studio',
      };
    } else if (weakestConcept) {
      aiRecommendation = {
        title: `Strengthen ${weakestConcept.conceptLabel}`,
        reason: `Your recorded accuracy on ${weakestConcept.conceptLabel} is ${weakestConcept.accuracy}% across ${weakestConcept.evidenceCount} check(s). A short guided lesson can close the gap.`,
        actionLabel: 'Ask AI Mentor',
        targetView: 'mentor',
        topicPrompt: `Teach me ${weakestConcept.conceptLabel} with examples and exercises`,
      };
    } else if (totalCodeRuns === 0) {
      aiRecommendation = {
        title: 'Run Your First Program',
        reason:
          'Start in Code Studio by executing the starter program to see AST diagnostics, real-life analogies, and targeted checks in action.',
        actionLabel: 'Open Code Studio',
        targetView: 'studio',
      };
    } else {
      aiRecommendation = {
        title: 'Test Yourself with a Coding Challenge',
        reason:
          'Your recent practice accuracy is solid. Verify your understanding by solving a coding challenge against real test cases.',
        actionLabel: 'Start Challenge',
        targetView: 'practice',
      };
    }

    res.json({
      learningProgressPercent,
      completedMilestones,
      totalMilestones,
      problemsAttempted: attemptedChallenges,
      problemsSolved: solvedChallenges,
      solveRatePercent:
        attemptedChallenges > 0
          ? Math.round((solvedChallenges / attemptedChallenges) * 100)
          : 0,
      totalCodeRuns,
      mistakesFixed,
      totalMistakes,
      weeklyActivity,
      dailyStreak,
      learningGrowth,
      quizPerformance,
      mistakeTrends,
      conceptProgress,
      activePath,
      aiRecommendation,
    });
  });

  app.get('/api/mistakes', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const rows = store.mistakeRecords
      .filter((m) => m.student_id === studentId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 50);

    res.json({
      mistakes: rows.map((r) => ({
        id: r.id,
        runId: r.run_id,
        language: r.language as ProgrammingLanguage,
        sourceCode: r.source_code,
        stderr: r.stderr,
        category: r.category,
        likelyConcept: r.likely_concept,
        conceptId: r.concept_id,
        confidence: r.confidence as 'high' | 'moderate' | 'exploratory',
        observedIssue: r.observed_issue,
        whyItHappened: r.why_it_happened,
        analogy: r.analogy,
        hint: r.hint,
        clarifyingQuestion: r.clarifying_question,
        targetedQuestion: JSON.parse(r.question_json),
        quizAnswered: Boolean(r.quiz_answered),
        quizCorrect: r.quiz_correct === null ? null : Boolean(r.quiz_correct),
        retriedAndFixed: Boolean(r.retried_and_fixed),
        createdAt: r.created_at,
      })),
    });
  });

  // ==========================================
  // Notifications
  // ==========================================
  app.get('/api/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = req.studentId!;
    const rows = store.notifications
      .filter((n) => n.student_id === studentId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, 50);

    res.json({
      notifications: rows.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        message: n.message,
        actionView: n.action_view,
        isRead: Boolean(n.is_read),
        createdAt: n.created_at,
      })),
    });
  });

  app.post('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
    const notif = store.notifications.find(
      (n) => n.id === req.params.id && n.student_id === req.studentId!
    );
    if (notif) notif.is_read = 1;
    res.json({ ok: true });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res) => {
    for (const n of store.notifications) {
      if (n.student_id === req.studentId!) n.is_read = 1;
    }
    res.json({ ok: true });
  });

  // ==========================================
  // Start HTTP Server Immediately & Mount Vite
  // ==========================================
  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Beyond Syntax server listening on http://localhost:${PORT}`);
  });

  if (process.env.NODE_ENV !== 'production') {
    let viteMiddleware: Awaited<ReturnType<typeof createViteServer>>['middlewares'] | null = null;
    const viteReady = createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    }).then((vite) => {
      viteMiddleware = vite.middlewares;
      return vite;
    });

    app.use(async (req, res, next) => {
      try {
        if (!viteMiddleware) {
          await viteReady;
        }
        viteMiddleware!(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }
}

startServer();
