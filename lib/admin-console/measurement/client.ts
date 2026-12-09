'use client';

import { AttributionTouchSchema, EventEnvelopeSchema } from '@/lib/admin-console/contracts';
import { readAttributionLedger } from './attribution';
import { FIRST_KEY, pinCurrentAcquisition, readCurrentAcquisition } from '@/lib/acquisition-client';
import { igInitialTouch, isIgHubLanding, readIgState, saveIgState, igClientAllowed } from '@/lib/social/ig-state';
import { isIgEvent, igProperties } from '@/lib/social/ig-contract';
import { automatedAgent, igAutomationHeader, isHubTelemetry } from '@/lib/social/ig-automation';
import { installIgEarly } from '@/lib/social/ig-early';
import { placementWords, jobs } from '@/lib/stats/social-touch';
import { sanitizeAcquisition } from '@/lib/acquisition';
import { getBusinessSessionId } from './session';
export { getBusinessSessionId } from './session';

const QUEUE_KEY = 'docketstamp_business_events_v1';
const DEAD_LETTER_KEY = 'docketstamp_business_events_failed_v1';
const MILESTONES_KEY = 'docketstamp_business_milestones_v1';
const MAX_QUEUE = 100;
export const MAX_EVENT_BODY_BYTES = 3500;
const MAX_QUEUE_BYTES = 64 * 1024;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_RETRY_ATTEMPTS = 8;
const memoryQueue: Array<Record<string, unknown>> = [];
const memoryMilestones = new Map<string, Record<string, unknown>>();
const memoryJourneys = new Map<string, string>();
let flushing = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

type QueueItem = { envelope: Record<string, unknown>; queuedAt: number; attempts?: number; nextAttemptAt?: number };

function byteLength(value: string): number {
  return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(value).length : value.length;
}

function compactTouch(value: unknown) {
  const parsed = AttributionTouchSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const touch = parsed.data;
  return AttributionTouchSchema.parse({
    touchId: touch.touchId,
    kind: touch.kind,
    observedAt: touch.observedAt,
    source: touch.source?.slice(0, 48),
    medium: touch.medium?.slice(0, 48),
    campaignId: touch.campaignId?.slice(0, 48),
    entrySurface: touch.entrySurface?.slice(0, 48),
    consent: touch.consent,
  });
}

/** Keep the first acquisition and one most recent touch, within the server byte limit. */
export function compactEventForTransport(input: unknown): Record<string, unknown> | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const candidate = input as Record<string, unknown>;
  const { acquisition: rawAcquisition, acquisitionV2: rawV2, ...rawEvent } = candidate;
  const parsed = EventEnvelopeSchema.safeParse(rawEvent);
  if (!parsed.success) return null;
  const event = parsed.data as unknown as Record<string, unknown>;
  const acquisition = rawAcquisition && typeof rawAcquisition === 'object' && !Array.isArray(rawAcquisition)
    ? rawAcquisition as Record<string, unknown>
    : undefined;
  const original = compactTouch(acquisition?.original);
  const subsequent = Array.isArray(acquisition?.subsequentTouches)
    ? compactTouch(acquisition.subsequentTouches.at(-1))
    : undefined;
  let result: Record<string, unknown> = {
    ...event,
    ...(rawV2 ? { acquisitionV2: sanitizeAcquisition(rawV2, parsed.data.sessionId) } : {}),
    ...(original ? { acquisition: { original, ...(subsequent ? { subsequentTouches: [subsequent] } : {}) } } : {}),
  };
  if (byteLength(JSON.stringify(result)) <= MAX_EVENT_BODY_BYTES) return result;
  if (result.acquisitionV2) {
    const snapshot = sanitizeAcquisition(rawV2, parsed.data.sessionId);
    result = { ...event, acquisitionV2: { ...snapshot, firstObserved: null } };
    if (byteLength(JSON.stringify(result)) <= MAX_EVENT_BODY_BYTES) return result;
  }
  if (result.acquisition) {
    result = { ...event, acquisition: { original } };
    if (byteLength(JSON.stringify(result)) <= MAX_EVENT_BODY_BYTES) return result;
  }
  result = event;
  return byteLength(JSON.stringify(result)) <= MAX_EVENT_BODY_BYTES ? result : null;
}

function normalizeQueueRows(rows: unknown[]): QueueItem[] {
  const now = Date.now();
  const valid: QueueItem[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const candidate = row as Record<string, unknown>;
    const queuedAt = Number(candidate.queuedAt);
    if (!Number.isFinite(queuedAt) || now - queuedAt > MAX_AGE_MS || queuedAt > now + 60_000) continue;
    const envelope = compactEventForTransport(candidate.envelope);
    if (!envelope) continue;
    if ((isIgEvent(String(envelope.eventName)) || String(envelope.eventId).startsWith('entry_sess_')) && !igClientAllowed()) continue;
    valid.push({
      envelope,
      queuedAt,
      attempts: Number.isInteger(candidate.attempts) ? Math.max(0, Number(candidate.attempts)) : 0,
      nextAttemptAt: Number.isFinite(candidate.nextAttemptAt) ? Number(candidate.nextAttemptAt) : undefined,
    });
  }
  return valid;
}

function boundedQueue(rows: QueueItem[]): QueueItem[] {
  const kept: QueueItem[] = [];
  let bytes = 0;
  for (const item of rows.slice(-MAX_QUEUE).reverse()) {
    const size = byteLength(JSON.stringify(item));
    if (bytes + size > MAX_QUEUE_BYTES) continue;
    kept.push(item);
    bytes += size;
  }
  return kept.reverse();
}

function scheduleRetry(at: number) {
  if (retryTimer) clearTimeout(retryTimer);
  const delay = Math.max(0, Math.min(5 * 60_000, at - Date.now()));
  retryTimer = setTimeout(() => {
    retryTimer = undefined;
    void flushBusinessEventQueue();
  }, delay);
}

function retryTime(response: Response | undefined, attempts: number): number {
  const exponential = Math.min(60_000, 1000 * 2 ** Math.max(0, attempts - 1));
  const header = response?.headers.get('retry-after');
  const seconds = header && /^\d+(?:\.\d+)?$/.test(header) ? Number(header) * 1000 : NaN;
  return Date.now() + (Number.isFinite(seconds) ? Math.min(5 * 60_000, Math.max(exponential, seconds)) : exponential);
}

function quarantine(item: QueueItem, reason: string) {
  const row = {
    eventId: String(item.envelope.eventId || '').slice(0, 160),
    eventName: String(item.envelope.eventName || '').slice(0, 80),
    reason: reason.slice(0, 40),
    queuedAt: item.queuedAt,
    failedAt: Date.now(),
  };
  try {
    const raw = sessionStorage.getItem(DEAD_LETTER_KEY);
    const old = raw ? JSON.parse(raw) : [];
    const rows = Array.isArray(old) ? old.filter((entry) => entry && typeof entry === 'object') : [];
    sessionStorage.setItem(DEAD_LETTER_KEY, JSON.stringify([...rows, row].slice(-50)));
  } catch {
    // Keep the customer journey independent of browser storage availability.
  }
}

function randomId(prefix: string): string {
  try { return `${prefix}_${crypto.randomUUID()}`; }
  catch { return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 14)}`; }
}

export function getBusinessJourneyId(noticeId?: string): string {
  const key = `docketstamp_journey_v1:${noticeId || 'unselected'}`;
  try {
    const existing = sessionStorage.getItem(key);
    if (existing) return existing;
    const id = randomId('journey');
    sessionStorage.setItem(key, id);
    return id;
  } catch {
    const existing = memoryJourneys.get(key);
    if (existing) return existing;
    const id = randomId('journey');
    memoryJourneys.set(key, id);
    return id;
  }
}

function readQueue(): QueueItem[] {
  try {
    const raw = sessionStorage.getItem(QUEUE_KEY);
    const rows = raw ? JSON.parse(raw) : [];
    return Array.isArray(rows) ? normalizeQueueRows(rows) : [];
  } catch {
    return normalizeQueueRows(memoryQueue);
  }
}

function writeQueue(rows: QueueItem[]) {
  const bounded = boundedQueue(rows);
  try { sessionStorage.setItem(QUEUE_KEY, JSON.stringify(bounded)); }
  catch {
    memoryQueue.splice(0, memoryQueue.length, ...bounded);
  }
}

function runtimeEnvironment(): 'local' | 'staging' | 'production' {
  const configured = process.env.NEXT_PUBLIC_ENVIRONMENT;
  if (configured === 'staging' || configured === 'production') return configured;
  return process.env.NODE_ENV === 'production' ? 'production' : 'local';
}

function eventForMilestone(params: {
  eventName: string;
  noticeId?: string;
  tier?: string;
  entrySurface?: string;
  draftRevision?: number;
  checkoutAttemptId?: string;
  orderId?: string;
  correlationId?: string;
  safeProperties?: Record<string, string | number | boolean | null>;
  logicalKey?: string;
}) {
  const sessionId = getBusinessSessionId();
  const journeyId = getBusinessJourneyId(params.noticeId);
  const logicalKey = `${sessionId}:${params.logicalKey || `${params.eventName}:${journeyId}:${params.draftRevision ?? 0}:${params.checkoutAttemptId || ''}`}`;
  const now = Date.now();
  let milestone: Record<string, unknown> | undefined;
  try {
    const raw = sessionStorage.getItem(MILESTONES_KEY);
    const entries = raw ? JSON.parse(raw) : {};
    if (entries && typeof entries === 'object') milestone = entries[logicalKey];
    if (milestone && typeof milestone.expiresAt === 'number' && milestone.expiresAt > now && milestone.envelope) {
      const storedEnvelope = milestone.envelope as Record<string, unknown>;
      const { acquisition, acquisitionV2, ...wireEnvelope } = storedEnvelope;
      return { ...EventEnvelopeSchema.parse(wireEnvelope), ...(acquisition ? { acquisition } : {}), ...(acquisitionV2 ? { acquisitionV2 } : {}) };
    }
  } catch {
    milestone = memoryMilestones.get(logicalKey);
    if (milestone && typeof milestone.expiresAt === 'number' && milestone.expiresAt > now && milestone.envelope) {
      return milestone.envelope as Record<string, unknown>;
    }
  }

  const occurredAt = new Date(now).toISOString();
  const contractEnvelope = EventEnvelopeSchema.parse({
    schemaVersion: 1,
    product: 'docketstamp',
    environment: runtimeEnvironment(),
    eventId: randomId('evt'),
    eventName: params.eventName,
    eventVersion: 1,
    occurredAt,
    receivedAt: occurredAt,
    emitter: 'client',
    sessionId,
    journeyId,
    draftRevision: params.draftRevision,
    checkoutAttemptId: params.checkoutAttemptId,
    orderId: params.orderId,
    correlationId: params.correlationId || randomId('corr'),
    noticeId: params.noticeId,
    tier: params.tier,
    entrySurface: params.entrySurface,
    safeProperties: params.safeProperties || {},
  });

  const attribution = readAttributionLedger();
  const currentAcquisition = readCurrentAcquisition().snapshot;
  const envelope = {
    ...contractEnvelope,
    ...(currentAcquisition.currentSession || currentAcquisition.persistence !== 'unavailable' ? { acquisitionV2: currentAcquisition } : {}),
    ...(attribution ? { acquisition: { original: attribution.originalAcquisition, subsequentTouches: attribution.subsequentTouches.slice(-1) } } : {}),
  };
  const record = { envelope, expiresAt: now + MAX_AGE_MS };
  try {
    const raw = sessionStorage.getItem(MILESTONES_KEY);
    const entries = raw && typeof JSON.parse(raw) === 'object' ? JSON.parse(raw) : {};
    entries[logicalKey] = record;
    const keys = Object.keys(entries);
    for (const key of keys.slice(0, Math.max(0, keys.length - 1000))) delete entries[key];
    sessionStorage.setItem(MILESTONES_KEY, JSON.stringify(entries));
  } catch {
    memoryMilestones.set(logicalKey, record);
  }
  return envelope;
}

export async function flushBusinessEventQueue(): Promise<void> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || !navigator.onLine || flushing) return;
  flushing = true;
  try {
    writeQueue(readQueue());
    while (true) {
      // Events can be enqueued while fetch is pending. Always start from the
      // current persisted queue so completing an older request cannot replace
      // newer milestones with the stale snapshot captured before the await.
      const queue = readQueue();
      if (!queue.length) break;
      const now = Date.now();
      const index = queue.findIndex((row) => !row.nextAttemptAt || row.nextAttemptAt <= now);
      if (index < 0) {
        const next = Math.min(...queue.map((row) => row.nextAttemptAt || now));
        scheduleRetry(next);
        break;
      }
      const item = queue[index];
      const eventId = String(item.envelope.eventId || '');
      let response: Response | undefined;
      try {
        const body = JSON.stringify(item.envelope);
        if (byteLength(body) > MAX_EVENT_BODY_BYTES) {
          writeQueue(readQueue().filter((row) => String(row.envelope.eventId || '') !== eventId));
          continue;
        }
        const headers: Record<string,string> = { 'Content-Type': 'application/json' };
        if (isHubTelemetry(String(item.envelope.eventName),item.envelope.acquisitionV2) && automatedAgent(navigator.userAgent || ''))
          headers[igAutomationHeader] = '1';
        response = await fetch('/api/telemetry', {
          method: 'POST', headers, body, keepalive: true,
        });
      } catch {
        const latest = readQueue();
        const current = latest.find((row) => String(row.envelope.eventId || '') === eventId);
        if (!current) continue;
        current.attempts = (current.attempts || 0) + 1;
        if (current.attempts >= MAX_RETRY_ATTEMPTS) {
          quarantine(current, 'retry_limit_network');
          writeQueue(latest.filter((row) => String(row.envelope.eventId || '') !== eventId));
        }
        else {
          current.nextAttemptAt = retryTime(undefined, current.attempts);
          writeQueue(latest);
          scheduleRetry(current.nextAttemptAt);
        }
        break;
      }

      if (response.status === 408 || response.status === 429 || response.status >= 500) {
        const latest = readQueue();
        const current = latest.find((row) => String(row.envelope.eventId || '') === eventId);
        if (!current) continue;
        current.attempts = (current.attempts || 0) + 1;
        if (current.attempts >= MAX_RETRY_ATTEMPTS) {
          quarantine(current, `retry_limit_${response.status}`);
          writeQueue(latest.filter((row) => String(row.envelope.eventId || '') !== eventId));
        }
        else {
          current.nextAttemptAt = retryTime(response, current.attempts);
          writeQueue(latest);
          scheduleRetry(current.nextAttemptAt);
        }
        break;
      }

      // Keep a small, payload-free record and drop permanent rejects so one
      // malformed legacy item cannot hold up later valid events.
      if (!response.ok) quarantine(item, `http_${response.status}`);
      writeQueue(readQueue().filter((row) => String(row.envelope.eventId || '') !== eventId));
    }
  } finally {
    flushing = false;
  }
}

let drainingIg = false;
/** Adopt early IDs before normal capture; retries use the same queue and byte budgets. */
export function drainIgObservations(): void {
  if (drainingIg || typeof window === 'undefined') return;
  drainingIg = true;
  try {
    const state = readIgState(getBusinessSessionId());
    if (!state || !state.queue.length) return;
    const existing = readCurrentAcquisition().snapshot;
    const initial = igInitialTouch(state) || (state.arrival === 'bare' ? {
      touchId: 'touch_' + state.sessionId, sessionId: state.sessionId, observedAt: new Date(state.startedAt).toISOString(),
      source: 'direct' as const, medium: 'none' as const, entrySurface: 'public_information' as const,
      evidence: 'no_referrer' as const, issues: [], clicks: [], social: { state: 'no_utm' as const, landing: '/ig' },
    } : null);
    let first = existing.firstObserved;
    try { first = sanitizeAcquisition(JSON.parse(localStorage.getItem(FIRST_KEY) || 'null')?.snapshot).firstObserved || first; } catch {}
    const snapshot = { schemaVersion: 2 as const, firstObserved: first || initial, currentSession: initial,
      persistence: 'session_only' as const, missingReasons: [] };
    const queue = readQueue();
    for (const observation of state.queue) {
      if (!isIgEvent(observation.eventName) || !igProperties(observation.eventName, observation.safeProperties) ||
        observation.sessionId !== state.sessionId || Date.now() - Date.parse(observation.occurredAt) > MAX_AGE_MS) continue;
      const envelope = compactEventForTransport({ ...observation, correlationId: observation.eventId, schemaVersion: 1, product: 'docketstamp',
        environment: runtimeEnvironment(), emitter: 'client', eventVersion: 1, receivedAt: observation.occurredAt,
        entrySurface: 'public_information', acquisitionV2: snapshot });
      if (envelope && !queue.some(r => r.envelope.eventId === envelope.eventId)) queue.push({ envelope, queuedAt: Date.now(), attempts: 0 });
      // A fast exit still has one actual observed hub entry. This ID matches every hydration/retry.
      if (observation.eventName === 'ig_hub_viewed' && initial && state.arrival === 'eligible' && !state.entryQueued) {
        const entry = compactEventForTransport({ schemaVersion: 1, product: 'docketstamp', environment: runtimeEnvironment(),
          emitter: 'client', eventVersion: 1, eventName: 'entry_viewed', eventId: 'entry_' + state.sessionId, correlationId: 'entry_' + state.sessionId,
          sessionId: state.sessionId, occurredAt: initial.observedAt, receivedAt: initial.observedAt,
          entrySurface: 'public_information', safeProperties: {}, acquisitionV2: snapshot });
        if (entry) state.entryQueued = true;
        if (entry && !queue.some(r => r.envelope.eventId === entry.eventId)) queue.push({ envelope: entry, queuedAt: Date.now(), attempts: 0 });
      }
    }
    writeQueue(queue);
    state.queue = []; saveIgState(state);
  } catch { /* Capture cannot hold up preparation or navigation. */ }
  finally { drainingIg = false; }
}
export function adoptIgCapture() {
  if (typeof window === 'undefined' || !igClientAllowed()) return;
  const w = window as typeof window & { __dsIg?: { stop: () => void; wake?: () => void } };
  if (window.location.pathname === '/ig') installIgEarly(placementWords, ['/letters', ...Object.keys(jobs).map(p => '/send/' + p)]);
  else if (w.__dsIg) { w.__dsIg.stop(); delete w.__dsIg; }
  if (w.__dsIg) w.__dsIg.wake = () => { drainIgObservations(); void flushBusinessEventQueue(); };
  drainIgObservations();
}
export function emitBusinessEvent(params: Parameters<typeof eventForMilestone>[0]): void {
  if (typeof window === 'undefined') return;
  try {
    drainIgObservations();
    if (params.eventName === 'entry_viewed') {
      const hub = readIgState(getBusinessSessionId());
      // A restricted or storage-blocked visit cannot link two entries. Keep the
      // destination's ordinary entry and never enqueue a separate hub milestone.
      if (hub?.entryQueued || (!hub && isIgHubLanding(window.location?.pathname, window.location?.search))) {
        void flushBusinessEventQueue(); return;
      }
    }
    if (['draft_edit_started', 'checkout_viewed'].includes(params.eventName)) { pinCurrentAcquisition(); drainIgObservations(); }
    const envelope = compactEventForTransport(eventForMilestone(params));
    if (!envelope) return;
    const queue = readQueue();
    if (queue.some((item) => (item.envelope as { eventId?: string })?.eventId === envelope.eventId)) {
      void flushBusinessEventQueue();
      return;
    }
    queue.push({ envelope, queuedAt: Date.now(), attempts: 0 });
    writeQueue(queue);
    void flushBusinessEventQueue();
  } catch {
    // Analytics is non-authoritative and cannot block the customer journey.
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { void flushBusinessEventQueue(); });
  window.addEventListener('pageshow', () => { drainIgObservations(); void flushBusinessEventQueue(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void flushBusinessEventQueue();
  });
}
