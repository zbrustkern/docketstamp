import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { captureCurrentAcquisition } from '../lib/acquisition-client';
import { compactEventForTransport } from '../lib/admin-console/measurement/client';
import { sanitizeAcquisition } from '../lib/acquisition';
import { POST } from '../app/api/telemetry/route';
import { firestoreDb } from '../lib/firebase-admin';
import { entryReport, ENTRY_JOBS } from '../lib/stats/entry-report';
import { acceptanceFixture } from '../scripts/entry-measurement/fixture';

class Storage {
  data = new Map<string, string>();
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, v); }
  removeItem(k: string) { this.data.delete(k); }
}
test('offline trace: untagged public landing → browser serialization → telemetry ingestion/retry → frozen sanitizer → report', async () => {
  const names = ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'performance'];
  const saved = new Map(names.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  const put = (k: string, value: unknown) => Object.defineProperty(globalThis, k, { configurable: true, value });
  const rows: any[] = [];
  try {
    for (const [index, job] of ENTRY_JOBS.entries()) {
      put('window', { location: { pathname: '/send/' + job, search: '', origin: 'https://docketstamp.com' } });
      put('document', { referrer: index ? 'https://www.bing.com/search?q=private_query' : 'https://www.google.com/search?q=private_query' });
      put('navigator', { globalPrivacyControl: false });
      put('localStorage', new Storage()); put('sessionStorage', new Storage());
      put('performance', { getEntriesByType: () => [{ type: 'navigate' }] });
      const acquired = captureCurrentAcquisition().snapshot;
      const t = acquired.currentSession!;
      const envelope = compactEventForTransport({ schemaVersion: 1, product: 'docketstamp', environment: 'local',
        eventId: 'trace_entry_' + index, eventName: 'entry_viewed', eventVersion: 1, emitter: 'client',
        correlationId: 'trace_correlation_' + index,
        occurredAt: t.observedAt, receivedAt: t.observedAt, sessionId: t.sessionId, safeProperties: {},
        acquisitionV2: acquired });
      assert(envelope);
      assert.equal((envelope.acquisitionV2 as any).currentSession.social.landing, '/send/' + job);
      assert.doesNotMatch(JSON.stringify(envelope), /private_query|https:\/\//);
      for (const expected of [201, 200]) {
        const response = await POST(new NextRequest('http://localhost/api/telemetry', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(envelope),
        }));
        assert.equal(response.status, expected);
      }
      const stored = (await firestoreDb.collection('business_events_v1').doc(String(envelope.eventId)).get()).data()!;
      assert.equal(stored.acquisitionV2.currentSession.social.landing, '/send/' + job);
      // Same sanitizer and explicit session binding used before order persistence.
      const frozen = sanitizeAcquisition(stored.acquisitionV2, t.sessionId, Date.now());
      assert.equal(frozen.currentSession?.social?.landing, '/send/' + job);
      assert.equal(sanitizeAcquisition(stored.acquisitionV2, 'wrong_session', Date.now()).currentSession, null);
      const { eventId, eventName, environment, emitter, occurredAt, receivedAt, sessionId, classification } = stored;
      rows.push({ eventId, eventName, environment, emitter, occurredAt, receivedAt, sessionId,
        classification: { primary: classification.primary }, acquisitionV2: frozen });
    }
    const f = acceptanceFixture();
    f.since = f.until = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Chicago', dateStyle: 'short' }).format(Date.now());
    f.asOf = new Date(Date.now() + 8 * 86400000).toISOString();
    f.environment = rows[0].environment;
    f.events = rows; f.orders = []; f.facts = [];
    const r = entryReport(f);
    assert.equal(r.totals.entries, 2); assert.equal(r.totals.editedSessions, 0);
    assert.equal(r.totals.orders, 0);
  } finally {
    for (const [k, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, k, descriptor);
      else delete (globalThis as any)[k];
    }
  }
});
test('actual browser denied consent and GPC preserve ordinary landing but remove clicks', () => {
  const names = ['window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'performance'];
  const saved = new Map(names.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  const put = (k: string, value: unknown) => Object.defineProperty(globalThis, k, { configurable: true, value });
  try {
    for (const restriction of ['denied', 'gpc']) {
      const local = new Storage();
      if (restriction === 'denied') local.setItem('docketstamp_marketing_consent_v1', 'denied');
      put('localStorage', local); put('sessionStorage', new Storage());
      put('window', { location: { pathname: '/send/' + ENTRY_JOBS[0], search: '?gclid=private_click', origin: 'https://docketstamp.com' } });
      put('document', { referrer: 'https://www.google.com/' });
      put('navigator', { globalPrivacyControl: restriction === 'gpc' });
      put('performance', { getEntriesByType: () => [{ type: 'navigate' }] });
      const result = captureCurrentAcquisition();
      assert.equal(result.snapshot.currentSession?.social?.landing, '/send/' + ENTRY_JOBS[0]);
      assert.equal(result.snapshot.currentSession?.source, 'unknown');
      assert.deepEqual(result.rawClicks, []);
      assert.deepEqual(result.snapshot.currentSession?.clicks, []);
      assert.doesNotMatch(JSON.stringify([...local.data.values()]), /private_click/);
    }
  } finally {
    for (const [k, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, k, descriptor);
      else delete (globalThis as any)[k];
    }
  }
});
