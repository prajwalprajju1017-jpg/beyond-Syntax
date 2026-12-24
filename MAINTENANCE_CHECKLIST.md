# Maintenance Checklist — Beyond Syntax

## Weekly
- [ ] Verify `GET https://beyond-syntax-api.onrender.com/api/health` returns `200 OK`.
- [ ] Check Render logs for repeated `429`, `5xx`, Gemini timeout, or memory spike events.
- [ ] Check Vercel deployment status and browser console on `https://beyond-syntax-app.vercel.app`.
- [ ] Export a verified Supabase backup if on Free tier.

## Monthly
- [ ] Run `npm outdated` and review security advisories (`npm audit --omit=dev`).
- [ ] Review Supabase Security & Performance Advisors (`get_advisors`).
- [ ] Verify `SUPABASE_SECRET_KEY`, `GEMINI_API_KEY`, and `SESSION_SECRET` remain strictly backend-only.
- [ ] Review Gemini API quota and spend in Google AI Studio.
- [ ] Confirm no `@guest.beyondsyntax.local` rows exist in Supabase `public.students`.

## Quarterly
- [ ] Rotate `SESSION_SECRET` (invalidates active sessions gracefully) and `GEMINI_API_KEY` if shared or aged.
- [ ] Test a database backup restore in a separate staging database.
- [ ] Re-audit CSP headers (`vercel.json`) and CORS allowlist (`ALLOWED_ORIGINS` on Render).
- [ ] Review sandbox isolation requirements as student count grows.
