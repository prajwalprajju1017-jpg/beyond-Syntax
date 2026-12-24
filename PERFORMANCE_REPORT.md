# Performance Report — Beyond Syntax

## 1. Frontend Optimizations Already In Place
- **Code Splitting & Lazy Loading:** Vite `manualChunks` + `React.lazy`/`Suspense` (initial JS entry chunk reduced from `5,847.55 kB` → `85.68 kB`, `-98.5%`).
- **Lazy-Loaded Heavy Modules:** Monaco Editor and Three.js 3D Concept Map load only when needed.
- **Static Asset Caching:** `vercel.json` adds `Cache-Control: public, max-age=31536000, immutable` for `/assets/*`.
- **Clean Dependencies:** Unused `@codemirror/*` packages previously removed.

## 2. Backend & AI Optimizations
- **Runtime Capability Caching:** `getRuntimeCapabilities()` cached with 60s TTL (`2,156 ms` → `4 ms`).
- **Gemini Primary Model:** `gemini-3.5-flash-lite` primary with `18s` per-model timeout and automatic fallback chain.
- **Concurrency Cap (Stage B):** `createConcurrencyLimiter(3)` prevents concurrent subprocess spikes from thrashing CPU/RAM on Render.
- **Rate Limiting (Stage B):** Tiered limiters prevent abusive bursts from starving legitimate students.

## 3. Known Production Bottlenecks & Recommendations
1. **Render Free-Tier Cold Starts:** Container sleeps after ~15 minutes idle (30–50s first request wake-up).
   - *Mitigation:* Upgrade to Render Starter (always-on) or use an external uptime monitor (note: keep pings respectful).
2. **In-Memory Store & Rate Limiting:** Resets on server restart and doesn't share across replicas.
   - *Mitigation:* Introduce Redis/Upstash Redis for distributed rate limiting when scaling past 1 instance.
3. **Subprocess Sandbox Isolation:** Python/Java/Node/C/C++ execute in-container.
   - *Mitigation:* Offload execution to a dedicated isolated runner (Judge0 / E2B / Firecracker microVM) under higher student load.
