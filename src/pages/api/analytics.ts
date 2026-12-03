import type { APIRoute } from 'astro';
import { getAnalyticsSnapshot } from '../../lib/analytics';

export const GET: APIRoute = async ({ url }) => {
  try {
    const daysParam = Number(url.searchParams.get('days') || 30);
    const days = [7, 14, 30, 60].includes(daysParam) ? daysParam : 30;
    const snapshot = await getAnalyticsSnapshot(days);
    return new Response(JSON.stringify({ success: true, ...snapshot }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load analytics';
    return new Response(JSON.stringify({ success: false, error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
