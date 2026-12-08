import { firestoreDb as db } from '@/lib/firebase-admin';
import { readPaymentCoverage } from '@/lib/admin-console/finance/coverage';
import type { Evidence, Range, RecordData } from './social-report';
import { reportFailure } from './social-handler';

const pageSize = 1000;
export class ReadLimit extends Error { name = 'ReadLimit'; }
export async function readPages(query: FirebaseFirestore.Query, fields: string[], budget: { left: number; deadline: number }) {
  const rows: RecordData[] = [];
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | undefined;
  for (;;) {
    if (Date.now() >= budget.deadline) throw new ReadLimit();
    const limit = Math.min(pageSize,budget.left + 1);
    const q = query.orderBy('__name__').select(...fields).limit(limit);
    const page = await (cursor ? q.startAfter(cursor) : q).get();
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
    ['environment','emitter','eventName','occurredAt','sessionId','classification.primary','noticeId','acquisitionV2.currentSession.social'],
    { left: 80000, deadline });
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
    return { events, facts, free, orders, overrides, reconciledThrough: payment.watermark };
  } catch (error) {
    reportFailure('financial_read',env,started,error);
    return { events, facts: [], free: [], orders: new Map(), overrides: new Map(), reconciledThrough: null, financialFailure: true };
  }
}
