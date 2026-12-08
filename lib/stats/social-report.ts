import { SocialSchema, template, templateFor } from './social-touch';

export const timezone = 'America/Chicago';
const day = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, dateStyle: 'short' });
const hour = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', hourCycle: 'h23' });
const DAY = 86400000;
function midnight(date: number) {
  // 06 UTC is 00 or 01 local, before either Chicago DST transition.
  const probe = date + 6 * 3600000;
  return probe - Number(hour.format(probe)) * 3600000;
}
export function parseRange(params: URLSearchParams) {
  const [since, until] = ['since','until'].map(k => params.get(k) || '');
  if ([...params].length !== 2 || [since, until].some(d => !/^20\d\d-\d\d-\d\d$/.test(d) ||
    !Number.isFinite(Date.parse(d)) || new Date(d).toISOString().slice(0,10) !== d)) return null;
  const a = Date.parse(since), b = Date.parse(until);
  if (b < a || b - a >= 31 * DAY) return null;
  return { since, until, start: midnight(a), end: midnight(b + DAY) };
}
export type Range = NonNullable<ReturnType<typeof parseRange>>;
export type RecordData = Record<string, any>;
export type Evidence = {
  events: RecordData[]; facts: RecordData[]; free: RecordData[];
  orders: Map<string, RecordData>; overrides: Map<string,string>;
  reconciledThrough: string | null;
};
export type Reader = { reliableSince?: string; campaigns?: string[]; placements?: string[] };
const tierNames = ['first_class','certified','certified_return_receipt'] as const;

// URL parameters are attacker-controlled. Only publish known marketing vocabulary or
// operator-approved codes. Newly approved placements can be reported retroactively.
const vocabulary = new Set(('bio link profile links deposit security landlord tenant rent rental renter move out repair notice ' +
  'letter debt credit dispute cancellation refund privacy data arbitration opt request demand post reel carousel story ' +
  'stories feed video static image launch home letters companies facebook instagram fb ig organic paid social meta ad ads ' +
  'test pinned page button cta comment group caption highlight highlights december dec').split(' '));
function placement(code: string | null, reader: Reader) {
  if (!code || reader.placements?.includes(code)) return code;
  return code.split(/[-_]/).every(word => vocabulary.has(word) || /^\d{1,4}$/.test(word)) ? code : 'other';
}
function dimensions(record: RecordData, reader: Reader) {
  const parsed = SocialSchema.safeParse(record.acquisitionV2?.currentSession?.social);
  const link = parsed.success ? parsed.data : null;
  const tag = link?.state === 'tagged' ? link : null;
  const campaign = tag?.campaign;
  return {
    bucket: tag ? 'campaign' : link?.state ?? 'unknown',
    utm_source: tag?.source ?? null, utm_medium: tag?.medium ?? null,
    utm_campaign: !campaign ? null : campaign === 'docketstamp_launch' || reader.campaigns?.includes(campaign) ? campaign : 'other',
    utm_content: placement(tag?.content ?? null, reader),
    landing_page: link?.landing ?? null,
    template_slug: template(record.noticeType ?? record.noticeId) ?? (link ? templateFor(link.landing) : null),
  };
}
function emptyRow(day: string, dims: ReturnType<typeof dimensions>) {
  return { day, ...dims, sessions: 0, draft_starts: 0, checkout_starts: 0, paid_mailings: 0,
    paid_by_tier: { first_class: 0, certified: 0, certified_return_receipt: 0 },
    revenue_usd: 0, refunds: 0, refund_usd: 0, excluded_test: 0, excluded_free: 0 };
}
function coverage(range: Range, cutoff: number) {
  const start = Number.isFinite(cutoff) ? cutoff : null;
  const gapEnd = Math.min(start ?? range.end, range.end);
  return { reliable_since: start === null ? null : new Date(start).toISOString(),
    status: gapEnd <= range.start ? 'complete' : gapEnd >= range.end ? 'unavailable' : 'partial',
    gaps: gapEnd <= range.start ? [] : [{ start: new Date(range.start).toISOString(), end: new Date(gapEnd).toISOString(), reason: 'pre_cutover' }] };
}

export function socialReport(range: Range, evidence: Evidence, reader: Reader, environment: string) {
  const cutoff = Date.parse(reader.reliableSince || '');
  const rows = new Map<string, ReturnType<typeof emptyRow>>();
  function row(at: string, record: RecordData) {
    const dims = dimensions(record, reader);
    const date = day.format(Date.parse(at));
    const key = JSON.stringify([date, dims]);
    const item = rows.get(key) ?? emptyRow(date, dims);
    rows.set(key, item);
    return item;
  }
  const inWindow = (s: string) => Date.parse(s) >= range.start && Date.parse(s) < range.end;
  const seen = new Set<string>();
  const metrics = new Map([['entry_viewed','sessions'], ['draft_edit_started','draft_starts'], ['checkout_viewed','checkout_starts']] as const);
  for (const e of evidence.events.slice().sort((a,b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt))) {
    const metric = metrics.get(e.eventName);
    if (!metric || !e.sessionId || !inWindow(e.occurredAt) || e.environment !== environment || e.emitter !== 'client' ||
      e.classification?.primary !== (environment === 'production' ? 'customer' : 'automated_test')) continue;
    const dims = dimensions(e, reader);
    if (dims.bucket !== 'campaign') continue;
    const key = JSON.stringify([metric,e.sessionId,metric === 'sessions' ? null : dims.template_slug]);
    if (seen.has(key)) continue;
    seen.add(key);
    row(e.occurredAt, e)[metric]++;
  }
  const money = new Map<string,Map<string,RecordData>>();
  for (const f of evidence.facts) {
    if (f.environment !== environment || f.verification !== 'verified' || f.provider !== 'stripe' ||
      !['capture','refund','dispute_debit','dispute_reversal'].includes(f.kind)) continue;
    if (!f.orderId || !f.factId || f.currency !== 'USD' || !Number.isSafeInteger(f.amountMinor) || f.amountMinor <= 0) throw Error('invalid money');
    if (!money.has(f.orderId)) money.set(f.orderId,new Map());
    money.get(f.orderId)!.set(f.factId,f);
  }
  const counted = new Set<string>();
  for (const [id, records] of money) {
    const facts = [...records.values()];
    const captures = facts.filter(f => f.kind === 'capture');
    if (!captures.some(f => inWindow(f.effectiveAt))) continue;
    const order = evidence.orders.get(id);
    if (!order || order.environment && order.environment !== environment || captures.length !== 1) throw Error('ambiguous capture');
    const f = captures[0];
    counted.add(id);
    const item = row(f.effectiveAt, order);
    const kind = evidence.overrides.get(id) ?? f.classification?.primary;
    if (order.isTest || order.isFounderTest || environment !== 'production' || ['test','mock'].includes(f.providerMode) ||
        ['automated_test','employee','founder'].includes(kind)) { item.excluded_test++; continue; }
    if (order.isComp || ['comp','free_promo'].includes(kind)) { item.excluded_free++; continue; }
    const tier = tierNames.find(t => t.toUpperCase() === order.serviceLevel);
    if (kind !== 'customer' || f.providerMode !== 'live' || !tier || order.paymentFactId && order.paymentFactId !== f.factId)
      throw Error('unverified classification');
    let refunds = 0, disputes = 0;
    for (const adj of facts) {
      if (adj.providerMode !== f.providerMode || adj.providerAccountId !== f.providerAccountId) throw Error('payment mismatch');
      if (adj.kind === 'refund') refunds += adj.amountMinor;
      if (adj.kind === 'dispute_debit') disputes += adj.amountMinor;
      if (adj.kind === 'dispute_reversal') disputes -= adj.amountMinor;
    }
    if (disputes < 0 || refunds + disputes > f.amountMinor) throw Error('adjustment mismatch');
    if (refunds) item.refunds++;
    if (refunds < f.amountMinor) { item.paid_mailings++; item.paid_by_tier[tier]++; }
    // Keep integer cents until the final projection, including later adjustments to this capture.
    item.revenue_usd += f.amountMinor - refunds - disputes;
    item.refund_usd += refunds;
  }
  for (const auth of evidence.free) {
    if (!inWindow(auth.authorizedAt) || auth.environment !== environment || counted.has(auth.orderId)) continue;
    const order = evidence.orders.get(auth.orderId);
    if (!order || order.environment && order.environment !== environment || auth.payableAmountMinor !== 0 ||
      !['promo','comp'].includes(auth.kind) || order.freeAuthorizationFactId !== auth.authorizationId) throw Error('free authority mismatch');
    counted.add(auth.orderId);
    row(auth.authorizedAt, order).excluded_free++;
  }
  const status = coverage(range, cutoff);
  return { since: range.since, until: range.until, timezone, environment, attribution_model: 'current_session',
    coverage: { sessions: status, draft_starts: status, checkout_starts: status, orders: status,
      payments_reconciled_through: evidence.reconciledThrough },
    rows: [...rows.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([,r]) => {
      const known = midnight(Date.parse(r.day)) >= cutoff;
      const count = (n: number) => n || known ? n : null;
      return { ...r, sessions: count(r.sessions), draft_starts: count(r.draft_starts), checkout_starts: count(r.checkout_starts),
        paid_mailings: count(r.paid_mailings), revenue_usd: count(r.revenue_usd / 100), refund_usd: count(r.refund_usd / 100),
        refunds: count(r.refunds), excluded_test: count(r.excluded_test), excluded_free: count(r.excluded_free),
        paid_by_tier: Object.fromEntries(tierNames.map(t => [t, count(r.paid_by_tier[t])])) };
    }) };
}
