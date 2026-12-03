import type { APIRoute } from 'astro';
import {
  connectDb,
  User,
  DecoyBlog,
  PrivateChat,
  Message,
  hashPin,
  recordAudit,
} from '../../../lib/db';
import { encryptPin, decryptPin } from '../../../lib/pinVault';

const isValidPin = (pin: string) => /^\d{4}$/.test(pin);
const isValidUsername = (u: string) => /^[a-zA-Z0-9_]{3,30}$/.test(u);
const isValidEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

export const GET: APIRoute = async ({ url }) => {
  try {
    await connectDb();

    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const filter = url.searchParams.get('filter') || 'all';
    const sort = url.searchParams.get('sort') || 'lastActive';

    const now = new Date();
    const onlineCutoff = new Date(now.getTime() - 90 * 1000);
    const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const sevenDaysAgo = new Date(now.getTime() - 7 * 86400000);

    const [users, blogAgg, msgAgg, chatAgg] = await Promise.all([
      User.find({})
        .select('+blogPinHash +safePinHash +blogPinEnc +safePinEnc')
        .lean(),
      DecoyBlog.aggregate([{ $group: { _id: '$userId', count: { $sum: 1 } } }]),
      Message.aggregate([{ $group: { _id: '$senderId', count: { $sum: 1 } } }]),
      PrivateChat.aggregate([
        { $unwind: '$participants' },
        { $group: { _id: '$participants', count: { $sum: 1 } } },
      ]),
    ]);

    const blogMap = new Map<string, number>(
      blogAgg.map((r) => [String(r._id), Number(r.count || 0)])
    );
    const msgMap = new Map<string, number>(
      msgAgg.map((r) => [String(r._id), Number(r.count || 0)])
    );
    const chatMap = new Map<string, number>(
      chatAgg.map((r) => [String(r._id), Number(r.count || 0)])
    );

    let rows = users.map((u) => {
      const id = u._id.toString();
      const la = u.lastActiveDate ? new Date(u.lastActiveDate) : null;
      const isOnline = Boolean(la && la >= onlineCutoff);
      const isActiveToday = Boolean(la && la >= startOfToday);
      const isActive7d = Boolean(la && la >= sevenDaysAgo);

      return {
        id,
        username: u.username,
        email: u.email,
        displayName: u.displayName || u.username,
        bio: u.bio || '',
        avatarUrl: u.avatarUrl || '',
        profileColor: u.profileColor || '',
        emojiStatus: u.emojiStatus || '',
        googleId: u.googleId || null,
        authMethod: u.googleId ? 'Google + PIN' : 'Email + PIN',
        isActive: u.isActive !== false,
        isOnline,
        isActiveToday,
        isActive7d,
        hasFcmToken: Boolean(u.fcmToken),
        fcmTokenPreview: u.fcmToken ? `${u.fcmToken.slice(0, 14)}...` : null,
        streakCount: u.streakCount || 0,
        followersCount: Array.isArray(u.followers) ? u.followers.length : 0,
        followingCount: Array.isArray(u.following) ? u.following.length : 0,
        blogsCount: blogMap.get(id) || 0,
        chatsCount: chatMap.get(id) || 0,
        messagesSentCount: msgMap.get(id) || 0,
        blogPin: decryptPin(u.blogPinEnc),
        safePin: decryptPin(u.safePinEnc),
        blogPinHash: u.blogPinHash || '',
        safePinHash: u.safePinHash || '',
        lastActiveDate: la ? la.toISOString() : null,
        createdAt: u.createdAt ? new Date(u.createdAt).toISOString() : null,
        updatedAt: u.updatedAt ? new Date(u.updatedAt).toISOString() : null,
      };
    });

    if (q) {
      rows = rows.filter(
        (r) =>
          r.username.toLowerCase().includes(q) ||
          r.email.toLowerCase().includes(q) ||
          r.displayName.toLowerCase().includes(q) ||
          r.id.toLowerCase().includes(q)
      );
    }

    switch (filter) {
      case 'online':
        rows = rows.filter((r) => r.isOnline);
        break;
      case 'today':
        rows = rows.filter((r) => r.isActiveToday);
        break;
      case '7d':
        rows = rows.filter((r) => r.isActive7d);
        break;
      case 'google':
        rows = rows.filter((r) => Boolean(r.googleId));
        break;
      case 'pin':
        rows = rows.filter((r) => !r.googleId);
        break;
      case 'fcm':
        rows = rows.filter((r) => r.hasFcmToken);
        break;
      case 'disabled':
        rows = rows.filter((r) => !r.isActive);
        break;
    }

    rows.sort((a, b) => {
      switch (sort) {
        case 'newest':
          return (
            new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
          );
        case 'username':
          return a.username.localeCompare(b.username);
        case 'streak':
          return b.streakCount - a.streakCount;
        case 'messages':
          return b.messagesSentCount - a.messagesSentCount;
        case 'blogs':
          return b.blogsCount - a.blogsCount;
        case 'lastActive':
        default: {
          if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
          const ta = a.lastActiveDate ? new Date(a.lastActiveDate).getTime() : 0;
          const tb = b.lastActiveDate ? new Date(b.lastActiveDate).getTime() : 0;
          if (tb !== ta) return tb - ta;
          return (
            new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
          );
        }
      }
    });

    return new Response(
      JSON.stringify({
        success: true,
        total: users.length,
        filtered: rows.length,
        users: rows,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch users';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};

export const POST: APIRoute = async ({ request, clientAddress }) => {
  try {
    await connectDb();
    const body = await request.json();

    const email = String(body.email || '').trim().toLowerCase();
    const username = String(body.username || '').trim().toLowerCase();
    const displayName = String(body.displayName || '').trim();
    const bio = String(body.bio || '').trim();
    const blogPin = String(body.blogPin || '').trim();
    const safePin = String(body.safePin || '').trim();

    if (!email || !username || !blogPin || !safePin) {
      return new Response(
        JSON.stringify({ error: 'Email, username, blogPin, and safePin are required' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (!isValidEmail(email)) {
      return new Response(JSON.stringify({ error: 'Invalid email address' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (!isValidUsername(username)) {
      return new Response(
        JSON.stringify({
          error: 'Username must be 3-30 chars (letters, numbers, underscores only)',
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (!isValidPin(blogPin) || !isValidPin(safePin)) {
      return new Response(
        JSON.stringify({ error: 'Both Blog PIN and Safe PIN must be exactly 4 digits' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (blogPin === safePin) {
      return new Response(
        JSON.stringify({ error: 'Blog PIN and Safe PIN must be different' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const existing = await User.findOne({ $or: [{ email }, { username }] });
    if (existing) {
      const field = existing.email === email ? 'Email' : 'Username';
      return new Response(JSON.stringify({ error: `${field} is already registered` }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const [blogPinHash, safePinHash] = await Promise.all([
      hashPin(blogPin),
      hashPin(safePin),
    ]);
    const blogPinEnc = encryptPin(blogPin);
    const safePinEnc = encryptPin(safePin);

    const created = await User.create({
      email,
      username,
      displayName: displayName || username,
      bio,
      blogPinHash,
      safePinHash,
      blogPinEnc,
      safePinEnc,
      isActive: true,
    });

    await recordAudit({
      action: 'USER_CREATED',
      targetType: 'user',
      targetId: created._id.toString(),
      targetLabel: `@${created.username}`,
      details: `Created user ${created.email} via Console`,
      ip: clientAddress || '',
    });

    return new Response(
      JSON.stringify({
        success: true,
        user: {
          id: created._id.toString(),
          username: created.username,
          email: created.email,
          displayName: created.displayName,
          blogPin,
          safePin,
          blogPinHash,
          safePinHash,
        },
        assignedPins: { blogPin, safePin },
      }),
      { status: 201, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create user';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
