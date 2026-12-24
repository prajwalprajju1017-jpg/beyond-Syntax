"""Server-side Student Progress PDF Report Generator using ReportLab."""
from __future__ import annotations

import base64
from datetime import datetime, timezone
import io
import json
import sys
from typing import Any

from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics.shapes import Drawing, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas
from reportlab.platypus import (
    KeepTogether,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

ALL_REPORT_SECTIONS = [
    "student_profile",
    "learning_overview",
    "language_performance",
    "coding_activity",
    "concept_mastery",
    "mistake_history",
    "practice_assessments",
    "independent_solving",
    "learning_paths",
    "visual_thinking",
]

NAVY = colors.HexColor("#14171F")
SLATE = colors.HexColor("#1C222D")
CARD_BG = colors.HexColor("#F4F7FA")
BORDER = colors.HexColor("#D2DCE8")
CYAN = colors.HexColor("#0891B2")
CYAN_BRIGHT = colors.HexColor("#20D9D2")
GREEN = colors.HexColor("#059669")
AMBER = colors.HexColor("#D97706")
ROSE = colors.HexColor("#E11D48")
TEXT_DARK = colors.HexColor("#0F172A")
TEXT_MUTED = colors.HexColor("#475569")


class _NumberedCanvas(canvas.Canvas):
    def __init__(self, *args, student_name: str = "Student", generated_date: str = "", **kwargs):
        super().__init__(*args, **kwargs)
        self._saved_page_states: list[dict] = []
        self._student_name = student_name
        self._generated_date = generated_date

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        num_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self._draw_chrome(num_pages)
            super().showPage()
        super().save()

    def _draw_chrome(self, page_count: int):
        w, h = A4
        # Top header band
        self.saveState()
        self.setFillColor(NAVY)
        self.rect(0, h - 14 * mm, w, 14 * mm, fill=1, stroke=0)
        self.setFillColor(CYAN_BRIGHT)
        self.rect(0, h - 14.7 * mm, w, 0.7 * mm, fill=1, stroke=0)
        self.setFillColor(colors.white)
        self.setFont("Helvetica-Bold", 9.5)
        self.drawString(16 * mm, h - 9.2 * mm, "Code-to-Concept  |  Beyond Syntax")
        self.setFont("Helvetica", 8.5)
        self.setFillColor(colors.HexColor("#CBD5E1"))
        self.drawRightString(w - 16 * mm, h - 9.2 * mm, f"Progress Report  ·  {self._generated_date}")

        # Bottom footer
        self.setStrokeColor(BORDER)
        self.setLineWidth(0.6)
        self.line(16 * mm, 13 * mm, w - 16 * mm, 13 * mm)
        self.setFillColor(TEXT_MUTED)
        self.setFont("Helvetica", 8)
        self.drawString(16 * mm, 8.2 * mm, f"Prepared for {self._student_name}  ·  Confidential Student Record")
        self.drawRightString(w - 16 * mm, 8.2 * mm, f"Page {self._pageNumber} of {page_count}")
        self.restoreState()


def _safe_para(text: Any, style: ParagraphStyle) -> Paragraph:
    clean = str(text if text is not None else "")
    clean = clean.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    return Paragraph(clean, style)


def _section_heading(title: str, subtitle: str, styles: dict[str, ParagraphStyle]) -> list[Any]:
    return [
        Spacer(1, 3 * mm),
        Paragraph(title, styles["section_title"]),
        Paragraph(subtitle, styles["section_sub"]),
        Spacer(1, 2.5 * mm),
    ]


def _styled_table(data: list[list[Any]], col_widths: list[float]) -> Table:
    tbl = Table(data, colWidths=col_widths, repeatRows=1)
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), SLATE),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, 0), 8.5),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 6),
                ("TOPPADDING", (0, 0), (-1, 0), 6),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, CARD_BG]),
                ("GRID", (0, 0), (-1, -1), 0.45, BORDER),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 1), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 1), (-1, -1), 5),
            ]
        )
    )
    return tbl


def _make_bar_chart(title: str, categories: list[str], series_data: list[list[float]], series_names: list[str]) -> Drawing:
    drawing = Drawing(174 * mm, 52 * mm)
    drawing.add(Rect(0, 0, 174 * mm, 52 * mm, fillColor=CARD_BG, strokeColor=BORDER, strokeWidth=0.6, rx=4, ry=4))
    drawing.add(String(6 * mm, 45.5 * mm, title, fontName="Helvetica-Bold", fontSize=9, fillColor=TEXT_DARK))

    if not categories or not series_data or not any(any(v > 0 for v in s) for s in series_data):
        drawing.add(String(6 * mm, 24 * mm, "No activity data recorded in this period.", fontName="Helvetica", fontSize=8.5, fillColor=TEXT_MUTED))
        return drawing

    chart = VerticalBarChart()
    chart.x = 14 * mm
    chart.y = 8 * mm
    chart.height = 31 * mm
    chart.width = 152 * mm
    chart.data = series_data
    chart.categoryAxis.categoryNames = [str(c)[:14] for c in categories]
    chart.categoryAxis.labels.fontName = "Helvetica"
    chart.categoryAxis.labels.fontSize = 7.5
    chart.valueAxis.valueMin = 0
    max_v = max(max(s) for s in series_data) if series_data else 1
    chart.valueAxis.valueMax = max(2, int(max_v * 1.2) + 1)
    chart.valueAxis.valueStep = max(1, chart.valueAxis.valueMax // 4)
    chart.valueAxis.labels.fontName = "Helvetica"
    chart.valueAxis.labels.fontSize = 7.5
    palette = [CYAN, GREEN, AMBER]
    for idx in range(len(series_data)):
        chart.bars[idx].fillColor = palette[idx % len(palette)]
        chart.bars[idx].strokeColor = palette[idx % len(palette)]
    chart.barLabelFormat = "%d"
    chart.barLabels.nudge = 3
    chart.barLabels.fontSize = 7
    drawing.add(chart)

    # Tiny legend top-right
    lx = 122 * mm
    for idx, label in enumerate(series_names[:2]):
        col = palette[idx % len(palette)]
        drawing.add(Rect(lx, 45.5 * mm, 3 * mm, 2.5 * mm, fillColor=col, strokeColor=col))
        drawing.add(String(lx + 4 * mm, 45.7 * mm, label, fontName="Helvetica", fontSize=7.5, fillColor=TEXT_MUTED))
        lx += 24 * mm

    return drawing


def build_progress_report_pdf(data: dict[str, Any]) -> bytes:
    """Render an authentic, student-scoped ReportLab PDF strictly from real DB records."""
    buf = io.BytesIO()
    selected = set(data.get("sections") or ALL_REPORT_SECTIONS)
    selected = selected.intersection(ALL_REPORT_SECTIONS)
    if not selected:
        selected = set(ALL_REPORT_SECTIONS)

    student = data.get("student") or {}
    student_name = str(student.get("displayName") or student.get("full_name") or "Student")
    student_id = str(student.get("id") or "")
    generated_at = str(data.get("generatedAt") or datetime.now(timezone.utc).strftime("%Y-%m-%d"))
    date_label = str(data.get("dateRangeLabel") or "All Time")
    start_date = data.get("startDate")
    end_date = data.get("endDate")
    period_str = (
        f"{date_label} ({start_date or '...'} to {end_date or '...'})"
        if (start_date or end_date)
        else date_label
    )

    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=20 * mm,
        bottomMargin=18 * mm,
        title=f"Code-to-Concept Progress Report - {student_name}",
        author="Code-to-Concept (Beyond Syntax)",
    )

    base = getSampleStyleSheet()
    styles: dict[str, ParagraphStyle] = {
        "hero_title": ParagraphStyle("HeroTitle", parent=base["Heading1"], fontName="Helvetica-Bold", fontSize=18, leading=22, textColor=NAVY, spaceAfter=2),
        "hero_sub": ParagraphStyle("HeroSub", parent=base["Normal"], fontName="Helvetica", fontSize=9.5, leading=13, textColor=TEXT_MUTED, spaceAfter=6),
        "section_title": ParagraphStyle("SecTitle", parent=base["Heading2"], fontName="Helvetica-Bold", fontSize=12.5, leading=16, textColor=NAVY, spaceBefore=2, spaceAfter=1),
        "section_sub": ParagraphStyle("SecSub", parent=base["Normal"], fontName="Helvetica", fontSize=8.5, leading=11, textColor=TEXT_MUTED),
        "body": ParagraphStyle("Body", parent=base["Normal"], fontName="Helvetica", fontSize=9, leading=12.5, textColor=TEXT_DARK),
        "cell": ParagraphStyle("Cell", parent=base["Normal"], fontName="Helvetica", fontSize=8, leading=10.5, textColor=TEXT_DARK),
        "cell_bold": ParagraphStyle("CellBold", parent=base["Normal"], fontName="Helvetica-Bold", fontSize=8, leading=10.5, textColor=NAVY),
        "empty": ParagraphStyle("Empty", parent=base["Normal"], fontName="Helvetica-Oblique", fontSize=9, leading=12, textColor=TEXT_MUTED, backColor=CARD_BG, borderColor=BORDER, borderWidth=0.5, borderPadding=7),
    }

    overview = data.get("overview") or {}
    lang_breakdown: list[dict] = data.get("languageBreakdown") or []
    weekly_activity: list[dict] = data.get("weeklyActivity") or []
    concept_mastery: list[dict] = data.get("conceptMastery") or []
    mistakes: dict[str, Any] = data.get("mistakes") or {}
    assessments: dict[str, Any] = data.get("assessments") or {}
    paths: list[dict] = data.get("learningPaths") or []
    visual_activity: dict[str, Any] = data.get("visualThinking") or {}
    recommendations: list[str] = data.get("recommendations") or []

    # Organize selected content into logical report groups so only needed pages render
    story: list[Any] = []
    has_prior_page = False

    # GROUP 1: COVER & STUDENT SUMMARY (Page 1)
    if "student_profile" in selected or "learning_overview" in selected:
        story.append(Paragraph("Student Learning Progress Report", styles["hero_title"]))
        story.append(Paragraph(f"Code-to-Concept (Beyond Syntax)  ·  Reporting Period: {period_str}", styles["hero_sub"]))

        if "student_profile" in selected:
            langs_sel = ", ".join(student.get("enabledLanguages") or []) or "Not specified"
            prof_rows = [
                [_safe_para("Student Profile Field", styles["cell_bold"]), _safe_para("Recorded Value", styles["cell_bold"]), _safe_para("Student Profile Field", styles["cell_bold"]), _safe_para("Recorded Value", styles["cell_bold"])],
                [_safe_para("Student Name", styles["cell_bold"]), _safe_para(student_name, styles["cell"]), _safe_para("Student ID", styles["cell_bold"]), _safe_para(student_id or "N/A", styles["cell"])],
                [_safe_para("Email", styles["cell_bold"]), _safe_para(student.get("email") or "N/A", styles["cell"]), _safe_para("Skill Level", styles["cell_bold"]), _safe_para(str(student.get("skillLevel") or "beginner").title(), styles["cell"])],
                [_safe_para("Explanation Language", styles["cell_bold"]), _safe_para(student.get("preferredLanguage") or "English", styles["cell"]), _safe_para("Selected Languages", styles["cell_bold"]), _safe_para(langs_sel.upper(), styles["cell"])],
                [_safe_para("Institution", styles["cell_bold"]), _safe_para(student.get("institutionName") or "—", styles["cell"]), _safe_para("Report Date", styles["cell_bold"]), _safe_para(generated_at, styles["cell"])],
            ]
            story.append(_styled_table(prof_rows, [32 * mm, 55 * mm, 34 * mm, 57 * mm]))
            story.append(Spacer(1, 5 * mm))

        if "learning_overview" in selected:
            story.extend(_section_heading("Overall Activity Summary", "Persisted metrics within the selected reporting window.", styles))
            tot_runs = int(overview.get("totalCodeRuns", 0))
            succ_runs = int(overview.get("successfulRuns", 0))
            if tot_runs == 0 and int(overview.get("practiceAttempts", 0)) == 0 and int(overview.get("quizAttempts", 0)) == 0 and len(paths) == 0:
                story.append(Paragraph("No learning activity recorded for this period.", styles["empty"]))
            else:
                rate = round((succ_runs / tot_runs) * 100) if tot_runs > 0 else 0
                ov_rows = [
                    [
                        _safe_para("Code Runs", styles["cell_bold"]),
                        _safe_para("Successful Runs", styles["cell_bold"]),
                        _safe_para("Avg Concept Mastery", styles["cell_bold"]),
                        _safe_para("Lessons Completed", styles["cell_bold"]),
                        _safe_para("Current Streak", styles["cell_bold"]),
                    ],
                    [
                        _safe_para(f"{tot_runs}", styles["cell"]),
                        _safe_para(f"{succ_runs} ({rate}%)", styles["cell"]),
                        _safe_para(f"{overview.get('averageMasteryPercent', 0)}%", styles["cell"]),
                        _safe_para(f"{overview.get('completedLessons', 0)} / {overview.get('totalLessons', 0)}", styles["cell"]),
                        _safe_para(f"{overview.get('currentStreakDays', 0)} day(s) (Best: {overview.get('longestStreakDays', 0)})", styles["cell"]),
                    ],
                ]
                story.append(_styled_table(ov_rows, [28 * mm, 36 * mm, 36 * mm, 36 * mm, 42 * mm]))
        has_prior_page = True

    # GROUP 2: PROGRAMMING PERFORMANCE & CODING ACTIVITY
    if "language_performance" in selected or "coding_activity" in selected:
        if has_prior_page:
            story.append(PageBreak())
        has_prior_page = True
        story.extend(_section_heading("Programming Performance & Coding Activity", "Verified execution statistics and period activity.", styles))

        if "language_performance" in selected:
            if not lang_breakdown:
                story.append(Paragraph("No learning activity recorded for this period.", styles["empty"]))
            else:
                lb_rows = [[
                    _safe_para("Language", styles["cell_bold"]),
                    _safe_para("Code Attempts", styles["cell_bold"]),
                    _safe_para("Successful Runs", styles["cell_bold"]),
                    _safe_para("Success Rate", styles["cell_bold"]),
                    _safe_para("Errors Logged", styles["cell_bold"]),
                ]]
                cats, runs_s, succ_s = [], [], []
                for row in lang_breakdown:
                    a = int(row.get("attempts", 0))
                    s = int(row.get("successes", 0))
                    e = int(row.get("mistakes", 0))
                    pct = f"{round((s / a) * 100)}%" if a > 0 else "0%"
                    lb_rows.append([
                        _safe_para(str(row.get("language", "")).upper(), styles["cell_bold"]),
                        _safe_para(a, styles["cell"]),
                        _safe_para(s, styles["cell"]),
                        _safe_para(pct, styles["cell"]),
                        _safe_para(e, styles["cell"]),
                    ])
                    cats.append(str(row.get("language", "")).upper())
                    runs_s.append(float(a))
                    succ_s.append(float(s))
                story.append(_styled_table(lb_rows, [36 * mm, 35 * mm, 37 * mm, 35 * mm, 35 * mm]))
                story.append(Spacer(1, 4 * mm))
                story.append(_make_bar_chart("Submissions vs Successful Runs by Language", cats, [runs_s, succ_s], ["Attempts", "Success"]))
                story.append(Spacer(1, 4 * mm))

        if "coding_activity" in selected:
            story.extend(_section_heading("Recent Activity Timeline", "Daily coding sessions, quizzes, and practice attempts.", styles))
            if not weekly_activity or not any((int(w.get("codeRuns", 0)) + int(w.get("quizzes", 0)) + int(w.get("practice", 0))) > 0 for w in weekly_activity):
                story.append(Paragraph("No learning activity recorded for this period.", styles["empty"]))
            else:
                act_cats = [str(w.get("label") or w.get("date", "")) for w in weekly_activity[-10:]]
                act_runs = [float(w.get("codeRuns", 0)) for w in weekly_activity[-10:]]
                act_q = [float(w.get("quizzes", 0)) + float(w.get("practice", 0)) for w in weekly_activity[-10:]]
                story.append(_make_bar_chart("Recent Activity Breakdown", act_cats, [act_runs, act_q], ["Code Runs", "Practice/Quiz"]))

    # GROUP 3: CONCEPT MASTERY & LEARNING PATHS
    if "concept_mastery" in selected or "learning_paths" in selected:
        if has_prior_page:
            story.append(PageBreak())
        has_prior_page = True
        if "concept_mastery" in selected:
            story.extend(_section_heading("Concept Mastery", "Calculated from real quizzes, targeted checks, and challenge outcomes.", styles))
            if not concept_mastery:
                story.append(Paragraph("No learning activity recorded for this period.", styles["empty"]))
            else:
                strong = [c for c in concept_mastery if float(c.get("masteryPercent", 0)) >= 75]
                needs_rev = [c for c in concept_mastery if float(c.get("masteryPercent", 0)) < 50]
                story.append(Paragraph(
                    f"Tracked Concepts: <b>{len(concept_mastery)}</b>  ·  Strong (&ge;75%): <b>{len(strong)}</b>  ·  Needs Revision (&lt;50%): <b>{len(needs_rev)}</b>",
                    styles["body"],
                ))
                story.append(Spacer(1, 2.5 * mm))
                cm_rows = [[
                    _safe_para("Concept", styles["cell_bold"]),
                    _safe_para("Attempts", styles["cell_bold"]),
                    _safe_para("Correct", styles["cell_bold"]),
                    _safe_para("Mastery %", styles["cell_bold"]),
                    _safe_para("Status", styles["cell_bold"]),
                ]]
                for c in concept_mastery[:25]:
                    pct = float(c.get("masteryPercent", 0))
                    stat = "Strong" if pct >= 75 else ("Developing" if pct >= 50 else "Needs Revision")
                    cm_rows.append([
                        _safe_para(c.get("conceptLabel") or c.get("conceptId"), styles["cell"]),
                        _safe_para(c.get("evidenceCount", 0), styles["cell"]),
                        _safe_para(c.get("correctCount", 0), styles["cell"]),
                        _safe_para(f"{round(pct, 1)}%", styles["cell"]),
                        _safe_para(stat, styles["cell_bold"]),
                    ])
                story.append(_styled_table(cm_rows, [64 * mm, 24 * mm, 24 * mm, 28 * mm, 38 * mm]))
                story.append(Spacer(1, 4 * mm))

        if "learning_paths" in selected:
            story.extend(_section_heading("Learning Path Completion", "Personalized step-by-step paths and lesson progress.", styles))
            if not paths:
                story.append(Paragraph("No learning activity recorded for this period.", styles["empty"]))
            else:
                lp_rows = [[
                    _safe_para("Path Title", styles["cell_bold"]),
                    _safe_para("Language", styles["cell_bold"]),
                    _safe_para("Progress", styles["cell_bold"]),
                    _safe_para("Status", styles["cell_bold"]),
                ]]
                for p in paths[:20]:
                    lp_rows.append([
                        _safe_para(p.get("title"), styles["cell"]),
                        _safe_para(str(p.get("language", "")).upper(), styles["cell"]),
                        _safe_para(f"{p.get('completedSteps', 0)} / {p.get('totalSteps', 0)} steps", styles["cell"]),
                        _safe_para(str(p.get("status", "active")).title(), styles["cell_bold"]),
                    ])
                story.append(_styled_table(lp_rows, [76 * mm, 28 * mm, 40 * mm, 34 * mm]))

    # GROUP 4: MISTAKE ANALYSIS HISTORY
    if "mistake_history" in selected:
        if has_prior_page:
            story.append(PageBreak())
        has_prior_page = True
        story.extend(_section_heading("Mistake Analysis History", "Categorized diagnostics and independent error resolution.", styles))
        total_m = int(mistakes.get("total", 0))
        fixed_m = int(mistakes.get("fixed", 0))
        cat_counts: list[dict] = mistakes.get("byCategory") or []
        recent_m: list[dict] = mistakes.get("recent") or []
        if total_m == 0:
            story.append(Paragraph("No learning activity recorded for this period.", styles["empty"]))
        else:
            story.append(Paragraph(
                f"Total Mistakes Logged: <b>{total_m}</b>  ·  Resolved: <b>{fixed_m}</b>  ·  Open / Unresolved: <b>{max(0, total_m - fixed_m)}</b>",
                styles["body"],
            ))
            story.append(Spacer(1, 2.5 * mm))
            if cat_counts:
                cat_rows = [[_safe_para("Error Category", styles["cell_bold"]), _safe_para("Occurrences", styles["cell_bold"])]]
                for row in cat_counts:
                    cat_rows.append([_safe_para(row.get("category"), styles["cell"]), _safe_para(row.get("count", 0), styles["cell"])])
                story.append(_styled_table(cat_rows, [118 * mm, 60 * mm]))
                story.append(Spacer(1, 3.5 * mm))
            if recent_m:
                mr_rows = [[
                    _safe_para("Date", styles["cell_bold"]),
                    _safe_para("Lang", styles["cell_bold"]),
                    _safe_para("Category", styles["cell_bold"]),
                    _safe_para("Concept / Issue", styles["cell_bold"]),
                    _safe_para("Status", styles["cell_bold"]),
                ]]
                for m in recent_m[:15]:
                    mr_rows.append([
                        _safe_para(str(m.get("createdAt", ""))[:10], styles["cell"]),
                        _safe_para(str(m.get("language", "")).upper(), styles["cell"]),
                        _safe_para(m.get("category") or "Other", styles["cell"]),
                        _safe_para(f"{m.get('concept', '')}: {str(m.get('issue', ''))[:95]}", styles["cell"]),
                        _safe_para("Resolved" if m.get("fixed") else "Open", styles["cell_bold"]),
                    ])
                story.append(_styled_table(mr_rows, [23 * mm, 16 * mm, 32 * mm, 83 * mm, 24 * mm]))

    # GROUP 5: ASSESSMENTS, INDEPENDENT SOLVING & VISUAL THINKING
    if any(k in selected for k in ("practice_assessments", "independent_solving", "visual_thinking")):
        if has_prior_page:
            story.append(PageBreak())
        if "practice_assessments" in selected or "independent_solving" in selected:
            story.extend(_section_heading("Practice, Assessments & Independent Solving", "Targeted Concept Check scores, quizzes, and coding challenges.", styles))
            t_list: list[dict] = assessments.get("targetedChecks") or []
            p_total = int(overview.get("practiceAttempts", 0))
            q_total = int(overview.get("quizAttempts", 0))
            if p_total == 0 and q_total == 0 and len(t_list) == 0:
                story.append(Paragraph("No learning activity recorded for this period.", styles["empty"]))
            else:
                if "independent_solving" in selected:
                    indep_rows = [[
                        _safe_para("Practice Submissions", styles["cell_bold"]),
                        _safe_para("Challenges Solved", styles["cell_bold"]),
                        _safe_para("Quizzes Answered", styles["cell_bold"]),
                        _safe_para("Quiz Accuracy", styles["cell_bold"]),
                    ], [
                        _safe_para(p_total, styles["cell"]),
                        _safe_para(overview.get("solvedChallenges", 0), styles["cell"]),
                        _safe_para(q_total, styles["cell"]),
                        _safe_para(f"{overview.get('quizAccuracyPercent', 0)}%", styles["cell"]),
                    ]]
                    story.append(_styled_table(indep_rows, [45 * mm, 45 * mm, 44 * mm, 44 * mm]))
                    story.append(Spacer(1, 3.5 * mm))
                if "practice_assessments" in selected and t_list:
                    tc_rows = [[
                        _safe_para("Date", styles["cell_bold"]),
                        _safe_para("Lang", styles["cell_bold"]),
                        _safe_para("Primary Concept", styles["cell_bold"]),
                        _safe_para("Score", styles["cell_bold"]),
                        _safe_para("Status", styles["cell_bold"]),
                    ]]
                    for a in t_list[:15]:
                        tc_rows.append([
                            _safe_para(str(a.get("createdAt", ""))[:10], styles["cell"]),
                            _safe_para(str(a.get("language", "")).upper(), styles["cell"]),
                            _safe_para(a.get("conceptLabel") or a.get("conceptId"), styles["cell"]),
                            _safe_para(f"{a.get('correctAnswers', 0)}/{a.get('totalQuestions', 0)} ({round(float(a.get('scorePercent', 0)))}%)", styles["cell"]),
                            _safe_para(str(a.get("status", "")).replace("_", " ").title(), styles["cell"]),
                        ])
                    story.append(_styled_table(tc_rows, [24 * mm, 18 * mm, 76 * mm, 34 * mm, 26 * mm]))
                    story.append(Spacer(1, 3.5 * mm))

        if "visual_thinking" in selected:
            story.extend(_section_heading("Visual Code Thinking Activity", "Step-by-step execution visualizations recorded.", styles))
            v_total = int(visual_activity.get("totalTraces", 0))
            if v_total == 0:
                story.append(Paragraph("No learning activity recorded for this period.", styles["empty"]))
            else:
                by_lang = visual_activity.get("byLanguage") or []
                vt_rows = [[_safe_para("Total Visualizations", styles["cell_bold"]), _safe_para("Language Breakdown", styles["cell_bold"])]]
                breakdown_txt = ", ".join(f"{str(x.get('language', '')).upper()}: {x.get('count', 0)}" for x in by_lang) or "Recorded"
                vt_rows.append([_safe_para(v_total, styles["cell"]), _safe_para(breakdown_txt, styles["cell"])])
                story.append(_styled_table(vt_rows, [48 * mm, 130 * mm]))
                story.append(Spacer(1, 3.5 * mm))

        if recommendations:
            rec_block = [
                *_section_heading("Recommended Learning Priorities", "Generated from your current mastery and unresolved mistakes.", styles),
            ]
            for r in recommendations[:6]:
                rec_block.append(Paragraph(f"&bull; {r}", styles["body"]))
            story.append(KeepTogether(rec_block))

    if not story:
        story.append(Paragraph("No report sections were selected or no learning activity recorded for this period.", styles["empty"]))

    doc.build(
        story,
        canvasmaker=lambda *args, **kwargs: _NumberedCanvas(
            *args, student_name=student_name, generated_date=generated_at, **kwargs
        ),
    )
    return buf.getvalue()


def main() -> None:
    raw = sys.stdin.read()
    payload = json.loads(raw) if raw.strip() else {}
    pdf_bytes = build_progress_report_pdf(payload)
    sys.stdout.write(json.dumps({
        "ok": True,
        "pdf_base64": base64.b64encode(pdf_bytes).decode("ascii"),
        "byte_length": len(pdf_bytes),
    }))
    sys.stdout.flush()


if __name__ == "__main__":
    main()
