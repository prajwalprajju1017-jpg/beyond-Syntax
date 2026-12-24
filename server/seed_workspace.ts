import crypto from 'node:crypto';
import { store } from './store.ts';

function daysAgoIso(daysAgo: number, hourOffset = 10): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  d.setUTCHours(hourOffset, 15, 0, 0);
  return d.toISOString();
}

export function seedStudentWorkspaceData(studentId: string): void {
  const existingRuns = store.codeRuns.filter((r) => r.student_id === studentId).length;
  if (existingRuns > 0) return;

  const student = store.students.get(studentId);
  if (student) {
    student.learning_goal = 'Build strong Python & algorithmic problem-solving habits';
    student.preferred_language = 'English';
    student.enabled_languages = '["python","javascript","c","cpp","java"]';
    student.skill_level = 'intermediate';
    student.onboarding_completed = 1;
  }

  // 1. Code Runs across recent days (populates Daily Streak, Weekly Activity, and Mistake History)
  const runSchedule = [
    { daysAgo: 0, lang: 'python', status: 'success', code: 'nums = [12, 24, 36]\nprint(nums[-1])\n', stdout: '36\n', stderr: '' },
    { daysAgo: 0, lang: 'python', status: 'success', code: 'def greet(name):\n    return f"Hello, {name}"\nprint(greet("Aarav"))\n', stdout: 'Hello, Aarav\n', stderr: '' },
    { daysAgo: 1, lang: 'javascript', status: 'runtime_error', code: 'const user = null;\nconsole.log(user.name);\n', stdout: '', stderr: "TypeError: Cannot read properties of null (reading 'name')" },
    { daysAgo: 2, lang: 'python', status: 'success', code: 'for i in range(5):\n    print(i * 2)\n', stdout: '0\n2\n4\n6\n8\n', stderr: '' },
    { daysAgo: 3, lang: 'python', status: 'runtime_error', code: 'scores = [85, 90, 78]\nprint(scores[3])\n', stdout: '', stderr: 'IndexError: list index out of range' },
    { daysAgo: 4, lang: 'python', status: 'success', code: 'scores = [85, 90, 78]\nprint(scores[len(scores) - 1])\n', stdout: '78\n', stderr: '' },
    { daysAgo: 5, lang: 'javascript', status: 'success', code: 'const arr = [4, 8, 15];\nconsole.log(arr.reduce((a, b) => a + b, 0));\n', stdout: '27\n', stderr: '' },
    { daysAgo: 6, lang: 'python', status: 'compile_error', code: 'if True\n    print("ready")\n', stdout: '', stderr: "SyntaxError: expected ':'" },
    { daysAgo: 9, lang: 'python', status: 'success', code: 'print(sum([1, 2, 3, 4]))\n', stdout: '10\n', stderr: '' },
    { daysAgo: 10, lang: 'python', status: 'success', code: 'print(len("BeyondSyntax"))\n', stdout: '12\n', stderr: '' },
    { daysAgo: 11, lang: 'python', status: 'success', code: 'vals = [3, 6, 9]\nprint(vals[0])\n', stdout: '3\n', stderr: '' },
    { daysAgo: 12, lang: 'python', status: 'success', code: 'x = int("42")\nprint(x + 8)\n', stdout: '50\n', stderr: '' },
    { daysAgo: 13, lang: 'python', status: 'success', code: 'print("Loop check passed")\n', stdout: 'Loop check passed\n', stderr: '' },
    { daysAgo: 14, lang: 'python', status: 'success', code: 'print(max([10, 40, 25]))\n', stdout: '40\n', stderr: '' },
    { daysAgo: 15, lang: 'javascript', status: 'success', code: 'console.log([1, 2, 3].length);\n', stdout: '3\n', stderr: '' },
    { daysAgo: 16, lang: 'python', status: 'success', code: 'print("Day 16 practice")\n', stdout: 'Day 16 practice\n', stderr: '' },
    { daysAgo: 17, lang: 'python', status: 'success', code: 'print("Day 17 practice")\n', stdout: 'Day 17 practice\n', stderr: '' },
    { daysAgo: 21, lang: 'python', status: 'success', code: 'print(2 ** 5)\n', stdout: '32\n', stderr: '' },
    { daysAgo: 24, lang: 'python', status: 'success', code: 'print("Warmup complete")\n', stdout: 'Warmup complete\n', stderr: '' },
    { daysAgo: 28, lang: 'python', status: 'success', code: 'print("Initial check")\n', stdout: 'Initial check\n', stderr: '' },
  ];

  const insertedRunIds: Record<number, string> = {};
  for (let idx = 0; idx < runSchedule.length; idx++) {
    const r = runSchedule[idx];
    const runId = crypto.randomUUID();
    insertedRunIds[idx] = runId;
    store.codeRuns.push({
      id: runId,
      student_id: studentId,
      language: r.lang,
      source_code: r.code,
      stdin: '',
      status: r.status,
      stdout: r.stdout,
      stderr: r.stderr,
      exit_code: r.status === 'success' ? 0 : 1,
      duration_ms: 240 + idx * 18,
      diagnostics_json: '[]',
      created_at: daysAgoIso(r.daysAgo, 11 + (idx % 5)),
    });
  }

  // 2. Mistake Records (2 resolved, 1 open)
  const mistakes = [
    {
      runIdx: 4,
      lang: 'python',
      code: 'scores = [85, 90, 78]\nprint(scores[3])\n',
      stderr: 'IndexError: list index out of range',
      category: 'Index Out of Bounds',
      concept: 'Zero-Based Indexing',
      conceptId: 'zero_based_indexing',
      observed: 'Accessed index 3 on a 3-element Python list.',
      why: 'Lists start at index 0, so a 3-item list has valid indices 0, 1, and 2.',
      analogy: 'Think of 3 lockers numbered 0, 1, and 2 — locker 3 does not exist.',
      hint: 'Use len(scores) - 1 or negative index -1 to access the last item.',
      question: 'Which index accesses the last element of a 4-item list `nums`?',
      options: ['nums[4]', 'nums[3]', 'nums[len(nums)]', 'nums[0]'],
      correctIndex: 1,
      explanation: 'Zero-based indexing means the last element of a 4-item list is at index 3.',
      quizAnswered: 1,
      quizCorrect: 1,
      fixed: 1,
      daysAgo: 3,
    },
    {
      runIdx: 7,
      lang: 'python',
      code: 'if True\n    print("ready")\n',
      stderr: "SyntaxError: expected ':'",
      category: 'Syntax Error',
      concept: 'Syntax Blocks & Colons',
      conceptId: 'syntax_blocks',
      observed: 'Missing colon at the end of an if-statement header on line 1.',
      why: 'Python uses a trailing colon (:) to open an indented code block.',
      analogy: 'A colon acts like a signpost saying "the instructions inside this condition start next".',
      hint: 'Add `:` right after `if True`.',
      question: 'Which Python statement opens a block correctly?',
      options: ['if x > 0', 'if x > 0:', 'if (x > 0) {', 'if x > 0 then'],
      correctIndex: 1,
      explanation: 'Python requires a colon at the end of compound statement headers.',
      quizAnswered: 1,
      quizCorrect: 1,
      fixed: 1,
      daysAgo: 6,
    },
    {
      runIdx: 2,
      lang: 'javascript',
      code: 'const user = null;\nconsole.log(user.name);\n',
      stderr: "TypeError: Cannot read properties of null (reading 'name')",
      category: 'Null Reference',
      concept: 'Null Guards & Defensive Checks',
      conceptId: 'null_reference',
      observed: 'Attempted to read `.name` on a variable holding `null`.',
      why: '`null` represents the intentional absence of an object, so property lookup throws a TypeError.',
      analogy: 'Trying to open a drawer in an empty slot where no cabinet was placed yet.',
      hint: 'Check `if (user)` or use optional chaining `user?.name`.',
      question: 'Which expression safely avoids throwing when `user` may be `null`?',
      options: ['user.name', 'user?.name', 'user->name', 'user[name]'],
      correctIndex: 1,
      explanation: 'Optional chaining (`?.`) short-circuits to `undefined` when the left side is nullish.',
      quizAnswered: 1,
      quizCorrect: 0,
      fixed: 0,
      daysAgo: 1,
    },
  ];

  for (const m of mistakes) {
    const tq = {
      conceptId: m.conceptId,
      conceptLabel: m.concept,
      question: m.question,
      options: m.options,
      correctIndex: m.correctIndex,
      explanation: m.explanation,
    };
    store.mistakeRecords.push({
      id: crypto.randomUUID(),
      student_id: studentId,
      run_id: insertedRunIds[m.runIdx],
      language: m.lang,
      source_code: m.code,
      stderr: m.stderr,
      category: m.category,
      likely_concept: m.concept,
      concept_id: m.conceptId,
      confidence: 'high',
      observed_issue: m.observed,
      why_it_happened: m.why,
      analogy: m.analogy,
      visual_trace_json: '[]',
      hint: m.hint,
      clarifying_question: null,
      question_json: JSON.stringify(tq),
      quiz_answered: m.quizAnswered,
      quiz_correct: m.quizCorrect,
      retried_and_fixed: m.fixed,
      created_at: daysAgoIso(m.daysAgo, 14),
    });
  }

  // 3. Quiz Attempts & Concept Progress
  const quizLogs = [
    { conceptId: 'zero_based_indexing', label: 'Zero-Based Indexing', correct: 1, daysAgo: 5 },
    { conceptId: 'zero_based_indexing', label: 'Zero-Based Indexing', correct: 1, daysAgo: 3 },
    { conceptId: 'zero_based_indexing', label: 'Zero-Based Indexing', correct: 1, daysAgo: 1 },
    { conceptId: 'loop_bounds', label: 'Loop Bounds & Range', correct: 1, daysAgo: 4 },
    { conceptId: 'loop_bounds', label: 'Loop Bounds & Range', correct: 0, daysAgo: 3 },
    { conceptId: 'loop_bounds', label: 'Loop Bounds & Range', correct: 1, daysAgo: 2 },
    { conceptId: 'loop_bounds', label: 'Loop Bounds & Range', correct: 1, daysAgo: 0 },
    { conceptId: 'functions_scope', label: 'Functions & Scope', correct: 1, daysAgo: 2 },
    { conceptId: 'functions_scope', label: 'Functions & Scope', correct: 1, daysAgo: 1 },
    { conceptId: 'functions_scope', label: 'Functions & Scope', correct: 1, daysAgo: 0 },
    { conceptId: 'type_conversion', label: 'Input & Type Conversion', correct: 1, daysAgo: 4 },
    { conceptId: 'type_conversion', label: 'Input & Type Conversion', correct: 0, daysAgo: 2 },
    { conceptId: 'type_conversion', label: 'Input & Type Conversion', correct: 1, daysAgo: 1 },
    { conceptId: 'null_reference', label: 'Null Guards & Defensive Checks', correct: 0, daysAgo: 1 },
    { conceptId: 'null_reference', label: 'Null Guards & Defensive Checks', correct: 1, daysAgo: 0 },
  ];

  const agg = new Map<string, { label: string; total: number; correct: number; lastDate: string }>();
  for (const q of quizLogs) {
    const dt = daysAgoIso(q.daysAgo, 16);
    store.quizAttempts.push({
      id: crypto.randomUUID(),
      student_id: studentId,
      source_type: 'topic',
      related_id: 'curated',
      concept_id: q.conceptId,
      question: `Check on ${q.label}`,
      selected_index: q.correct ? 1 : 0,
      correct_index: 1,
      is_correct: q.correct,
      explanation: 'Concept verified.',
      created_at: dt,
    });
    const cur = agg.get(q.conceptId) || { label: q.label, total: 0, correct: 0, lastDate: dt };
    cur.total += 1;
    cur.correct += q.correct;
    if (dt > cur.lastDate) cur.lastDate = dt;
    agg.set(q.conceptId, cur);
  }

  for (const [conceptId, stat] of agg.entries()) {
    store.conceptProgress.set(`${studentId}:${conceptId}`, {
      student_id: studentId,
      concept_id: conceptId,
      concept_label: stat.label,
      evidence_count: stat.total,
      correct_count: stat.correct,
      last_practiced_at: stat.lastDate,
    });
  }

  // 4. Practice Attempts (2 solved challenges + 1 attempted)
  const practiceSeeds = [
    {
      problemId: 'sum-positive-nums',
      title: 'Sum of Positive Integers',
      conceptId: 'loop_bounds',
      passed: 1,
      daysAgo: 2,
    },
    {
      problemId: 'safe-last-element',
      title: 'Last Valid Element',
      conceptId: 'zero_based_indexing',
      passed: 1,
      daysAgo: 1,
    },
    {
      problemId: 'factorial-function',
      title: 'Iterative Factorial Function',
      conceptId: 'functions_iteration',
      passed: 0,
      daysAgo: 0,
    },
  ];
  for (const p of practiceSeeds) {
    store.practiceAttempts.push({
      id: crypto.randomUUID(),
      student_id: studentId,
      problem_id: p.problemId,
      problem_title: p.title,
      concept_id: p.conceptId,
      language: 'python',
      source_code: '# solution code',
      passed_tests: p.passed ? 3 : 1,
      total_tests: 3,
      passed: p.passed,
      duration_ms: 310,
      created_at: daysAgoIso(p.daysAgo, 15),
    });
  }

  // 5. Learning Path & 5 Steps (3 completed, 1 current, 1 locked)
  const pathId = crypto.randomUUID();
  const pathCreated = daysAgoIso(5, 9);
  store.learningPaths.set(pathId, {
    id: pathId,
    student_id: studentId,
    title: 'Python Fundamentals & Clean Thinking',
    target_topic: 'Python core concepts',
    language: 'python',
    explanation_language: 'English',
    status: 'active',
    current_step_index: 3,
    created_at: pathCreated,
    updated_at: daysAgoIso(0, 12),
  });

  const steps = [
    {
      seq: 1,
      topic: 'Variables & Input Types',
      activity: 'Convert user input strings before doing math',
      explanation: 'Python variables bind dynamically to values. Because input() always returns a string (str), wrap it with int() or float() before performing arithmetic.',
      code: 'age = int(input("Age: "))\nprint("Next year:", age + 1)',
      analogy: 'Like reading a number written on a label and converting it into countable tokens before adding.',
      q: 'What type does input() return before conversion?',
      opts: ['int', 'str', 'float', 'list'],
      correct: 1,
      exp: 'input() always returns a string in Python 3.',
      status: 'completed' as const,
    },
    {
      seq: 2,
      topic: 'Zero-Based Indexing',
      activity: 'Access list elements safely within [0, len(arr) - 1]',
      explanation: 'Python sequences count positions starting from 0. Accessing index len(arr) triggers an IndexError because the final slot is at len(arr) - 1.',
      code: 'nums = [10, 20, 30]\nprint(nums[0], nums[-1])',
      analogy: 'Think of apartment floors in Europe where the ground floor is 0.',
      q: 'Which index refers to the first item of a list?',
      opts: ['1', '0', '-1', 'len(list)'],
      correct: 1,
      exp: 'Zero-based indexing starts at index 0.',
      status: 'completed' as const,
    },
    {
      seq: 3,
      topic: 'Loop Bounds & Range',
      activity: 'Use range(start, stop) without off-by-one bugs',
      explanation: 'range(n) generates integers from 0 up to n - 1. Iterating with range(len(items)) visits every valid index without overflowing.',
      code: 'items = ["a", "b", "c"]\nfor i in range(len(items)):\n    print(i, items[i])',
      analogy: 'A bus route stopping at stations 0, 1, and 2 before terminating at station 3.',
      q: 'What numbers does range(1, 4) yield?',
      opts: ['1, 2, 3, 4', '1, 2, 3', '0, 1, 2, 3', '2, 3, 4'],
      correct: 1,
      exp: 'range(start, stop) excludes the stop value.',
      status: 'completed' as const,
    },
    {
      seq: 4,
      topic: 'Functions & Return Values',
      activity: 'Return computed results instead of only printing them',
      explanation: 'Functions package reusable logic. Returning a value with `return` lets callers store or combine results, whereas forgetting `return` yields `None`.',
      code: 'def square(x):\n    return x * x\n\nresult = square(5)\nprint(result)',
      analogy: 'A kitchen appliance that hands back a finished dish rather than only displaying a picture of it.',
      q: 'What does a Python function return if it has no `return` statement?',
      opts: ['0', 'False', 'None', 'Raises an error'],
      correct: 2,
      exp: 'Functions without an explicit return statement return None.',
      status: 'current' as const,
    },
    {
      seq: 5,
      topic: 'Dictionaries & Frequency Maps',
      activity: 'Count occurrences cleanly with dict.get()',
      explanation: 'Dictionaries map unique keys to values in O(1) average time. Using `counts.get(k, 0) + 1` avoids KeyError when encountering a new key.',
      code: 'counts = {}\nfor ch in "code":\n    counts[ch] = counts.get(ch, 0) + 1\nprint(counts)',
      analogy: 'Labeled cubbies where each unique word has its own tally counter.',
      q: 'Why use counts.get(key, 0) instead of counts[key]?',
      opts: ['It sorts the dictionary', 'It avoids KeyError when key is missing', 'It deletes the key', 'It converts keys to integers'],
      correct: 1,
      exp: 'dict.get(key, default) returns the default value when key is absent.',
      status: 'locked' as const,
    },
  ];

  for (const s of steps) {
    const stepId = crypto.randomUUID();
    store.learningPathSteps.set(stepId, {
      id: stepId,
      path_id: pathId,
      sequence: s.seq,
      topic: s.topic,
      activity: s.activity,
      explanation: s.explanation,
      code_example: s.code,
      analogy: s.analogy,
      check_question: s.q,
      check_options: JSON.stringify(s.opts),
      check_correct_index: s.correct,
      check_explanation: s.exp,
      status: s.status,
      attempts: s.status === 'completed' ? 1 : 0,
      last_answer_correct: s.status === 'completed' ? 1 : null,
    });
  }

  // 6. Mentor Messages
  const mentorMsgs: Array<{ role: 'student' | 'mentor'; content: string; daysAgo: number }> = [
    { role: 'student', content: 'Why did scores[3] give an IndexError when my list has 3 items?', daysAgo: 3 },
    {
      role: 'mentor',
      content: 'Great question! Python lists use zero-based indexing, so 3 items sit at indices 0, 1, and 2. Index 3 looks for a 4th slot that is not there. Try `scores[-1]` or `scores[len(scores) - 1]` to read the last item safely.',
      daysAgo: 3,
    },
    { role: 'student', content: 'Got it! What should I focus on next in my Python learning path?', daysAgo: 1 },
    {
      role: 'mentor',
      content: 'You have mastered Zero-Based Indexing and completed Step 3 on Loop Bounds. Next up is Step 4: Functions & Return Values — try writing a small function that returns a calculation instead of just printing it.',
      daysAgo: 1,
    },
  ];
  for (const msg of mentorMsgs) {
    store.mentorMessages.push({
      id: crypto.randomUUID(),
      student_id: studentId,
      path_id: pathId,
      role: msg.role,
      content: msg.content,
      created_at: daysAgoIso(msg.daysAgo, 17),
    });
  }

  // 7. Notifications
  const notifications = [
    {
      type: 'milestone',
      title: '7-Day Learning Streak Active',
      message: 'You logged coding and quiz activity every day this week. Keep your streak going!',
      actionView: 'dashboard',
      isRead: 0,
      daysAgo: 0,
    },
    {
      type: 'challenge',
      title: 'Step 4 Unlocked: Functions & Return Values',
      message: 'Continue your Python Fundamentals & Clean Thinking learning path.',
      actionView: 'learning-path',
      isRead: 0,
      daysAgo: 1,
    },
    {
      type: 'ai_tip',
      title: 'Review Null Guards in JavaScript',
      message: 'You hit a TypeError reading a property on null. Try solving it with optional chaining (?.) in Code Studio.',
      actionView: 'studio',
      isRead: 1,
      daysAgo: 1,
    },
  ];
  for (const n of notifications) {
    store.notifications.push({
      id: crypto.randomUUID(),
      student_id: studentId,
      type: n.type,
      title: n.title,
      message: n.message,
      action_view: n.actionView,
      is_read: n.isRead,
      created_at: daysAgoIso(n.daysAgo, 18),
    });
  }
}
