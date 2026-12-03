import type { APIRoute } from 'astro';
import mongoose from 'mongoose';
import { connectDb, PrivateChat, Message, recordAudit } from '../../../lib/db';

export const DELETE: APIRoute = async ({ params, clientAddress }) => {
  try {
    await connectDb();
    const { id } = params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return new Response(JSON.stringify({ error: 'Invalid chat ID' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const chat = await PrivateChat.findById(id);
    if (!chat) {
      return new Response(JSON.stringify({ error: 'Conversation not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const msgRes = await Message.deleteMany({ chatId: id });
    await PrivateChat.findByIdAndDelete(id);

    await recordAudit({
      action: 'CHAT_DELETED',
      targetType: 'chat',
      targetId: id,
      targetLabel: `Chat ${id.slice(-6)}`,
      details: `Deleted conversation and ${msgRes.deletedCount} messages`,
      ip: clientAddress || '',
    });

    return new Response(
      JSON.stringify({ success: true, deletedMessages: msgRes.deletedCount }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete chat';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
