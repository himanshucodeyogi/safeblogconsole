import crypto from 'node:crypto';
import type { AstroCookies } from 'astro';
import { getConsolePassword, getJwtSecret } from './env';

export const SESSION_COOKIE_NAME = 'safeblog_console_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

type AttemptRecord = {
  count: number;
  resetAt: number;
};

const loginAttempts = new Map<string, AttemptRecord>();
const MAX_ATTEMPTS = 12;
const WINDOW_MS = 5 * 60 * 1000;

export function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const rec = loginAttempts.get(ip);
  if (!rec || now > rec.resetAt) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (rec.count >= MAX_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((rec.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailedAttempt(ip: string): void {
  const now = Date.now();
  const rec = loginAttempts.get(ip);
  if (!rec || now > rec.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    rec.count += 1;
  }
}

export function clearFailedAttempts(ip: string): void {
  loginAttempts.delete(ip);
}

export function verifyConsolePassword(candidate: string): boolean {
  const { password } = getConsolePassword();
  const a = Buffer.from(String(candidate || ''), 'utf8');
  const b = Buffer.from(password, 'utf8');
  if (a.length !== b.length) {
    // Constant-time dummy compare to avoid length timing leak
    crypto.timingSafeEqual(b, b);
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function signPayload(payloadB64: string): string {
  return crypto
    .createHmac('sha256', getJwtSecret())
    .update(payloadB64)
    .digest('base64url');
}

export function createSessionToken(): string {
  const now = Date.now();
  const payload = {
    sub: 'safeblog-console-admin',
    iat: now,
    exp: now + SESSION_TTL_MS,
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signPayload(payloadB64);
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return false;

  const expectedSig = signPayload(payloadB64);
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return false;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || parsed.sub !== 'safeblog-console-admin') return false;
    if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return false;
    return true;
  } catch {
    return false;
  }
}

export function isConsoleAuthenticated(cookies: AstroCookies): boolean {
  const token = cookies.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

export function setSessionCookie(cookies: AstroCookies, isHttps: boolean): void {
  const token = createSessionToken();
  cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function clearSessionCookie(cookies: AstroCookies): void {
  cookies.delete(SESSION_COOKIE_NAME, { path: '/' });
}
