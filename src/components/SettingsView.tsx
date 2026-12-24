import React, { useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Download,
  FileDown,
  FileText,
  Loader2,
  Save,
  Trash2,
} from 'lucide-react';
import { apiRequest, downloadProtectedFile } from '../lib/api';
import { useI18n } from '../lib/i18n';
import {
  EXPLANATION_LANGUAGES,
  PROGRAMMING_LANGUAGES,
  type AppearanceMode,
  type ExplanationLanguage,
  type MentorDetail,
  type ProgrammingLanguage,
  type SkillLevel,
  type StudentProfile,
} from '../types';

interface SettingsViewProps {
  student: StudentProfile;
  onUpdateStudent: (student: StudentProfile) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  student,
  onUpdateStudent,
}) => {
  const { t } = useI18n();
  const [displayName, setDisplayName] = useState(student.displayName);
  const [institutionName, setInstitutionName] = useState(student.institutionName || '');
  const [courseStream, setCourseStream] = useState(student.courseStream || '');
  const [academicYear, setAcademicYear] = useState(student.academicYear || '');
  const [cityLocation, setCityLocation] = useState(student.cityLocation || '');
  const [learningGoal, setLearningGoal] = useState(student.learningGoal);
  const [preferredLanguage, setPreferredLanguage] = useState<ExplanationLanguage>(
    student.preferredLanguage
  );
  const [enabledLanguages, setEnabledLanguages] = useState<ProgrammingLanguage[]>(
    student.enabledLanguages
  );
  const [skillLevel, setSkillLevel] = useState<SkillLevel>(student.skillLevel);
  const [appearance, setAppearance] = useState<AppearanceMode>(student.appearance);
  const [mentorDetail, setMentorDetail] = useState<MentorDetail>(student.mentorDetail);
  const [mentorDifficulty, setMentorDifficulty] = useState<SkillLevel>(
    student.mentorDifficulty
  );
  const [notifyReminders, setNotifyReminders] = useState(student.notifyReminders);
  const [notifyChallenges, setNotifyChallenges] = useState(student.notifyChallenges);
  const [notifyAiTips, setNotifyAiTips] = useState(student.notifyAiTips);

  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  // My Learning Report (PDF Export) state
  const REPORT_SECTION_OPTIONS: { id: string; label: string; hint: string }[] = [
    { id: 'student_profile', label: 'Student Profile Summary', hint: 'Name, email, institution & language profile' },
    { id: 'learning_overview', label: 'Overall Activity Summary', hint: 'Code runs, success rate, lessons & streak' },
    { id: 'language_performance', label: 'Language Performance & Charts', hint: 'Python, C, C++, Java & JS metrics' },
    { id: 'coding_activity', label: 'Recent Coding Activity Timeline', hint: 'Daily execution, practice & quiz chart' },
    { id: 'concept_mastery', label: 'Concept Mastery Breakdown', hint: 'Mastered & revision-needed concepts' },
    { id: 'mistake_history', label: 'Mistake Analysis History', hint: 'Error categories, issues & resolution rate' },
    { id: 'practice_assessments', label: 'Targeted Concept Assessments', hint: 'AI concept check scores & history' },
    { id: 'independent_solving', label: 'Independent Problem Solving', hint: 'Challenge completions & quiz accuracy' },
    { id: 'learning_paths', label: 'Learning Path Completion', hint: 'Step-by-step track milestones' },
    { id: 'visual_thinking', label: 'Visual Code Thinking Activity', hint: 'Execution visualization counts by language' },
  ];
  const [pdfSections, setPdfSections] = useState<string[]>(
    REPORT_SECTION_OPTIONS.map((s) => s.id)
  );
  const [pdfDateRange, setPdfDateRange] = useState<'all' | '30d' | '90d' | 'custom'>('all');
  const [pdfStartDate, setPdfStartDate] = useState('');
  const [pdfEndDate, setPdfEndDate] = useState('');
  const [pdfExporting, setPdfExporting] = useState(false);
  const [pdfSuccessMsg, setPdfSuccessMsg] = useState<string | null>(null);
  const [pdfErrorMsg, setPdfErrorMsg] = useState<string | null>(null);

  const toggleReportSection = (id: string) => {
    setPdfSections((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleExportPdf = async () => {
    setPdfSuccessMsg(null);
    setPdfErrorMsg(null);

    if (pdfSections.length === 0) {
      setPdfErrorMsg('Select at least one report section to export.');
      return;
    }
    if (pdfDateRange === 'custom') {
      if (!pdfStartDate && !pdfEndDate) {
        setPdfErrorMsg('Please choose a start date, end date, or switch date range preset.');
        return;
      }
      if (pdfStartDate && pdfEndDate && pdfStartDate > pdfEndDate) {
        setPdfErrorMsg('Start date cannot be later than end date.');
        return;
      }
    }

    setPdfExporting(true);
    try {
      const params = new URLSearchParams();
      params.set('dateRange', pdfDateRange);
      params.set('sections', pdfSections.join(','));
      if (pdfDateRange === 'custom') {
        if (pdfStartDate) params.set('startDate', pdfStartDate);
        if (pdfEndDate) params.set('endDate', pdfEndDate);
      }

      const { blob, filename, contentType } = await downloadProtectedFile(
        `/api/progress/export/pdf?${params.toString()}`
      );
      if (!blob || blob.size === 0 || !contentType.toLowerCase().includes('application/pdf')) {
        throw new Error('Server did not return a valid PDF document.');
      }

      const downloadName =
        filename || `Code-to-Concept_Progress_Report_${new Date().toISOString().slice(0, 10)}.pdf`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = downloadName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setPdfSuccessMsg(`Downloaded ${downloadName} (${Math.round(blob.size / 1024)} KB).`);
    } catch (err) {
      setPdfErrorMsg(err instanceof Error ? err.message : 'Unable to export PDF report.');
    } finally {
      setPdfExporting(false);
    }
  };

  useEffect(() => {
    setPreferredLanguage(student.preferredLanguage);
  }, [student.preferredLanguage]);

  const toggleProgLang = (lang: ProgrammingLanguage) => {
    setEnabledLanguages((prev) =>
      prev.includes(lang)
        ? prev.length > 1
          ? prev.filter((l) => l !== lang)
          : prev
        : [...prev, lang]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    setError(null);
    try {
      const res = await apiRequest<{ student: StudentProfile }>('/api/profile/settings', {
        method: 'PUT',
        body: JSON.stringify({
          displayName,
          institutionName,
          courseStream,
          academicYear,
          cityLocation,
          learningGoal,
          preferredLanguage,
          enabledLanguages,
          skillLevel,
          appearance,
          mentorDetail,
          mentorDifficulty,
          notifyReminders,
          notifyChallenges,
          notifyAiTips,
        }),
      });
      onUpdateStudent(res.student);
      setStatusMsg(t.settings.saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async () => {
    const data = await apiRequest<unknown>('/api/profile/export');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `beyond-syntax-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleClearHistory = async () => {
    await apiRequest('/api/profile/history', { method: 'DELETE' });
    setConfirmClear(false);
    setStatusMsg('Your code runs, mistake history, and progress records were cleared.');
  };

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6">
      <form onSubmit={handleSave} className="space-y-6">
        {statusMsg && (
          <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300">
            {statusMsg}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Profile Details */}
        <section className="p-5 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="font-display text-base font-semibold">{t.settings.profileDetails}</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="setName" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                {t.settings.displayName}
              </label>
              <input
                id="setName"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="setEmail" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                {t.settings.email}
              </label>
              <input
                id="setEmail"
                type="text"
                disabled
                value={student.email}
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-100 dark:bg-[#0D141C] border border-slate-200 dark:border-slate-800 text-slate-500"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="setInstitute" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Educational Institute / College / School
              </label>
              <input
                id="setInstitute"
                type="text"
                value={institutionName}
                onChange={(e) => setInstitutionName(e.target.value)}
                placeholder="e.g. RV College of Engineering"
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="setCourse" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Course / Department / Stream
              </label>
              <input
                id="setCourse"
                type="text"
                value={courseStream}
                onChange={(e) => setCourseStream(e.target.value)}
                placeholder="e.g. B.Tech CSE, BCA, 12th"
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="setYear" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Academic Year / Grade
              </label>
              <input
                id="setYear"
                type="text"
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                placeholder="e.g. 2nd Year"
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="setCity" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                City / State
              </label>
              <input
                id="setCity"
                type="text"
                value={cityLocation}
                onChange={(e) => setCityLocation(e.target.value)}
                placeholder="e.g. Bengaluru, Karnataka"
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="setGoal" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              {t.settings.learningGoal}
            </label>
            <input
              id="setGoal"
              type="text"
              value={learningGoal}
              onChange={(e) => setLearningGoal(e.target.value)}
              className="w-full px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800"
            />
          </div>
        </section>

        {/* Languages & Appearance */}
        <section className="p-5 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 space-y-5">
          <h2 className="font-display text-base font-semibold">{t.settings.languagesAppearance}</h2>

          <div className="space-y-2">
            <label htmlFor="setLang" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              {t.settings.preferredExplanationLang}
            </label>
            <select
              id="setLang"
              value={preferredLanguage}
              onChange={(e) => setPreferredLanguage(e.target.value as ExplanationLanguage)}
              className="w-full sm:w-72 px-3.5 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800"
            >
              {EXPLANATION_LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nativeLabel} ({l.label})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
              {t.settings.programmingLanguages}
            </div>
            <div className="flex flex-wrap gap-2">
              {PROGRAMMING_LANGUAGES.map((l) => {
                const active = enabledLanguages.includes(l.id);
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => toggleProgLang(l.id)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                      active
                        ? 'bg-cyan-500/12 border-cyan-500 text-cyan-700 dark:text-cyan-300'
                        : 'bg-slate-50 dark:bg-[#0D141C] border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {l.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Appearance
            </div>
            <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800">
              {(['dark', 'light', 'system'] as AppearanceMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setAppearance(mode)}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-medium capitalize cursor-pointer ${
                    appearance === mode
                      ? 'bg-white dark:bg-[#1A2533] text-slate-900 dark:text-white'
                      : 'text-slate-500'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* AI Mentor & Notifications */}
        <section className="p-5 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 space-y-5">
          <h2 className="font-display text-base font-semibold">AI Mentor & Notifications</h2>
          <div className="grid sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="setSkill" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Skill Level
              </label>
              <select
                id="setSkill"
                value={skillLevel}
                onChange={(e) => setSkillLevel(e.target.value as SkillLevel)}
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800"
              >
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="setDetail" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Explanation Detail
              </label>
              <select
                id="setDetail"
                value={mentorDetail}
                onChange={(e) => setMentorDetail(e.target.value as MentorDetail)}
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800"
              >
                <option value="concise">Concise</option>
                <option value="balanced">Balanced</option>
                <option value="detailed">Detailed</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="setMentorDiff" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                Mentor Difficulty
              </label>
              <select
                id="setMentorDiff"
                value={mentorDifficulty}
                onChange={(e) => setMentorDifficulty(e.target.value as SkillLevel)}
                className="w-full px-3 py-2 text-sm rounded-lg bg-slate-50 dark:bg-[#0B1117] border border-slate-200 dark:border-slate-800"
              >
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </div>
          </div>

          <div className="space-y-2.5 text-xs">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyReminders}
                onChange={(e) => setNotifyReminders(e.target.checked)}
                className="accent-cyan-500"
              />
              <span>Enable learning reminders</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyChallenges}
                onChange={(e) => setNotifyChallenges(e.target.checked)}
                className="accent-cyan-500"
              />
              <span>Enable daily coding challenge prompts</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyAiTips}
                onChange={(e) => setNotifyAiTips(e.target.checked)}
                className="accent-cyan-500"
              />
              <span>Enable AI mentor progress suggestions</span>
            </label>
          </div>
        </section>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-medium flex items-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{saving ? t.settings.saving : t.settings.savePreferences}</span>
          </button>
        </div>
      </form>

      {/* MY LEARNING REPORT — Server-Generated Student PDF Export */}
      <section
        aria-label="My Learning Report"
        className="p-5 rounded-xl bg-white dark:bg-[#111922] border border-cyan-500/30 dark:border-cyan-500/25 space-y-5 shadow-sm"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#20D9D2]" />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#20D9D2]">
                MY LEARNING REPORT
              </span>
            </div>
            <h2 className="font-display text-base font-semibold">My Learning Report (PDF)</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Download a detailed PDF report of your programming journey and learning progress.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={pdfExporting}
            data-testid="export-progress-pdf-btn"
            className="px-4 py-2.5 rounded-lg bg-[#20D9D2] hover:bg-[#42C8E8] text-[#14171F] text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer transition-colors shrink-0"
          >
            {pdfExporting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Generating PDF Report...</span>
              </>
            ) : (
              <>
                <FileDown className="w-4 h-4" />
                <span>Export My Progress as PDF</span>
              </>
            )}
          </button>
        </div>

        {/* Date Range Selection */}
        <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
            <Calendar className="w-3.5 h-3.5 text-[#42C8E8]" />
            <span>Reporting Time Period</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'all', label: 'All Time' },
                { id: '30d', label: 'Last 30 Days' },
                { id: '90d', label: 'Last 90 Days' },
                { id: 'custom', label: 'Custom Date Range' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPdfDateRange(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                  pdfDateRange === opt.id
                    ? 'bg-cyan-500/15 border-[#20D9D2] text-cyan-600 dark:text-[#20D9D2]'
                    : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-slate-400 dark:hover:border-slate-500'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {pdfDateRange === 'custom' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Start Date
                </label>
                <input
                  type="date"
                  value={pdfStartDate}
                  onChange={(e) => setPdfStartDate(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0D131A] border border-slate-300 dark:border-slate-700 text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  End Date
                </label>
                <input
                  type="date"
                  value={pdfEndDate}
                  onChange={(e) => setPdfEndDate(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0D131A] border border-slate-300 dark:border-slate-700 text-xs"
                />
              </div>
            </div>
          )}
        </div>

        {/* Report Section Checkboxes */}
        <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Included Report Sections ({pdfSections.length} of {REPORT_SECTION_OPTIONS.length} selected)
            </span>
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => setPdfSections(REPORT_SECTION_OPTIONS.map((s) => s.id))}
                className="text-cyan-600 dark:text-[#20D9D2] hover:underline cursor-pointer"
              >
                Select All
              </button>
              <span className="text-slate-400">|</span>
              <button
                type="button"
                onClick={() =>
                  setPdfSections([
                    'student_profile',
                    'learning_overview',
                    'language_performance',
                    'concept_mastery',
                  ])
                }
                className="text-slate-500 dark:text-slate-400 hover:underline cursor-pointer"
              >
                Summary Only
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {REPORT_SECTION_OPTIONS.map((sec) => {
              const checked = pdfSections.includes(sec.id);
              return (
                <label
                  key={sec.id}
                  className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                    checked
                      ? 'bg-cyan-500/5 border-cyan-500/40 dark:bg-[#1C222D] dark:border-[#343C4A]'
                      : 'border-slate-200 dark:border-slate-800 opacity-75'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleReportSection(sec.id)}
                    className="mt-0.5 accent-[#20D9D2]"
                  />
                  <div>
                    <div className="font-medium text-slate-800 dark:text-slate-200">
                      {sec.label}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {sec.hint}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {pdfErrorMsg && (
          <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500 dark:text-rose-400">
            {pdfErrorMsg}
          </div>
        )}
        {pdfSuccessMsg && (
          <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{pdfSuccessMsg}</span>
          </div>
        )}
      </section>

      {/* Privacy & Data Controls */}
      <section className="p-5 rounded-xl bg-white dark:bg-[#111922] border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-base font-semibold">{t.settings.privacyControls}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Your code runs, mistake explanations, and learning paths belong solely to your student
            account. Code is retained only to power your Mistake History and progress charts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExport}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t.settings.exportData}</span>
          </button>

          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="px-4 py-2 rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 text-xs font-medium flex items-center gap-2 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t.settings.clearHistory}</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClearHistory}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium cursor-pointer"
              >
                Confirm Clear All History
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-3 py-2 text-xs text-slate-500 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
