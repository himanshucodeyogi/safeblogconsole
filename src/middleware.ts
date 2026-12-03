import { defineMiddleware } from 'astro:middleware';
import { isConsoleAuthenticated } from './lib/auth';

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;

  if (
    pathname.startsWith('/_astro/') ||
    pathname === '/favicon.svg' ||
    pathname.startsWith('/api/auth/')
  ) {
    return next();
  }

  const authed = isConsoleAuthenticated(context.cookies);

  if (pathname === '/login') {
    if (authed) {
      return context.redirect('/');
    }
    return next();
  }

  if (!authed) {
    if (pathname.startsWith('/api/')) {
      return new Response(JSON.stringify({ error: 'Console authentication required' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return context.redirect('/login');
  }

  return next();
});
