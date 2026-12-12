import { observeAcquisition } from '../../lib/acquisition';
import { ENTRY_JOBS, type EntryReportInput } from '../../lib/stats/entry-report';
import { jobs } from '../../lib/stats/social-touch';

/** Synthetic positive live-money classification. Never a production observation. */
export function acceptanceFixture(): EntryReportInput {
  const at = '2026-12-09T05:59:00.000Z'; // December 8 in Chicago; payment crosses midnight.
  const events: EntryReportInput['events'] = [];
  for (const [index, job] of ENTRY_JOBS.entries()) {
    const sessionId = 'synthetic_session_' + index;
    const touch = observeAcquisition({ path: '/send/' + job, search: '',
      referrer: index ? 'https://www.bing.com/' : 'https://www.google.com/',
      origin: 'https://docketstamp.com', sessionId, surface: 'send_landing', now: Date.parse(at),
      touchId: 'synthetic_touch_' + index }).touch!;
    const acquisitionV2 = { schemaVersion: 2, firstObserved: touch, currentSession: touch, persistence: 'persistent', missingReasons: [] };
    const entry: EntryReportInput['events'][number] = { eventId: 'synthetic_entry_' + index, eventName: 'entry_viewed',
      occurredAt: at, receivedAt: at, environment: 'production', emitter: 'client', sessionId,
      classification: { primary: 'customer' }, acquisitionV2 };
    events.push(entry);
    if (!index) for (const [eventName, minute] of [['draft_edit_started', 1], ['checkout_viewed', 2]] as const) {
      const occurredAt = new Date(Date.parse(at) + minute * 60000).toISOString();
      events.push({ ...entry, eventId: 'synthetic_' + eventName, eventName, noticeId: jobs[job], occurredAt, receivedAt: occurredAt });
    }
  }
  const paidAt = '2026-12-09T06:03:00.000Z';
  return { schemaVersion: 1, since: '2026-12-08', until: '2026-12-08', asOf: '2026-12-17T06:00:00.000Z', environment: 'production',
    coverage: { measurementSince: '2026-12-08T06:00:00.000Z',
      events: { status: 'complete', from: '2026-12-08T06:00:00.000Z', through: '2026-12-17T06:00:00.000Z' },
      payments: { status: 'complete', from: '2026-12-08T06:00:00.000Z', through: '2026-12-17T06:00:00.000Z' } },
    events, orders: [{ id: 'synthetic_order', environment: 'production', noticeType: jobs[ENTRY_JOBS[0]],
      serviceLevel: 'CERTIFIED', paymentFactId: 'synthetic_capture',
      acquisitionV2: { ...(events[0].acquisitionV2 as object), frozenAt: '2026-12-09T06:02:00.000Z' } }],
    facts: [{ factId: 'synthetic_capture', orderId: 'synthetic_order', environment: 'production',
      effectiveAt: paidAt, receivedAt: paidAt, kind: 'capture', provider: 'stripe', providerMode: 'live',
      providerAccountId: 'synthetic_account', verification: 'verified', currency: 'USD', amountMinor: 1995,
      classification: { primary: 'customer' } }], overrides: [],
  };
}
