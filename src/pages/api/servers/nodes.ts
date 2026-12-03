import type { APIRoute } from 'astro';
import { connectDb, ConsoleServerNode, recordAudit } from '../../../lib/db';

export const POST: APIRoute = async ({ request, clientAddress }) => {
  try {
    await connectDb();
    const body = await request.json();
    const rawUrl = String(body.url || '').trim().replace(/\/+$/, '');
    const name = String(body.name || '').trim();
    const environment = ['production', 'staging', 'local'].includes(body.environment)
      ? body.environment
      : 'production';
    const notes = String(body.notes || '').trim();

    if (!/^https?:\/\/.+/i.test(rawUrl)) {
      return new Response(JSON.stringify({ error: 'Valid http(s) URL is required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const existing = await ConsoleServerNode.findOne({ url: rawUrl });
    if (existing) {
      return new Response(JSON.stringify({ error: 'Server URL already registered' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const node = await ConsoleServerNode.create({
      name: name || new URL(rawUrl).hostname,
      url: rawUrl,
      environment,
      notes,
    });

    await recordAudit({
      action: 'SERVER_NODE_ADDED',
      targetType: 'server',
      targetId: node._id.toString(),
      targetLabel: node.url,
      details: `Added ${environment} node "${node.name}"`,
      ip: clientAddress || '',
    });

    return new Response(JSON.stringify({ success: true, node }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to add server node';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};

export const DELETE: APIRoute = async ({ url, clientAddress }) => {
  try {
    await connectDb();
    const id = url.searchParams.get('id');
    if (!id) {
      return new Response(JSON.stringify({ error: 'Node id is required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const deleted = await ConsoleServerNode.findByIdAndDelete(id);
    if (!deleted) {
      return new Response(JSON.stringify({ error: 'Custom node not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    await recordAudit({
      action: 'SERVER_NODE_REMOVED',
      targetType: 'server',
      targetId: id,
      targetLabel: deleted.url,
      details: `Removed custom node "${deleted.name}"`,
      ip: clientAddress || '',
    });

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to remove server node';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
