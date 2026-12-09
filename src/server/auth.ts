import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { getDb } from './db.ts';

// Ephemeral fallback if SESSION_SECRET is unset (never hardcoded, never written to .env.example)
const RUNTIME_SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export const SESSION_COOKIE_NAME = 'dukaflow_session';
export const ADMIN_COOKIE_NAME = 'dukaflow_admin_session';

export interface AuthUser {
  id: string;
  email: string;
  phone: string | null;
  fullName: string;
  preferredLanguage: string;
  country: string;
  emailVerified: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  memberRole?: string;
  memberPermissions?: Record<string, boolean>;
  memberBranchId?: string | null;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

interface TokenPayload {
  sub: string;
  scope: 'user' | 'platform_admin';
  exp: number;
}

export function signToken(sub: string, scope: 'user' | 'platform_admin', ttlSeconds = 60 * 60 * 24 * 7): string {
  const payload: TokenPayload = {
    sub,
    scope,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', RUNTIME_SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(token: string, expectedScope: 'user' | 'platform_admin'): TokenPayload | null {
  try {
    const [body, sig] = token.split('.');
    if (!body || !sig) return null;
    const expectedSig = crypto
      .createHmac('sha256', RUNTIME_SESSION_SECRET)
      .update(body)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8')) as TokenPayload;
    if (payload.scope !== expectedScope) return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      out[k] = v;
    }
  }
  return out;
}

export function setSessionCookie(res: Response, name: string, token: string, maxAgeSeconds = 60 * 60 * 24 * 7): void {
  const isProdOrHttps = process.env.NODE_ENV === 'production' || Boolean(process.env.APP_URL?.startsWith('https://'));
  const parts = [
    `${name}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    'HttpOnly',
  ];
  if (isProdOrHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res: Response, name: string): void {
  const isProdOrHttps = process.env.NODE_ENV === 'production' || Boolean(process.env.APP_URL?.startsWith('https://'));
  const parts = [`${name}=`, 'Path=/', 'Max-Age=0', 'HttpOnly'];
  if (isProdOrHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function extractBearerOrCookieToken(req: Request, cookieName: string): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[cookieName] || null;
}

export function verifyCsrfForCookieMutation(req: Request, res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }
  // If request uses explicit Bearer token header, no CSRF cookie risk
  if (req.headers.authorization?.startsWith('Bearer ')) {
    return next();
  }
  // Otherwise require matching Origin or X-Requested-With header
  const hasCustomHeader = Boolean(req.headers['x-requested-with']);
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (hasCustomHeader) return next();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return next();
    } catch {
      // fall through
    }
  }
  // Allow same-origin requests without Origin header in non-browser tests
  if (!origin && !req.headers.cookie) return next();
  res.status(403).json({ error: 'Forbidden: Invalid request origin' });
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerOrCookieToken(req, SESSION_COOKIE_NAME);
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const payload = verifyToken(token, 'user');
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return;
  }
  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.phone, u.email_verified, u.status,
              p.full_name, p.preferred_language, p.country
       FROM users u
       JOIN profiles p ON p.user_id = u.id
       WHERE u.id = ?`
    )
    .get(payload.sub) as
    | {
        id: string;
        email: string;
        phone: string | null;
        email_verified: number;
        status: string;
        full_name: string;
        preferred_language: string;
        country: string;
      }
    | undefined;

  if (!row || row.status === 'suspended') {
    res.status(401).json({ error: 'Account unavailable' });
    return;
  }

  req.user = {
    id: row.id,
    email: row.email,
    phone: row.phone,
    fullName: row.full_name,
    preferredLanguage: row.preferred_language,
    country: row.country,
    emailVerified: Boolean(row.email_verified),
  };
  next();
}

export function requireBusinessRole(allowedRoles: string[], requiredPermission?: string) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const businessId = req.params.businessId;
    if (!businessId) {
      res.status(400).json({ error: 'Missing businessId' });
      return;
    }

    const db = getDb();
    const member = db
      .prepare(
        `SELECT m.role, m.permissions_json, m.branch_id, m.status, b.is_deleted
         FROM business_members m
         JOIN businesses b ON b.id = m.business_id
         WHERE m.business_id = ? AND m.user_id = ?`
      )
      .get(businessId, req.user.id) as
      | {
          role: string;
          permissions_json: string;
          branch_id: string | null;
          status: string;
          is_deleted: number;
        }
      | undefined;

    if (!member || member.status !== 'active' || member.is_deleted) {
      res.status(403).json({ error: 'Access denied: Not an active member of this business' });
      return;
    }

    let perms: Record<string, boolean> = {};
    try {
      perms = JSON.parse(member.permissions_json || '{}');
    } catch {
      perms = {};
    }

    const roleAllowed = allowedRoles.includes(member.role);
    const permAllowed = requiredPermission ? perms[requiredPermission] === true : false;

    if (!roleAllowed && !permAllowed) {
      res.status(403).json({ error: `Forbidden: Requires role ${allowedRoles.join(' or ')}` });
      return;
    }

    req.memberRole = member.role;
    req.memberPermissions = perms;
    req.memberBranchId = member.branch_id;
    next();
  };
}

export function requirePlatformAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerOrCookieToken(req, ADMIN_COOKIE_NAME);
  if (!token) {
    res.status(401).json({ error: 'Platform administrator authentication required' });
    return;
  }
  const payload = verifyToken(token, 'platform_admin');
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired administrator session' });
    return;
  }
  next();
}

// Simple sliding-window rate limiter
const rateBuckets = new Map<string, number[]>();
export function rateLimit(maxRequests = 120, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const list = (rateBuckets.get(ip) || []).filter((t) => now - t < windowMs);
    if (list.length >= maxRequests) {
      res.status(429).json({ error: 'Too many requests, please wait a moment.' });
      return;
    }
    list.push(now);
    rateBuckets.set(ip, list);
    next();
  };
}
