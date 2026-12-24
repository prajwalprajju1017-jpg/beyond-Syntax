import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { mapStudentRow, store } from './store.ts';
import { loadStudentByIdFromSupabase } from './supabase.ts';
import { getAllowedOrigins, isTrustedOrigin } from './security.ts';

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function signSessionToken(studentId: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: studentId,
      exp: Date.now() + TOKEN_TTL_MS,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (!parsed.sub || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    return parsed.sub;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function cookieSecurityFlags(req?: Request): string {
  const isHttps =
    Boolean(req?.secure) ||
    req?.headers['x-forwarded-proto'] === 'https' ||
    process.env.APP_URL?.startsWith('https://');
  return isHttps ? 'Secure; SameSite=None; Partitioned' : 'SameSite=Lax';
}

export function setSessionCookie(res: Response, token: string) {
  const flags = cookieSecurityFlags(res.req);
  res.setHeader(
    'Set-Cookie',
    `c2c_session=${encodeURIComponent(token)}; Path=/; HttpOnly; ${flags}; Max-Age=${Math.floor(
      TOKEN_TTL_MS / 1000
    )}`
  );
}

export function clearSessionCookie(res: Response) {
  const flags = cookieSecurityFlags(res.req);
  res.setHeader(
    'Set-Cookie',
    `c2c_session=; Path=/; HttpOnly; ${flags}; Max-Age=0`
  );
}

export interface AuthenticatedRequest extends Request {
  studentId?: string;
  student?: ReturnType<typeof mapStudentRow>;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;
  let token: string | null = null;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies.c2c_session) {
      // Enforce CSRF origin/header check when authenticating via cookie on mutations
      const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
      if (isMutation) {
        const xReqWith = req.headers['x-requested-with'];
        const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
        const allowedOrigins = getAllowedOrigins();
        const originIsTrusted = isTrustedOrigin(origin, allowedOrigins);
        if (origin && !originIsTrusted) {
          res.status(403).json({ error: 'Cross-origin request verification failed.' });
          return;
        }
        if (xReqWith !== 'XMLHttpRequest' && !originIsTrusted) {
          res.status(403).json({ error: 'Cross-origin request verification failed.' });
          return;
        }
      }
      token = cookies.c2c_session;
    }
  }

  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const studentId = verifySessionToken(token);
  if (!studentId) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  const row = store.students.get(studentId) || (await loadStudentByIdFromSupabase(studentId));
  if (!row) {
    res.status(401).json({ error: 'Student account not found.' });
    return;
  }

  req.studentId = row.id;
  req.student = mapStudentRow(row);
  next();
}
