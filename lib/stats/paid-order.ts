import { orderMailTier } from '../admin-console/finance/mail-tier';
import type { RecordData } from './social-report';

/** Shared social/entry report policy. Input is deduplicated, verified Stripe money. */
export function reconcilePaidOrder(facts: RecordData[], order: RecordData | undefined, override: string | undefined, environment: string) {
  const captures = facts.filter(f => f.kind === 'capture');
  if (!order || order.environment && order.environment !== environment || captures.length !== 1)
    return { status: 'ambiguous_capture' } as const;
  const capture = captures[0];
  const kind = override ?? capture.classification?.primary;
  if (order.isTest || order.isFounderTest || environment !== 'production' || ['test', 'mock'].includes(capture.providerMode) ||
      ['automated_test', 'employee', 'founder'].includes(kind)) return { status: 'excluded_test' } as const;
  if (order.isComp || ['comp', 'free_promo'].includes(kind)) return { status: 'excluded_free' } as const;
  const tier = orderMailTier(order);
  if (kind !== 'customer' || capture.providerMode !== 'live' || !tier || order.paymentFactId && order.paymentFactId !== capture.factId)
    return { status: 'unverified_classification' } as const;
  let refunds = 0, disputes = 0;
  for (const fact of facts) {
    if (fact.kind === 'refund') refunds += fact.amountMinor;
    if (fact.kind === 'dispute_debit') disputes += fact.amountMinor;
    if (fact.kind === 'dispute_reversal') disputes -= fact.amountMinor;
  }
  if (facts.some(f => f.providerMode !== capture.providerMode || f.providerAccountId !== capture.providerAccountId) ||
      disputes < 0 || refunds + disputes > capture.amountMinor) return { status: 'adjustment_mismatch' } as const;
  return { status: 'verified', capture, tier, refunds, disputes, paid: refunds < capture.amountMinor,
    netMinor: capture.amountMinor - refunds - disputes } as const;
}
