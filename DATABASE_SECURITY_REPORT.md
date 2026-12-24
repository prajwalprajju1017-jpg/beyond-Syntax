# Database Security Report — Beyond Syntax

**Supabase Project:** `rfxcofrumzignqvaatlu`  
**Audit Date:** 2026-12-24  
**Database Engine:** PostgreSQL (Supabase Managed)

## 1. Row Level Security (RLS) Status
All **17/17** tables in the `public` schema have **RLS enabled** (`rowsecurity = true`):

| Table | RLS Enabled | Policy Count |
| --- | --- | --- |
| `students` | Yes | 3 |
| `challenge_integrity_events` | Yes | 1 |
| `challenge_sessions` | Yes | 1 |
| `code_runs` | Yes | 1 |
| `concept_progress` | Yes | 1 |
| `execution_traces` | Yes | 1 |
| `learning_path_steps` | Yes | 1 |
| `learning_paths` | Yes | 1 |
| `mentor_messages` | Yes | 1 |
| `mistake_records` | Yes | 1 |
| `notifications` | Yes | 1 |
| `practice_attempts` | Yes | 1 |
| `quiz_attempts` | Yes | 1 |
| `targeted_assessment_questions` | Yes | 1 |
| `targeted_assessments` | Yes | 1 |
| `trace_steps` | Yes | 1 |
| `translation_cache` | Yes | 1 |

## 2. Supabase Advisor Results
- **Security Advisor:** **`0` lints** (no exposed un-RLS tables, no insecure views).
- **Performance Advisor:** `3` `INFO` lints (`unused_index`):
  - `idx_trace_steps_trace_step` on `public.trace_steps`
  - `idx_targeted_assessment_questions_assess_pos` on `public.targeted_assessment_questions`
  - `idx_challenge_integrity_events_session` on `public.challenge_integrity_events`
  - **Recommendation:** **Keep** these indexes — they appear unused only because the tables currently have zero/low production rows.

## 3. Data Isolation & Secret Key Usage
- Backend writes use `SUPABASE_SECRET_KEY` strictly server-side (`server/supabase.ts`), gated by `requireAuth` deriving `studentId` from verified HMAC session tokens (never trusting client-supplied `studentId`).
- Guest accounts (`@guest.beyondsyntax.local`) are blocked from syncing to Supabase via `isGuestEmail()`.
- Passwords are hashed with Node `crypto.scryptSync` + per-user random 16-byte salt and verified with `crypto.timingSafeEqual`.

## 4. Recommendations (Stage C)
- Add `SUPABASE_PUBLISHABLE_KEY` to Render env vars for full `/api/health` parity.
- Keep regular SQL backups / verify Point-in-Time Recovery (see `BACKUP_AND_RECOVERY.md`).
- Never disable RLS on any `public` table or expose `SUPABASE_SECRET_KEY` in client code.
