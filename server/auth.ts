import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { AccessRole, AuthenticatedContext } from './types.ts';

export const SESSION_COOKIE_NAME = 'orvix_session';

export function hashPassword(password: string): Promise<{ hash: string; salt: string }> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve({ hash: derivedKey.toString('hex'), salt });
    });
  });
}

export function verifyPassword(
  password: string,
  storedHash: string,
  salt: string
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      const storedBuf = Buffer.from(storedHash, 'hex');
      if (storedBuf.length !== derivedKey.length) {
        resolve(false);
        return;
      }
      resolve(crypto.timingSafeEqual(storedBuf, derivedKey));
    });
  });
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const result: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    if (key) result[key] = val;
  }
  return result;
}

export function setSessionCookie(res: Response, rawToken: string): void {
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

export function verifyCsrf(req: Request, res: Response, next: NextFunction): void {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    next();
    return;
  }
  const xRequested = req.headers['x-requested-with'];
  if (xRequested === 'XMLHttpRequest') {
    next();
    return;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
      // fall through to reject
    }
  }
  res.status(403).json({ error: 'Cross-site request validation failed' });
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

export function rateLimit(scope: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${scope}:${ip}`;
    const now = Date.now();
    const existing = rateBuckets.get(key);
    if (!existing || existing.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (existing.count >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please try again shortly.' });
      return;
    }
    existing.count += 1;
    next();
  };
}

const BLOCKED_NICKNAME_WORDS = [
  'admin',
  'administrator',
  'ceo',
  'cto',
  'cfo',
  'coo',
  'founder',
  'root',
  'superadmin',
  'owner',
  'president',
  'director',
  'hr',
  'system',
  'orvix',
  'nexus',
  'moderator',
];

export function validateNickname(raw: string): { ok: boolean; error?: string; clean?: string } {
  const clean = raw.trim();
  if (clean.length < 2 || clean.length > 24) {
    return { ok: false, error: 'Nickname must be between 2 and 24 characters.' };
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(clean)) {
    return { ok: false, error: 'Nickname may only use letters, numbers, hyphens, or underscores.' };
  }
  if (/@/.test(clean) || /\d{5,}/.test(clean)) {
    return { ok: false, error: 'Nicknames cannot contain contact details or long ID numbers.' };
  }
  const lower = clean.toLowerCase();
  for (const blocked of BLOCKED_NICKNAME_WORDS) {
    if (lower === blocked || lower.includes(`${blocked}_`) || lower.includes(`_${blocked}`)) {
      return { ok: false, error: `Nickname cannot contain privileged title "${blocked}".` };
    }
  }
  return { ok: true, clean };
}

export function loadAuthContext(db: DatabaseSync, req: Request): AuthenticatedContext | null {
  const cookies = parseCookies(req);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const nowIso = new Date().toISOString();

  const session = db
    .prepare(
      `SELECT id, user_id, organization_id, is_demo_sandbox, demo_role_preview, expires_at
       FROM sessions WHERE token_hash = ? AND expires_at > ?`
    )
    .get(tokenHash, nowIso) as
    | {
        id: string;
        user_id: string;
        organization_id: string;
        is_demo_sandbox: number;
        demo_role_preview: string | null;
        expires_at: string;
      }
    | undefined;

  if (!session) return null;

  const org = db
    .prepare(`SELECT * FROM organizations WHERE id = ?`)
    .get(session.organization_id) as AuthenticatedContext['organization'] | undefined;
  const profile = db
    .prepare(`SELECT * FROM profiles WHERE organization_id = ? AND user_id = ?`)
    .get(session.organization_id, session.user_id) as
    | AuthenticatedContext['profile']
    | undefined;
  const roleRow = db
    .prepare(`SELECT role FROM user_roles WHERE organization_id = ? AND user_id = ?`)
    .get(session.organization_id, session.user_id) as { role: AccessRole } | undefined;

  if (!org || !profile || !roleRow) return null;

  const effectiveRole: AccessRole =
    session.is_demo_sandbox && session.demo_role_preview && session.demo_role_preview !== 'Successor'
      ? (session.demo_role_preview as AccessRole)
      : roleRow.role;

  return {
    sessionId: session.id,
    userId: session.user_id,
    organizationId: session.organization_id,
    organization: org,
    profile,
    role: effectiveRole,
    isDemoSandbox: Boolean(session.is_demo_sandbox),
    demoRolePreview: (session.demo_role_preview as AccessRole | 'Successor' | null) ?? null,
  };
}
