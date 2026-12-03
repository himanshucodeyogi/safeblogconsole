import type { APIRoute } from 'astro';
import {
  checkRateLimit,
  clearFailedAttempts,
  recordFailedAttempt,
  setSessionCookie,
  verifyConsolePassword,
} from '../../../lib/auth';
import { recordAudit } from '../../../lib/db';

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  const ip = clientAddress || request.headers.get('x-forwarded-for') || 'local';
  const rate = checkRateLimit(ip);
  if (!rate.allowed) {
    return new Response(
      JSON.stringify({
        error: `Too many failed attempts. Try again in ${rate.retryAfterSec}s.`,
      }),
      { status: 429, headers: { 'Content-Type': 'application/json' } }
    );
  }

  let body: { password?: string } = {};
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const password = String(body.password || '');
  if (!password) {
    return new Response(JSON.stringify({ error: 'Passcode is required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!verifyConsolePassword(password)) {
    recordFailedAttempt(ip);
    await recordAudit({
      action: 'CONSOLE_LOGIN_FAILED',
      targetType: 'console',
      targetLabel: 'Admin Gate',
      details: 'Invalid console passcode entered',
      ip,
    });
    return new Response(JSON.stringify({ error: 'Incorrect console passcode' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  clearFailedAttempts(ip);
  const isHttps = new URL(request.url).protocol === 'https:';
  setSessionCookie(cookies, isHttps);

  await recordAudit({
    action: 'CONSOLE_LOGIN_SUCCESS',
    targetType: 'console',
    targetLabel: 'Admin Gate',
    details: 'Console session unlocked',
    ip,
  });

  return new Response(JSON.stringify({ success: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
