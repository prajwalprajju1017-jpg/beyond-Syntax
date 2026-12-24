import type { Request, Response, NextFunction, RequestHandler } from 'express';

export interface RateLimitOptions {
  /** Unique bucket namespace (e.g. 'auth', 'ai', 'sandbox', 'general') */
  name: string;
  /** Window duration in milliseconds */
  windowMs: number;
  /** Maximum requests allowed per key in one window */
  max: number;
  /** Optional custom message returned in JSON body */
  message?: string;
  /** Key derivation mode */
  keyBy?: 'ip' | 'userOrIp';
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

const DEFAULT_ALLOWED_ORIGINS = [
  'https://beyond-syntax-app.vercel.app',
  'http://localhost:3000',
  'http://localhost:5173',
];

export function getAllowedOrigins(): Set<string> {
  const fromEnv = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => normalizeOrigin(s))
    .filter((s): s is string => Boolean(s));
  return new Set([...DEFAULT_ALLOWED_ORIGINS, ...fromEnv]);
}

export function normalizeOrigin(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function isTrustedOrigin(originHeader: string | undefined, allowedOrigins: Set<string>): boolean {
  const normalized = normalizeOrigin(originHeader);
  if (!normalized) return false;
  return allowedOrigins.has(normalized);
}

/**
 * Derive client IP safely using Express's `trust proxy`-resolved `req.ip`.
 * Never directly reads or trusts the raw `x-forwarded-for` header.
 */
export function getClientIp(req: Request): string {
  const candidate =
    (typeof req.ip === 'string' && req.ip.trim()) ||
    (typeof req.socket?.remoteAddress === 'string' && req.socket.remoteAddress.trim()) ||
    '';
  if (!candidate || candidate.length > 64) return 'unknown';
  return candidate.replace(/^::ffff:/, '');
}

/**
 * Express middleware setting baseline production HTTP security headers.
 * Leaves CSP to Vercel for the frontend SPA; sets safe restrictive API headers here.
 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

/**
 * Lightweight in-memory fixed-window rate limiter.
 *
 * LIMITATION (Production):
 * In-memory buckets are per-process and reset on restart or redeploy.
 * On multi-instance deployments or horizontally scaled hosts, replace with
 * a shared store (e.g. Redis / Upstash Redis) for distributed enforcement.
 */
export function createRateLimiter(opts: RateLimitOptions): RequestHandler {
  const buckets = new Map<string, BucketEntry>();
  const message =
    opts.message || 'Too many requests. Please wait a moment and try again.';
  const keyBy = opts.keyBy || 'ip';

  // Periodically sweep expired buckets to prevent unbounded memory growth
  const sweepIntervalMs = Math.max(opts.windowMs, 60_000);
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of buckets) {
      if (entry.resetAt <= now) buckets.delete(k);
    }
  }, sweepIntervalMs);
  if (typeof timer.unref === 'function') timer.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const studentId = (req as Request & { studentId?: string }).studentId;
    const identity =
      keyBy === 'userOrIp' && studentId ? `u:${studentId}` : `ip:${getClientIp(req)}`;
    const bucketKey = `${opts.name}:${identity}`;

    let entry = buckets.get(bucketKey);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + opts.windowMs };
      buckets.set(bucketKey, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, opts.max - entry.count);
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    res.setHeader('X-RateLimit-Limit', String(opts.max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > opts.max) {
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: message,
        retryAfterSeconds: retryAfterSec,
      });
      return;
    }

    next();
  };
}

/**
 * Limits concurrent subprocess executions (sandbox / visualizer / AST) to protect
 * container CPU and RAM from exhaustion on single-node hosts like Render Free/Starter.
 */
export function createConcurrencyLimiter(maxConcurrent: number, label = 'execution'): RequestHandler {
  let active = 0;

  return (_req: Request, res: Response, next: NextFunction) => {
    if (active >= maxConcurrent) {
      res.setHeader('Retry-After', '3');
      res.status(429).json({
        error: `Server is busy running other ${label} requests. Please retry in a few seconds.`,
        retryAfterSeconds: 3,
      });
      return;
    }

    active += 1;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      active = Math.max(0, active - 1);
    };

    res.once('finish', release);
    res.once('close', release);
    next();
  };
}
