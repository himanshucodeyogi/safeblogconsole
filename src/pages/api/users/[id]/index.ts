import type { APIRoute } from 'astro';
import mongoose from 'mongoose';
import {
  connectDb,
  User,
  DecoyBlog,
  PrivateChat,
  Message,
  recordAudit,
} from '../../../../lib/db';
import { decryptPin } from '../../../../lib/pinVault';

const isValidUsername = (u: string) => /^[a-zA-Z0-9_]{3,30}$/.test(u);

export const GET: APIRoute = async ({ params }) => {
  try {
    await connectDb();
    const { id } = params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return new Response(JSON.stringify({ error: 'Invalid user ID' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const user = await User.findById(id)
      .select('+blogPinHash +safePinHash +blogPinEnc +safePinEnc')
      .lean();
    if (!user) {
      return new Response(JSON.stringify({ error: 'User not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const [blogs, chatsCount, messagesSentCount] = await Promise.all([
      DecoyBlog.find({ userId: id })
        .select('title mood isPublic isDraft likesCount createdAt')
        .sort({ createdAt: -1 })
        .limit(10)
        .lean(),
      PrivateChat.countDocuments({ participants: id }),
      Message.countDocuments({ senderId: id }),
    ]);

    return new Response(
      JSON.stringify({
        success: true,
        user: {
          ...user,
          id: user._id.toString(),
          blogPin: decryptPin(user.blogPinEnc),
          safePin: decryptPin(user.safePinEnc),
          chatsCount,
          messagesSentCount,
          recentBlogs: blogs,
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load user';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};

export const PATCH: APIRoute = async ({ params, request, clientAddress }) => {
  try {
    await connectDb();
    const { id } = params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return new Response(JSON.stringify({ error: 'Invalid user ID' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const user = await User.findById(id);
    if (!user) {
      return new Response(JSON.stringify({ error: 'User not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const body = await request.json();
    const changes: string[] = [];

    if (typeof body.isActive === 'boolean' && body.isActive !== user.isActive) {
      user.isActive = body.isActive;
      changes.push(`isActive=${body.isActive}`);
    }

    if (body.username !== undefined) {
      const nextUsername = String(body.username).trim().toLowerCase();
      if (!isValidUsername(nextUsername)) {
        return new Response(
          JSON.stringify({
            error: 'Username must be 3-30 chars (letters, numbers, underscores)',
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (nextUsername !== user.username) {
        const taken = await User.findOne({ username: nextUsername }).select('_id');
        if (taken) {
          return new Response(JSON.stringify({ error: 'Username already taken' }), {
            status: 409,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        changes.push(`username: ${user.username} -> ${nextUsername}`);
        user.username = nextUsername;
      }
    }

    if (body.displayName !== undefined) {
      const nextName = String(body.displayName).trim().slice(0, 64);
      if (nextName !== user.displayName) {
        user.displayName = nextName;
        changes.push('displayName updated');
      }
    }

    if (body.bio !== undefined) {
      const nextBio = String(body.bio).trim().slice(0, 200);
      if (nextBio !== user.bio) {
        user.bio = nextBio;
        changes.push('bio updated');
      }
    }

    if (body.streakCount !== undefined) {
      const nextStreak = Math.max(0, Number(body.streakCount) || 0);
      if (nextStreak !== user.streakCount) {
        user.streakCount = nextStreak;
        changes.push(`streakCount=${nextStreak}`);
      }
    }

    await user.save();

    await recordAudit({
      action: 'USER_UPDATED',
      targetType: 'user',
      targetId: user._id.toString(),
      targetLabel: `@${user.username}`,
      details: changes.join(', ') || 'No changes',
      ip: clientAddress || '',
    });

    return new Response(
      JSON.stringify({
        success: true,
        user: {
          id: user._id.toString(),
          username: user.username,
          displayName: user.displayName,
          bio: user.bio,
          isActive: user.isActive,
          streakCount: user.streakCount,
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update user';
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
      return new Response(JSON.stringify({ error: 'Invalid user ID' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const user = await User.findById(id);
    if (!user) {
      return new Response(JSON.stringify({ error: 'User not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const chats = await PrivateChat.find({ participants: id }).select('_id').lean();
    const chatIds = chats.map((c) => c._id);

    const [deletedBlogs, deletedMsgs, deletedChats] = await Promise.all([
      DecoyBlog.deleteMany({ userId: id }),
      chatIds.length ? Message.deleteMany({ chatId: { $in: chatIds } }) : Promise.resolve({ deletedCount: 0 }),
      chatIds.length ? PrivateChat.deleteMany({ _id: { $in: chatIds } }) : Promise.resolve({ deletedCount: 0 }),
    ]);

    await User.findByIdAndDelete(id);

    await recordAudit({
      action: 'USER_DELETED',
      targetType: 'user',
      targetId: id,
      targetLabel: `@${user.username}`,
      details: `Deleted user (${user.email}), ${deletedBlogs.deletedCount} blogs, ${deletedChats.deletedCount} chats, ${deletedMsgs.deletedCount} messages`,
      ip: clientAddress || '',
    });

    return new Response(
      JSON.stringify({
        success: true,
        deleted: {
          blogs: deletedBlogs.deletedCount,
          chats: deletedChats.deletedCount,
          messages: deletedMsgs.deletedCount,
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete user';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
