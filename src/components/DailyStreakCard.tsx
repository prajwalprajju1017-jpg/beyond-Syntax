import React, { useMemo, useState } from 'react';
import { Flame, Info } from 'lucide-react';
import { InteractiveCard } from './InteractiveCard';
import type { DailyStreakDay, DailyStreakSummary } from '../types';

interface DailyStreakCardProps {
  streak: DailyStreakSummary;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatHumanDate(iso: string | null, withYear = false): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const label = `${MONTH_NAMES[m - 1]} ${d}`;
  return withYear ? `${label}, ${y}` : label;
}

function formatRange(start: string | null, end: string | null, withYear = false): string {
  if (!start || !end) return 'No streak yet';
  if (start === end) return formatHumanDate(start, withYear);
  return `${formatHumanDate(start, withYear)} – ${formatHumanDate(end, withYear)}`;
}

function getLevelCellClasses(level: 0 | 1 | 2 | 3 | 4): string {
  switch (level) {
    case 1:
      return 'bg-[#9be9a8] dark:bg-[#0e4429] border-[#84d894] dark:border-[#195c39]';
    case 2:
      return 'bg-[#40c463] dark:bg-[#006d32] border-[#34b357] dark:border-[#0d8542]';
    case 3:
      return 'bg-[#30a14e] dark:bg-[#26a641] border-[#258d41] dark:border-[#34c052]';
    case 4:
      return 'bg-[#216e39] dark:bg-[#39d353] border-[#1a592d] dark:border-[#56e46e]';
    case 0:
    default:
      return 'bg-slate-200/80 dark:bg-[#161F2A] border-slate-300/60 dark:border-slate-800/80';
  }
}

export const DailyStreakCard: React.FC<DailyStreakCardProps> = ({ streak }) => {
  const [selectedDay, setSelectedDay] = useState<DailyStreakDay | null>(
    streak.days[streak.days.length - 1] || null
  );

  // Group flat Sunday-aligned days into week columns (each column has up to 7 days)
  const { weeks, monthMarkers } = useMemo(() => {
    const cols: DailyStreakDay[][] = [];
    for (let i = 0; i < streak.days.length; i += 7) {
      cols.push(streak.days.slice(i, i + 7));
    }

    const markers: { colIndex: number; label: string }[] = [];
    let lastMonth = -1;
    cols.forEach((week, colIndex) => {
      const firstDay = week[0];
      if (!firstDay) return;
      const monthIdx = Number(firstDay.date.slice(5, 7)) - 1;
      if (monthIdx !== lastMonth) {
        // Avoid crowded overlapping label in column 0 if column 1 starts a new month
        if (markers.length === 0 || colIndex - markers[markers.length - 1].colIndex >= 2) {
          markers.push({ colIndex, label: MONTH_NAMES[monthIdx] || '' });
          lastMonth = monthIdx;
        }
      }
    });

    return { weeks: cols, monthMarkers: markers };
  }, [streak.days]);

  const activeDay = selectedDay || streak.days[streak.days.length - 1] || null;

  return (
    <InteractiveCard
      tiltIntensity={0}
      glowColor="rgba(16, 185, 129, 0.14)"
      className="rounded-2xl bg-white/85 dark:bg-[#111922]/85 backdrop-blur-md border border-slate-200/80 dark:border-slate-800/90 overflow-hidden"
    >
      {/* Header Bar */}
      <div className="px-5 py-4 border-b border-slate-200/70 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
            <Flame className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Daily Learning Streak
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Your coding, quiz, practice, and mentor contributions
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeDay && (
            <div className="px-3 py-1 rounded-lg bg-slate-100/90 dark:bg-[#0B1117]/90 border border-slate-200/80 dark:border-slate-800 text-xs font-mono text-slate-700 dark:text-slate-300">
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                {activeDay.count} {activeDay.count === 1 ? 'action' : 'actions'}
              </span>{' '}
              on {formatHumanDate(activeDay.date, true)}
              {activeDay.count > 0 && (
                <span className="hidden sm:inline text-slate-500 dark:text-slate-400">
                  {' '}
                  ({activeDay.codeRuns} runs · {activeDay.quizzes} quizzes · {activeDay.practice}{' '}
                  practice · {activeDay.mentorChats} mentor)
                </span>
              )}
            </div>
          )}
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-medium border ${
              streak.activeToday
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-100 dark:bg-[#0B1117] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
            }`}
          >
            {streak.activeToday ? 'Active today' : 'Log an action today'}
          </span>
        </div>
      </div>

      {/* GitHub-Style Contribution Heatmap Grid */}
      <div className="p-5 space-y-4">
        <div className="overflow-x-auto pb-1">
          <div className="inline-block min-w-full">
            {/* Month Labels Row */}
            <div className="flex items-center pl-8 mb-1.5 text-[11px] text-slate-500 dark:text-slate-400 relative h-4">
              {monthMarkers.map((marker) => (
                <span
                  key={`${marker.label}-${marker.colIndex}`}
                  style={{ left: `${32 + marker.colIndex * 15}px` }}
                  className="absolute whitespace-nowrap"
                >
                  {marker.label}
                </span>
              ))}
            </div>

            {/* Weekday Labels + 53 Week Columns */}
            <div className="flex items-start gap-2">
              <div className="grid grid-rows-7 gap-[3px] w-6 shrink-0 text-[10px] text-slate-400 leading-[12px] select-none">
                <span className="h-[12px]" />
                <span className="h-[12px]">M</span>
                <span className="h-[12px]" />
                <span className="h-[12px]">W</span>
                <span className="h-[12px]" />
                <span className="h-[12px]">F</span>
                <span className="h-[12px]" />
              </div>

              <div className="flex gap-[3px]" role="grid" aria-label="Daily learning activity heatmap">
                {weeks.map((week, wIdx) => (
                  <div key={wIdx} className="grid grid-rows-7 gap-[3px]">
                    {week.map((day) => {
                      const isSelected = activeDay?.date === day.date;
                      return (
                        <button
                          key={day.date}
                          type="button"
                          onMouseEnter={() => setSelectedDay(day)}
                          onFocus={() => setSelectedDay(day)}
                          onClick={() => setSelectedDay(day)}
                          title={`${formatHumanDate(day.date, true)}: ${day.count} learning action(s)`}
                          aria-label={`${formatHumanDate(day.date, true)}: ${day.count} learning actions`}
                          className={`w-[12px] h-[12px] rounded-[2px] border transition-transform hover:scale-125 cursor-pointer ${getLevelCellClasses(
                            day.level
                          )} ${isSelected ? 'ring-1 ring-cyan-400 ring-offset-1 ring-offset-transparent' : ''}`}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Summary & Color Legend Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <div className="inline-flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>
              Summary of Code Runs, Quizzes, Challenges &amp; Mentor Chats ({streak.activeDays} active{' '}
              {streak.activeDays === 1 ? 'day' : 'days'}).
            </span>
          </div>

          <div className="inline-flex items-center gap-1.5 select-none">
            <span>Less</span>
            {([0, 1, 2, 3, 4] as const).map((lvl) => (
              <span
                key={lvl}
                className={`w-[11px] h-[11px] rounded-[2px] border ${getLevelCellClasses(lvl)}`}
              />
            ))}
            <span>More</span>
          </div>
        </div>
      </div>

      {/* GitHub Classic 3-Column Streak Footer */}
      <div className="grid sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200/80 dark:divide-slate-800/80 border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-[#0D141C]/80">
        <div className="p-4 text-center space-y-1">
          <div className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {streak.totalActions.toLocaleString()} Total
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {formatRange(streak.startDate, streak.endDate, true)}
          </div>
          <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Year of Contributions
          </div>
        </div>

        <div className="p-4 text-center space-y-1">
          <div className="font-display text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {streak.longestStreak} {streak.longestStreak === 1 ? 'day' : 'days'}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {formatRange(streak.longestStreakStart, streak.longestStreakEnd)}
          </div>
          <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Longest Streak
          </div>
        </div>

        <div className="p-4 text-center space-y-1">
          <div className="font-display text-2xl font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
            {streak.currentStreak} {streak.currentStreak === 1 ? 'day' : 'days'}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {streak.currentStreak > 0
              ? formatRange(streak.currentStreakStart, streak.currentStreakEnd)
              : 'Start a streak today'}
          </div>
          <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Current Streak
          </div>
        </div>
      </div>
    </InteractiveCard>
  );
};
