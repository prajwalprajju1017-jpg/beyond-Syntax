import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, KeyRound } from 'lucide-react';
import { apiRequest } from '../lib/api';

interface GeminiQuickConnectBannerProps {
  description: string;
  onConnected: () => void;
}

/** Inline banner allowing the student to connect a Gemini API key directly from the workspace. */
export const GeminiQuickConnectBanner: React.FC<GeminiQuickConnectBannerProps> = ({
  description,
  onConnected,
}) => {
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connectedMsg, setConnectedMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await apiRequest<{ model: string }>('/api/ai/config', {
        method: 'POST',
        body: JSON.stringify({ apiKey: apiKey.trim() }),
      });
      setApiKey('');
      setConnectedMsg(`Connected to ${res.model} and saved to .env.`);
      onConnected();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to connect Gemini API key.');
    } finally {
      setSaving(false);
    }
  };

  if (connectedMsg) {
    return (
      <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>{connectedMsg}</span>
      </div>
    );
  }

  return (
    <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 space-y-2.5">
      <div className="flex items-start gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        <span>{description}</span>
      </div>
      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <KeyRound className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="Paste GEMINI_API_KEY (saved to .env and verified live)..."
            aria-label="Gemini API Key"
            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white/80 dark:bg-[#0B1117] border border-amber-500/30 text-slate-900 dark:text-slate-100 font-mono text-xs focus:outline-none focus:border-cyan-500"
          />
        </div>
        <button
          type="submit"
          disabled={saving || !apiKey.trim()}
          className="px-3.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-medium disabled:opacity-50 whitespace-nowrap cursor-pointer"
        >
          {saving ? 'Connecting...' : 'Connect Gemini Key'}
        </button>
      </form>
      {error && (
        <div className="text-rose-700 dark:text-rose-300 font-medium">{error}</div>
      )}
    </div>
  );
};
