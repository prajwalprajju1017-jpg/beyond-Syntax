# Incident Response Guide — Beyond Syntax

## 1. Exposed Secret / API Key
1. **Do NOT print or share** the leaked key in chat, logs, or tickets.
2. **Immediately rotate/revoke** the key at the provider:
   - `GEMINI_API_KEY` → Google AI Studio
   - `SUPABASE_SECRET_KEY` → Supabase Dashboard → **Settings → API**
   - `SESSION_SECRET` → Render Dashboard → **Environment** (invalidates all existing sessions immediately)
3. Update the new value in **Render Environment** (never Vercel `VITE_*`).
4. Trigger a manual redeploy on Render and verify `/api/health`.
5. Check provider usage logs for unauthorized requests.

## 2. Backend Down / 5xx Outage (Render)
1. Check `https://beyond-syntax-api.onrender.com/api/health`.
2. Inspect Render service logs (`srv-dcmgfnjtqb8s7389qjtg`) for OOM, crash loop, or missing env vars.
3. Roll back to the last known-good commit/deployment on Render if caused by a recent push.

## 3. Suspected Account Takeover / Auth Abuse
1. Rotate `SESSION_SECRET` on Render to invalidate all active tokens immediately.
2. Confirm `POST /api/auth/forgot-password` does **not** return `previewResetCode` and `NODE_ENV=production`.
3. Inspect `authLimiter` `429` logs and Supabase `students` records for unauthorized changes.

## 4. Database Issue / Accidental Deletion (Supabase)
1. Pause writes if active corruption/deletion is occurring.
2. Follow `BACKUP_AND_RECOVERY.md`: restore into a staging database first, verify counts, then selectively recover.
3. Verify RLS remains enabled on all 17 `public` tables after recovery.
