import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { socialHandler } from '../lib/stats/social-handler';
import { parseRange, socialReport, type Evidence } from '../lib/stats/social-report';
import { socialTouch, templateFor, jobs } from '../lib/stats/social-touch';
import { SEND_JOBS } from '../src/lib/docket/send-jobs';
import { getAllNotices } from '../src/lib/docket/notices';

const path = '/send/security-deposit-letter';
const tag = (content = 'bio_deposit', medium = 'organic_social') => socialTouch(path, new URLSearchParams({
  utm_source:'facebook', utm_medium: medium, utm_campaign:'docketstamp_launch', utm_content:content,
}));
const acq = (social = tag()) => ({ acquisitionV2: { currentSession: { social } } });
const at = '2026-12-09T05:59:59.999Z', environment = 'production';
const config = { reliableSince:'2026-12-01T06:00:00.000Z' };
const range = (d: string) => parseRange(new URLSearchParams({since:d,until:d}))!;
const dec = range('2026-12-08');
const evidence = (): Evidence => ({ events:[], facts:[], free:[], orders:new Map(), overrides:new Map(), reconciledThrough:null });
const event = { ...acq(), environment, occurredAt:at, classification:{primary:'customer'}, emitter:'client', sessionId:'private-session' };
const capture = { environment, effectiveAt:at, kind:'capture', provider:'stripe', providerMode:'live', currency:'USD',
  amountMinor:1995, classification:{primary:'customer'}, verification:'verified' };
test('public paths match the registry, reject private values, and preserve paid and organic codes', () => {
  assert.deepEqual(jobs, Object.fromEntries(SEND_JOBS.map(j=>[j.jobSlug,j.noticeSlug])));
  for (const n of getAllNotices()) for (const slug of [n.slug,...n.aliases || []]) assert.equal(templateFor('/notices/'+slug),n.slug);
  for (const p of ['/','/companies','/letters',path,'/notices/security-deposit-accounting-request'])
    assert.equal(socialTouch(p,new URLSearchParams())?.landing,p);
  assert.equal(socialTouch('/send/private-address',new URLSearchParams()),undefined);
  assert.equal(tag('first@example.com')?.state,'other');
  assert.equal(tag('ord_12345678')?.state,'other');
  assert.deepEqual(tag('deposit_reel','paid_social'),{state:'tagged',source:'facebook',medium:'paid_social',content:'deposit_reel',campaign:'docketstamp_launch',landing:path});
});
test('Chicago bounds include exactly one local day even across DST', () => {
  assert.equal(dec.end,Date.parse(at)+1);
  for (const [d,h] of [['2026-03-08',23],['2026-11-01',25]] as const) assert.equal(range(d).end-range(d).start,h*3600000);
  for (const q of ['since=2026-02-29&until=2026-03-01','since=2026-12-02&until=2026-12-01','since=2026-12-01&since=2026-12-02','since=2026-12-01&until=2027-01-01'])
    assert.equal(parseRange(new URLSearchParams(q)),null);
});
test('deduplicates visits, edits and checkout, keeps paid separate, never projects arbitrary labels or identifiers', () => {
  const e = evidence();
  for (const eventName of ['entry_viewed','draft_edit_started','checkout_viewed']) e.events.push({...event,eventName},{...event,eventName});
  e.events.push({...event,...acq(tag('bio_deposit','paid_social')),sessionId:'paid',eventName:'entry_viewed'},
    {...event,...acq(tag('jane_smith')),sessionId:'second',eventName:'entry_viewed'},
    {...event,sessionId:'crawler',classification:{primary:'suspected_bot'},eventName:'entry_viewed'});
  const result = socialReport(dec,e,config,environment);
  assert.equal(result.rows.length,3);
  const r = result.rows.find(r=>r.utm_medium==='organic_social' && r.utm_content==='bio_deposit')!;
  assert.deepEqual([r.sessions,r.draft_starts,r.checkout_starts],[1,1,1]);
  assert.doesNotMatch(JSON.stringify(result),/private-session|jane_smith|sessionId/);
  assert.equal(socialReport(dec,e,{},environment).coverage.orders.status,'unavailable');
});
test('verified purchases use capture day and tier, net later refunds, separate test, comp, no UTM and unknown', () => {
  const e = evidence();
  for (const [i,tier] of ['FIRST_CLASS','CERTIFIED','CERTIFIED_RETURN_RECEIPT','CERTIFIED','CERTIFIED','CERTIFIED','CERTIFIED','CERTIFIED'].entries()) {
    const id = 'private-order-'+i;
    e.orders.set(id,{ ...(i===6 ? acq({state:'no_utm',landing:'/'}) : i===7 ? {} : acq()), serviceLevel:tier, customerEmail:'private@example.com' });
    e.facts.push({...capture,orderId:id,factId:id,providerMode:i===4?'test':'live'});
    if (i===5) e.overrides.set(id,'comp');
    if (i===1 || i===3) e.facts.push({...capture,kind:'refund',orderId:id,factId:id+'ref',amountMinor:i===1?500:1995,effectiveAt:'2026-12-15T06:00:00Z'});
  }
  e.free.push({environment,orderId:'promo',authorizationId:'free',authorizedAt:at,kind:'promo',payableAmountMinor:0});
  e.orders.set('promo',{...acq(),freeAuthorizationFactId:'free'});
  e.facts.push(e.facts[0]);
  const result = socialReport(dec,e,config,environment);
  const r = result.rows.find(r=>r.bucket==='campaign')!;
  assert.deepEqual([r.paid_mailings,r.revenue_usd,r.refunds,r.refund_usd,r.excluded_test,r.excluded_free],[3,54.85,2,24.95,1,2]);
  assert.deepEqual(r.paid_by_tier,{first_class:1,certified:1,certified_return_receipt:1});
  for (const b of ['no_utm','unknown']) assert.equal(result.rows.find(r=>r.bucket===b)?.paid_mailings,1);
  assert.doesNotMatch(JSON.stringify(result),/private|@|orderId|customerEmail/);
});
test('only the enabled bearer digest works, revocation is immediate and errors are private', async () => {
  const key = randomBytes(32).toString('base64url');
  const reader = { enabled:true, keySha256:createHash('sha256').update(key).digest('hex') };
  let reads = 0;
  const handle = socialHandler(environment,async()=>reader,async()=>{reads++;return evidence()});
  const url = 'https://example.org/api/stats/social?since=2026-12-01&until=2026-12-31';
  const req = (token = key, method = 'GET', target = url) => new Request(target,{method,headers:{authorization:'Bearer '+token}});
  assert.equal((await handle(new Request(url))).status,401);
  assert.equal((await handle(req(key+'x'))).status,401);
  assert.equal((await handle(req(key,'POST'))).status,405);
  assert.equal((await handle(req(key,'GET',url+'&other=1'))).status,400);
  const res = await handle(req());
  assert.equal(res.status,200); assert.match(res.headers.get('cache-control')!,/no-store/);
  reader.enabled=false;
  assert.equal((await handle(req())).status,401); assert.equal(reads,1);
});
