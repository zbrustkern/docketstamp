import type { Order, MailingAddress } from '@/lib/types';
import type { CheckoutAttempt } from '@/src/lib/checkout-attempts/store';
import { computeFrozenReviewHash, isValidFrozenReview, type FrozenReviewAddress, type FrozenReview } from './frozen-review';

export function freezeMailingAddress(address: MailingAddress): FrozenReviewAddress {
  return {
    name: [address.firstName, address.lastName].filter(Boolean).join(' '),
    addressLine1: address.street1 || '', addressLine2: address.street2 || '',
    city: address.city || '', state: address.state || '', zip: address.zip || '', country: address.country || 'US',
  };
}

/** Legacy locks are projected from their saved postal fields without rewriting their records. */
export function persistedFrozenReview(order: Order, attempt: CheckoutAttempt): FrozenReview {
  const review = {
    reviewPayload: order.documentHtml || '', snapshotHash: attempt.snapshotHash,
    frozenSenderAddress: order.frozenSenderAddress || freezeMailingAddress(order.returnAddress),
    frozenRecipientAddress: order.frozenRecipientAddress || freezeMailingAddress(order.recipientAddress),
    attemptId: attempt.attemptId, orderId: attempt.orderId, docketId: order.docketId || '',
    draftId: attempt.draftId, draftRevision: attempt.draftRevision,
    quoteVersion: attempt.quoteVersion, pricingVersion: attempt.pricingVersion,
    tier: attempt.tier as FrozenReview['tier'], amountCents: attempt.amountInCents,
  };
  const bound = { ...review, frozenReviewHash: order.frozenReviewHash || computeFrozenReviewHash(review) };
  if (order.checkoutAttemptId !== attempt.attemptId || order.id !== attempt.orderId ||
      order.amountInCents !== attempt.amountInCents || !isValidFrozenReview(bound)) throw new Error('FROZEN_REVIEW_UNAVAILABLE');
  // Dispatch addresses and the immutable review must remain identical.
  for (const [dispatch, frozen] of [[freezeMailingAddress(order.returnAddress), bound.frozenSenderAddress], [freezeMailingAddress(order.recipientAddress), bound.frozenRecipientAddress]]) {
    if ((Object.keys(dispatch) as Array<keyof FrozenReviewAddress>).some((key) => dispatch[key] !== frozen[key])) throw new Error('FROZEN_REVIEW_UNAVAILABLE');
  }
  return bound;
}
