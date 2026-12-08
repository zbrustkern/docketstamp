import { NextRequest, NextResponse } from 'next/server';
import { getOrderById, verifyFirebaseIdToken } from '@/lib/firebase-admin';
import { getAttempt, ownsAttempt } from '@/src/lib/checkout-attempts/store';
import { persistedFrozenReview } from '@/lib/docket/frozen-review-server';

const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow, noarchive' };

/** Recover the saved review only; no new lock, interpolation, payment, or postal call. */
export async function POST(req: NextRequest, context: { params: Promise<{ attemptId: string }> }) {
  try {
    const { attemptId } = await context.params;
    const body = await req.json();
    const authorization = req.headers.get('authorization') || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
    let ownerUid: string | undefined;
    if (token) { try { ownerUid = (await verifyFirebaseIdToken(token))?.uid; } catch { /* A valid guest capability is independently scoped. */ } }
    const attempt = await getAttempt(attemptId);
    if (!attempt || !await ownsAttempt(attempt, ownerUid, typeof body.checkoutCapability === 'string' ? body.checkoutCapability : undefined)) {
      return NextResponse.json({ code: 'CHECKOUT_ATTEMPT_NOT_FOUND', error: 'Checkout review was not found.' }, { status: 404, headers });
    }
    if (attempt.draftId !== body.draftId || attempt.draftRevision !== body.draftRevision || attempt.state !== 'locked') {
      return NextResponse.json({ code: 'CHECKOUT_REVIEW_NOT_CURRENT', error: 'This checkout is no longer ready for review. Resolve its status before continuing.' }, { status: 409, headers });
    }
    const order = await getOrderById(attempt.orderId);
    if (!order || order.status !== 'PENDING_PAYMENT') throw new Error('FROZEN_REVIEW_UNAVAILABLE');
    return NextResponse.json(persistedFrozenReview(order, attempt), { headers });
  } catch {
    return NextResponse.json({ code: 'FROZEN_REVIEW_UNAVAILABLE', error: 'The saved review could not be verified. Retry this same checkout. Payment remains unavailable.' }, { status: 503, headers });
  }
}
