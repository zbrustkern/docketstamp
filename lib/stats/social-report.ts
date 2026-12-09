import { igReport } from './ig-report';
import { resolvedIgContent, type IgProjection } from '../social/ig-projection';
import { igEnabled } from '../social/ig-enabled';
import { orderMailTier } from '../admin-console/finance/mail-tier';
import { isPublicPlacement, publicLabel, SocialSchema, template, templateFor } from './social-touch';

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
  reconciledThrough: string | null; financialFailure?: boolean;
  igEvents?: RecordData[]; igCohorts?: IgProjection[]; igProjections?: Map<string, IgProjection>;
  igMissingProjections?: number; igInvalidProjections?: number;
  igFailure?: boolean; igJoinFailure?: boolean; asOf?: number;
};
export type Reader = { reliableSince?: string; campaigns?: string[]; placements?: string[]; igHubReliableSince?: string; igHubOutages?: { start: string; end: string }[] };
const tierNames = ['first_class','certified','certified_return_receipt'] as const;

function dimensions(record: RecordData, reader: Reader) {
  const parsed = SocialSchema.safeParse(record.acquisitionV2?.currentSession?.social);
  const link = parsed.success ? parsed.data : null;
  const tag = link?.state === 'tagged' ? link : null;

  return {
    bucket: tag ? 'campaign' : link?.state ?? 'unknown',
    utm_source: tag?.source ?? null, utm_medium: tag?.medium ?? null,
    utm_campaign: publicLabel(tag?.campaign ?? null, reader.campaigns),
    utm_content: publicLabel(tag?.content ?? null, reader.placements),
    landing_page: link?.landing ?? null,
    template_slug: template(record.noticeType ?? record.noticeId) ?? (link ? templateFor(link.landing) : null),
  };
}
// The query projects only currentSession.social. Use the same predicate before
// spending a document read and before replacing an entry's original placement.
export function isHubEntry(record: RecordData, environment: string) {
  const social = record.acquisitionV2?.currentSession?.social;
  return record.environment === environment && record.emitter === 'client' && record.eventName === 'entry_viewed' &&
    record.classification?.primary === (environment === 'production' ? 'customer' : 'automated_test') &&
    typeof record.sessionId === 'string' && record.sessionId.length > 0 && record.sessionId.length <= 160 &&
    social?.landing === '/ig' && social.state === 'tagged' && social.content === 'bio_hub' &&
    social.source === 'instagram' && social.medium === 'organic_social' && social.campaign === 'docketstamp_launch' && !social.conflict;
}
export function resolveHubEntry(record: RecordData, projection?: IgProjection): RecordData {
  if (!projection || !isHubEntry(record, record.environment)) return record;
  const social = record.acquisitionV2.currentSession.social;
  const content = resolvedIgContent(projection);
  return content && isPublicPlacement(content) ? { ...record, acquisitionV2: { ...record.acquisitionV2,
    currentSession: { ...record.acquisitionV2.currentSession, social: { ...social, content } } } } : record;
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
  const hubEnabled = igEnabled(environment);
  const cutoff = Date.parse(reader.reliableSince || '');
  const problems = { invalid_money: 0, ambiguous_capture: 0, unverified_classification: 0,
    adjustment_mismatch: 0, free_authority_mismatch: 0, source_unavailable: Number(!!evidence.financialFailure) };
  const redacted = { conflicting_tags: 0, unknown_source: 0, unknown_medium: 0, campaign: 0, content: 0 };
  function diagnose(record: RecordData, dims: ReturnType<typeof dimensions>) {
    if (dims.bucket !== 'campaign') return;
    if (record.acquisitionV2?.currentSession?.social?.conflict === true) redacted.conflicting_tags++;
    if (dims.utm_source === 'unknown') redacted.unknown_source++;
    if (dims.utm_medium === 'unknown') redacted.unknown_medium++;
    if (dims.utm_campaign === 'other') redacted.campaign++;
    if (dims.utm_content === 'other') redacted.content++;
  }
  const firstRows = new Map<string, ReturnType<typeof emptyRow>>();
  const rows = new Map<string, ReturnType<typeof emptyRow>>();
  function row(at: string, record: RecordData, target = rows) {
    const dims = dimensions(record, reader);
    if (target === rows) diagnose(record, dims);
    const date = day.format(Date.parse(at));
    const key = JSON.stringify([date, dims]);
    const item = target.get(key) ?? emptyRow(date, dims);
    target.set(key, item);
    return item;
  }
  const inWindow = (s: string) => Date.parse(s) >= range.start && Date.parse(s) < range.end;
  const seen = new Set<string>();
  const metrics = new Map([['entry_viewed','sessions'], ['draft_edit_started','draft_starts'], ['checkout_viewed','checkout_starts']] as const);
  for (let e of evidence.events.slice().sort((a,b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || String(a.eventId).localeCompare(String(b.eventId)))) {
    const metric = metrics.get(e.eventName);
    if (!metric || !e.sessionId || !inWindow(e.occurredAt) || e.environment !== environment || e.emitter !== 'client' ||
      e.classification?.primary !== (environment === 'production' ? 'customer' : 'automated_test')) continue;
    if (hubEnabled && e.eventName === 'entry_viewed') {
      const projection = evidence.igProjections?.get(e.sessionId);
      if (projection?.environment === environment && projection.classification === e.classification.primary)
        e = resolveHubEntry(e, projection);
    }
    const dims = dimensions(e, reader);
    if (dims.bucket !== 'campaign') continue;
    const key = JSON.stringify([metric,e.sessionId,metric === 'sessions' ? null : dims.template_slug]);
    if (seen.has(key)) continue;
    seen.add(key);
    row(e.occurredAt, e)[metric]++;
  }
  const money = new Map<string,Map<string,RecordData>>();
  const invalid = new Set<string>();
  for (const f of evidence.facts) {
    if (f.environment !== environment || f.verification !== 'verified' || f.provider !== 'stripe' ||
      !['capture','refund','dispute_debit','dispute_reversal'].includes(f.kind)) continue;
    if (!f.orderId || !f.factId || f.currency !== 'USD' || !Number.isSafeInteger(f.amountMinor) || f.amountMinor <= 0) {
      problems.invalid_money++;
      invalid.add(f.orderId);
      continue;
    }
    if (!money.has(f.orderId)) money.set(f.orderId,new Map());
    money.get(f.orderId)!.set(f.factId,f);
  }
  const counted = new Set<string>();
  for (const [id, records] of money) {
    const facts = [...records.values()];
    const captures = facts.filter(f => f.kind === 'capture');
    if (!captures.some(f => inWindow(f.effectiveAt)) || invalid.has(id)) continue;
    counted.add(id);
    const order = evidence.orders.get(id);
    if (!order || order.environment && order.environment !== environment || captures.length !== 1) {
      problems.ambiguous_capture++;
      continue;
    }
    const f = captures[0];
    const kind = evidence.overrides.get(id) ?? f.classification?.primary;
    if (order.isTest || order.isFounderTest || environment !== 'production' || ['test','mock'].includes(f.providerMode) ||
        ['automated_test','employee','founder'].includes(kind)) { row(f.effectiveAt,order).excluded_test++; continue; }
    if (order.isComp || ['comp','free_promo'].includes(kind)) { row(f.effectiveAt,order).excluded_free++; continue; }
    const tier = orderMailTier(order);
    if (kind !== 'customer' || f.providerMode !== 'live' || !tier || order.paymentFactId && order.paymentFactId !== f.factId) {
      problems.unverified_classification++;
      continue;
    }
    let refunds = 0, disputes = 0;
    for (const adj of facts) {
      if (adj.kind === 'refund') refunds += adj.amountMinor;
      if (adj.kind === 'dispute_debit') disputes += adj.amountMinor;
      if (adj.kind === 'dispute_reversal') disputes -= adj.amountMinor;
    }
    if (facts.some(a => a.providerMode !== f.providerMode || a.providerAccountId !== f.providerAccountId) ||
        disputes < 0 || refunds + disputes > f.amountMinor) {
      problems.adjustment_mismatch++;
      continue;
    }
    const targets = [row(f.effectiveAt,order)];
    const first = order.acquisitionV2?.firstObserved;
    const age = Date.parse(f.effectiveAt) - Date.parse(first?.observedAt);
    const firstTag = SocialSchema.safeParse(first?.social);
    // Independent diagnostic only. Never add these figures to the current-session rows.
    if (firstTag.success && firstTag.data.state === 'tagged' && firstTag.data.source !== 'unknown' &&
        firstTag.data.medium !== 'unknown' && age >= 0 && age < 30 * DAY) {
      targets.push(row(f.effectiveAt,{ noticeType: order.noticeType, acquisitionV2: { currentSession: first } }, firstRows));
    }
    for (const item of targets) {
      if (refunds) item.refunds++;
      if (refunds < f.amountMinor) { item.paid_mailings++; item.paid_by_tier[tier]++; }
      item.revenue_usd += f.amountMinor - refunds - disputes;
      item.refund_usd += refunds;
    }
  }
  for (const auth of evidence.free) {
    if (!inWindow(auth.authorizedAt) || auth.environment !== environment || counted.has(auth.orderId)) continue;
    const order = evidence.orders.get(auth.orderId);
    if (!order || order.environment && order.environment !== environment || auth.payableAmountMinor !== 0 ||
      !['promo','comp'].includes(auth.kind) || !auth.authorizationId || order.freeAuthorizationFactId !== auth.authorizationId) {
      problems.free_authority_mismatch++;
      continue;
    }
    counted.add(auth.orderId);
    row(auth.authorizedAt, order).excluded_free++;
  }
  const status = coverage(range, cutoff);
  const hub = igReport(range, hubEnabled ? evidence : { ...evidence, igEvents: [], igCohorts: [], igFailure: true }, reader, environment, evidence.asOf ?? Date.now());
  const attributionStatus = hubEnabled && evidence.igJoinFailure ? { ...status, status: status.status === 'unavailable' ? 'unavailable' : 'partial', gaps: [...status.gaps,
    { start: new Date(range.start).toISOString(), end: new Date(range.end).toISOString(), reason: 'ig_join_unavailable' }] } : status;
  const incomplete = Object.values(problems).some(Boolean);
  function project(source: typeof rows) {
    return [...source.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([,r]) => {
      const known = midnight(Date.parse(r.day)) >= cutoff;
      const count = (n: number) => n || known ? n : null;
      const financial = (n: number) => n || (known && !incomplete) ? n : null;
      return { ...r, sessions: count(r.sessions), draft_starts: count(r.draft_starts), checkout_starts: count(r.checkout_starts),
        paid_mailings: financial(r.paid_mailings), revenue_usd: financial(r.revenue_usd / 100), refund_usd: financial(r.refund_usd / 100),
        refunds: financial(r.refunds), excluded_test: financial(r.excluded_test), excluded_free: financial(r.excluded_free),
        paid_by_tier: Object.fromEntries(tierNames.map(t => [t, financial(r.paid_by_tier[t])])) };
    });
  }
  return { since: range.since, until: range.until, timezone, environment, attribution_model: 'current_session',
    ig_hub: hub.rows,
    coverage: { ig_hub: hub.coverage, sessions: attributionStatus, draft_starts: status, checkout_starts: status,
      orders: { ...status, status: incomplete ? (evidence.financialFailure ? 'unavailable' : 'partial') : status.status,
        issues: problems }, tag_issues: redacted, payments_reconciled_through: evidence.reconciledThrough },
    rows: project(rows),
    first_touch_comparison: { model: 'first_observed_social_30d', additive: false,
      rows: project(firstRows).map(({sessions, draft_starts, checkout_starts, excluded_free, excluded_test, ...paid}) => paid) },
  };
}
