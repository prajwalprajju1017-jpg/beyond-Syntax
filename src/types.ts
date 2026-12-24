export type ExplanationLanguage =
  | 'English'
  | 'Kannada'
  | 'Hindi'
  | 'Telugu'
  | 'Tamil'
  | 'Malayalam'
  | 'Bengali';

export const EXPLANATION_LANGUAGES: {
  id: ExplanationLanguage;
  label: string;
  nativeLabel: string;
}[] = [
  { id: 'English', label: 'English', nativeLabel: 'English' },
  { id: 'Kannada', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ' },
  { id: 'Hindi', label: 'Hindi', nativeLabel: 'हिन्दी' },
  { id: 'Telugu', label: 'Telugu', nativeLabel: 'తెలుగు' },
  { id: 'Tamil', label: 'Tamil', nativeLabel: 'தமிழ்' },
  { id: 'Malayalam', label: 'Malayalam', nativeLabel: 'മലയാളം' },
  { id: 'Bengali', label: 'Bengali', nativeLabel: 'বাংলা' },
];

export type ProgrammingLanguage = 'python' | 'javascript' | 'c' | 'cpp' | 'java';

export const PROGRAMMING_LANGUAGES: {
  id: ProgrammingLanguage;
  label: string;
  runtime: string;
  extension: string;
}[] = [
  { id: 'python', label: 'Python', runtime: 'Python 3 + AST', extension: 'py' },
  { id: 'javascript', label: 'JavaScript', runtime: 'Node.js', extension: 'js' },
  { id: 'c', label: 'C', runtime: 'GCC C17', extension: 'c' },
  { id: 'cpp', label: 'C++', runtime: 'G++ C++20', extension: 'cpp' },
  { id: 'java', label: 'Java', runtime: 'JDK javac / java', extension: 'java' },
];

export interface RuntimeStatusInfo {
  language: ProgrammingLanguage;
  label: string;
  available: boolean;
  verified: boolean;
  version: string | null;
  executablePath: string | null;
  installCommand: string | null;
  installGuide: string | null;
}

export type SkillLevel = 'beginner' | 'intermediate' | 'advanced';
export type AppearanceMode = 'dark' | 'light' | 'system';
export type MentorDetail = 'concise' | 'balanced' | 'detailed';

export type AppView =
  | 'dashboard'
  | 'studio'
  | 'learning-path'
  | 'mentor'
  | 'practice'
  | 'progress'
  | 'notifications'
  | 'settings';

export interface StudentProfile {
  id: string;
  email: string;
  displayName: string;
  institutionName?: string;
  courseStream?: string;
  academicYear?: string;
  cityLocation?: string;
  learningGoal: string;
  preferredLanguage: ExplanationLanguage;
  enabledLanguages: ProgrammingLanguage[];
  skillLevel: SkillLevel;
  appearance: AppearanceMode;
  mentorDetail: MentorDetail;
  mentorDifficulty: SkillLevel;
  notifyReminders: boolean;
  notifyChallenges: boolean;
  notifyAiTips: boolean;
  onboardingCompleted: boolean;
  createdAt: string;
}

export interface StaticDiagnostic {
  line: number | null;
  column: number | null;
  type: string;
  message: string;
  severity: 'error' | 'warning' | 'info';
}

export interface SyntaxSuggestionAlternative {
  replacement: string;
  confidence: number;
  reason: string;
}

export interface SyntaxIssueReport {
  id: string;
  category: 'Syntax Error' | 'Indentation Error' | 'Keyword Typo' | 'Structural Syntax';
  source: 'python_parser' | 'contextual_analyzer';
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  parserMessage: string;
  codeLine: string;
  incorrectToken: string;
  suggestedCorrection: string | null;
  confidence: number;
  confidenceLabel: 'high' | 'moderate' | 'uncertain';
  explanation: string;
  alternatives: SyntaxSuggestionAlternative[];
  hasQuickFix: boolean;
}

export interface SyntaxCheckResult {
  valid: boolean;
  issues: SyntaxIssueReport[];
  astSummary: string;
}

export interface SyntaxAiExplanationBlock {
  language: ExplanationLanguage;
  summary: string;
  whyParserFailed: string;
  whyFixWorks: string;
}

export interface QuickFixProposal {
  title: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  beforeCode: string;
  afterCode: string;
  replacementText: string;
}

export interface UniversalDiagnosticAlternative {
  replacement: string;
  confidence: number;
  reason: string;
  quickFix?: QuickFixProposal | null;
}

export interface UniversalDiagnostic {
  id: string;
  errorType: string;
  category: string;
  severity: 'error' | 'potential_issue' | 'warning' | 'suggestion';
  priority: number;
  source: string;
  line: number | null;
  column: number | null;
  endLine: number | null;
  endColumn: number | null;
  actualEvidence: string;
  codeLine: string;
  incorrectToken: string | null;
  suggestedCorrection: string | null;
  confidence: number | null;
  confidenceLabel: 'high' | 'moderate' | 'uncertain' | null;
  contextualAnalysis: string;
  alternatives: UniversalDiagnosticAlternative[];
  quickFix: QuickFixProposal | null;
  technicalDetails: string;
  actualOutput?: string | null;
  expectedOutput?: string | null;
  actualBehaviour?: string | null;
  expectedBehaviour?: string | null;
  statusBadge?: string | null;
}

export interface AnalysisStatusSet {
  syntax: { status: 'clean' | 'error'; label: string };
  runtime: {
    status: 'not_run' | 'passed' | 'error' | 'timeout' | 'missing_runtime';
    label: string;
  };
  logical: {
    status: 'verified' | 'confirmed_error' | 'potential_issue' | 'not_verified';
    label: string;
    reason?: string;
  };
}

export interface ExecutedLogicalTestResult {
  label: string;
  category: string;
  stdin: string;
  expectedOutput: string;
  actualOutput: string;
  status: string;
  passed: boolean;
}

export interface DiagnosticReportSummary {
  totalDiagnostics: number;
  confirmedErrors: number;
  potentialIssues: number;
  warnings: number;
  suggestions: number;
}

export interface UniversalAnalysisResult {
  language: ProgrammingLanguage | string;
  valid: boolean;
  summary: DiagnosticReportSummary;
  analysisStatuses?: AnalysisStatusSet;
  diagnostics: UniversalDiagnostic[];
  astSummary: string;
}

export interface DiagnosticAiExplanationBlock {
  language: ExplanationLanguage;
  whatIsWrong: string;
  whyItHappened: string;
  whatShouldHappenInstead?: string;
  conceptInvolved: string;
  howToFix: string;
  howToAvoid: string;
}

export interface ExecutionResult {
  runId: string;
  language: ProgrammingLanguage;
  status: 'success' | 'compile_error' | 'runtime_error' | 'timeout' | 'missing_runtime';
  stdout: string;
  stderr: string;
  exitCode: number | null;
  durationMs: number;
  diagnostics: StaticDiagnostic[];
  astSummary: string;
  syntaxIssues?: SyntaxIssueReport[];
  universalReport?: UniversalAnalysisResult;
  testResults?: ExecutedLogicalTestResult[];
}

export interface TraceStep {
  stepNumber: number;
  line: number | null;
  stateSummary: string;
  note: string;
}

export interface TargetedQuestion {
  conceptId: string;
  conceptLabel: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface LocalizedExplanationBlock {
  language: ExplanationLanguage;
  conceptLabel: string;
  observedIssue: string;
  whyItHappened: string;
  likelyConceptGap: string;
  clarifyingQuestion: string | null;
  realLifeAnalogy: string;
  hint: string;
}

export interface MistakeDiagnosis {
  mistakeId: string;
  category: string;
  conceptId: string;
  conceptLabel: string;
  confidence: 'high' | 'moderate' | 'exploratory';
  observedIssue: string;
  whyItHappened: string;
  likelyConceptGap: string;
  clarifyingQuestion: string | null;
  realLifeAnalogy: string;
  visualTrace: TraceStep[];
  hint: string;
  targetedQuestion: TargetedQuestion;
  explanationLanguages?: ExplanationLanguage[];
  localizedExplanations?: LocalizedExplanationBlock[];
}

export interface LearningPathStep {
  id: string;
  sequence: number;
  topic: string;
  activity: string;
  explanation: string;
  codeExample: string;
  analogy: string;
  checkQuestion: string;
  checkOptions: string[];
  checkCorrectIndex: number;
  checkExplanation: string;
  status: 'locked' | 'current' | 'completed' | 'needs_review';
  attempts: number;
  lastAnswerCorrect: boolean | null;
}

export interface LearningPath {
  id: string;
  title: string;
  targetTopic: string;
  language: ProgrammingLanguage;
  explanationLanguage: ExplanationLanguage;
  status: 'active' | 'completed';
  currentStepIndex: number;
  steps: LearningPathStep[];
  createdAt: string;
  updatedAt: string;
}

export interface MentorMessage {
  id: string;
  pathId: string | null;
  role: 'student' | 'mentor';
  content: string;
  createdAt: string;
}

export interface MistakeRecordItem {
  id: string;
  runId: string;
  language: ProgrammingLanguage;
  sourceCode: string;
  stderr: string;
  category: string;
  likelyConcept: string;
  conceptId: string;
  confidence: 'high' | 'moderate' | 'exploratory';
  observedIssue: string;
  whyItHappened: string;
  analogy: string;
  hint: string;
  clarifyingQuestion: string | null;
  targetedQuestion: TargetedQuestion;
  quizAnswered: boolean;
  quizCorrect: boolean | null;
  retriedAndFixed: boolean;
  createdAt: string;
}

export interface ConceptProgressItem {
  conceptId: string;
  conceptLabel: string;
  evidenceCount: number;
  correctCount: number;
  accuracy: number;
  masteryState: 'insufficient_evidence' | 'developing' | 'proficient' | 'mastered';
  lastPracticedAt: string;
}

export interface NotificationItem {
  id: string;
  type: 'reminder' | 'challenge' | 'ai_tip' | 'milestone';
  title: string;
  message: string;
  actionView: AppView | null;
  isRead: boolean;
  createdAt: string;
}

export interface CodingChallenge {
  id: string;
  title: string;
  conceptId: string;
  conceptLabel: string;
  difficulty: SkillLevel;
  description: string;
  constraints: string[];
  starterCode: Record<ProgrammingLanguage, string>;
  testCases: {
    label: string;
    stdin: string;
    expectedStdout: string;
  }[];
}

export interface PracticeQuestionItem {
  id: string;
  conceptId: string;
  conceptLabel: string;
  difficulty: SkillLevel;
  question: string;
  codeSnippet?: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface DailyStreakDay {
  date: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
  codeRuns: number;
  quizzes: number;
  practice: number;
  mentorChats: number;
}

export interface DailyStreakSummary {
  totalActions: number;
  activeDays: number;
  startDate: string;
  endDate: string;
  longestStreak: number;
  longestStreakStart: string | null;
  longestStreakEnd: string | null;
  currentStreak: number;
  currentStreakStart: string | null;
  currentStreakEnd: string | null;
  activeToday: boolean;
  days: DailyStreakDay[];
}

export interface DashboardAnalytics {
  learningProgressPercent: number;
  completedMilestones: number;
  totalMilestones: number;
  problemsAttempted: number;
  problemsSolved: number;
  solveRatePercent: number;
  totalCodeRuns: number;
  mistakesFixed: number;
  totalMistakes: number;
  weeklyActivity: {
    day: string;
    date: string;
    sessions: number;
    codeRuns: number;
    quizzes: number;
  }[];
  dailyStreak: DailyStreakSummary;
  learningGrowth: {
    date: string;
    label: string;
    masteryIndex: number;
    accuracy: number;
  }[];
  quizPerformance: {
    date: string;
    accuracy: number;
    attempts: number;
  }[];
  mistakeTrends: {
    conceptId: string;
    conceptLabel: string;
    totalCount: number;
    fixedCount: number;
    recentTrend: 'improving' | 'recurring' | 'new';
  }[];
  conceptProgress: ConceptProgressItem[];
  activePath: LearningPath | null;
  aiRecommendation: {
    title: string;
    reason: string;
    actionLabel: string;
    targetView: AppView;
    topicPrompt?: string;
  };
}

export interface TraceVariableValue {
  name: string;
  type: string;
  value: unknown;
  display: string;
  isSequence?: boolean;
  items?: {
    index: number;
    value: unknown;
    display: string;
    type: string;
  }[];
  length?: number;
  changed?: boolean;
  previousDisplay?: string | null;
  previousType?: string | null;
}

export interface TraceLoopInfo {
  line: number;
  kind: 'for' | 'while';
  iteration: number;
  target?: string | null;
  expression?: string | null;
  conditionEvaluated?: boolean | null;
  completed?: boolean;
}

export interface TraceConditionInfo {
  line: number;
  branchType: 'if' | 'elif' | 'else' | 'while';
  expression: string;
  substitutedExpression: string;
  evaluatedTo: boolean | null;
  executedBranch: string | null;
}

export interface TraceArrayAccessInfo {
  target: string;
  index: number | string | null;
  valueDisplay: string | null;
  inBounds: boolean;
  length: number | null;
  operation: 'read' | 'write' | 'error';
  error?: string | null;
}

export interface TraceCallStackEntry {
  functionName: string;
  line: number | null;
  arguments: Record<string, string>;
  locals: Record<string, TraceVariableValue>;
  returnValue?: string | null;
}

export interface ExecutionTraceFrame {
  step: number;
  line: number | null;
  sourceLineText: string;
  event: 'line' | 'call' | 'return' | 'exception' | 'limit';
  variables: Record<string, TraceVariableValue>;
  changedVariables: string[];
  output: string;
  outputDelta: string;
  status: 'running' | 'completed' | 'runtime_error' | 'syntax_error' | 'timeout' | 'truncated';
  functionName: string;
  callStack: TraceCallStackEntry[];
  loopInfo: TraceLoopInfo | null;
  conditionInfo: TraceConditionInfo | null;
  arrayAccesses: TraceArrayAccessInfo[];
  returnInfo: {
    functionName: string;
    valueDisplay: string;
    valueType: string;
  } | null;
  exception: {
    type: string;
    message: string;
    line: number | null;
    column?: number | null;
  } | null;
  note: string;
}

export interface ExecutionTraceError {
  type: string;
  message: string;
  line: number | null;
  column?: number | null;
}

export interface ExecutionTraceResult {
  trace_id: string;
  language: ProgrammingLanguage;
  status: 'completed' | 'runtime_error' | 'syntax_error' | 'timeout' | 'truncated' | 'missing_runtime';
  total_steps: number;
  frames: ExecutionTraceFrame[];
  final_output: string;
  error: ExecutionTraceError | null;
  duration_ms: number;
  truncated: boolean;
  limit_reason: string | null;
  max_frames: number;
  created_at?: string;
}

export interface ExecutionTraceHistoryItem {
  trace_id: string;
  language: ProgrammingLanguage;
  execution_status: string;
  total_steps: number;
  final_output: string;
  source_code: string;
  error_message: string | null;
  created_at: string;
}

export interface TraceStepExplanationBlock {
  language: ExplanationLanguage;
  whatIsHappening: string;
  whyExecuting: string;
  variableChanges: string;
  outputReason: string;
  whatHappensNext: string;
}

export interface TraceStepExplanationResponse {
  trace_id: string;
  step: number;
  explanations: TraceStepExplanationBlock[];
}

export type TargetedQuestionType =
  | 'multiple_choice'
  | 'predict_output'
  | 'identify_error'
  | 'conceptual'
  | 'code_completion';

export interface TargetedAssessmentQuestion {
  id: string;
  position: number;
  conceptId: string;
  conceptLabel: string;
  questionType: TargetedQuestionType;
  difficulty: SkillLevel;
  question: string;
  codeSnippet: string;
  options: string[];
  hasHint: boolean;
  hint: string;
  answered: boolean;
  submittedIndex: number | null;
  submittedAnswer: string | null;
  isCorrect: boolean | null;
  correctIndex: number | null;
  correctAnswer: string | null;
  explanation: string | null;
  adaptiveExample: string | null;
}

export interface TargetedAssessmentSummary {
  assessmentId: string;
  primaryConceptId: string;
  primaryConceptLabel: string;
  totalQuestions: number;
  correctAnswers: number;
  incorrectAnswers: number;
  scorePercent: number;
  understandingLevel: 'Excellent' | 'Good' | 'Developing' | 'Needs Revision' | string;
  conceptsUnderstood: string[];
  conceptsNeedingRevision: string[];
  recommendedNextPractice: string;
  adaptiveSummary: string;
  completedAt: string;
}

export interface TargetedAssessment {
  assessmentId: string;
  assessmentTitle: string;
  primaryConceptId: string;
  primaryConceptLabel: string;
  conceptsAssessed: string[];
  programmingLanguage: ProgrammingLanguage;
  explanationLanguages: ExplanationLanguage[];
  totalQuestions: number;
  status: 'in_progress' | 'completed';
  questions: TargetedAssessmentQuestion[];
  summary: TargetedAssessmentSummary | null;
}

export interface TargetedQuestionAnswerResponse {
  questionId: string;
  isCorrect: boolean;
  submittedIndex: number | null;
  submittedAnswer: string | null;
  correctIndex: number | null;
  correctAnswer: string | null;
  explanation: string;
  adaptiveExample: string;
  conceptMastery?: {
    conceptId?: string;
    conceptLabel?: string;
    evidenceCount?: number;
    accuracy?: number;
    mastery_score?: number;
  } | null;
}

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

export interface AstTreeNode {
  id: string;
  parentId: string | null;
  type: string;
  kind: 'module' | 'definition' | 'control' | 'statement' | 'expression' | 'symbol';
  label: string;
  depth: number;
  line: number | null;
  endLine: number | null;
  column: number | null;
  endColumn: number | null;
  codeLine: string;
  childCount: number;
}

export interface AstTreeResult {
  valid: boolean;
  error: string | null;
  nodes: AstTreeNode[];
  edges: { from: string; to: string }[];
  totalAstNodes: number;
}

export interface AstLatestResponse {
  hasCode: boolean;
  sourceCode: string;
  language: string;
  runId: string | null;
  createdAt: string | null;
  tree: AstTreeResult;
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
