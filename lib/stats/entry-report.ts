import { z } from 'zod';
import { AcquisitionSnapshotSchema, type AcquisitionTouch } from '../acquisition';
import { jobs, isPaidSocial, templateFor } from './social-touch';
import { parseRange, timezone } from './social-report';
import { reconcilePaidOrder } from './paid-order';

const DAY = 86400000;
export const CONVERSION_WINDOW_MS = 7 * DAY;
export const ENTRY_JOBS = ['security-deposit-letter', 'arbitration-opt-out-letter'] as const;
export const ENTRY_CHANNELS = ['google_organic', 'bing_organic', 'other_referral', 'direct', 'paid', 'social', 'unknown'] as const;
const id = z.string().min(1).max(160);
const instant = z.string().datetime();
const classification = z.object({ primary: z.string().max(40) }).strict();
const environment = z.enum(['production', 'staging', 'local']);
const coverage = z.object({
  status: z.enum(['complete', 'partial', 'unavailable']),
  from: instant.nullable(), through: instant.nullable(),
}).strict();
// Only these projections are needed. No customer/document data, raw URL/referrer,
// query, click identifier, access link or credential belongs in the input file.
const eventSchema = z.object({
  eventId: id, eventName: z.enum(['entry_viewed', 'draft_edit_started', 'checkout_viewed']),
  environment, emitter: z.enum(['client', 'server', 'provider']), occurredAt: instant, receivedAt: instant,
  sessionId: id.optional(), noticeId: id.optional(), classification,
  acquisitionV2: z.unknown().optional(),
}).strict();
const orderSchema = z.object({
  id, environment: environment.optional(), noticeType: id.optional(), noticeId: id.optional(),
  serviceLevel: z.string().max(40).optional(), paymentFactId: id.optional(),
  isTest: z.boolean().optional(), isFounderTest: z.boolean().optional(), isComp: z.boolean().optional(),
  acquisitionV2: z.unknown().optional(),
}).strict();
const factSchema = z.object({
  factId: id, orderId: id, environment, effectiveAt: instant, receivedAt: instant,
  kind: z.enum(['capture', 'refund', 'dispute_debit', 'dispute_reversal']),
  provider: z.string().max(40), providerMode: z.string().max(40), providerAccountId: id.optional(),
  verification: z.string().max(40), currency: z.string().max(8), amountMinor: z.number(), classification,
}).strict();
export const EntryReportInputSchema = z.object({
  schemaVersion: z.literal(1), since: z.string(), until: z.string(), asOf: instant, environment,
  coverage: z.object({
    events: coverage, payments: coverage,
    measurementSince: instant.nullable(),
  }).strict(),
  events: z.array(eventSchema).max(80000), orders: z.array(orderSchema).max(12000),
  facts: z.array(factSchema).max(100000),
  overrides: z.array(z.object({ orderId: id, primary: z.string().max(40) }).strict()).max(12000).default([]),
}).strict();
export type EntryReportInput = z.infer<typeof EntryReportInputSchema>;
type Job = typeof ENTRY_JOBS[number];
type Channel = typeof ENTRY_CHANNELS[number];
const date = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, dateStyle: 'short' });
const time = (v: string | null | undefined) => Date.parse(v || '');
const iso = (v: number) => new Date(v).toISOString();
function current(raw: unknown) {
  // Parse historical evidence without today's 30-day capture expiry. Never infer
  // a current touch from firstObserved, legacy attribution or a later edit.
  const parsed = AcquisitionSnapshotSchema.safeParse(raw);
  return parsed.success ? parsed.data.currentSession : null;
}
function jobFor(path: string | undefined): Job | null {
  return ENTRY_JOBS.find(j => path === '/send/' + j) ?? null;
}
function notice(value: string | undefined) {
  return value ? templateFor('/notices/' + value) : null;
}
export function entryChannel(touch: AcquisitionTouch): Channel {
  // Paid evidence wins over organic/referral labels; ambiguous tags never become
  // organic. Existing capture owns classification; raw referrers are not read.
  const social = touch.social;
  if (touch.clicks.length || ['cpc', 'paid_social'].includes(touch.medium) ||
      social?.state === 'tagged' && isPaidSocial(social.medium)) return 'paid';
  if (social?.state === 'tagged' && social.conflict || touch.issues.some(i =>
    ['conflicting_parameters', 'invalid_parameters'].includes(i))) return 'unknown';
  if (touch.medium === 'social') return 'social';
  if (touch.source === 'google' && touch.medium === 'organic') return 'google_organic';
  if (touch.source === 'bing' && touch.medium === 'organic') return 'bing_organic';
  if (touch.source === 'referral' && touch.medium === 'referral') return 'other_referral';
  if (touch.source === 'direct' && touch.medium === 'none') return 'direct';
  return 'unknown';
}
function stable(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => JSON.stringify(k) + ':' + stable(v)).join(',') + '}';
  return JSON.stringify(value);
}
function unique<T>(rows: T[], key: (row: T) => string, logical: (row: T) => unknown = row => row) {
  const values = new Map<string, T>(), signatures = new Map<string, string>(), conflicts = new Set<string>();
  for (const row of rows) {
    const k = key(row), signature = stable(logical(row));
    if (signatures.has(k) && signatures.get(k) !== signature) conflicts.add(k);
    else { signatures.set(k, signature); values.set(k, row); }
  }
  for (const k of conflicts) values.delete(k);
  return { values, conflicts };
}
function emptyCounts() {
  return { entries: 0, editedSessions: 0, checkoutSessions: 0, switchedEditedSessions: 0, switchedCheckoutSessions: 0,
    paidSessions: 0, orders: 0, capturedOrders: 0, refundedOrders: 0, refundMinor: 0, netRevenueMinor: 0,
    matureEntries: 0, maturePaidSessions: 0 };
}
type Counts = ReturnType<typeof emptyCounts>;
type Cohort = { at: number; job: Job; channel: Channel; touch: AcquisitionTouch; edited: boolean; checkout: boolean;
  switchedEdit: boolean; switchedCheckout: boolean; orders: number; captured: number; refunds: number; refundMinor: number; net: number };

/** Pure, bounded computation. No database, credentials, providers or browser. */
export function entryReport(raw: unknown) {
  const input = EntryReportInputSchema.parse(raw);
  const range = parseRange(new URLSearchParams({ since: input.since, until: input.until }));
  if (!range) throw new Error('ENTRY_REPORT_INVALID_RANGE');
  const asOf = time(input.asOf), outcomeEnd = range.end + CONVERSION_WINDOW_MS;
  const readEnd = Math.min(asOf, outcomeEnd);
  if (asOf < range.start) throw new Error('ENTRY_REPORT_AS_OF_BEFORE_RANGE');
  const issues = {
    conflictingEvents: 0, conflictingOrders: 0, conflictingFacts: 0, conflictingOverrides: 0,
    missingEntryEvidence: 0, entrySessionMismatch: 0, entryOutsidePages: 0, ambiguousEntries: 0,
    progressionWithoutEntry: 0, unknownNotice: 0, unknownChannel: 0, unclassifiedReferrer: 0,
    paymentWithoutEntry: 0, frozenAttributionMismatch: 0, differentJobOrders: 0, outsideConversionWindow: 0,
    invalidMoney: 0, ambiguous_capture: 0, unverified_classification: 0, adjustment_mismatch: 0,
    excluded_test: 0, excluded_free: 0, unverifiedFacts: 0,
  };
  const inReadWindow = (at: string) => time(at) >= range.start && time(at) < outcomeEnd && time(at) <= asOf;
  const candidates = input.events.filter(e => e.environment === input.environment && e.emitter === 'client' &&
    e.classification.primary === (input.environment === 'production' ? 'customer' : 'automated_test') &&
    inReadWindow(e.occurredAt) && time(e.receivedAt) <= asOf);
  const events = unique(candidates, e => e.eventId, ({ receivedAt, ...e }) => e);
  issues.conflictingEvents = events.conflicts.size;
  const blockedSessions = new Set(candidates.filter(e => events.conflicts.has(e.eventId)).map(e => e.sessionId));
  const first = new Map<string, typeof candidates[number]>();
  for (const e of [...events.values.values()].sort((a, b) => time(a.occurredAt) - time(b.occurredAt) || a.eventId.localeCompare(b.eventId))) {
    if (e.eventName !== 'entry_viewed') continue;
    if (!e.sessionId) { if (time(e.occurredAt) < range.end) issues.missingEntryEvidence++; continue; }
    if (blockedSessions.has(e.sessionId)) continue;
    const old = first.get(e.sessionId);
    if (!old) first.set(e.sessionId, e);
    else if (stable(current(old.acquisitionV2)) !== stable(current(e.acquisitionV2))) blockedSessions.add(e.sessionId);
  }
  const cohorts = new Map<string, Cohort>();
  for (const [session, e] of first) {
    if (blockedSessions.has(session)) { issues.ambiguousEntries++; continue; }
    const touch = current(e.acquisitionV2);
    if (!touch?.social) { if (time(e.occurredAt) < range.end) issues.missingEntryEvidence++; continue; }
    if (time(touch.observedAt) < range.start || time(touch.observedAt) >= range.end) continue;
    if (touch.sessionId !== session) { issues.entrySessionMismatch++; continue; }
    const job = jobFor(touch.social.landing);
    if (!job) { issues.entryOutsidePages++; continue; }
    if (touch.entrySurface !== 'send_landing') { issues.missingEntryEvidence++; continue; }
    const at = time(touch.observedAt);
    // A later entry cannot manufacture a new cohort for an old session.
    if (at < range.start || at >= range.end || at > time(e.occurredAt) || at > asOf) continue;
    const channel = entryChannel(touch);
    if (channel === 'unknown') issues.unknownChannel++;
    if (channel === 'other_referral') issues.unclassifiedReferrer++;
    cohorts.set(session, { at, job, channel, touch, edited: false, checkout: false, switchedEdit: false,
      switchedCheckout: false, orders: 0, captured: 0, refunds: 0, refundMinor: 0, net: 0 });
  }
  const orphans = new Set<string>();
  for (const e of events.values.values()) {
    if (e.eventName === 'entry_viewed') continue;
    const c = e.sessionId ? cohorts.get(e.sessionId) : undefined;
    if (!c) { if (e.sessionId) orphans.add(e.sessionId); continue; }
    const at = time(e.occurredAt);
    if (at < c.at || at >= c.at + CONVERSION_WINDOW_MS) continue;
    const slug = notice(e.noticeId);
    if (!slug) { issues.unknownNotice++; continue; }
    const same = slug === jobs[c.job];
    if (e.eventName === 'draft_edit_started') { if (same) c.edited = true; else c.switchedEdit = true; }
    else { if (same) c.checkout = true; else c.switchedCheckout = true; }
  }
  issues.progressionWithoutEntry = orphans.size;
  const orders = unique(input.orders, o => o.id);
  const overrides = unique(input.overrides, o => o.orderId);
  issues.conflictingOrders = orders.conflicts.size;
  issues.conflictingOverrides = overrides.conflicts.size;
  const availableFacts = input.facts.filter(f => f.environment === input.environment && time(f.receivedAt) <= asOf && time(f.effectiveAt) <= asOf);
  const factSet = unique(availableFacts, f => f.factId, ({ receivedAt, ...f }) => f);
  issues.conflictingFacts = factSet.conflicts.size;
  const blockedOrders = new Set(availableFacts.filter(f => factSet.conflicts.has(f.factId)).map(f => f.orderId));
  const money = new Map<string, typeof input.facts>();
  for (const f of factSet.values.values()) {
    const group = money.get(f.orderId) ?? [];
    group.push(f); money.set(f.orderId, group);
  }
  for (const [id, facts] of money) {
    // Captures are bounded to the entry interval plus conversion tail. Linked
    // adjustments may be later, but only through the explicit as-of instant.
    if (!facts.some(f => f.kind === 'capture' && inReadWindow(f.effectiveAt))) continue;
    if (blockedOrders.has(id) || orders.conflicts.has(id) || overrides.conflicts.has(id)) continue;
    if (facts.some(f => f.provider !== 'stripe' || f.verification !== 'verified')) { issues.unverifiedFacts++; continue; }
    if (facts.some(f => f.currency !== 'USD' || !Number.isSafeInteger(f.amountMinor) || f.amountMinor <= 0)) { issues.invalidMoney++; continue; }
    const order = orders.values.get(id);
    const result = reconcilePaidOrder(facts, order, overrides.values.get(id)?.primary, input.environment);
    if (result.status !== 'verified') { issues[result.status]++; continue; }
    const touch = current(order!.acquisitionV2);
    const c = touch ? cohorts.get(touch.sessionId) : undefined;
    if (!c) { issues.paymentWithoutEntry++; continue; }
    // Match immutable current-session identity, landing and channel. Do not use
    // order.sessionId, firstObserved, entrySurface alone, or the edited job.
    if (!touch || touch.touchId !== c.touch.touchId || touch.observedAt !== c.touch.observedAt ||
        touch.social?.landing !== c.touch.social?.landing || entryChannel(touch) !== c.channel) {
      issues.frozenAttributionMismatch++; continue;
    }
    if (notice(order!.noticeType ?? order!.noticeId) !== jobs[c.job]) { issues.differentJobOrders++; continue; }
    const paidAt = time(result.capture.effectiveAt);
    if (paidAt < c.at || paidAt >= c.at + CONVERSION_WINDOW_MS) { issues.outsideConversionWindow++; continue; }
    c.captured++;
    c.orders += Number(result.paid);
    c.refunds += Number(result.refunds > 0);
    c.refundMinor += result.refunds;
    c.net += result.netMinor;
  }
  const covered = (source: z.infer<typeof coverage>, start: number, end: number) =>
    source.status === 'complete' && time(source.from) <= start && time(source.through) >= end;
  const entryComplete = covered(input.coverage.events, range.start, Math.min(range.end, asOf)) &&
    time(input.coverage.measurementSince) <= range.start && !issues.conflictingEvents && !issues.ambiguousEntries &&
    !issues.missingEntryEvidence && !issues.entrySessionMismatch;
  const progressionComplete = entryComplete && covered(input.coverage.events, range.start, readEnd);
  const financialProblems = issues.conflictingOrders + issues.conflictingFacts + issues.conflictingOverrides +
    issues.invalidMoney + issues.ambiguous_capture + issues.unverified_classification + issues.adjustment_mismatch +
    issues.unverifiedFacts + issues.paymentWithoutEntry + issues.frozenAttributionMismatch;
  const paymentComplete = entryComplete && !financialProblems && covered(input.coverage.payments, range.start, asOf);
  const counts = emptyCounts(), byJob = new Map(ENTRY_JOBS.map(j => [j, emptyCounts()]));
  const rows = new Map<string, { day: string; job: Job; channel: Channel; counts: Counts }>();
  for (const c of cohorts.values()) {
    const day = date.format(c.at), key = [day, c.job, c.channel].join('|');
    const row = rows.get(key) ?? { day, job: c.job, channel: c.channel, counts: emptyCounts() };
    rows.set(key, row);
    const mature = asOf >= c.at + CONVERSION_WINDOW_MS;
    for (const r of [counts, byJob.get(c.job)!, row.counts]) {
      r.entries++; r.editedSessions += Number(c.edited); r.checkoutSessions += Number(c.checkout);
      r.switchedEditedSessions += Number(c.switchedEdit); r.switchedCheckoutSessions += Number(c.switchedCheckout);
      r.paidSessions += Number(c.orders > 0); r.orders += c.orders; r.capturedOrders += c.captured;
      r.refundedOrders += c.refunds; r.refundMinor += c.refundMinor; r.netRevenueMinor += c.net;
      r.matureEntries += Number(mature); r.maturePaidSessions += Number(mature && c.orders > 0);
    }
  }
  const rate = (numerator: number, denominator: number, complete: boolean, interim: boolean) => ({
    numerator, denominator, value: denominator && complete ? numerator / denominator : null,
    status: !complete ? 'incomplete_coverage' : !denominator ? 'undefined' : interim ? 'interim' : 'mature',
  });
  const metrics = (c: Counts) => ({ ...c,
    editRate: rate(c.editedSessions, c.entries, progressionComplete, c.matureEntries < c.entries),
    checkoutRate: rate(c.checkoutSessions, c.entries, progressionComplete, c.matureEntries < c.entries),
    paidRate: rate(c.paidSessions, c.entries, paymentComplete, c.matureEntries < c.entries),
    maturePaidRate: rate(c.maturePaidSessions, c.matureEntries, paymentComplete, false),
  });
  const notes = [
    'Counts are observed lower bounds when coverage is incomplete; zero does not prove absence.',
    'AI-source detail is unavailable in this contract; generic referrals may include AI. Search organic does not prove AI provenance.',
    'Restricted measurement is not recorded on ordinary entry events; denied/GPC session counts are unavailable. No missing entries are reconstructed.',
    'Paid orders follow existing social-report refund rules: fully refunded captures do not count; disputes reduce net revenue separately.',
    'Net revenue is capture less refunds and net disputes in USD minor units, not contribution or profit. Costs, spend and postal acceptance are not reported.',
  ];
  const selectedEntryDays = Math.round((Date.parse(range.until) - Date.parse(range.since)) / DAY) + 1;
  const complete28DayRead = selectedEntryDays === 28 && asOf >= outcomeEnd;
  return { schemaVersion: 1, timezone, environment: input.environment, since: range.since, until: range.until, asOf: input.asOf,
    attributionModel: 'observed_entry_frozen_current_session', conversionWindow: 'seven_elapsed_days_from_entry_exclusive_end',
    observation: { completeEntryDays: asOf >= range.end, matureThrough: iso(asOf - CONVERSION_WINDOW_MS),
      allSelectedCohortsMature: asOf >= outcomeEnd, latestFollowUpAt: iso(outcomeEnd),
      selectedEntryDays, complete28DayRead, status: complete28DayRead ? 'mature' : 'interim' },
    requiredInputBounds: { eventsFrom: iso(range.start), eventsThrough: iso(readEnd),
      capturesFrom: iso(range.start), capturesBefore: iso(outcomeEnd), adjustmentsThrough: input.asOf },
    coverage: { ...input.coverage, entriesComplete: entryComplete, progressionComplete, paymentsComplete: paymentComplete,
      aiReferral: 'unavailable', restrictedMeasurementSessions: null, issues, notes },
    totals: metrics(counts), pages: [...byJob].map(([job, c]) => ({ job, ...metrics(c) })),
    rows: [...rows.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, r]) => ({ day: r.day, job: r.job, channel: r.channel, ...metrics(r.counts) })),
    externalEvidence: {
      indexing: ['google', 'bing'].flatMap(engine => ENTRY_JOBS.map(job => ({ engine, job, status: 'not_supplied_offline' }))),
      visibility: 'not_supplied_offline',
      trials: ['Muse', 'Grok Bot', 'Dots'].flatMap(platform => ENTRY_JOBS.map(job => ({ platform, job, status: 'not_supplied_offline' }))),
      publicationDates: null, indexingDates: null, providerTimezonesAndLag: null,
      baselineStart: null, forwardStart: null, followUpOwner: null, decision: 'requires_operator_evidence',
    },
  };
}
