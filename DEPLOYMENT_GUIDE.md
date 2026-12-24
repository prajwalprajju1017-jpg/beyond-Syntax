# Deployment Guide — Beyond Syntax

## Architecture
- **Repository:** `https://github.com/prajwalprajju1017-jpg/beyond-Syntax` (branch `main`)
- **Frontend (Vercel):** `https://beyond-syntax-app.vercel.app` (project `beyond-syntax`, `dist/` via `npm run build`)
- **Backend (Render):** `https://beyond-syntax-api.onrender.com` (Docker service `beyond-syntax-api`, `srv-dcmgfnjtqb8s7389qjtg`)
- **Database (Supabase):** `rfxcofrumzignqvaatlu`

## Deploying Changes Safely
1. Verify locally:
   ```bash
   npm run lint
   npm run build
   ```
2. Review `git status` and `git diff` (ensure no `.env` or secret files are staged).
3. Commit and push to `main`:
   ```bash
   git -c http.sslBackend=openssl push origin main
   ```
4. **Render** auto-deploys from `main` using `render.yaml` + `Dockerfile` and runs health check `GET /api/health`.
5. **Vercel** auto-deploys from `main` using `vercel.json` (`buildCommand: npm run build`, `outputDirectory: dist`).

## Post-Deploy Verification Checklist
1. `GET https://beyond-syntax-api.onrender.com/api/health` returns `200 OK` with `ai.configured: true` and `supabase.serverWriteEnabled: true`.
2. `https://beyond-syntax-app.vercel.app/` returns `200 OK` and response headers include `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`.
3. `POST https://beyond-syntax-api.onrender.com/api/ai/config` returns `403` in production.
4. `POST https://beyond-syntax-api.onrender.com/api/auth/forgot-password` never includes `previewResetCode` in the JSON body.
5. Sign in, open Code Studio (Monaco loads cleanly), open 3D Concept Map (Three.js renders cleanly), run Python/JS/Java code, and test AI Mentor.
