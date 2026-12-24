import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Globe2 } from 'lucide-react';
import { EXPLANATION_LANGUAGES, type ExplanationLanguage } from '../types';

interface MultiLanguagePickerProps {
  selected: ExplanationLanguage[];
  onChange: (next: ExplanationLanguage[]) => void;
  defaultLanguage?: ExplanationLanguage;
  label?: string;
  compact?: boolean;
}

export const MultiLanguagePicker: React.FC<MultiLanguagePickerProps> = ({
  selected,
  onChange,
  defaultLanguage = 'English',
  label = 'Explain in',
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const toggleLanguage = (lang: ExplanationLanguage) => {
    if (selected.includes(lang)) {
      if (selected.length <= 1) return; // Always keep at least one language
      onChange(selected.filter((l) => l !== lang));
    } else {
      onChange([...selected, lang]);
    }
  };

  if (!compact) {
    return (
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            <Globe2 className="w-3.5 h-3.5 text-cyan-500" />
            <span>{label}</span>
            <span className="text-[11px] font-mono text-cyan-600 dark:text-cyan-400">
              ({selected.length} selected)
            </span>
          </span>
          <div className="flex items-center gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => onChange(EXPLANATION_LANGUAGES.map((l) => l.id))}
              className="text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
            >
              All 7
            </button>
            <span className="text-slate-400">·</span>
            <button
              type="button"
              onClick={() => onChange([defaultLanguage])}
              className="text-slate-500 dark:text-slate-400 hover:underline cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {EXPLANATION_LANGUAGES.map((lang) => {
            const active = selected.includes(lang.id);
            return (
              <button
                key={lang.id}
                type="button"
                onClick={() => toggleLanguage(lang.id)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-all cursor-pointer ${
                  active
                    ? 'bg-cyan-500/18 border-cyan-400/70 text-cyan-700 dark:text-cyan-200 shadow-xs'
                    : 'bg-slate-50/80 dark:bg-[#0B1117]/80 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-cyan-500/40'
                }`}
              >
                <span
                  className={`w-3.5 h-3.5 rounded-sm flex items-center justify-center border ${
                    active
                      ? 'bg-cyan-500 border-cyan-500 text-white'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {active && <Check className="w-2.5 h-2.5" />}
                </span>
                <span>{lang.nativeLabel}</span>
                {lang.nativeLabel !== lang.label && (
                  <span className="text-[10px] opacity-75">({lang.label})</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const summaryText =
    selected.length === 1
      ? EXPLANATION_LANGUAGES.find((l) => l.id === selected[0])?.nativeLabel || selected[0]
      : `${selected.length} languages`;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Select multiple explanation languages"
        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-700 hover:border-cyan-500/60 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors cursor-pointer"
      >
        <Globe2 className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
        <span className="text-slate-500 dark:text-slate-400">{label}:</span>
        <span className="text-cyan-700 dark:text-cyan-300 font-semibold whitespace-nowrap">
          {summaryText}
        </span>
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-64 z-40 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-700 shadow-2xl p-2.5 space-y-2">
          <div className="flex items-center justify-between px-1 pb-1 border-b border-slate-200 dark:border-slate-800 text-[11px]">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Select Languages ({selected.length}/7)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onChange(EXPLANATION_LANGUAGES.map((l) => l.id))}
                className="text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
              >
                All
              </button>
              <button
                type="button"
                onClick={() => onChange([defaultLanguage])}
                className="text-slate-500 dark:text-slate-400 hover:underline cursor-pointer"
              >
                Default
              </button>
            </div>
          </div>

          <div className="space-y-1 max-h-60 overflow-y-auto">
            {EXPLANATION_LANGUAGES.map((lang) => {
              const active = selected.includes(lang.id);
              return (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => toggleLanguage(lang.id)}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-cyan-500/15 text-cyan-800 dark:text-cyan-200'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#182330]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={`w-4 h-4 rounded-sm flex items-center justify-center border ${
                        active
                          ? 'bg-cyan-500 border-cyan-500 text-white'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                    >
                      {active && <Check className="w-3 h-3" />}
                    </span>
                    <span className="font-medium">{lang.nativeLabel}</span>
                  </span>
                  <span className="text-[11px] text-slate-400">{lang.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
