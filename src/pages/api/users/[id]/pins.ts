import type { APIRoute } from 'astro';
import mongoose from 'mongoose';
import { connectDb, User, hashPin, comparePin, recordAudit } from '../../../../lib/db';
import { encryptPin, decryptPin } from '../../../../lib/pinVault';

const isValidPin = (pin: string) => /^\d{4}$/.test(pin);

export const PUT: APIRoute = async ({ params, request, clientAddress }) => {
  try {
    await connectDb();
    const { id } = params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return new Response(JSON.stringify({ error: 'Invalid user ID' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const body = await request.json();
    const blogPin = body.blogPin !== undefined ? String(body.blogPin).trim() : '';
    const safePin = body.safePin !== undefined ? String(body.safePin).trim() : '';

    if (!blogPin && !safePin) {
      return new Response(
        JSON.stringify({ error: 'Provide at least one 4-digit PIN (blogPin or safePin)' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (blogPin && !isValidPin(blogPin)) {
      return new Response(JSON.stringify({ error: 'Blog PIN must be exactly 4 digits' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (safePin && !isValidPin(safePin)) {
      return new Response(JSON.stringify({ error: 'Safe PIN must be exactly 4 digits' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (blogPin && safePin && blogPin === safePin) {
      return new Response(
        JSON.stringify({ error: 'Blog PIN and Safe PIN must be different' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const user = await User.findById(id).select('+blogPinHash +safePinHash +blogPinEnc +safePinEnc');
    if (!user) {
      return new Response(JSON.stringify({ error: 'User not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (blogPin && !safePin && (await comparePin(blogPin, user.safePinHash))) {
      return new Response(
        JSON.stringify({ error: 'New Blog PIN cannot match the existing Safe PIN' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (safePin && !blogPin && (await comparePin(safePin, user.blogPinHash))) {
      return new Response(
        JSON.stringify({ error: 'New Safe PIN cannot match the existing Blog PIN' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const updatedFields: string[] = [];
    if (blogPin) {
      user.blogPinHash = await hashPin(blogPin);
      user.blogPinEnc = encryptPin(blogPin);
      updatedFields.push('Blog PIN');
    }
    if (safePin) {
      user.safePinHash = await hashPin(safePin);
      user.safePinEnc = encryptPin(safePin);
      updatedFields.push('Safe PIN');
    }

    await user.save();

    await recordAudit({
      action: 'USER_PINS_RESET',
      targetType: 'user',
      targetId: user._id.toString(),
      targetLabel: `@${user.username}`,
      details: `Updated ${updatedFields.join(' & ')} via Console`,
      ip: clientAddress || '',
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: `${updatedFields.join(' & ')} updated successfully`,
        blogPin: decryptPin(user.blogPinEnc),
        safePin: decryptPin(user.safePinEnc),
        blogPinHash: user.blogPinHash,
        safePinHash: user.safePinHash,
        assignedPins: {
          blogPin: blogPin || null,
          safePin: safePin || null,
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update PINs';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
