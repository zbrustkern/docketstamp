import { igEnabled } from '../social/ig-enabled';
import { igProjectionId, type IgProjection } from '../social/ig-projection';
import { IG_EVENTS } from '../social/ig-contract';
import { firestoreDb as db } from '@/lib/firebase-admin';
import { readPaymentCoverage } from '@/lib/admin-console/finance/coverage';
import { isHubEntry, type Evidence, type Range, type RecordData } from './social-report';
import { reportFailure } from './social-handler';

const pageSize = 1000;
export class ReadLimit extends Error { name = 'ReadLimit'; }
async function beforeDeadline<T>(promise: Promise<T>, deadline: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new ReadLimit()), Math.max(0, deadline - Date.now()));
    })]);
  } finally { if (timer) clearTimeout(timer); }
}
export async function readPages(query: FirebaseFirestore.Query, fields: string[], budget: { left: number; deadline: number }) {
  const rows: RecordData[] = [];
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined;
  for (;;) {
    if (Date.now() >= budget.deadline) throw new ReadLimit();
    const limit = Math.min(pageSize,budget.left + 1);
    const q = query.orderBy('__name__').select(...fields).limit(limit);
    const page = await beforeDeadline((cursor ? q.startAfter(cursor) : q).get(), budget.deadline);
    budget.left -= page.size;
    if (budget.left < 0) throw new ReadLimit();
    rows.push(...page.docs.map(d => d.data()));
    if (page.size < limit) return rows;
    cursor = page.docs.at(-1);
  }
}
const factFields = ['environment','factId','effectiveAt','orderId','kind','verification','currency','amountMinor',
  'provider','providerMode','providerAccountId','classification.primary'];

export async function loadSocial(range: Range, env: string): Promise<Evidence> {
  const start = new Date(range.start).toISOString(), end = new Date(range.end).toISOString();
  const started = Date.now(), deadline = started + 40000;
  const scoped = (name: string) => db.collection(name).where('environment','==',env);
  const windowed = (name: string, field: string) => scoped(name).where(field,'>=',start).where(field,'<',end).orderBy(field);
  const events = await readPages(windowed('business_events_v1','occurredAt')
    .where('eventName','in',['entry_viewed','draft_edit_started','checkout_viewed']),
    ['eventId','environment','emitter','eventName','occurredAt','sessionId','classification.primary','noticeId','acquisitionV2.currentSession.social'],
    { left: 80000, deadline });
  const hubPromise = loadIgSocial(range, env, events);
  const budget = { left: 100000, deadline };
  try {
    const [captures, free, payment] = await Promise.all([
      readPages(windowed('payment_facts_v1','effectiveAt').where('kind','==','capture'),factFields,budget),
      readPages(windowed('free_authorizations_v1','authorizedAt'),['environment','authorizedAt','orderId','authorizationId','kind','payableAmountMinor'],budget),
      readPaymentCoverage(env,start,end,new Date(started).toISOString()),
    ]);
    const ids = [...new Set<string>([...captures.filter(f=>f.verification==='verified'), ...free].map(f => f.orderId)
      .filter(id => typeof id === 'string' && id.length > 0 && id.length <= 500 && !id.includes('/') && !/^\.{1,2}$/.test(id)))];
    const orders = new Map<string,RecordData>(), overrides = new Map<string,string>();
    const facts = [...captures];
    budget.left -= ids.length;
    if (budget.left < 0 || ids.length > 12000) throw new ReadLimit();
    // Four concurrent batches, each at Firestore's 30-value IN limit.
    for (let i = 0; i < ids.length; i += 120) {
      if (Date.now() >= deadline) throw new ReadLimit();
      await Promise.all([0,30,60,90].map(async offset => {
        const batch = ids.slice(i + offset,i + offset + 30);
        if (!batch.length) return;
        const [documents, lifetime, classes] = await Promise.all([
          db.getAll(...batch.map(id => db.collection('orders').doc(id)), { fieldMask: [
            'environment','noticeType','serviceLevel','isTest','isFounderTest','isComp','paymentFactId',
            'freeAuthorizationFactId','acquisitionV2.currentSession.social',
            'acquisitionV2.firstObserved.social','acquisitionV2.firstObserved.observedAt',
          ] }),
          readPages(scoped('payment_facts_v1').where('orderId','in',batch),factFields,budget),
          readPages(scoped('identity_classifications_v1').where('orderId','in',batch),['orderId','environment','primary'],budget),
        ]);
        for (const doc of documents) if (doc.exists) orders.set(doc.id,doc.data()!);
        for (const c of classes) overrides.set(c.orderId,c.primary);
        facts.push(...lifetime);
      }));
    }
    return { events, facts, free, orders, overrides, reconciledThrough: payment.watermark, ...await hubPromise, asOf: started };
  } catch (error) {
    reportFailure('financial_read',env,started,error);
    return { events, facts: [], free: [], orders: new Map(), overrides: new Map(), reconciledThrough: null, financialFailure: true, ...await hubPromise, asOf: started };
  }
}

/** Hub failures never erase funnel or financial evidence. Cohorts are independent of the click window. */
export async function loadIgSocial(range: Range, env: string, entries: RecordData[], source = db): Promise<Partial<Evidence>> {
  if (!igEnabled(env)) return {};
  const started = Date.now(), budget = { left: 80000, deadline: started + 15000 };
  const start = new Date(range.start).toISOString(), end = new Date(range.end).toISOString();
  const result: Partial<Evidence> = { igEvents: [], igCohorts: [], igProjections: new Map() };
  const scoped = (name: string) => source.collection(name).where('environment', '==', env);
  const settled = await Promise.allSettled([
    readPages(scoped('business_events_v1').where('eventName', 'in', [...IG_EVENTS]).where('occurredAt', '>=', start)
      .where('occurredAt', '<', end).orderBy('occurredAt'),
      ['eventId','environment','emitter','eventName','occurredAt','classification.primary','safeProperties'], budget),
    readPages(scoped('ig_hub_sessions_v1').where('firstViewAt', '>=', start).where('firstViewAt', '<', end).orderBy('firstViewAt'),
      ['environment','classification','eligible','inconsistent','firstViewAt','firstSelectionAt','lastActivityAt','selection','pin'], budget),
  ]);
  if (settled[0].status === 'fulfilled') result.igEvents = settled[0].value;
  else { result.igFailure = true; reportFailure('ig_events', env, started, settled[0].reason); }
  if (settled[1].status === 'fulfilled') result.igCohorts = settled[1].value as IgProjection[];
  else { result.igFailure = true; reportFailure('ig_cohorts', env, started, settled[1].reason); }
  try {
    const classification = env === 'production' ? 'customer' : 'automated_test';
    const arrivals = new Map<string,number>();
    for (const entry of entries) {
      if (!isHubEntry(entry,env)) continue;
      const time = Date.parse(entry.occurredAt);
      if (!(time >= range.start && time < range.end)) continue;
      arrivals.set(entry.sessionId,Math.min(time,arrivals.get(entry.sessionId) ?? time));
      if (arrivals.size > 12000 || arrivals.size > budget.left) throw new ReadLimit();
    }
    const ids = [...arrivals.keys()];
    budget.left -= ids.length;
    for (let i = 0; i < ids.length; i += 100) {
      if (Date.now() >= budget.deadline) throw new ReadLimit();
      const batch = ids.slice(i,i + 100);
      const sessions = new Map(batch.map(id => [igProjectionId(env,id),id]));
      const docs = await beforeDeadline(source.getAll(...[...sessions.keys()].map(id => source.collection('ig_hub_sessions_v1').doc(id)),
        { fieldMask: ['environment','classification','eligible','inconsistent','firstViewAt','firstSelectionAt','lastActivityAt','selection','pin'] }), budget.deadline);
      // An entry may legitimately arrive without hub telemetry. Only a failed
      // read or exhausted budget makes the join unavailable for the range.
      const returned = new Map(docs.map(doc => [doc.id, doc.exists === false ? undefined : doc.data() as IgProjection | undefined]));
      for (const [key,id] of sessions) {
        // Firestore returns a snapshot even when the document does not exist.
        if (!returned.has(key)) { result.igJoinFailure = true; continue; }
        const p = returned.get(key);
        if (!p) result.igMissingProjections = (result.igMissingProjections ?? 0) + 1;
        // A post-midnight selection can refine an earlier entry. A projection
        // whose entire history predates that entry cannot belong to the visit.
        else if (p.environment !== env || p.classification !== classification || p.eligible !== true ||
          p.inconsistent !== false || !(Date.parse(p.lastActivityAt) >= arrivals.get(id)!))
          result.igInvalidProjections = (result.igInvalidProjections ?? 0) + 1;
        else result.igProjections!.set(id,p);
      }
    }
  } catch (error) { result.igJoinFailure = true; reportFailure('ig_join',env,started,error); }
  return result;
}
