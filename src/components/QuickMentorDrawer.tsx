import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bot, Maximize2, Send, Sparkles, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { MultiLanguagePicker } from './MultiLanguagePicker';
import type { ExplanationLanguage, MentorMessage, StudentProfile } from '../types';

interface QuickMentorDrawerProps {
  student: StudentProfile;
  isFullMentorActive: boolean;
  onOpenFullMentor: () => void;
}

export const QuickMentorDrawer: React.FC<QuickMentorDrawerProps> = ({
  student,
  isFullMentorActive,
  onOpenFullMentor,
}) => {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<MentorMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [explainLanguages, setExplainLanguages] = useState<ExplanationLanguage[]>([
    student.preferredLanguage || 'English',
  ]);

  useEffect(() => {
    if (!open || loaded) return;
    apiRequest<{ messages: MentorMessage[] }>('/api/mentor/overview')
      .then((res) => {
        setMessages(res.messages || []);
        setLoaded(true);
      })
      .catch(() => {});
  }, [open, loaded]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || sending) return;
    const text = input.trim();
    setInput('');
    setSending(true);
    setError(null);
    try {
      const res = await apiRequest<{ reply: string; messages: MentorMessage[] }>(
        '/api/mentor/chat',
        {
          method: 'POST',
          body: JSON.stringify({
            message: text,
            explanationLanguages: explainLanguages,
          }),
        }
      );
      setMessages(res.messages || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI Mentor is unavailable right now.');
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      {/* Small Right-Side Floating Icon Button to Access AI Mentor */}
      {!open && (
        <button
          type="button"
          onClick={() => {
            if (isFullMentorActive) {
              setOpen(true);
            } else {
              setOpen(true);
            }
          }}
          title="Open AI Mentor"
          aria-label="Open AI Mentor"
          className="fixed right-5 bottom-5 z-40 w-12 h-12 rounded-full bg-gradient-to-br from-cyan-500 to-teal-500 hover:from-cyan-400 hover:to-teal-400 text-white shadow-lg shadow-cyan-950/35 border border-cyan-300/40 flex items-center justify-center transition-transform hover:scale-105 active:scale-95 cursor-pointer group"
        >
          <Bot className="w-5 h-5" />
          <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-400 border-2 border-[#0B1117] flex items-center justify-center">
            <Sparkles className="w-2 h-2 text-slate-950" />
          </span>
        </button>
      )}

      {/* Right-Side Quick AI Mentor Slide-Over Drawer */}
      <AnimatePresence>
        {open && (
          <motion.aside
            initial={{ opacity: 0, x: 24, scale: 0.98 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 24, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            aria-label="Quick AI Mentor Panel"
            className="fixed right-4 bottom-4 z-50 w-[calc(100vw-2rem)] sm:w-96 max-h-[82vh] flex flex-col rounded-2xl bg-white/95 dark:bg-[#0F161F]/95 backdrop-blur-xl border border-slate-200 dark:border-cyan-500/30 shadow-2xl shadow-cyan-950/30 overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/80 dark:bg-[#0B1117]/80">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center text-cyan-600 dark:text-cyan-400 shrink-0">
                  <Bot className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    AI Learning Mentor
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    {explainLanguages.join(', ')}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenFullMentor();
                  }}
                  title="Open full AI Mentor view"
                  aria-label="Open full AI Mentor view"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-cyan-500 hover:bg-slate-200/70 dark:hover:bg-[#182330] transition-colors cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close AI Mentor"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-[#182330] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="px-3.5 py-2.5 border-b border-slate-200/70 dark:border-slate-800/80 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Multi-language reply
              </span>
              <MultiLanguagePicker
                selected={explainLanguages}
                onChange={setExplainLanguages}
                defaultLanguage={student.preferredLanguage}
                label="In"
                compact
              />
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 min-h-[220px]">
              {messages.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1">
                  <p>Ask any coding question without leaving your current screen.</p>
                </div>
              ) : (
                messages.slice(-10).map((m) => (
                  <div
                    key={m.id}
                    className={`p-2.5 rounded-xl text-xs leading-relaxed whitespace-pre-wrap ${
                      m.role === 'student'
                        ? 'bg-cyan-500/15 border border-cyan-500/25 ml-6'
                        : 'bg-slate-100/80 dark:bg-[#16202C]/90 border border-slate-200/70 dark:border-slate-800 mr-4'
                    }`}
                  >
                    <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-0.5">
                      {m.role === 'student' ? student.displayName : 'AI Mentor'}
                    </div>
                    <div className="text-slate-800 dark:text-slate-200">{m.content}</div>
                  </div>
                ))
              )}
              {sending && (
                <div className="p-2.5 rounded-xl bg-slate-100/80 dark:bg-[#16202C] text-xs text-slate-500">
                  Thinking in {explainLanguages.join(', ')}...
                </div>
              )}
              {error && (
                <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300">
                  {error}
                </div>
              )}
            </div>

            <form
              onSubmit={handleSend}
              className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 bg-slate-50/70 dark:bg-[#0B1117]/80"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask AI Mentor..."
                className="flex-1 px-3 py-2 text-xs rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 focus:outline-none focus:border-cyan-500"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                aria-label="Send message to AI Mentor"
                className="p-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
};
