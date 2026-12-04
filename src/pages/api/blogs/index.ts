import type { APIRoute } from 'astro';
import mongoose from 'mongoose';
import { connectDb, DecoyBlog } from '../../../lib/db';

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

type BlogAuthor = {
  _id?: unknown;
  username?: string;
  displayName?: string;
  avatarUrl?: string;
};

export const GET: APIRoute = async ({ url }) => {
  try {
    await connectDb();

    const userId = (url.searchParams.get('userId') || '').trim();
    const visibility = (url.searchParams.get('visibility') || 'all').trim().toLowerCase();
    const q = (url.searchParams.get('q') || '').trim();

    const filter: Record<string, unknown> = {};

    if (userId) {
      if (!mongoose.Types.ObjectId.isValid(userId)) {
        return new Response(JSON.stringify({ error: 'Invalid user ID' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      filter.userId = new mongoose.Types.ObjectId(userId);
    }

    switch (visibility) {
      case 'public':
        filter.isPublic = true;
        filter.isDraft = false;
        break;
      case 'private':
        filter.isPublic = false;
        filter.isDraft = false;
        break;
      case 'draft':
        filter.isDraft = true;
        break;
      case 'all':
      default:
        break;
    }

    if (q) {
      const regex = new RegExp(escapeRegex(q), 'i');
      filter.$or = [{ title: regex }, { content: regex }, { mood: regex }];
    }

    const blogs = await DecoyBlog.find(filter)
      .select(
        'userId title content mood isPublic isDraft tags likesCount commentsCount bookmarks readTimeMinutes createdAt updatedAt'
      )
      .populate('userId', 'username displayName avatarUrl')
      .sort({ createdAt: -1 })
      .lean();

    const rows = blogs.map((b) => {
      const author = b.userId as unknown as BlogAuthor | null;
      return {
        id: b._id.toString(),
        userId: author?._id ? String(author._id) : '',
        title: b.title,
        snippet: (b.content || '').slice(0, 180),
        mood: b.mood || 'Reflective',
        isPublic: Boolean(b.isPublic),
        isDraft: Boolean(b.isDraft),
        tags: Array.isArray(b.tags) ? b.tags : [],
        likesCount: b.likesCount || 0,
        commentsCount: b.commentsCount || 0,
        bookmarksCount: Array.isArray(b.bookmarks) ? b.bookmarks.length : 0,
        readTimeMinutes: b.readTimeMinutes || 1,
        authorUsername: author?.username || 'unknown',
        authorName: author?.displayName || author?.username || 'Unknown user',
        authorAvatarUrl: author?.avatarUrl || '',
        createdAt: b.createdAt ? new Date(b.createdAt).toISOString() : '',
        updatedAt: b.updatedAt ? new Date(b.updatedAt).toISOString() : '',
      };
    });

    return new Response(
      JSON.stringify({
        success: true,
        total: rows.length,
        counts: {
          public: rows.filter((b) => b.isPublic && !b.isDraft).length,
          private: rows.filter((b) => !b.isPublic && !b.isDraft).length,
          draft: rows.filter((b) => b.isDraft).length,
        },
        blogs: rows,
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch blogs';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
