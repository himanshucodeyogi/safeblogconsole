import type { APIRoute } from 'astro';
import mongoose from 'mongoose';
import { connectDb, DecoyBlog, recordAudit } from '../../../lib/db';

type BlogAuthor = {
  _id?: unknown;
  username?: string;
  displayName?: string;
  avatarUrl?: string;
};

export const GET: APIRoute = async ({ params }) => {
  try {
    await connectDb();
    const { id } = params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return new Response(JSON.stringify({ error: 'Invalid blog ID' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const blog = await DecoyBlog.findById(id)
      .populate('userId', 'username displayName avatarUrl')
      .lean();

    if (!blog) {
      return new Response(JSON.stringify({ error: 'Blog entry not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const author = blog.userId as unknown as BlogAuthor | null;

    return new Response(
      JSON.stringify({
        success: true,
        blog: {
          id: blog._id.toString(),
          userId: author?._id ? String(author._id) : '',
          title: blog.title,
          content: blog.content || '',
          mood: blog.mood || 'Reflective',
          isPublic: Boolean(blog.isPublic),
          isDraft: Boolean(blog.isDraft),
          tags: Array.isArray(blog.tags) ? blog.tags : [],
          likesCount: blog.likesCount || 0,
          commentsCount: blog.commentsCount || 0,
          bookmarksCount: Array.isArray(blog.bookmarks) ? blog.bookmarks.length : 0,
          readTimeMinutes: blog.readTimeMinutes || 1,
          authorUsername: author?.username || 'unknown',
          authorName: author?.displayName || author?.username || 'Unknown user',
          authorAvatarUrl: author?.avatarUrl || '',
          createdAt: blog.createdAt ? new Date(blog.createdAt).toISOString() : '',
          updatedAt: blog.updatedAt ? new Date(blog.updatedAt).toISOString() : '',
        },
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load blog';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};

export const DELETE: APIRoute = async ({ params, clientAddress }) => {
  try {
    await connectDb();
    const { id } = params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return new Response(JSON.stringify({ error: 'Invalid blog ID' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const deleted = await DecoyBlog.findByIdAndDelete(id);
    if (!deleted) {
      return new Response(JSON.stringify({ error: 'Blog entry not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    await recordAudit({
      action: 'BLOG_DELETED',
      targetType: 'blog',
      targetId: id,
      targetLabel: deleted.title,
      details: `Deleted ${deleted.isPublic ? 'public' : 'private'} blog (${deleted.mood})`,
      ip: clientAddress || '',
    });

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete blog';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
