import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import type { MailTierId } from './types';

export interface FrozenReviewAddress {
  name: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  zip: string;
  country: string;
}

export interface FrozenReview {
  reviewPayload: string;
  snapshotHash: string;
  frozenSenderAddress: FrozenReviewAddress;
  frozenRecipientAddress: FrozenReviewAddress;
  frozenReviewHash: string;
  attemptId: string;
  orderId: string;
  docketId: string;
  draftId: string;
  draftRevision: number;
  quoteVersion: string;
  pricingVersion: string;
  tier: MailTierId;
  amountCents: number;
}

export function hashFrozenText(text: string): string {
  return bytesToHex(sha256(new TextEncoder().encode(text)));
}

function addressParts(address: FrozenReviewAddress): string[] {
  return [address.name, address.addressLine1, address.addressLine2, address.city, address.state, address.zip, address.country];
}

/** Separate versioned binding preserves the historical HTML-only snapshotHash contract. */
export function computeFrozenReviewHash(review: Omit<FrozenReview, 'frozenReviewHash' | 'reviewPayload'>): string {
  return hashFrozenText(JSON.stringify([
    'docketstamp-frozen-review-v1', review.snapshotHash, review.attemptId, review.orderId,
    review.docketId, review.draftId, review.draftRevision, review.quoteVersion,
    review.pricingVersion, review.tier, review.amountCents,
    addressParts(review.frozenSenderAddress), addressParts(review.frozenRecipientAddress),
  ]));
}

export function isValidFrozenReview(value: unknown): value is FrozenReview {
  if (!value || typeof value !== 'object') return false;
  const review = value as FrozenReview;
  for (const key of ['reviewPayload', 'snapshotHash', 'frozenReviewHash', 'attemptId', 'orderId', 'docketId', 'draftId', 'quoteVersion', 'pricingVersion'] as const) {
    if (typeof review[key] !== 'string' || !review[key]) return false;
  }
  if (!Number.isSafeInteger(review.draftRevision) || review.draftRevision < 0 ||
      !Number.isSafeInteger(review.amountCents) || review.amountCents < 0 ||
      !['first_class', 'certified', 'certified_return_receipt'].includes(review.tier)) return false;
  for (const address of [review.frozenSenderAddress, review.frozenRecipientAddress]) {
    if (!address || !addressParts(address).every((part) => typeof part === 'string') ||
        !address.name || !address.addressLine1 || !address.city || !address.state || !address.zip || address.country !== 'US') return false;
  }
  return /<body[\s>]/i.test(review.reviewPayload) && /<\/body>/i.test(review.reviewPayload) &&
    hashFrozenText(review.reviewPayload) === review.snapshotHash && computeFrozenReviewHash(review) === review.frozenReviewHash;
}

function decodeEntities(text: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', bull: '•' };
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|bull);/gi, (entity, code: string) => {
    if (!code.startsWith('#')) return named[code.toLowerCase()] || entity;
    const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : entity;
  });
}

/** Read only frozen bytes. Decode after removing markup, then render as React text nodes. */
export function frozenBodyText(html: string): string {
  const body = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] || '';
  return decodeEntities(body.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?\s*>/gi, '\n').replace(/<\/(?:div|p|h[1-6]|main|section)>/gi, '\n')
    .replace(/<[^>]*>/g, '')).split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n\n');
}

export function frozenAddressText(address: FrozenReviewAddress): string {
  return [address.name, address.addressLine1, address.addressLine2, `${address.city}, ${address.state} ${address.zip}`, address.country].filter(Boolean).join('\n');
}

export function frozenReviewText(review: FrozenReview): string {
  return `FROM\n${frozenAddressText(review.frozenSenderAddress)}\n\nTO\n${frozenAddressText(review.frozenRecipientAddress)}\n\n${frozenBodyText(review.reviewPayload)}`;
}
