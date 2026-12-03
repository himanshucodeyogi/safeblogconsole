import type { APIRoute } from 'astro';
import { connectDb, User } from '../../lib/db';
import { getAnalyticsSnapshot } from '../../lib/analytics';

function csvEscape(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const GET: APIRoute = async ({ url }) => {
  try {
    const type = url.searchParams.get('type') || 'analytics';
    const format = url.searchParams.get('format') || 'json';

    if (type === 'users') {
      await connectDb();
      const users = await User.find({})
        .select('username email displayName googleId isActive streakCount lastActiveDate fcmToken createdAt')
        .sort({ createdAt: -1 })
        .lean();

      if (format === 'csv') {
        const header = [
          'id',
          'username',
          'email',
          'displayName',
          'authMethod',
          'isActive',
          'streakCount',
          'hasFcmToken',
          'lastActiveDate',
          'createdAt',
        ].join(',');
        const lines = users.map((u) =>
          [
            u._id.toString(),
            u.username,
            u.email,
            u.displayName || '',
            u.googleId ? 'Google+PIN' : 'Email+PIN',
            u.isActive !== false,
            u.streakCount || 0,
            Boolean(u.fcmToken),
            u.lastActiveDate ? new Date(u.lastActiveDate).toISOString() : '',
            u.createdAt ? new Date(u.createdAt).toISOString() : '',
          ]
            .map(csvEscape)
            .join(',')
        );
        return new Response([header, ...lines].join('\n'), {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="safeblog-users.csv"',
          },
        });
      }

      return new Response(JSON.stringify({ exportedAt: new Date().toISOString(), users }, null, 2), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Content-Disposition': 'attachment; filename="safeblog-users.json"',
        },
      });
    }

    const snapshot = await getAnalyticsSnapshot(30);
    if (format === 'csv') {
      const header = ['date', 'dau', 'signups', 'messages', 'blogs'].join(',');
      const lines = snapshot.dailySeries.map((d) =>
        [d.date, d.dau, d.signups, d.messages, d.blogs].map(csvEscape).join(',')
      );
      return new Response([header, ...lines].join('\n'), {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="safeblog-daily-analytics.csv"',
        },
      });
    }

    return new Response(JSON.stringify(snapshot, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': 'attachment; filename="safeblog-analytics.json"',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Export failed';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
