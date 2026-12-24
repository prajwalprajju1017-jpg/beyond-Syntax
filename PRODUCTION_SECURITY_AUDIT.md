# Production Security Audit — Beyond Syntax

**Date:** 2026-12-24  
**Scope:** Full-stack codebase (`src/`, `server.ts`, `server/`, `backend/`), Supabase PostgreSQL (`rfxcofrumzignqvaatlu`), Vercel (`beyond-syntax-app.vercel.app`), Render (`beyond-syntax-api.onrender.com`).

## 1. Executive Summary
- **Critical issue fixed locally (Stage B):** Password reset code disclosure (`previewResetCode`) in `POST /api/auth/forgot-password` and email enumeration message mismatch.
- **High issues fixed locally (Stage B):**
  - Unconditional block on `POST /api/ai/config` in production (removed spoofable `Host: localhost` check).
  - Tiered rate limiting (`429` + `Retry-After`) across general API, auth, AI/Gemini, and code execution routes + sandbox concurrency limiter.
  - Security headers on Express (`server/security.ts`, `x-powered-by` disabled) and Vercel (`vercel.json` with Monaco/Three.js-compatible CSP and SPA rewrite).
  - Exact origin validation replacing substring matching in `server/auth.ts`.
- **Remaining architectural risk (requires future Stage C/D upgrade):**
  - Untrusted student code executes inside the same Docker container/UID as `server.ts` on Render.
  - In-memory rate limiting resets on restart and is per-instance (recommend Redis/Upstash Redis for multi-instance production).

## 2. Vulnerability Register

| ID | Severity | Finding | Status |
| --- | --- | --- | --- |
| SEC-01 | **Critical** | `POST /api/auth/forgot-password` returned `previewResetCode` in HTTP response | **Fixed locally** (`NODE_ENV !== 'production' && ALLOW_DEV_RESET_CODE === 'true'` only; generic message always returned) |
| SEC-02 | **High** | `POST /api/ai/config` trusted `Host: localhost` in production | **Fixed locally** (returns `403` unconditionally when `NODE_ENV === 'production'`) |
| SEC-03 | **High** | Missing rate limiting on auth, Gemini AI, and sandbox execution | **Fixed locally** (per-process tiered limiters + concurrency cap; Redis recommended for scale) |
| SEC-04 | **High** | Missing HTTP security headers on Express & Vercel | **Fixed locally** (`server/security.ts` + `vercel.json`) |
| SEC-05 | **High** | Same-container subprocess execution for Python/Java/Node/C/C++ | **Documented / Open** (env vars stripped, timeouts/caps active; recommend dedicated microVM/Judge0 service) |
| SEC-06 | **Medium** | Substring CSRF origin check in `server/auth.ts` | **Fixed locally** (exact `URL.origin` allowlist check) |
| SEC-07 | **Medium** | CSP requires `'unsafe-inline' 'unsafe-eval'` for Monaco Editor worker compatibility | **Accepted trade-off / Documented** |
| SEC-08 | **Low** | `SUPABASE_PUBLISHABLE_KEY` unset on Render (`/api/health` shows `configured: false`) | **Pending Stage C** (writes work via `SUPABASE_SECRET_KEY`) |

## 3. Verified Strong Controls
- Git history scan: **0** commits containing `sb_secret_`, `AQ.Ab8`, or `AIza`.
- `.gitignore` excludes `.env*` (allowing only `.env.example` and `backend/.env.example`).
- Frontend `src/`: **0** `dangerouslySetInnerHTML`, `eval()`, or `new Function()`.
- Only public `VITE_*` variables (`VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) enter the browser bundle.
- Auth tokens are held strictly in memory (`inMemoryToken` in `src/lib/api.ts`), not persisted in `localStorage`.
- All **17/17** Supabase `public` tables have Row Level Security enabled; Security Advisor reports **0** lints.
- `buildSandboxEnv()` strips server secrets (`GEMINI_API_KEY`, `SUPABASE_SECRET_KEY`, `SESSION_SECRET`) before spawning child processes.

## 4. Production Deployment Note
Local Stage B fixes are **not yet committed or deployed**. Deploy to Render and Vercel during Stage C/D after approval.
