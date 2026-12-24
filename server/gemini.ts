import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  EXPLANATION_LANGUAGES,
  type ExplanationLanguage,
  type LocalizedExplanationBlock,
  type MentorDetail,
  type MistakeDiagnosis,
  type ProgrammingLanguage,
  type SkillLevel,
  type StaticDiagnostic,
} from '../src/types.ts';

export const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const MODEL_FALLBACK_CHAIN = [
  GEMINI_MODEL,
  'gemini-3.5-flash',
  'gemini-3.6-flash',
  'gemini-4-hydrogen',
] as const;
const PER_MODEL_TIMEOUT_MS = 18_000;

const VALID_EXPLANATION_LANGUAGES = new Set<string>(
  EXPLANATION_LANGUAGES.map((l) => l.id)
);

export function normalizeExplanationLanguages(
  input: unknown,
  fallback: ExplanationLanguage = 'English'
): ExplanationLanguage[] {
  const safeFallback: ExplanationLanguage = VALID_EXPLANATION_LANGUAGES.has(fallback)
    ? fallback
    : 'English';

  if (Array.isArray(input)) {
    const unique: ExplanationLanguage[] = [];
    for (const item of input) {
      if (
        typeof item === 'string' &&
        VALID_EXPLANATION_LANGUAGES.has(item) &&
        !unique.includes(item as ExplanationLanguage)
      ) {
        unique.push(item as ExplanationLanguage);
      }
    }
    if (unique.length > 0) {
      return unique.slice(0, 7);
    }
  }

  if (typeof input === 'string' && VALID_EXPLANATION_LANGUAGES.has(input)) {
    return [input as ExplanationLanguage];
  }

  return [safeFallback];
}

function maskApiKey(apiKey: string): string {
  if (apiKey.length <= 8) return '****';
  return `${apiKey.slice(0, 4)}...${apiKey.slice(-4)}`;
}

export function getGeminiStatus(): {
  configured: boolean;
  model: string;
  maskedKey: string | null;
} {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const configured = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
  return {
    configured,
    model: GEMINI_MODEL,
    maskedKey: configured && apiKey ? maskApiKey(apiKey) : null,
  };
}

function createClientWithKey(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: PER_MODEL_TIMEOUT_MS,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your Gemini API key in Profile & Settings or in .env / .env.local.'
    );
  }
  return createClientWithKey(apiKey);
}

function isRetryableModelError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  const cause = (err as { cause?: { code?: string; message?: string } })?.cause;
  const msg = `${err instanceof Error ? err.message : String(err)} ${cause?.code || ''} ${cause?.message || ''}`;
  return (
    status === 404 ||
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /\b(404|429|500|502|503|504|UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ECONNREFUSED|network|timeout|aborted)\b/i.test(
      msg
    )
  );
}

export async function generateWithFallback(
  ai: GoogleGenAI,
  params: {
    contents: string;
    config?: Record<string, unknown>;
  }
) {
  let lastError: unknown = null;

  for (const model of MODEL_FALLBACK_CHAIN) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: params.contents,
        config: {
          ...(params.config ?? {}),
          httpOptions: {
            timeout: PER_MODEL_TIMEOUT_MS,
          },
        } as never,
      });
      return { response, model };
    } catch (err) {
      lastError = err;
      // If a fallback model rejects thinkingConfig, retry once on that model without thinkingConfig
      const status = (err as { status?: number })?.status;
      const msg = err instanceof Error ? err.message : String(err);
      if (
        status === 400 &&
        params.config &&
        'thinkingConfig' in params.config &&
        /thinking/i.test(msg)
      ) {
        try {
          const { thinkingConfig: _removed, ...restConfig } = params.config;
          const response = await ai.models.generateContent({
            model,
            contents: params.contents,
            config: {
              ...restConfig,
              httpOptions: {
                timeout: PER_MODEL_TIMEOUT_MS,
              },
            } as never,
          });
          return { response, model };
        } catch (retryErr) {
          lastError = retryErr;
          if (!isRetryableModelError(retryErr)) throw retryErr;
          continue;
        }
      }

      if (!isRetryableModelError(err)) {
        throw err;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('All Gemini models are temporarily unavailable. Please try again shortly.');
}

export async function testGeminiConnection(overrideKey?: string): Promise<{
  ok: boolean;
  model: string;
  reply: string;
  maskedKey: string | null;
}> {
  const cleanOverride = overrideKey?.trim();
  const activeKey = cleanOverride || process.env.GEMINI_API_KEY?.trim();
  if (!activeKey || activeKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your Gemini API key in Profile & Settings or in .env / .env.local.'
    );
  }
  const ai = createClientWithKey(activeKey);
  const { response, model } = await generateWithFallback(ai, {
    contents: 'Reply with exactly the single word: connected',
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });
  const reply = response.text?.trim() || 'connected';
  return {
    ok: true,
    model,
    reply,
    maskedKey: maskApiKey(activeKey),
  };
}

function languageInstruction(languages: ExplanationLanguage[]): string {
  const list = languages.join(', ');
  if (languages.length <= 1) {
    const lang = languages[0] || 'English';
    return `Write all natural-language explanations, analogies, hints, clarifying questions, and quiz text in ${lang}. CRITICAL: Keep all programming syntax, keywords, variable/function identifiers, code blocks, and raw error/compiler symbols in their original English/ASCII code form — explain what they mean in ${lang}.`;
  }
  return `The student specifically selected MULTIPLE explanation languages: ${list}. Provide clear, complete natural-language explanations in ALL of these selected languages (${list}) — never skip any selected language. CRITICAL: Keep all programming syntax, keywords, variable/function identifiers, code blocks, and raw error/compiler symbols in their original English/ASCII code form.`;
}

export async function analyzeCodeWithGemini(params: {
  language: ProgrammingLanguage;
  sourceCode: string;
  stdin: string;
  status: string;
  stdout: string;
  stderr: string;
  diagnostics: StaticDiagnostic[];
  astSummary: string;
  explanationLanguage: ExplanationLanguage;
  explanationLanguages?: ExplanationLanguage[];
  skillLevel: SkillLevel;
  detailPreference: MentorDetail;
}): Promise<Omit<MistakeDiagnosis, 'mistakeId'>> {
  const ai = getAiClient();
  const targetLanguages = normalizeExplanationLanguages(
    params.explanationLanguages,
    params.explanationLanguage
  );
  const primaryLang = targetLanguages[0];
  const isMulti = targetLanguages.length > 1;

  const evidenceBundle = {
    programmingLanguage: params.language,
    executionStatus: params.status,
    sourceCode: params.sourceCode.slice(0, 4000),
    stdinProvided: params.stdin ? params.stdin.slice(0, 500) : '(none)',
    stdout: params.stdout.slice(0, 1200),
    stderr: params.stderr.slice(0, 1500),
    staticAndCompilerDiagnostics: params.diagnostics,
    astOrCompilerSummary: params.astSummary,
    requestedExplanationLanguages: targetLanguages,
  };

  const baseProperties: Record<string, unknown> = {
    category: {
      type: Type.STRING,
      description:
        'Short category like Syntax Error, Index Out of Bounds, Type Mismatch, Logic Concept, or Working Program.',
    },
    conceptId: {
      type: Type.STRING,
      description:
        'Snake_case stable concept key like zero_based_indexing, syntax_blocks, loop_bounds, type_conversion, undefined_identifier.',
    },
    conceptLabel: {
      type: Type.STRING,
      description: `Human-readable concept title in ${primaryLang}.`,
    },
    confidence: {
      type: Type.STRING,
      enum: ['high', 'moderate', 'exploratory'],
    },
    observedIssue: {
      type: Type.STRING,
      description: `Concise factual summary of what compiler/runtime/AST evidence showed, written in ${primaryLang}.`,
    },
    whyItHappened: {
      type: Type.STRING,
      description: `Clear beginner-friendly explanation of the underlying programming concept in ${primaryLang}.`,
    },
    likelyConceptGap: {
      type: Type.STRING,
      description: `Careful, non-presumptuous framing of the likely misconception or concept gap in ${primaryLang}.`,
    },
    clarifyingQuestion: {
      type: Type.STRING,
      description: `Short clarifying question in ${primaryLang} if cause/intent is uncertain, or empty string if completely unambiguous.`,
    },
    realLifeAnalogy: {
      type: Type.STRING,
      description: `Relatable everyday analogy explaining the concept in ${primaryLang}.`,
    },
    visualTrace: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          stepNumber: { type: Type.INTEGER },
          line: { type: Type.INTEGER },
          stateSummary: { type: Type.STRING },
          note: { type: Type.STRING },
        },
        required: ['stepNumber', 'stateSummary', 'note'],
      },
    },
    hint: {
      type: Type.STRING,
      description: `Actionable hint in ${primaryLang} helping the student fix the original code themselves without spoiling the full rewrite.`,
    },
    targetedQuestion: {
      type: Type.OBJECT,
      properties: {
        conceptId: { type: Type.STRING },
        conceptLabel: { type: Type.STRING },
        question: { type: Type.STRING },
        options: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
        correctIndex: { type: Type.INTEGER },
        explanation: { type: Type.STRING },
      },
      required: [
        'conceptId',
        'conceptLabel',
        'question',
        'options',
        'correctIndex',
        'explanation',
      ],
    },
  };

  const requiredFields = [
    'category',
    'conceptId',
    'conceptLabel',
    'confidence',
    'observedIssue',
    'whyItHappened',
    'likelyConceptGap',
    'realLifeAnalogy',
    'visualTrace',
    'hint',
    'targetedQuestion',
  ];

  if (isMulti) {
    baseProperties.localizedExplanations = {
      type: Type.ARRAY,
      description: `REQUIRED: Exactly ${targetLanguages.length} localized explanation entries, one for EACH requested language in this exact order: ${targetLanguages.join(', ')}.`,
      items: {
        type: Type.OBJECT,
        properties: {
          language: {
            type: Type.STRING,
            enum: targetLanguages,
          },
          conceptLabel: { type: Type.STRING },
          observedIssue: { type: Type.STRING },
          whyItHappened: { type: Type.STRING },
          likelyConceptGap: { type: Type.STRING },
          clarifyingQuestion: { type: Type.STRING },
          realLifeAnalogy: { type: Type.STRING },
          hint: { type: Type.STRING },
        },
        required: [
          'language',
          'conceptLabel',
          'observedIssue',
          'whyItHappened',
          'likelyConceptGap',
          'realLifeAnalogy',
          'hint',
        ],
      },
    };
    requiredFields.push('localizedExplanations');
  }

  const multiNote = isMulti
    ? `\n7. MULTI-LANGUAGE REQUIREMENT: Populate top-level fields in ${primaryLang}, AND populate localizedExplanations with exactly ${targetLanguages.length} objects — one per language in [${targetLanguages.join(', ')}] — translating conceptLabel, observedIssue, whyItHappened, likelyConceptGap, clarifyingQuestion, realLifeAnalogy, and hint naturally into each language while keeping code symbols in English/ASCII.`
    : '';

  const { response } = await generateWithFallback(ai, {
    contents: `Analyze this student's code run and produce a structured, evidence-grounded concept explanation.\n\nEvidence bundle:\n${JSON.stringify(evidenceBundle, null, 2)}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction: `You are Beyond Syntax's Mistake Analysis & Teaching Engine.
Student level: ${params.skillLevel}. Explanation detail: ${params.detailPreference}.
${languageInstruction(targetLanguages)}

Rules:
1. Ground EVERY claim in the supplied execution output, stderr, AST summary, and diagnostics. Never invent unseen errors.
2. Never claim certainty about what the student was thinking if multiple causes are plausible. Label uncertain causes honestly with confidence ("high" only for explicit syntax/runtime proof like missing ':' or IndexError, "moderate" or "exploratory" when intent is ambiguous) and provide a short clarifyingQuestion when confidence is not "high".
3. Do NOT give away a full rewritten copy-paste solution in the hint or explanation — guide the student to understand the concept and fix their own code.
4. Provide a relatable everyday real-life analogy (e.g., numbered lockers for list indexing, recipe steps for functions).
5. Generate exactly ONE targeted multiple-choice question strictly bound to the detected conceptId (e.g. "zero_based_indexing", "syntax_blocks", "loop_bounds", "variable_scope", "type_conversion", "missing_semicolon", "null_reference", "input_handling", "logic_flow") with 4 clear options and deterministic explanation (in ${primaryLang}).
6. If status is "success" and no error occurred, celebrate the working run, explain the key concept demonstrated in the code, trace its execution, and ask a reinforcing check question on that concept.${multiNote}`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: baseProperties,
        required: requiredFields,
      },
    },
  });

  const raw = JSON.parse(response.text || '{}') as Omit<MistakeDiagnosis, 'mistakeId'>;
  if (
    !raw.targetedQuestion ||
    !Array.isArray(raw.targetedQuestion.options) ||
    raw.targetedQuestion.options.length < 2
  ) {
    throw new Error('AI response validation failed: missing targeted practice question.');
  }
  const safeCorrectIdx = Math.max(
    0,
    Math.min(raw.targetedQuestion.options.length - 1, raw.targetedQuestion.correctIndex ?? 0)
  );

  const normalizedLocalized: LocalizedExplanationBlock[] = isMulti
    ? targetLanguages.map((lang) => {
        const found = (raw.localizedExplanations || []).find(
          (item) => item?.language === lang
        );
        if (found) {
          return {
            ...found,
            language: lang,
            clarifyingQuestion: found.clarifyingQuestion?.trim()
              ? found.clarifyingQuestion.trim()
              : null,
          };
        }
        return {
          language: lang,
          conceptLabel: raw.conceptLabel,
          observedIssue: raw.observedIssue,
          whyItHappened: raw.whyItHappened,
          likelyConceptGap: raw.likelyConceptGap,
          clarifyingQuestion: raw.clarifyingQuestion?.trim()
            ? raw.clarifyingQuestion.trim()
            : null,
          realLifeAnalogy: raw.realLifeAnalogy,
          hint: raw.hint,
        };
      })
    : [
        {
          language: primaryLang,
          conceptLabel: raw.conceptLabel,
          observedIssue: raw.observedIssue,
          whyItHappened: raw.whyItHappened,
          likelyConceptGap: raw.likelyConceptGap,
          clarifyingQuestion: raw.clarifyingQuestion?.trim()
            ? raw.clarifyingQuestion.trim()
            : null,
          realLifeAnalogy: raw.realLifeAnalogy,
          hint: raw.hint,
        },
      ];

  return {
    ...raw,
    clarifyingQuestion: raw.clarifyingQuestion?.trim() ? raw.clarifyingQuestion.trim() : null,
    visualTrace: (raw.visualTrace || []).slice(0, 6),
    targetedQuestion: {
      ...raw.targetedQuestion,
      conceptId: raw.conceptId || raw.targetedQuestion.conceptId,
      conceptLabel: raw.conceptLabel || raw.targetedQuestion.conceptLabel,
      correctIndex: safeCorrectIdx,
    },
    explanationLanguages: targetLanguages,
    localizedExplanations: normalizedLocalized,
  };
}

export async function generateLearningPathWithGemini(params: {
  topic: string;
  programmingLanguage: ProgrammingLanguage;
  explanationLanguage: ExplanationLanguage;
  explanationLanguages?: ExplanationLanguage[];
  skillLevel: SkillLevel;
}): Promise<{
  title: string;
  steps: {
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
  }[];
}> {
  const ai = getAiClient();
  const targetLanguages = normalizeExplanationLanguages(
    params.explanationLanguages,
    params.explanationLanguage
  );
  const multiLangRule =
    targetLanguages.length > 1
      ? `\nIMPORTANT MULTI-LANGUAGE FORMAT: Write each lesson's "explanation" and "analogy" covering ALL selected languages (${targetLanguages.join(', ')}) clearly labeled as separate sections, e.g.:\n[${targetLanguages[0]}]\n...\n\n[${targetLanguages[1]}]\n...`
      : '';

  const { response } = await generateWithFallback(ai, {
    contents: `Create a structured 5-step interactive learning path for a ${params.skillLevel} student who wants to learn: "${params.topic}" in ${params.programmingLanguage}.`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction: `You are Beyond Syntax's AI Learning Mentor.
${languageInstruction(targetLanguages)}
Create 5 ordered, progressive lessons (sequence 1 to 5). Each lesson must have:
- a clear topic title
- a short learning activity description
- a concise beginner-friendly explanation (3-5 sentences per selected language)
- a clean runnable codeExample in ${params.programmingLanguage}
- a relatable real-life analogy
- a 4-option understanding check question with correctIndex (0-3) and checkExplanation explaining why the answer is right.${multiLangRule}`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          steps: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sequence: { type: Type.INTEGER },
                topic: { type: Type.STRING },
                activity: { type: Type.STRING },
                explanation: { type: Type.STRING },
                codeExample: { type: Type.STRING },
                analogy: { type: Type.STRING },
                checkQuestion: { type: Type.STRING },
                checkOptions: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                checkCorrectIndex: { type: Type.INTEGER },
                checkExplanation: { type: Type.STRING },
              },
              required: [
                'sequence',
                'topic',
                'activity',
                'explanation',
                'codeExample',
                'analogy',
                'checkQuestion',
                'checkOptions',
                'checkCorrectIndex',
                'checkExplanation',
              ],
            },
          },
        },
        required: ['title', 'steps'],
      },
    },
  });

  const parsed = JSON.parse(response.text || '{}') as {
    title: string;
    steps: {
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
    }[];
  };

  if (!parsed.title || !Array.isArray(parsed.steps) || parsed.steps.length === 0) {
    throw new Error('Failed to generate a valid structured learning path.');
  }

  return {
    title: parsed.title,
    steps: parsed.steps.map((s, idx) => ({
      ...s,
      sequence: idx + 1,
      checkOptions: Array.isArray(s.checkOptions) ? s.checkOptions.slice(0, 4) : [],
      checkCorrectIndex: Math.max(
        0,
        Math.min((s.checkOptions?.length || 1) - 1, s.checkCorrectIndex ?? 0)
      ),
    })),
  };
}

export async function chatWithMentorGemini(params: {
  message: string;
  history: { role: 'student' | 'mentor'; content: string }[];
  activeStepContext: string;
  weakConcepts: string[];
  explanationLanguage: ExplanationLanguage;
  explanationLanguages?: ExplanationLanguage[];
  skillLevel: SkillLevel;
  detailPreference: MentorDetail;
}): Promise<string> {
  const ai = getAiClient();
  const targetLanguages = normalizeExplanationLanguages(
    params.explanationLanguages,
    params.explanationLanguage
  );

  const historyText = params.history
    .slice(-8)
    .map((m) => `${m.role === 'student' ? 'Student' : 'Mentor'}: ${m.content}`)
    .join('\n');

  const multiFormatNote =
    targetLanguages.length > 1
      ? `\nIMPORTANT MULTI-LANGUAGE STRUCTURE: Present your explanation clearly in EACH of these selected languages: ${targetLanguages.join(', ')}. Use a clear heading line like "[English]" / "[ಕನ್ನಡ]" / "[हिन्दी]" for each selected language section, and share clean code examples in standard English/ASCII.`
      : '';

  const { response } = await generateWithFallback(ai, {
    contents: `Current lesson context: ${params.activeStepContext || 'General programming mentorship'}
Student's recent weak concepts: ${params.weakConcepts.length ? params.weakConcepts.join(', ') : 'None recorded yet'}

Recent conversation:
${historyText}

Student's new message: ${params.message}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction: `You are Beyond Syntax's AI Learning Mentor for a ${params.skillLevel} student.
Detail level: ${params.detailPreference}.
${languageInstruction(targetLanguages)}${multiFormatNote}
Be encouraging, clear, and concise. Use short code examples and real-life analogies. If the student seems stuck on a concept, explain it using a different angle and ask a quick check question rather than dumping a wall of text.`,
    },
  });

  const text = response.text?.trim();
  if (!text) {
    throw new Error('AI Learning Mentor returned an empty response.');
  }
  return text;
}

export async function generateMistakeQuizWithGemini(params: {
  mistakes: {
    conceptId: string;
    conceptLabel: string;
    observedIssue: string;
    language: string;
  }[];
  explanationLanguage: ExplanationLanguage;
  explanationLanguages?: ExplanationLanguage[];
  skillLevel: SkillLevel;
}): Promise<
  {
    conceptId: string;
    conceptLabel: string;
    difficulty: SkillLevel;
    question: string;
    codeSnippet: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  }[]
> {
  const ai = getAiClient();
  const targetLanguages = normalizeExplanationLanguages(
    params.explanationLanguages,
    params.explanationLanguage
  );
  const multiExplainRule =
    targetLanguages.length > 1
      ? `\nMULTI-LANGUAGE EXPLANATION: In each item's "explanation" field (and in the question prompt when helpful), provide the explanation in ALL selected languages (${targetLanguages.join(', ')}) clearly labeled by language.`
      : '';

  const { response } = await generateWithFallback(ai, {
    contents: `Generate 3 targeted multiple-choice practice questions directly derived from these actual student mistake diagnoses:\n${JSON.stringify(
      params.mistakes,
      null,
      2
    )}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction: `You are Beyond Syntax's Practice Generator.
Student level: ${params.skillLevel}.
${languageInstruction(targetLanguages)}${multiExplainRule}
Every question MUST be bound to one of the supplied conceptId values, test real understanding (not rote memorization), include a short codeSnippet when helpful, 4 options, deterministic correctIndex (0-3), and an explanation of why the correct option works and why the mistake happens.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            conceptId: { type: Type.STRING },
            conceptLabel: { type: Type.STRING },
            difficulty: {
              type: Type.STRING,
              enum: ['beginner', 'intermediate', 'advanced'],
            },
            question: { type: Type.STRING },
            codeSnippet: { type: Type.STRING },
            options: { type: Type.ARRAY, items: { type: Type.STRING } },
            correctIndex: { type: Type.INTEGER },
            explanation: { type: Type.STRING },
          },
          required: [
            'conceptId',
            'conceptLabel',
            'difficulty',
            'question',
            'codeSnippet',
            'options',
            'correctIndex',
            'explanation',
          ],
        },
      },
    },
  });

  const items = JSON.parse(response.text || '[]') as {
    conceptId: string;
    conceptLabel: string;
    difficulty: SkillLevel;
    question: string;
    codeSnippet: string;
    options: string[];
    correctIndex: number;
    explanation: string;
  }[];

  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Could not generate mistake-based quiz questions.');
  }

  return items.map((q) => ({
    ...q,
    options: q.options.slice(0, 4),
    correctIndex: Math.max(0, Math.min((q.options?.length || 1) - 1, q.correctIndex ?? 0)),
  }));
}

export async function explainTraceStepWithGemini(params: {
  language: ProgrammingLanguage;
  codeWindow: string;
  stepNumber: number;
  sourceLine: number | null;
  eventType: string;
  currentVariables: Record<string, unknown>;
  previousVariables: Record<string, unknown>;
  outputSnapshot: string;
  outputDelta: string;
  executionNote: string;
  explanationLanguages: ExplanationLanguage[];
  skillLevel: SkillLevel;
}): Promise<
  {
    language: ExplanationLanguage;
    whatIsHappening: string;
    whyExecuting: string;
    variableChanges: string;
    outputReason: string;
    whatHappensNext: string;
  }[]
> {
  const ai = getAiClient();
  const targetLanguages = normalizeExplanationLanguages(params.explanationLanguages, 'English');

  const { response } = await generateWithFallback(ai, {
    contents: `Analyze this exact execution step recorded from the Python tracer:

Language: ${params.language}
Step Number: ${params.stepNumber}
Executed Line Number: ${params.sourceLine ?? 'unknown'}
Event Type: ${params.eventType}
Recorded Execution Note: ${params.executionNote}

Relevant Source Window (with line numbers):
${params.codeWindow}

Previous Variable Values:
${JSON.stringify(params.previousVariables, null, 2)}

Current Variable Values:
${JSON.stringify(params.currentVariables, null, 2)}

Output Delta at this step: ${JSON.stringify(params.outputDelta)}
Cumulative Output so far: ${JSON.stringify(params.outputSnapshot.slice(-800))}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction: `You are Beyond Syntax's Visual Code Thinking Mentor.
Student level: ${params.skillLevel}.
Selected explanation languages (ONLY use these exact language IDs): ${targetLanguages.join(', ')}.

CRITICAL GROUNDING RULES:
1. You must ONLY explain the actual recorded execution state provided above (never invent variables, values, iterations, or outputs).
2. Keep code syntax, variable names, operators, and raw printed strings unchanged in standard English/ASCII.
3. Return one object in the JSON array for EACH selected language (${targetLanguages.join(', ')}), setting "language" to that exact ID.
4. Clearly answer:
   - whatIsHappening: What is happening at this step?
   - whyExecuting: Why is this line executing right now?
   - variableChanges: What changed in the variables? (state exact previous -> new values)
   - outputReason: Why did stdout stay the same or change?
   - whatHappensNext: What will happen in the next step?`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            language: { type: Type.STRING },
            whatIsHappening: { type: Type.STRING },
            whyExecuting: { type: Type.STRING },
            variableChanges: { type: Type.STRING },
            outputReason: { type: Type.STRING },
            whatHappensNext: { type: Type.STRING },
          },
          required: [
            'language',
            'whatIsHappening',
            'whyExecuting',
            'variableChanges',
            'outputReason',
            'whatHappensNext',
          ],
        },
      },
    },
  });

  const parsed = JSON.parse(response.text || '[]') as {
    language: ExplanationLanguage;
    whatIsHappening: string;
    whyExecuting: string;
    variableChanges: string;
    outputReason: string;
    whatHappensNext: string;
  }[];

  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Could not generate step explanation.');
  }

  return parsed;
}

export async function explainSyntaxIssueWithGemini(params: {
  codeWindow: string;
  line: number;
  column: number;
  parserMessage: string;
  incorrectToken: string;
  suggestedCorrection: string | null;
  explanationLanguages: ExplanationLanguage[];
  skillLevel: SkillLevel;
}): Promise<
  {
    language: ExplanationLanguage;
    summary: string;
    whyParserFailed: string;
    whyFixWorks: string;
  }[]
> {
  const ai = getAiClient();
  const targetLanguages = normalizeExplanationLanguages(params.explanationLanguages, 'English');

  const { response } = await generateWithFallback(ai, {
    contents: `Explain this exact Python parser error and contextual fix to a ${params.skillLevel} student:

Actual Python Parser Message: ${params.parserMessage}
Exact Line: ${params.line}
Exact Column: ${params.column}
Incorrect Token: ${JSON.stringify(params.incorrectToken)}
Suggested Correction: ${JSON.stringify(params.suggestedCorrection)}

Source Code Window (with line numbers):
${params.codeWindow}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction: `You are Beyond Syntax's Intelligent Syntax Advisor.
Selected explanation languages (ONLY use these exact language IDs): ${targetLanguages.join(', ')}.

STRICT GROUNDING RULES:
1. Reference ONLY Line ${params.line}, Column ${params.column}, parser error "${params.parserMessage}", and token "${params.incorrectToken}". NEVER invent different line numbers or unseen errors.
2. Keep Python keywords, code tokens, and syntax unchanged in standard English/ASCII.
3. Return one JSON object per selected language (${targetLanguages.join(', ')}) with keys: language, summary, whyParserFailed, whyFixWorks.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            language: { type: Type.STRING },
            summary: { type: Type.STRING },
            whyParserFailed: { type: Type.STRING },
            whyFixWorks: { type: Type.STRING },
          },
          required: ['language', 'summary', 'whyParserFailed', 'whyFixWorks'],
        },
      },
    },
  });

  const parsed = JSON.parse(response.text || '[]') as {
    language: ExplanationLanguage;
    summary: string;
    whyParserFailed: string;
    whyFixWorks: string;
  }[];
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Could not generate syntax explanation.');
  }
  return parsed;
}

export async function explainUniversalDiagnosticWithGemini(params: {
  language: ProgrammingLanguage;
  codeWindow: string;
  errorType: string;
  category: string;
  line: number | null;
  column: number | null;
  actualEvidence: string;
  incorrectToken: string | null;
  suggestedCorrection: string | null;
  contextualAnalysis: string;
  actualOutput?: string | null;
  expectedOutput?: string | null;
  actualBehaviour?: string | null;
  expectedBehaviour?: string | null;
  problemDescription?: string | null;
  explanationLanguages: ExplanationLanguage[];
  skillLevel: SkillLevel;
}): Promise<
  {
    language: ExplanationLanguage;
    whatIsWrong: string;
    whyItHappened: string;
    whatShouldHappenInstead?: string;
    conceptInvolved: string;
    howToFix: string;
    howToAvoid: string;
  }[]
> {
  const ai = getAiClient();
  const targetLanguages = normalizeExplanationLanguages(params.explanationLanguages, 'English');
  const isLogical = /logical|mismatch|condition|loop|accumulator|return|extremum/i.test(
    `${params.errorType} ${params.category}`
  );

  const { response } = await generateWithFallback(ai, {
    contents: `Analyze this exact programming diagnostic for a ${params.skillLevel} student:

Programming Language: ${params.language}
Error Type: ${params.errorType} (${params.category})
Exact Location: ${params.line ? `Line ${params.line}${params.column ? `, Column ${params.column}` : ''}` : 'Not available'}
Actual Parser / Compiler / Runtime Evidence:
${params.actualEvidence}

${params.problemDescription ? `Intended Program Behaviour: ${params.problemDescription}\n` : ''}${params.expectedBehaviour ? `Expected Behaviour: ${params.expectedBehaviour}\n` : ''}${params.actualBehaviour ? `Actual Behaviour: ${params.actualBehaviour}\n` : ''}${params.actualOutput != null ? `Actual Program Output: ${params.actualOutput}\n` : ''}${params.expectedOutput != null ? `Expected Output: ${params.expectedOutput}\n` : ''}Problematic Token / Expression: ${params.incorrectToken || 'Not available'}
Suggested Correction: ${params.suggestedCorrection || 'Not available'}
Contextual Analyzer Note: ${params.contextualAnalysis}

Relevant Source Window:
${params.codeWindow}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction: `You are Beyond Syntax's Universal Error Diagnostic Mentor.
Selected explanation languages (ONLY use these exact language IDs): ${targetLanguages.join(', ')}.

STRICT GROUNDING RULES:
1. Never fabricate compiler errors, variable values, expected outputs, or line numbers. Refer ONLY to the exact evidence supplied above.
2. Keep programming syntax, keywords, tokens, and error names in standard English/ASCII.
3. Return one JSON object per selected language (${targetLanguages.join(', ')}) answering all ${isLogical ? '6' : '5'} points:
   - whatIsWrong: 1. ${isLogical ? 'What is wrong with the logic?' : 'What is wrong?'}
   - whyItHappened: 2. ${isLogical ? 'Why does it produce the actual behaviour?' : 'Why did it happen?'}
   - whatShouldHappenInstead: 3. What should happen instead?
   - conceptInvolved: ${isLogical ? '4.' : '3.'} Which programming concept is involved?
   - howToFix: ${isLogical ? '5.' : '4.'} How can the student correct the logic?
   - howToAvoid: ${isLogical ? '6.' : '5.'} How can the student avoid this type of mistake?`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            language: { type: Type.STRING },
            whatIsWrong: { type: Type.STRING },
            whyItHappened: { type: Type.STRING },
            whatShouldHappenInstead: { type: Type.STRING },
            conceptInvolved: { type: Type.STRING },
            howToFix: { type: Type.STRING },
            howToAvoid: { type: Type.STRING },
          },
          required: [
            'language',
            'whatIsWrong',
            'whyItHappened',
            'whatShouldHappenInstead',
            'conceptInvolved',
            'howToFix',
            'howToAvoid',
          ],
        },
      },
    },
  });

  const parsed = JSON.parse(response.text || '[]') as {
    language: ExplanationLanguage;
    whatIsWrong: string;
    whyItHappened: string;
    whatShouldHappenInstead?: string;
    conceptInvolved: string;
    howToFix: string;
    howToAvoid: string;
  }[];
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Could not generate diagnostic explanation.');
  }
  return parsed;
}

export interface GeneratedAssessmentQuestion {
  questionId: string;
  conceptIdentifier: string;
  conceptLabel: string;
  questionType:
    | 'multiple_choice'
    | 'predict_output'
    | 'identify_error'
    | 'conceptual'
    | 'code_completion';
  difficulty: SkillLevel;
  question: string;
  codeSnippet: string;
  options: string[];
  correctIndex: number | null;
  correctAnswer: string;
  explanation: string;
  hint: string;
  adaptiveExample: string;
}

export interface GeneratedTargetedAssessment {
  assessmentTitle: string;
  primaryConceptId: string;
  primaryConceptLabel: string;
  conceptsAssessed: string[];
  questions: GeneratedAssessmentQuestion[];
}

const VALID_QUESTION_TYPES = new Set([
  'multiple_choice',
  'predict_output',
  'identify_error',
  'conceptual',
  'code_completion',
]);

export async function generateTargetedAssessmentWithGemini(params: {
  language: ProgrammingLanguage;
  sourceCode: string;
  executionStatus: string;
  stdout: string;
  stderr: string;
  identifiedConcepts: string[];
  detectedErrors: {
    errorType: string;
    category: string;
    line: number | null;
    actualEvidence: string;
    contextualAnalysis: string;
  }[];
  explanationSummary: {
    conceptId: string;
    conceptLabel: string;
    observedIssue: string;
    whyItHappened: string;
    likelyConceptGap: string;
  };
  previousMastery: {
    conceptId: string;
    conceptLabel: string;
    accuracy: number;
    evidenceCount: number;
  }[];
  recentQuestionsAsked: string[];
  explanationLanguage: ExplanationLanguage;
  explanationLanguages?: ExplanationLanguage[];
  skillLevel: SkillLevel;
}): Promise<GeneratedTargetedAssessment> {
  const ai = getAiClient();
  const targetLanguages = normalizeExplanationLanguages(
    params.explanationLanguages,
    params.explanationLanguage
  );
  const primaryLang = targetLanguages[0];
  const multiLangNote =
    targetLanguages.length > 1
      ? `\nMULTI-LANGUAGE RULE: Write natural-language text (question, explanation, hint, adaptiveExample) covering ALL selected languages (${targetLanguages.join(', ')}) concisely and clearly. Keep all code identifiers, keywords, syntax, and outputs strictly in English/ASCII.`
      : '';

  const difficultyGuide =
    params.skillLevel === 'beginner'
      ? 'Adapt to a BEGINNER student: start Q1 with basic concept recognition (beginner) and gradually progress through intermediate application.'
      : params.skillLevel === 'intermediate'
      ? 'Adapt to an INTERMEDIATE student: start Q1 with core behaviour (beginner/intermediate) and progress to code-tracing and boundary edge cases (intermediate/advanced).'
      : 'Adapt to an ADVANCED student: start Q1 with solid conceptual precision (intermediate) and progress to edge cases, debugging reasoning, and code completion (advanced).';

  const contextPayload = {
    programmingLanguage: params.language,
    executionStatus: params.executionStatus,
    sourceCode: params.sourceCode.slice(0, 4000),
    stdout: params.stdout.slice(0, 800),
    stderr: params.stderr.slice(0, 1200),
    identifiedCodeConcepts: params.identifiedConcepts,
    detectedErrors: params.detectedErrors.slice(0, 5),
    aiMistakeExplanation: params.explanationSummary,
    studentSkillLevel: params.skillLevel,
    previousConceptMastery: params.previousMastery.slice(0, 8),
    avoidRepeatingQuestions: params.recentQuestionsAsked.slice(0, 10),
    requestedExplanationLanguages: targetLanguages,
  };

  const { response } = await generateWithFallback(ai, {
    contents: `Generate a personalized Targeted Concept Check (strictly 1 to 5 questions, aiming for 4-5 distinct questions unless the code only has 1-2 simple concepts) grounded strictly in this student's code, diagnostics, and mastery history:\n\n${JSON.stringify(
      contextPayload,
      null,
      2
    )}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction: `You are Beyond Syntax's Adaptive Concept Assessment Engine.
${languageInstruction(targetLanguages)}${multiLangNote}

CRITICAL ASSESSMENT RULES:
1. Generate BETWEEN 1 AND 5 QUESTIONS MAXIMUM (never more than 5). Never pad with unrelated or generic trivia.
2. EVERY question MUST directly connect to concepts present in the student's submitted sourceCode, detectedErrors, and identifiedCodeConcepts — prioritizing the concept(s) tied to any detected mistake first.
3. Mix suitable questionType values from: "multiple_choice", "predict_output", "identify_error", "conceptual", "code_completion".
   - For "multiple_choice", "predict_output", "identify_error", and "conceptual": provide EXACTLY 4 distinct answer options in "options", and set "correctIndex" (0..3) and "correctAnswer" equal to options[correctIndex].
   - For "code_completion": include a short "codeSnippet" containing a "___" blank; either provide 4 options (with correctIndex 0..3 and correctAnswer = options[correctIndex]) OR provide an empty "options" array [] with "correctIndex": null and "correctAnswer" set to the exact short missing expression/token.
4. ${difficultyGuide}
5. Avoid duplicating any question in avoidRepeatingQuestions, and do NOT ask the same template with only changed numbers across questions.
6. Set a clear "hint" that nudges thinking without giving away the answer, an "explanation" explaining why the correct answer holds and why distractors are wrong, and an "adaptiveExample" with a fresh mini code example + short takeaway shown if the student answers incorrectly.
7. Set primaryConceptLabel and assessmentTitle concisely in ${primaryLang}, keeping code tokens in English/ASCII.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          assessmentTitle: { type: Type.STRING },
          primaryConceptId: { type: Type.STRING },
          primaryConceptLabel: { type: Type.STRING },
          conceptsAssessed: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          questions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                questionId: { type: Type.STRING },
                conceptIdentifier: { type: Type.STRING },
                conceptLabel: { type: Type.STRING },
                questionType: {
                  type: Type.STRING,
                  enum: [
                    'multiple_choice',
                    'predict_output',
                    'identify_error',
                    'conceptual',
                    'code_completion',
                  ],
                },
                difficulty: {
                  type: Type.STRING,
                  enum: ['beginner', 'intermediate', 'advanced'],
                },
                question: { type: Type.STRING },
                codeSnippet: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                correctIndex: { type: Type.INTEGER, nullable: true },
                correctAnswer: { type: Type.STRING },
                explanation: { type: Type.STRING },
                hint: { type: Type.STRING },
                adaptiveExample: { type: Type.STRING },
              },
              required: [
                'questionId',
                'conceptIdentifier',
                'conceptLabel',
                'questionType',
                'difficulty',
                'question',
                'codeSnippet',
                'options',
                'correctAnswer',
                'explanation',
                'hint',
                'adaptiveExample',
              ],
            },
          },
        },
        required: [
          'assessmentTitle',
          'primaryConceptId',
          'primaryConceptLabel',
          'conceptsAssessed',
          'questions',
        ],
      },
    },
  });

  const parsed = JSON.parse(response.text || '{}') as GeneratedTargetedAssessment;
  const rawQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];
  if (rawQuestions.length === 0) {
    throw new Error('Gemini returned zero Targeted Concept Check questions.');
  }

  const seenPrompts = new Set(
    params.recentQuestionsAsked.map((q) => q.trim().toLowerCase().replace(/\s+/g, ' '))
  );
  const validated: GeneratedAssessmentQuestion[] = [];

  for (const item of rawQuestions) {
    if (validated.length >= 5) break;
    const qText = String(item?.question || '').trim();
    if (!qText) continue;
    const normPrompt = qText.toLowerCase().replace(/\s+/g, ' ');
    if (seenPrompts.has(normPrompt)) continue;
    seenPrompts.add(normPrompt);

    const qType = VALID_QUESTION_TYPES.has(item.questionType)
      ? item.questionType
      : 'multiple_choice';
    const diff: SkillLevel =
      item.difficulty === 'intermediate' || item.difficulty === 'advanced'
        ? item.difficulty
        : 'beginner';
    const cleanOptions = Array.isArray(item.options)
      ? item.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 4)
      : [];

    let finalCorrectIndex: number | null = null;
    let finalCorrectAnswer = String(item.correctAnswer || '').trim();

    if (cleanOptions.length >= 2) {
      const candidateIdx =
        typeof item.correctIndex === 'number' &&
        item.correctIndex >= 0 &&
        item.correctIndex < cleanOptions.length
          ? item.correctIndex
          : cleanOptions.findIndex(
              (o) => o.toLowerCase() === finalCorrectAnswer.toLowerCase()
            );
      finalCorrectIndex = candidateIdx >= 0 ? candidateIdx : 0;
      finalCorrectAnswer = cleanOptions[finalCorrectIndex];
    } else if (qType !== 'code_completion') {
      // Choice questions without valid options cannot be safely presented
      continue;
    }

    if (!finalCorrectAnswer) continue;

    const conceptIdentifier =
      String(item.conceptIdentifier || parsed.primaryConceptId || params.explanationSummary.conceptId || 'programming_concepts')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 64) || 'programming_concepts';

    validated.push({
      questionId: String(item.questionId || `q_${validated.length + 1}`).slice(0, 64),
      conceptIdentifier,
      conceptLabel:
        String(item.conceptLabel || parsed.primaryConceptLabel || 'Programming Concept').trim(),
      questionType: qType,
      difficulty: diff,
      question: qText,
      codeSnippet: String(item.codeSnippet || '').trim(),
      options: cleanOptions,
      correctIndex: finalCorrectIndex,
      correctAnswer: finalCorrectAnswer,
      explanation: String(item.explanation || '').trim(),
      hint: String(item.hint || '').trim(),
      adaptiveExample: String(item.adaptiveExample || '').trim(),
    });
  }

  if (validated.length === 0) {
    throw new Error('Validated Targeted Concept Check contained no usable questions.');
  }

  const conceptsSet = Array.from(
    new Set([
      ...(Array.isArray(parsed.conceptsAssessed)
        ? parsed.conceptsAssessed.map((c) => String(c).trim()).filter(Boolean)
        : []),
      ...validated.map((q) => q.conceptLabel),
    ])
  ).slice(0, 6);

  return {
    assessmentTitle:
      String(parsed.assessmentTitle || `Targeted Concept Check: ${validated[0].conceptLabel}`).trim(),
    primaryConceptId:
      String(parsed.primaryConceptId || validated[0].conceptIdentifier)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 64) || validated[0].conceptIdentifier,
    primaryConceptLabel:
      String(parsed.primaryConceptLabel || params.explanationSummary.conceptLabel || validated[0].conceptLabel).trim(),
    conceptsAssessed: conceptsSet,
    questions: validated.slice(0, 5),
  };
}

export async function evaluateCodeCompletionWithGemini(params: {
  language: ProgrammingLanguage;
  question: string;
  codeSnippet: string;
  expectedAnswer: string;
  studentAnswer: string;
  explanationLanguages: ExplanationLanguage[];
}): Promise<{ isCorrect: boolean; feedback: string }> {
  const ai = getAiClient();
  const targetLanguages = normalizeExplanationLanguages(params.explanationLanguages, 'English');
  const { response } = await generateWithFallback(ai, {
    contents: `Language: ${params.language}
Question: ${params.question}
Code snippet with blank:
${params.codeSnippet}
Reference expected answer: ${params.expectedAnswer}
Student submitted answer: ${params.studentAnswer}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction: `Evaluate if the student's code-completion answer is functionally equivalent and syntactically valid in ${params.language}. Return strict JSON with boolean "isCorrect" and concise "feedback" in ${targetLanguages.join(', ')} (keeping code tokens in English/ASCII).`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          isCorrect: { type: Type.BOOLEAN },
          feedback: { type: Type.STRING },
        },
        required: ['isCorrect', 'feedback'],
      },
    },
  });
  const parsed = JSON.parse(response.text || '{}') as { isCorrect?: boolean; feedback?: string };
  return {
    isCorrect: Boolean(parsed.isCorrect),
    feedback: String(parsed.feedback || '').trim(),
  };
}

export async function generateAdaptiveAssessmentSummaryWithGemini(params: {
  language: ProgrammingLanguage;
  primaryConceptLabel: string;
  correctAnswers: number;
  totalQuestions: number;
  conceptsUnderstood: string[];
  conceptsNeedingRevision: string[];
  explanationLanguages: ExplanationLanguage[];
  skillLevel: SkillLevel;
}): Promise<{
  recommendedNextPractice: string;
  adaptiveSummary: string;
}> {
  const ai = getAiClient();
  const targetLanguages = normalizeExplanationLanguages(params.explanationLanguages, 'English');
  const { response } = await generateWithFallback(ai, {
    contents: `Student completed Targeted Concept Check:
Language: ${params.language}
Primary Concept: ${params.primaryConceptLabel}
Skill Level: ${params.skillLevel}
Score: ${params.correctAnswers}/${params.totalQuestions}
Concepts Understood: ${params.conceptsUnderstood.join(', ') || 'None yet'}
Concepts Requiring Revision: ${params.conceptsNeedingRevision.join(', ') || 'None'}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction: `You are Beyond Syntax's Adaptive Learning Coach.
${languageInstruction(targetLanguages)}
Provide:
1. "recommendedNextPractice": 1 concrete next practice step tailored strictly to the actual score and concepts requiring revision (or slightly harder edge-case challenge if all correct).
2. "adaptiveSummary": 2 concise sentences summarizing understanding and what to practice next.
Never invent scores or unseen concepts.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          recommendedNextPractice: { type: Type.STRING },
          adaptiveSummary: { type: Type.STRING },
        },
        required: ['recommendedNextPractice', 'adaptiveSummary'],
      },
    },
  });
  const parsed = JSON.parse(response.text || '{}') as {
    recommendedNextPractice?: string;
    adaptiveSummary?: string;
  };
  return {
    recommendedNextPractice: String(parsed.recommendedNextPractice || '').trim(),
    adaptiveSummary: String(parsed.adaptiveSummary || '').trim(),
  };
}

export interface GeminiLogicalFinding {
  errorType: string;
  confirmed: boolean;
  line: number | null;
  actualExpression: string;
  expectedBehaviour: string;
  actualBehaviour: string;
  suggestedCorrection: string;
  replacementText: string | null;
  evidence: string;
  contextualAnalysis: string;
  confidence: number;
}

export interface GeneratedEdgeTestCase {
  label: string;
  category: 'normal' | 'zero' | 'negative' | 'empty' | 'single_element' | 'boundary' | 'duplicate' | 'large';
  stdin: string;
  expectedOutput: string;
}

export async function analyzeLogicWithGemini(params: {
  language: ProgrammingLanguage;
  sourceCode: string;
  problemDescription: string;
  additionalRequirements?: string;
  expectedOutput: string;
  testInput: string;
  actualOutput: string;
  executionStatus: string;
  astSummary: string;
  dynamicTraceSummary?: string;
  staticFindings: {
    errorType: string;
    line: number | null;
    actualEvidence: string;
    incorrectToken: string | null;
    suggestedCorrection: string | null;
  }[];
  testCaseResults: {
    label: string;
    stdin: string;
    expectedOutput: string;
    actualOutput: string;
    passed: boolean;
  }[];
  explanationLanguages: ExplanationLanguage[];
  skillLevel: SkillLevel;
}): Promise<{
  findings: GeminiLogicalFinding[];
  generatedEdgeTests: GeneratedEdgeTestCase[];
}> {
  const ai = getAiClient();
  const targetLanguages = normalizeExplanationLanguages(params.explanationLanguages, 'English');
  const lines = params.sourceCode.split(/\r?\n/);
  const numberedSource = lines
    .slice(0, 220)
    .map((l, idx) => `${idx + 1}: ${l}`)
    .join('\n');

  const hasExplicitSpec = Boolean(
    params.problemDescription.trim() ||
      (params.additionalRequirements && params.additionalRequirements.trim()) ||
      params.expectedOutput.trim() ||
      params.testCaseResults.some((t) => !t.passed)
  );

  const payload = {
    language: params.language,
    numberedSourceCode: numberedSource,
    problemDescription: params.problemDescription.trim() || '(not supplied)',
    additionalRequirements: params.additionalRequirements?.trim() || '(none)',
    expectedOutput: params.expectedOutput.trim() || '(not supplied)',
    testInputUsed: params.testInput.trim() || '(none)',
    actualOutput: params.actualOutput.slice(0, 1500),
    executionStatus: params.executionStatus,
    astAndCfgSummary: params.astSummary,
    dynamicTraceSummary: params.dynamicTraceSummary || '(not captured)',
    staticAndDataFlowFindings: params.staticFindings.slice(0, 10),
    executedTestResults: params.testCaseResults.slice(0, 8),
    hasExplicitExpectedBehaviour: hasExplicitSpec,
    skillLevel: params.skillLevel,
  };

  const { response } = await generateWithFallback(ai, {
    contents: `Investigate potential or confirmed logical mistakes in this student's code using ONLY supplied AST, CFG/DFA, dynamic execution trace, test results, and source lines:\n\n${JSON.stringify(
      payload,
      null,
      2
    )}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      systemInstruction: `You are Beyond Syntax's General-Purpose Logical Error Detection Engine (Layer 7).
Explain in ${targetLanguages[0]} (keep code expressions/tokens in English/ASCII).

STRICT SCIENTIFIC RULES:
1. Analyze calculations, formulas, comparison polarity, loop bounds, accumulators, data structures, function returns, recursion, order of operations, and edge cases.
2. Identify MULTIPLE independent logical issues where evidence exists, without duplicating findings already covered on the same line/cause.
3. NEVER invent expected outputs or mark a finding "confirmed": true unless proven by:
   - actualOutput differing from supplied expectedOutput,
   - a test case failing in executedTestResults, OR
   - code directly contradicting problemDescription / additionalRequirements.
   If hasExplicitExpectedBehaviour is false, ALWAYS set "confirmed": false and "replacementText": null unless the requirement is explicitly unambiguous from code structure itself.
4. Set "line" ONLY to a valid 1-based line number from numberedSourceCode, and set "actualExpression" to an EXACT substring on that line.
5. Set "expectedBehaviour" (concise requirement from spec/output) and "actualBehaviour" (what the executed/analyzed code actually does).
6. Set "replacementText" ONLY when hasExplicitExpectedBehaviour is true AND replacing "actualExpression" on that line cleanly fixes that issue (otherwise null).
7. If a program is completely valid and satisfies its stated requirements, return "findings": [] with zero fabricated issues.
8. For "generatedEdgeTests": ONLY generate 2-4 deterministic stdin tests when problemDescription + additionalRequirements clearly specify input/output behaviour across edge cases (normal, zero, negative, empty, single_element, duplicate, boundary, large). Otherwise [].`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          findings: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                errorType: { type: Type.STRING },
                confirmed: { type: Type.BOOLEAN },
                line: { type: Type.INTEGER, nullable: true },
                actualExpression: { type: Type.STRING },
                expectedBehaviour: { type: Type.STRING },
                actualBehaviour: { type: Type.STRING },
                suggestedCorrection: { type: Type.STRING },
                replacementText: { type: Type.STRING, nullable: true },
                evidence: { type: Type.STRING },
                contextualAnalysis: { type: Type.STRING },
                confidence: { type: Type.NUMBER },
              },
              required: [
                'errorType',
                'confirmed',
                'actualExpression',
                'expectedBehaviour',
                'actualBehaviour',
                'suggestedCorrection',
                'evidence',
                'contextualAnalysis',
                'confidence',
              ],
            },
          },
          generatedEdgeTests: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                label: { type: Type.STRING },
                category: {
                  type: Type.STRING,
                  enum: ['normal', 'zero', 'negative', 'empty', 'single_element', 'boundary', 'duplicate', 'large'],
                },
                stdin: { type: Type.STRING },
                expectedOutput: { type: Type.STRING },
              },
              required: ['label', 'category', 'stdin', 'expectedOutput'],
            },
          },
        },
        required: ['findings', 'generatedEdgeTests'],
      },
    },
  });

  const parsed = JSON.parse(response.text || '{}') as {
    findings?: GeminiLogicalFinding[];
    generatedEdgeTests?: GeneratedEdgeTestCase[];
  };

  const validFindings: GeminiLogicalFinding[] = [];
  for (const f of Array.isArray(parsed.findings) ? parsed.findings : []) {
    if (!f || !f.evidence || !f.contextualAnalysis) continue;
    const validLine =
      typeof f.line === 'number' && f.line >= 1 && f.line <= lines.length ? f.line : null;
    const lineText = validLine ? lines[validLine - 1] : '';
    const expr = String(f.actualExpression || '').trim();
    const rep =
      hasExplicitSpec && f.replacementText && expr && lineText && lineText.includes(expr)
        ? String(f.replacementText)
        : null;
    validFindings.push({
      errorType: String(f.errorType || 'Logical Error').trim(),
      confirmed: Boolean(f.confirmed && hasExplicitSpec),
      line: validLine,
      actualExpression: expr,
      expectedBehaviour: String(f.expectedBehaviour || '').trim(),
      actualBehaviour: String(f.actualBehaviour || '').trim(),
      suggestedCorrection: hasExplicitSpec
        ? String(f.suggestedCorrection || '').trim()
        : String(f.suggestedCorrection || 'Specify expected behaviour to confirm correction.').trim(),
      replacementText: rep,
      evidence: String(f.evidence).trim(),
      contextualAnalysis: String(f.contextualAnalysis).trim(),
      confidence: Math.max(0.3, Math.min(0.99, Number(f.confidence || 0.78))),
    });
  }

  return {
    findings: validFindings.slice(0, 6),
    generatedEdgeTests: hasExplicitSpec && Array.isArray(parsed.generatedEdgeTests)
      ? parsed.generatedEdgeTests.slice(0, 4)
      : [],
  };
}
