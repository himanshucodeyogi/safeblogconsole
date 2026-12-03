import type { APIRoute } from 'astro';
import mongoose from 'mongoose';
import { connectDb, DecoyBlog, recordAudit } from '../../../lib/db';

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
