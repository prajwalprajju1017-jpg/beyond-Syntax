import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Code2,
  Compass,
  Send,
  Sparkles,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { GeminiQuickConnectBanner } from './GeminiQuickConnectBanner';
import { MultiLanguagePicker } from './MultiLanguagePicker';
import type {
  ExplanationLanguage,
  LearningPath,
  MentorMessage,
  ProgrammingLanguage,
  StudentProfile,
} from '../types';

interface MentorViewProps {
  student: StudentProfile;
  initialTopic?: string | null;
  onClearInitialTopic?: () => void;
  onOpenInStudio: (language: ProgrammingLanguage, code: string) => void;
  onOpenLearningPath: () => void;
}

const QUICK_PROMPTS = [
  'Explain a concept with an analogy',
  'Give me a beginner code example',
  'Help me debug a common mistake',
  'Quiz me with a short question',
];

export const MentorView: React.FC<MentorViewProps> = ({
  student,
  initialTopic,
  onClearInitialTopic,
  onOpenInStudio,
  onOpenLearningPath,
}) => {
  const [paths, setPaths] = useState<LearningPath[]>([]);
  const [selectedPathId, setSelectedPathId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MentorMessage[]>([]);

  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [explainLanguages, setExplainLanguages] = useState<ExplanationLanguage[]>([
    student.preferredLanguage || 'English',
  ]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aiConfigured, setAiConfigured] = useState<boolean>(true);

  useEffect(() => {
    apiRequest<{ configured: boolean }>('/api/ai/status')
      .then((res) => setAiConfigured(res.configured))
      .catch(() => {});
    apiRequest<{ paths: LearningPath[]; messages: MentorMessage[] }>('/api/mentor/overview')
      .then((res) => {
        setPaths(res.paths);
        setMessages(res.messages);
        if (res.paths.length > 0) {
          setSelectedPathId(res.paths[0].id);
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Failed to load AI Learning Mentor.');
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (initialTopic) {
      setChatInput(initialTopic);
      onClearInitialTopic?.();
    }
  }, [initialTopic, onClearInitialTopic]);

  const activePath = paths.find((p) => p.id === selectedPathId) || null;
  const activeStep = activePath
    ? activePath.steps.find((s) => s.status === 'current' || s.status === 'needs_review') ||
      activePath.steps[activePath.currentStepIndex] ||
      activePath.steps[0]
    : null;

  const sendChatMessage = async (text: string) => {
    if (!text.trim() || sendingChat) return;
    setSendingChat(true);
    setError(null);
    const prompt = text.trim();
    setChatInput('');

    try {
      const res = await apiRequest<{ reply: string; messages: MentorMessage[] }>(
        '/api/mentor/chat',
        {
          method: 'POST',
          body: JSON.stringify({
            message: prompt,
            pathId: activePath?.id || null,
            explanationLanguages: explainLanguages,
          }),
        }
      );
      setMessages(res.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mentor could not reply right now.');
    } finally {
      setSendingChat(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto p-6">
        <div className="h-64 rounded-xl bg-white/80 dark:bg-[#111922]/80 border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
      {!aiConfigured && (
        <GeminiQuickConnectBanner
          description="Connect your Gemini API key below (or in Profile & Settings / .env) to chat with the AI Learning Mentor."
          onConnected={() => {
            setAiConfigured(true);
            setError(null);
          }}
        />
      )}
      {error && (
        <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Context Header: Link to Separate Learning Path Section */}
      <div className="p-4 rounded-2xl bg-white/85 dark:bg-[#111922]/85 backdrop-blur-md border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-600 dark:text-cyan-400 shrink-0">
            <Bot className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold truncate">
              AI Learning Mentor
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {activePath && activeStep
                ? `Context: ${activePath.title} · Step ${activeStep.sequence} (${activeStep.topic})`
                : `Adaptive ${student.skillLevel} coding mentorship in ${explainLanguages.join(', ')}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {paths.length > 0 && (
            <select
              value={selectedPathId || ''}
              onChange={(e) => setSelectedPathId(e.target.value || null)}
              aria-label="Select active learning path context"
              className="px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500 max-w-[200px]"
            >
              {paths.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
              <option value="">General Mentorship</option>
            </select>
          )}
          <button
            type="button"
            onClick={onOpenLearningPath}
            className="px-3 py-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 text-xs font-medium flex items-center gap-1.5 hover:bg-cyan-500/20 transition-colors cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Open Learning Path</span>
            <ArrowRight className="w-3 h-3" />
          </button>
          {activePath && activeStep && (
            <button
              type="button"
              onClick={() => onOpenInStudio(activePath.language, activeStep.codeExample)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 hover:border-cyan-500/50 transition-colors cursor-pointer"
            >
              <Code2 className="w-3.5 h-3.5 text-cyan-500" />
              <span>Code Studio</span>
            </button>
          )}
        </div>
      </div>

      {/* Mentor Conversation */}
      <div className="p-5 rounded-2xl bg-white/85 dark:bg-[#111922]/85 backdrop-blur-md border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Sparkles className="w-3.5 h-3.5 text-cyan-500" />
            <span>Interactive Mentor Conversation</span>
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() =>
                  sendChatMessage(
                    activeStep
                      ? `${prompt} about ${activeStep.topic}`
                      : `${prompt} for ${student.skillLevel} programming`
                  )
                }
                className="text-xs px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#17212D] hover:bg-cyan-500/15 text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#0D141C]/90 border border-slate-200/80 dark:border-slate-800">
          <MultiLanguagePicker
            selected={explainLanguages}
            onChange={setExplainLanguages}
            defaultLanguage={student.preferredLanguage}
            label="Reply & Explain in"
          />
        </div>

        <div className="min-h-[260px] max-h-[430px] overflow-y-auto space-y-3 pr-1">
          {messages.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Bot className="w-8 h-8 text-cyan-500 mx-auto opacity-80" />
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Ask any programming question. Explanations adapt to your level (
                {student.skillLevel}) in {explainLanguages.join(', ')}.
              </p>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`p-3.5 rounded-xl text-sm leading-relaxed whitespace-pre-wrap ${
                  m.role === 'student'
                    ? 'bg-cyan-500/12 border border-cyan-500/25 ml-8'
                    : 'bg-slate-50/90 dark:bg-[#0D141C]/90 border border-slate-200 dark:border-slate-800 mr-8'
                }`}
              >
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                  {m.role === 'student' ? student.displayName : 'AI Learning Mentor'}
                </div>
                <div className="text-xs sm:text-sm text-slate-800 dark:text-slate-200">
                  {m.content}
                </div>
              </div>
            ))
          )}
          {sendingChat && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D141C] border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              Mentor is composing an explanation in {explainLanguages.join(', ')}...
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendChatMessage(chatInput);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            placeholder={`Ask a doubt (explaining in ${explainLanguages.join(', ')})...`}
            className="flex-1 px-3.5 py-2.5 text-sm rounded-xl bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500"
          />
          <button
            type="submit"
            disabled={sendingChat || !chatInput.trim()}
            aria-label="Send message"
            className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-medium flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>
    </div>
  );
};
