import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptanceFixture } from '../scripts/entry-measurement/fixture';
import { entryReport, entryChannel, CONVERSION_WINDOW_MS, ENTRY_JOBS, type EntryReportInput } from '../lib/stats/entry-report';
import { observeAcquisition, sanitizeAcquisition, AcquisitionSnapshotSchema } from '../lib/acquisition';
import { jobs } from '../lib/stats/social-touch';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, truncateSync } from 'node:fs';
import { join } from 'node:path';

const fixture = acceptanceFixture;
const touch = (e: { acquisitionV2?: unknown }) => (e.acquisitionV2 as any).currentSession;
function totals(input = fixture()) { return entryReport(input).totals; }
function summary(input: EntryReportInput) {
  const t = totals(input);
  return [t.entries, t.editedSessions, t.checkoutSessions, t.paidSessions, t.orders];
}
test('acceptance: two jobs, one edit, one payment, one exit; retries leave the entire aggregate identical', () => {
  const f = fixture(), initial = entryReport(f);
  assert.deepEqual(summary(f), [2, 1, 1, 1, 1]);
  assert.equal(initial.totals.netRevenueMinor, 1995);
  assert.equal(initial.observation.status, 'interim', 'a mature one-day fixture is not the full 28-day read');
  assert.deepEqual(initial.totals.paidRate, { numerator: 1, denominator: 2, value: 0.5, status: 'mature' });
  f.events.push(...structuredClone(f.events)); f.facts.push(...structuredClone(f.facts)); f.orders.push(...structuredClone(f.orders));
  assert.deepEqual(entryReport(f), initial);
  f.events.reverse(); f.facts.reverse();
  assert.deepEqual(entryReport(f), initial);
  assert.deepEqual(initial.rows.map(r => [r.day, r.channel]).sort(), [['2026-12-08', 'bing_organic'], ['2026-12-08', 'google_organic']]);
});
test('same-job mapping uses canonical/alias notice slugs, never the numeric cartridge ID', () => {
  const f = fixture();
  f.orders[0].noticeId = '02';
  f.orders[0].noticeType = 'security-deposit-return-demand-letter';
  f.events[1].noticeId = 'security-deposit-return';
  assert.deepEqual(summary(f), [2, 1, 1, 1, 1]);
  f.orders[0].noticeType = undefined;
  assert.equal(totals(f).orders, 0);
});
test('switches stay with the original entry, never change the denominator or imply an edit', () => {
  const f = fixture();
  f.events[1].noticeId = jobs[ENTRY_JOBS[1]];
  f.events[2].noticeId = jobs[ENTRY_JOBS[1]];
  f.orders[0].noticeType = jobs[ENTRY_JOBS[1]];
  const r = entryReport(f);
  assert.deepEqual(summary(f), [2, 0, 0, 0, 0]);
  assert.equal(r.totals.switchedEditedSessions, 1);
  assert.equal(r.totals.switchedCheckoutSessions, 1);
  assert.equal(r.coverage.issues.differentJobOrders, 1);
  f.events = f.events.filter(e => e.eventName === 'entry_viewed');
  assert.equal(totals(f).editedSessions, 0, 'view/prefill/restore is not a real edit');
});
test('outside-page entry, missing/historical landing and missing entry cannot be inferred from an edit or payment', () => {
  for (const mode of ['home', 'historical', 'missing', 'session-mismatch'] as const) {
    const f = fixture();
    if (mode === 'home') { touch(f.events[0]).social.landing = '/'; touch(f.events[0]).entrySurface = 'home'; }
    if (mode === 'historical') delete touch(f.events[0]).social;
    if (mode === 'missing') f.events.shift();
    if (mode === 'session-mismatch') touch(f.events[0]).sessionId = 'different';
    const r = entryReport(f);
    assert.equal(r.totals.entries, 1, mode);
    assert.equal(r.totals.orders, 0, mode);
    assert.equal(r.coverage.issues.paymentWithoutEntry, 1, mode);
  }
});
test('frozen current attribution must match the original touch, never firstObserved or mutable order session', () => {
  const f = fixture();
  f.orders[0].acquisitionV2 = structuredClone(f.orders[0].acquisitionV2);
  touch(f.orders[0]).touchId = 'wrong_touch';
  const r = entryReport(f);
  assert.equal(r.totals.orders, 0);
  assert.equal(r.coverage.issues.frozenAttributionMismatch, 1);
  (f.orders[0].acquisitionV2 as any).currentSession = null;
  assert.equal(totals(f).orders, 0);
});
test('multiple same-session orders count once as a paid session', () => {
  const f = fixture();
  f.orders.push({ ...f.orders[0], id: 'second_order', paymentFactId: 'second_capture' });
  f.facts.push({ ...f.facts[0], orderId: 'second_order', factId: 'second_capture' });
  assert.deepEqual(summary(f), [2, 1, 1, 1, 2]);
});
test('logical retries with different delivery IDs still count one entry, edit and checkout per session', () => {
  const f = fixture(), initial = entryReport(f);
  f.events.push(...f.events.map(e => ({ ...e, eventId: e.eventId + '_retry' })));
  f.facts.push({ ...f.facts[0], receivedAt: '2026-12-10T00:00:00.000Z' });
  assert.deepEqual(entryReport(f), initial);
});
test('observed channels preserve paid/tag precedence, direct and unknown; AI cannot be recovered from generic referrals', () => {
  for (const [search, referrer, expected] of [
    ['', 'https://www.google.com/search?q=private', 'google_organic'],
    ['', 'https://www.bing.com/search?q=private', 'bing_organic'],
    ['', 'https://chatgpt.com/', 'other_referral'],
    ['', 'https://unclassified.example/', 'other_referral'],
    ['', '', 'direct'],
    ['?gclid=synthetic', 'https://www.google.com/', 'paid'],
    ['?utm_source=google&utm_medium=cpc', 'https://chatgpt.com/', 'paid'],
    ['?utm_source=instagram&utm_medium=organic_social', 'https://www.google.com/', 'social'],
    ['?utm_source=instagram&utm_medium=paid_social', 'https://www.google.com/', 'paid'],
    ['?utm_source=google&utm_source=bing&utm_medium=organic', 'https://www.google.com/', 'unknown'],
    ['?utm_source=unrecognized&utm_medium=referral', 'https://www.google.com/', 'unknown'],
  ]) {
    const t = observeAcquisition({ path: '/send/' + ENTRY_JOBS[0], search, referrer, origin: 'https://docketstamp.com',
      sessionId: 's', touchId: 't', surface: 'send_landing', now: Date.now() }).touch!;
    assert.equal(entryChannel(t), expected);
  }
});
test('denied/GPC capture drops click evidence and does not backfill paid arrivals as organic', () => {
  for (const search of ['?gclid=synthetic_private_click', '?utm_source=google&utm_medium=cpc&gclid=synthetic_private_click']) {
    const { touch: t, rawClicks } = observeAcquisition({ path: '/send/' + ENTRY_JOBS[0], search,
      referrer: 'https://www.google.com/', origin: 'https://docketstamp.com', sessionId: 's', touchId: 't',
      surface: 'send_landing', now: Date.now(), restricted: true });
    assert.deepEqual(rawClicks, []); assert.deepEqual(t!.clicks, []);
    assert.equal(entryChannel(t!), search.includes('utm_') ? 'paid' : 'unknown');
    assert(!JSON.stringify(t).includes('synthetic_private_click'));
  }
  assert.equal(entryReport(fixture()).coverage.restrictedMeasurementSessions, null);
});
test('seven-day exclusive conversion window, future delivery and immature cohorts are explicit', () => {
  const f = fixture(), entryAt = Date.parse(touch(f.events[0]).observedAt);
  f.facts[0].effectiveAt = new Date(entryAt + CONVERSION_WINDOW_MS).toISOString();
  f.facts[0].receivedAt = f.facts[0].effectiveAt;
  assert.equal(totals(f).orders, 0);
  f.facts[0].effectiveAt = new Date(entryAt + CONVERSION_WINDOW_MS - 1).toISOString();
  assert.equal(totals(f).orders, 1);
  f.asOf = '2026-12-09T07:00:00.000Z';
  const interim = entryReport(f);
  assert.equal(interim.totals.orders, 0);
  assert.equal(interim.totals.matureEntries, 0);
  assert.equal(interim.totals.maturePaidRate.value, null);
  assert.equal(interim.totals.paidRate.status, 'interim');
  assert.equal(interim.observation.allSelectedCohortsMature, false);
  assert.equal(interim.observation.latestFollowUpAt, '2026-12-16T06:00:00.000Z');
  f.asOf = '2026-12-08T07:00:00.000Z';
  assert.equal(entryReport(f).observation.completeEntryDays, false);
  const full = fixture(); full.since = '2026-11-11';
  assert.equal(entryReport(full).observation.selectedEntryDays, 28);
  assert.equal(entryReport(full).observation.status, 'mature');
});
test('coverage gaps and zero denominators stay undefined rather than becoming successful zero rates', () => {
  const f = fixture();
  f.events = []; f.orders = []; f.facts = [];
  assert.equal(totals(f).paidRate.status, 'undefined');
  assert.equal(totals(f).paidRate.value, null);
  for (const source of ['events', 'payments'] as const) {
    const g = fixture(); g.coverage[source].status = 'partial';
    assert.equal(totals(g).paidRate.value, null);
    assert.equal(totals(g).orders, 1, 'retain observed positive counts as lower bounds');
  }
  const g = fixture(); g.coverage.measurementSince = null;
  assert.equal(entryReport(g).coverage.entriesComplete, false);
  g.coverage.measurementSince = '2026-12-09T06:00:00.000Z';
  assert.equal(totals(g).paidRate.value, null);
  g.coverage = fixture().coverage; g.coverage.payments.through = '2026-12-10T00:00:00.000Z';
  assert.equal(entryReport(g).coverage.paymentsComplete, false);
});
test('live-only customer money excludes staging, test, mock, founder, employee, comp and free promotion', () => {
  for (const mode of ['test', 'mock']) {
    const f = fixture(); f.facts[0].providerMode = mode; assert.equal(totals(f).orders, 0);
  }
  for (const primary of ['founder', 'employee', 'automated_test', 'comp', 'free_promo', 'unresolved']) {
    const f = fixture(); f.overrides.push({ orderId: f.orders[0].id, primary }); assert.equal(totals(f).orders, 0);
  }
  for (const flag of ['isTest', 'isFounderTest', 'isComp'] as const) {
    const f = fixture(); f.orders[0][flag] = true; assert.equal(totals(f).orders, 0);
  }
  const f = fixture(); f.environment = 'staging';
  for (const r of [...f.events, ...f.facts]) { r.environment = 'staging'; r.classification.primary = 'automated_test'; }
  f.orders[0].environment = 'staging';
  assert.equal(totals(f).entries, 2); assert.equal(totals(f).orders, 0);
});
test('refunds/disputes reuse the paid-order rule, retain gross capture count and net money only through asOf', () => {
  const f = fixture();
  f.facts.push({ ...f.facts[0], factId: 'refund', kind: 'refund', amountMinor: 500, effectiveAt: '2026-12-16T10:00:00.000Z' });
  assert.equal(totals(f).orders, 1); assert.equal(totals(f).netRevenueMinor, 1495);
  f.facts.push({ ...f.facts[0], factId: 'debit', kind: 'dispute_debit', amountMinor: 200 });
  f.facts.push({ ...f.facts[0], factId: 'reversal', kind: 'dispute_reversal', amountMinor: 100 });
  assert.equal(totals(f).netRevenueMinor, 1395);
  f.facts.splice(2); f.facts[1].amountMinor = 1995;
  assert.equal(totals(f).orders, 0); assert.equal(totals(f).capturedOrders, 1);
  assert.equal(totals(f).refundMinor, 1995);
  f.facts[1].effectiveAt = '2026-12-18T00:00:00.000Z';
  assert.equal(totals(f).orders, 1);
});
test('ambiguous and invalid money cannot become paid conversions', () => {
  for (const alter of [
    (f: EntryReportInput) => { f.facts.push({ ...f.facts[0], factId: 'second_capture' }); },
    (f: EntryReportInput) => { f.facts[0].currency = 'EUR'; },
    (f: EntryReportInput) => { f.facts[0].amountMinor = 0; },
    (f: EntryReportInput) => { f.facts[0].amountMinor = 1.5; },
    (f: EntryReportInput) => { f.facts[0].verification = 'unverified'; },
    (f: EntryReportInput) => { f.orders[0].paymentFactId = 'wrong'; },
    (f: EntryReportInput) => { f.facts.push({ ...f.facts[0], kind: 'refund', factId: 'refund', amountMinor: 3000 }); },
    (f: EntryReportInput) => { f.facts.push({ ...f.facts[0], kind: 'refund', factId: 'refund', providerAccountId: 'other' }); },
  ]) {
    const f = fixture(); alter(f);
    assert.equal(totals(f).orders, 0); assert.equal(entryReport(f).coverage.paymentsComplete, false);
  }
});
test('conflicting retry identities fail closed deterministically', () => {
  for (const kind of ['events', 'orders', 'facts', 'overrides'] as const) {
    const f = fixture();
    if (kind === 'events') f.events.push({ ...f.events[0], acquisitionV2: undefined });
    if (kind === 'orders') f.orders.push({ ...f.orders[0], isTest: true });
    if (kind === 'facts') f.facts.push({ ...f.facts[0], amountMinor: 999 });
    if (kind === 'overrides') f.overrides.push({ orderId: 'synthetic_order', primary: 'customer' }, { orderId: 'synthetic_order', primary: 'founder' });
    const r = entryReport(f); assert.equal(r.totals.orders, 0, kind);
    f[kind].reverse(); assert.deepEqual(entryReport(f), r);
  }
});
test('old valid snapshots remain usable historically; schema and serialization preserve untagged landing', () => {
  const f = fixture();
  for (const e of f.events) {
    const snapshot = sanitizeAcquisition(JSON.parse(JSON.stringify(e.acquisitionV2)), e.sessionId, Date.parse(e.occurredAt));
    assert.equal(snapshot.currentSession?.social?.landing, touch(e).social.landing);
    e.acquisitionV2 = AcquisitionSnapshotSchema.parse(snapshot);
  }
  f.asOf = '2027-02-01T00:00:00.000Z'; f.coverage.payments.through = f.asOf;
  assert.deepEqual(summary(f), [2, 1, 1, 1, 1]);
});
test('report is aggregate-only and rejects unbounded or private top-level input', () => {
  const f = fixture();
  const output = JSON.stringify(entryReport(f));
  assert.doesNotMatch(output, /synthetic_session|synthetic_order|synthetic_touch|synthetic_capture|sessionId|touchId|factId|@/);
  assert.throws(() => entryReport({ ...f, since: '2026-12-01', until: '2027-01-01' }));
  assert.throws(() => entryReport({ ...f, asOf: '2026-12-01T00:00:00.000Z' }));
  assert.throws(() => entryReport({ ...f, events: Array(80001).fill(f.events[0]) }));
  assert.throws(() => entryReport({ ...f, orders: [{ ...f.orders[0], customerEmail: 'private@example.com' }] }));
  assert.equal(entryReport(f).externalEvidence.indexing.length, 4);
  assert.equal(entryReport(f).externalEvidence.trials.length, 6);
});
test('Chicago entry days handle DST and out-of-window session evidence without inventing cohorts', () => {
  const f = fixture(); f.events = []; f.facts = []; f.orders = [];
  for (const [day, hours] of [['2026-03-08', 23], ['2026-11-01', 25]] as const) {
    f.since = day; f.until = day;
    const r = entryReport(f);
    assert.equal(Date.parse(r.requiredInputBounds.capturesBefore) - Date.parse(r.requiredInputBounds.capturesFrom), (hours + 7 * 24) * 3600000);
  }
  const g = fixture(); g.since = '2026-12-09'; g.until = '2026-12-09';
  assert.equal(totals(g).entries, 0); assert.equal(totals(g).orders, 0);
});
test('CLI reads bounded local projections, marks synthetic output, and reports fixed private errors', () => {
  const run = (arg: string) => spawnSync(process.execPath, ['--require', './tests/admin-console/offline-preload.cjs',
    '--import', 'tsx', 'scripts/entry-measurement/report.ts', arg], { encoding: 'utf8', timeout: 10000 });
  const generated = run('--fixture');
  assert.equal(generated.status, 0, generated.stderr);
  assert.equal(JSON.parse(generated.stdout).evidenceKind, 'synthetic_fixture');
  const dir = mkdtempSync(join(process.cwd(), '.entry-report-test-'));
  const file = join(dir, 'projection.json');
  try {
    writeFileSync(file, JSON.stringify(fixture()));
    const loaded = run(file);
    assert.equal(loaded.status, 0, loaded.stderr);
    assert.equal(JSON.parse(loaded.stdout).totals.orders, 1);
    writeFileSync(file, 'private@example.com malformed secret');
    const invalid = run(file);
    assert.equal(invalid.status, 1);
    assert.equal(invalid.stdout, '');
    assert.doesNotMatch(invalid.stderr, /private@example|secret|projection.json/);
    truncateSync(file, 16 * 1024 * 1024 + 1);
    assert.equal(run(file).status, 1);
    assert.equal(run(dir).status, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
