import type { APIRoute } from 'astro';
import mongoose from 'mongoose';
import { connectDb, User, comparePin } from '../../../../lib/db';
import { encryptPin } from '../../../../lib/pinVault';

export const POST: APIRoute = async ({ params, request }) => {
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
    const pin = String(body.pin || '').trim();
    if (!/^\d{4}$/.test(pin)) {
      return new Response(JSON.stringify({ error: 'Enter a 4-digit PIN to verify' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const user = await User.findById(id).select('+blogPinHash +safePinHash +blogPinEnc +safePinEnc');
    if (!user) {
      return new Response(JSON.stringify({ error: 'User not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const [isSafe, isBlog] = await Promise.all([
      comparePin(pin, user.safePinHash),
      comparePin(pin, user.blogPinHash),
    ]);

    if (isSafe && !user.safePinEnc) {
      user.safePinEnc = encryptPin(pin);
      await user.save().catch(() => {});
    } else if (isBlog && !user.blogPinEnc) {
      user.blogPinEnc = encryptPin(pin);
      await user.save().catch(() => {});
    }

    const matched = isSafe ? 'SAFE' : isBlog ? 'BLOG' : 'NONE';
    const mode = isSafe ? 'SECRET' : isBlog ? 'DECOY' : null;

    return new Response(
      JSON.stringify({
        success: true,
        matched,
        mode,
        message:
          matched === 'SAFE'
            ? 'Matches Safe PIN (routes to Secret Private Chat)'
            : matched === 'BLOG'
              ? 'Matches Blog PIN (routes to Decoy Safe Blog)'
              : 'Does not match either Blog PIN or Safe PIN',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'PIN verification failed';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
