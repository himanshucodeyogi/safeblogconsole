import { connectDb, User, DecoyBlog, PrivateChat, Message, ConsoleAuditLog } from './db';

export interface DailyPoint {
  date: string;
  label: string;
  dau: number;
  signups: number;
  cumulativeUsers: number;
  messages: number;
  blogs: number;
}

export interface AnalyticsSnapshot {
  generatedAt: string;
  kpis: {
    totalUsers: number;
    activeAccounts: number;
    disabledAccounts: number;
    onlineNow: number;
    dauToday: number;
    dauYesterday: number;
    dauDeltaPct: number;
    wau: number;
    mau: number;
    stickinessPct: number;
    googleUsers: number;
    pinOnlyUsers: number;
    fcmEnabledUsers: number;
    avgStreak: number;
    maxStreak: number;
    totalBlogs: number;
    publicBlogs: number;
    privateBlogs: number;
    draftBlogs: number;
    totalLikes: number;
    totalBookmarks: number;
    totalChats: number;
    selfDestructChats: number;
    archivedChats: number;
    totalMessages: number;
    readMessages: number;
    unreadMessages: number;
    readRatePct: number;
    editedMessages: number;
    mediaMessages: number;
  };
  dailySeries: DailyPoint[];
  hourlyActivity: Array<{ hour: number; label: string; messages: number; blogs: number; total: number }>;
  moodBreakdown: Array<{ mood: string; count: number; pct: number }>;
  messageTypeBreakdown: Array<{ type: string; count: number; pct: number }>;
  topUsers: Array<{
    id: string;
    username: string;
    displayName: string;
    email: string;
    streakCount: number;
    lastActiveDate: string | null;
    isOnline: boolean;
    blogsCount: number;
    messagesCount: number;
    authMethod: 'Google + PIN' | 'Email + PIN';
  }>;
  recentSignups: Array<{
    id: string;
    username: string;
    displayName: string;
    email: string;
    createdAt: string;
    authMethod: 'Google + PIN' | 'Email + PIN';
    isOnline: boolean;
  }>;
  dbStats: {
    collections: Array<{ name: string; count: number }>;
  };
}

function toDateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function formatShortLabel(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export async function getAnalyticsSnapshot(days = 30): Promise<AnalyticsSnapshot> {
  await connectDb();

  const now = new Date();
  const onlineCutoff = new Date(now.getTime() - 90 * 1000);
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const startOfYesterday = new Date(startOfToday.getTime() - 86400000);
  const sevenDaysAgo = new Date(now.getTime() - 7 * 86400000);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400000);
  const seriesStart = new Date(startOfToday.getTime() - (days - 1) * 86400000);

  const [
    users,
    blogs,
    chats,
    messages,
    auditCount,
  ] = await Promise.all([
    User.find({})
      .select(
        'username displayName email googleId streakCount lastActiveDate isActive fcmToken createdAt followers following'
      )
      .lean(),
    DecoyBlog.find({})
      .select('userId mood isPublic isDraft likesCount bookmarks createdAt')
      .lean(),
    PrivateChat.find({})
      .select('participants selfDestructTimer archivedBy lastMessageAt')
      .lean(),
    Message.find({})
      .select('senderId chatId isRead messageType isEdited imageUrl fileUrl timestamp createdAt')
      .lean(),
    ConsoleAuditLog.countDocuments(),
  ]);

  // Build per-user activity counts
  const blogCountByUser = new Map<string, number>();
  const msgCountByUser = new Map<string, number>();

  // Daily buckets
  const dayKeys: string[] = [];
  const dauSets = new Map<string, Set<string>>();
  const signupCounts = new Map<string, number>();
  const messageCounts = new Map<string, number>();
  const blogCounts = new Map<string, number>();

  for (let i = 0; i < days; i++) {
    const d = new Date(seriesStart.getTime() + i * 86400000);
    const key = toDateKey(d);
    dayKeys.push(key);
    dauSets.set(key, new Set());
    signupCounts.set(key, 0);
    messageCounts.set(key, 0);
    blogCounts.set(key, 0);
  }

  const wauSet = new Set<string>();
  const mauSet = new Set<string>();
  const todaySet = new Set<string>();
  const yesterdaySet = new Set<string>();

  const hourlyMessages = new Array<number>(24).fill(0);
  const hourlyBlogs = new Array<number>(24).fill(0);

  let activeAccounts = 0;
  let disabledAccounts = 0;
  let onlineNow = 0;
  let googleUsers = 0;
  let fcmEnabledUsers = 0;
  let streakSum = 0;
  let maxStreak = 0;
  let usersBeforeWindow = 0;

  for (const u of users) {
    const uid = u._id.toString();
    if (u.isActive === false) disabledAccounts++;
    else activeAccounts++;

    if (u.googleId) googleUsers++;
    if (u.fcmToken) fcmEnabledUsers++;

    const streak = u.streakCount || 0;
    streakSum += streak;
    if (streak > maxStreak) maxStreak = streak;

    if (u.createdAt) {
      const createdDt = new Date(u.createdAt);
      const cKey = toDateKey(createdDt);
      if (signupCounts.has(cKey)) {
        signupCounts.set(cKey, (signupCounts.get(cKey) || 0) + 1);
      } else if (createdDt < seriesStart) {
        usersBeforeWindow++;
      }
    }

    if (u.lastActiveDate) {
      const la = new Date(u.lastActiveDate);
      if (la >= onlineCutoff) onlineNow++;
      if (la >= startOfToday) todaySet.add(uid);
      else if (la >= startOfYesterday && la < startOfToday) yesterdaySet.add(uid);
      if (la >= sevenDaysAgo) wauSet.add(uid);
      if (la >= thirtyDaysAgo) mauSet.add(uid);

      const laKey = toDateKey(la);
      if (dauSets.has(laKey)) {
        dauSets.get(laKey)!.add(uid);
      }
    }
  }

  let publicBlogs = 0;
  let privateBlogs = 0;
  let draftBlogs = 0;
  let totalLikes = 0;
  let totalBookmarks = 0;
  const moodMap = new Map<string, number>();

  for (const b of blogs) {
    const uid = b.userId?.toString();
    if (uid) {
      blogCountByUser.set(uid, (blogCountByUser.get(uid) || 0) + 1);
    }

    if (b.isDraft) draftBlogs++;
    else if (b.isPublic) publicBlogs++;
    else privateBlogs++;

    totalLikes += b.likesCount || 0;
    totalBookmarks += Array.isArray(b.bookmarks) ? b.bookmarks.length : 0;

    const mood = b.mood || 'Reflective';
    moodMap.set(mood, (moodMap.get(mood) || 0) + 1);

    if (b.createdAt) {
      const dt = new Date(b.createdAt);
      hourlyBlogs[dt.getUTCHours()]++;
      const key = toDateKey(dt);
      if (blogCounts.has(key)) {
        blogCounts.set(key, (blogCounts.get(key) || 0) + 1);
      }
      if (uid) {
        if (dauSets.has(key)) dauSets.get(key)!.add(uid);
        if (dt >= startOfToday) todaySet.add(uid);
        else if (dt >= startOfYesterday && dt < startOfToday) yesterdaySet.add(uid);
        if (dt >= sevenDaysAgo) wauSet.add(uid);
        if (dt >= thirtyDaysAgo) mauSet.add(uid);
      }
    }
  }

  let readMessages = 0;
  let editedMessages = 0;
  let mediaMessages = 0;
  const msgTypeMap = new Map<string, number>();

  for (const m of messages) {
    const uid = m.senderId?.toString();
    if (uid) {
      msgCountByUser.set(uid, (msgCountByUser.get(uid) || 0) + 1);
    }

    if (m.isRead) readMessages++;
    if (m.isEdited) editedMessages++;
    if (m.imageUrl || m.fileUrl) mediaMessages++;

    const mType = m.messageType || 'text';
    msgTypeMap.set(mType, (msgTypeMap.get(mType) || 0) + 1);

    const ts = m.timestamp || m.createdAt;
    if (ts) {
      const dt = new Date(ts);
      hourlyMessages[dt.getUTCHours()]++;
      const key = toDateKey(dt);
      if (messageCounts.has(key)) {
        messageCounts.set(key, (messageCounts.get(key) || 0) + 1);
      }
      if (uid) {
        if (dauSets.has(key)) dauSets.get(key)!.add(uid);
        if (dt >= startOfToday) todaySet.add(uid);
        else if (dt >= startOfYesterday && dt < startOfToday) yesterdaySet.add(uid);
        if (dt >= sevenDaysAgo) wauSet.add(uid);
        if (dt >= thirtyDaysAgo) mauSet.add(uid);
      }
    }
  }

  let selfDestructChats = 0;
  let archivedChats = 0;
  for (const c of chats) {
    if ((c.selfDestructTimer || 0) > 0) selfDestructChats++;
    if (Array.isArray(c.archivedBy) && c.archivedBy.length > 0) archivedChats++;
  }

  const dauToday = todaySet.size;
  const dauYesterday = yesterdaySet.size;
  const dauDeltaPct =
    dauYesterday > 0
      ? Math.round(((dauToday - dauYesterday) / dauYesterday) * 100)
      : dauToday > 0
        ? 100
        : 0;

  const mau = mauSet.size;
  const stickinessPct = mau > 0 ? Math.round((dauToday / mau) * 100) : 0;

  let runningUsers = usersBeforeWindow;
  const dailySeries: DailyPoint[] = dayKeys.map((date) => {
    const signups = signupCounts.get(date) || 0;
    runningUsers += signups;
    return {
      date,
      label: formatShortLabel(date),
      dau: dauSets.get(date)?.size || 0,
      signups,
      cumulativeUsers: runningUsers,
      messages: messageCounts.get(date) || 0,
      blogs: blogCounts.get(date) || 0,
    };
  });

  const hourlyActivity = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    messages: hourlyMessages[hour],
    blogs: hourlyBlogs[hour],
    total: hourlyMessages[hour] + hourlyBlogs[hour],
  }));

  const totalBlogs = blogs.length;
  const moodBreakdown = Array.from(moodMap.entries())
    .map(([mood, count]) => ({
      mood,
      count,
      pct: totalBlogs > 0 ? Math.round((count / totalBlogs) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const totalMessages = messages.length;
  const messageTypeBreakdown = Array.from(msgTypeMap.entries())
    .map(([type, count]) => ({
      type,
      count,
      pct: totalMessages > 0 ? Math.round((count / totalMessages) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const topUsers = users
    .map((u) => {
      const id = u._id.toString();
      const la = u.lastActiveDate ? new Date(u.lastActiveDate) : null;
      return {
        id,
        username: u.username,
        displayName: u.displayName || u.username,
        email: u.email,
        streakCount: u.streakCount || 0,
        lastActiveDate: la ? la.toISOString() : null,
        isOnline: Boolean(la && la >= onlineCutoff),
        blogsCount: blogCountByUser.get(id) || 0,
        messagesCount: msgCountByUser.get(id) || 0,
        authMethod: (u.googleId ? 'Google + PIN' : 'Email + PIN') as 'Google + PIN' | 'Email + PIN',
      };
    })
    .sort((a, b) => {
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      const aTime = a.lastActiveDate ? new Date(a.lastActiveDate).getTime() : 0;
      const bTime = b.lastActiveDate ? new Date(b.lastActiveDate).getTime() : 0;
      if (bTime !== aTime) return bTime - aTime;
      return b.messagesCount + b.blogsCount - (a.messagesCount + a.blogsCount);
    })
    .slice(0, 12);

  const recentSignups = [...users]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 8)
    .map((u) => {
      const la = u.lastActiveDate ? new Date(u.lastActiveDate) : null;
      return {
        id: u._id.toString(),
        username: u.username,
        displayName: u.displayName || u.username,
        email: u.email,
        createdAt: new Date(u.createdAt).toISOString(),
        authMethod: (u.googleId ? 'Google + PIN' : 'Email + PIN') as 'Google + PIN' | 'Email + PIN',
        isOnline: Boolean(la && la >= onlineCutoff),
      };
    });

  return {
    generatedAt: now.toISOString(),
    kpis: {
      totalUsers: users.length,
      activeAccounts,
      disabledAccounts,
      onlineNow,
      dauToday,
      dauYesterday,
      dauDeltaPct,
      wau: wauSet.size,
      mau,
      stickinessPct,
      googleUsers,
      pinOnlyUsers: users.length - googleUsers,
      fcmEnabledUsers,
      avgStreak: users.length > 0 ? Number((streakSum / users.length).toFixed(1)) : 0,
      maxStreak,
      totalBlogs,
      publicBlogs,
      privateBlogs,
      draftBlogs,
      totalLikes,
      totalBookmarks,
      totalChats: chats.length,
      selfDestructChats,
      archivedChats,
      totalMessages,
      readMessages,
      unreadMessages: totalMessages - readMessages,
      readRatePct: totalMessages > 0 ? Math.round((readMessages / totalMessages) * 100) : 0,
      editedMessages,
      mediaMessages,
    },
    dailySeries,
    hourlyActivity,
    moodBreakdown,
    messageTypeBreakdown,
    topUsers,
    recentSignups,
    dbStats: {
      collections: [
        { name: 'users', count: users.length },
        { name: 'decoyblogs', count: totalBlogs },
        { name: 'privatechats', count: chats.length },
        { name: 'messages', count: totalMessages },
        { name: 'console_audit_logs', count: auditCount },
      ],
    },
  };
}
