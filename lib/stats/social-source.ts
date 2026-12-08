import { firestoreDb as db } from '@/lib/firebase-admin';
import { readPaymentCoverage } from '@/lib/admin-console/finance/coverage';
import type { Evidence, Range, RecordData } from './social-report';

const limit = 20000;
async function read(query: FirebaseFirestore.Query, fields: string[]): Promise<RecordData[]> {
  const result = await query.select(...fields).limit(limit + 1).get();
  if (result.size > limit) throw Error('report too large');
  return result.docs.map(d => d.data());
}
const factFields = ['environment','factId','effectiveAt','orderId','kind','verification','currency','amountMinor',
  'provider','providerMode','providerAccountId','classification.primary'];

export async function loadSocial(range: Range, env: string): Promise<Evidence> {
  const start = new Date(range.start).toISOString(), end = new Date(range.end).toISOString();
  const windowed = (name: string, field: string) => db.collection(name).where(field,'>=',start).where(field,'<',end);
  const now = new Date().toISOString();
  const [events, captures, free, payment] = await Promise.all([
    read(windowed('business_events_v1','occurredAt'), ['environment','emitter','eventName','occurredAt','sessionId',
      'classification.primary','noticeId','acquisitionV2.currentSession.social']),
    read(windowed('payment_facts_v1','effectiveAt'),factFields),
    read(windowed('free_authorizations_v1','authorizedAt'),['environment','authorizedAt','orderId','authorizationId','kind','payableAmountMinor']),
    readPaymentCoverage(env,start,end,now),
  ]);
  const scoped = [...captures.filter(f => f.kind === 'capture' && f.verification === 'verified'), ...free].filter(f => f.environment === env);
  const ids = [...new Set<string>(scoped.map(f => f.orderId))];
  if (ids.length > 3000 || ids.some(id => typeof id !== 'string' || !id || id.includes('/'))) throw Error('invalid scope');
  const orders = new Map<string,RecordData>(), overrides = new Map<string,string>();
  const facts = [...captures];
  for (let i = 0; i < ids.length; i += 30) {
    const batch = ids.slice(i,i+30);
    const [documents, lifetime, classes] = await Promise.all([
      db.getAll(...batch.map(id => db.collection('orders').doc(id)), { fieldMask: [
        'environment','noticeType','serviceLevel','isTest','isFounderTest','isComp','paymentFactId',
        'freeAuthorizationFactId','acquisitionV2.currentSession.social',
      ] }),
      read(db.collection('payment_facts_v1').where('orderId','in',batch), factFields),
      read(db.collection('identity_classifications_v1').where('orderId','in',batch), ['orderId','environment','primary']),
    ]);
    for (const doc of documents) if (doc.exists) orders.set(doc.id,doc.data()!);
    for (const c of classes) if (c.environment === env) overrides.set(c.orderId,c.primary);
    facts.push(...lifetime);
    if (facts.length > 3 * limit) throw Error('too many adjustments');
  }
  return { events, facts, free, orders, overrides, reconciledThrough: payment.watermark };
}
