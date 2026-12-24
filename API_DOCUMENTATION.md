# API Documentation — Beyond Syntax

**Production Base URL:** `https://beyond-syntax-api.onrender.com`  
**Local Base URL:** `http://localhost:3000`  
**Auth Method:** `Authorization: Bearer <token>` (primary cross-origin) or `HttpOnly` cookie `c2c_session` (same-origin) with exact-origin CSRF check.

## Rate Limit Tiers
| Tier | Applies To | Window | Limit | Key |
| --- | --- | --- | --- | --- |
| General | All `/api/*` | 60s | 180 req | IP |
| Auth | `/api/auth/login`, `register`, `forgot-password`, `reset-password`, `guest` | 15m | 20 req | IP |
| AI / Gemini | `/api/ai/test`, `/api/i18n/translate`, `/api/studio/explain*`, `/api/studio/concept-check/generate`, `/api/mentor/paths`, `/api/mentor/chat`, `/api/practice/mistake-quiz`, `/api/visualizer/trace/:traceId/explain` | 60s | 20 req | User/IP |
| Sandbox / Execution | `/api/studio/run`, `/api/visualizer/trace`, `/api/studio/analyze`, `/api/studio/syntax-check`, `/api/studio/logical-analyze`, `/api/ast/tree`, `/api/practice/challenge-submit` | 60s | 15 req + max 3 concurrent | User/IP |

Exceeded limits return `429 Too Many Requests` with `Retry-After` and `X-RateLimit-*` headers.

## Endpoints

### Health & i18n (Public)
- `GET /api/health` — Service, Supabase status, Gemini status, and supported languages count.
- `GET /api/i18n/languages` — List all 7 supported explanation languages.
- `GET /api/i18n/translations` / `GET /api/i18n/translations/:lang` — Fetch UI translation bundle.
- `POST /api/i18n/translate` *(Auth, AI limiter)* — Dynamic Gemini translation.

### Authentication & Profile
- `POST /api/auth/register` *(Auth limiter)* — Register student account.
- `POST /api/auth/login` *(Auth limiter)* — Sign in; returns session token + sets cookie.
- `POST /api/auth/guest` *(Auth limiter)* — Start isolated guest session (not synced to Supabase).
- `POST /api/auth/forgot-password` *(Auth limiter)* — Issues reset code hash; **never returns code in production**.
- `POST /api/auth/reset-password` *(Auth limiter)* — Verify 6-digit code and update password hash.
- `POST /api/auth/logout` — Clear session cookie.
- `GET /api/auth/me` *(Auth)* — Current authenticated student profile.
- `PUT /api/profile/onboarding`, `PUT /api/profile/settings`, `PUT /api/profile/language` *(Auth)*
- `GET /api/profile/export`, `GET /api/progress/export/pdf`, `DELETE /api/profile/history` *(Auth)*

### AI Configuration
- `GET /api/ai/status` *(Auth)* — Masked key + active model (`gemini-3.5-flash-lite`).
- `POST /api/ai/config` *(Auth, **disabled with `403` in production**)* — Localhost dev key update only.
- `POST /api/ai/test` *(Auth, AI limiter)* — Live Gemini connectivity check.

### Code Studio, Visualizer & AST
- `GET /api/studio/starter`, `GET /api/studio/runtimes` *(Auth)*
- `POST /api/studio/run` *(Auth, Sandbox limiter + concurrency cap)* — Execute code in subprocess sandbox.
- `POST /api/studio/syntax-check`, `POST /api/studio/analyze`, `POST /api/studio/logical-analyze` *(Auth, Sandbox limiter)*
- `POST /api/studio/explain`, `POST /api/studio/explain-diagnostic`, `POST /api/studio/explain-syntax`, `POST /api/studio/concept-check/generate` *(Auth, AI limiter)*
- `POST /api/studio/quiz-answer` *(Auth)*
- `POST /api/visualizer/trace` *(Auth, Sandbox limiter)*, `POST /api/visualizer/trace/:traceId/explain` *(Auth, AI limiter)*
- `GET /api/visualizer/history`, `GET /api/visualizer/trace/:traceId`, `DELETE /api/visualizer/trace/:traceId`, `DELETE /api/visualizer/history` *(Auth)*
- `GET /api/ast/latest`, `POST /api/ast/tree` *(Auth, Sandbox limiter)*

### AI Mentor, Practice & Analytics
- `GET /api/mentor/overview` *(Auth)*
- `POST /api/mentor/paths`, `POST /api/mentor/chat` *(Auth, AI limiter)*
- `POST /api/mentor/paths/:pathId/steps/:stepId/complete` *(Auth)*
- `GET /api/practice/overview`, `GET /api/practice/challenge-history` *(Auth)*
- `POST /api/practice/mistake-quiz` *(Auth, AI limiter)*
- `POST /api/practice/quiz-submit`, `POST /api/practice/challenge-session/start`, `POST /api/practice/challenge-submit` *(Auth)*
- `GET /api/concept-map`, `GET /api/concept-map/stream` *(Auth, SSE)*
- `GET /api/analytics`, `GET /api/mistakes`, `GET /api/notifications`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all` *(Auth)*
