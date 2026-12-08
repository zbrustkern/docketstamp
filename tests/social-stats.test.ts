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
  assert.deepEqual(tag('first@example.com'),tag('other'));
  assert.deepEqual(tag('ord_12345678'),tag('other'));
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

import { acquisitionKey, observeAcquisition, sanitizeAcquisition } from '../lib/acquisition';
import { publicLabel } from '../lib/stats/social-touch';

test('Meta publishers can mix case, aliases, versions, calendar dates and optional tags', () => {
  for (const [src,med,campaign,content] of [
    [' Instagram ',' Organic_Social ','docketstamp_launch','Bio_Deposit'],
    ['fb','paid_social','ds_meta_deposit_01','deposit_reel_20261208'],
    ['ig','organic_social','launch_2026-12-08','re_deposit'],
    ['meta','ppc','ds_meta_jan','deposit_hook_v2_cta1'],
    ['fb','paid','ds_meta_broad','creator_ugc_short_february_v1'],
    ['fb','meta_ads','ds_meta_retargeting',''],
    ['ig','paid_meta','docketstamp_launch','deposit_20240229'],
    ['ig','social_paid','ds_meta_01','re_deposit'],
    ['ig','cpc','ds_meta_01','re_deposit'],
  ]) {
    const search = new URLSearchParams({utm_source:src,utm_medium:med,utm_campaign:campaign,utm_content:content}).toString();
    const now = Date.now();
    const touch = observeAcquisition({search,path,origin:'https://docketstamp.com',surface:'send_landing',sessionId:'s',touchId:'t',now}).touch!;
    const current = sanitizeAcquisition({schemaVersion:2,firstObserved:touch,currentSession:touch,persistence:'persistent',missingReasons:[]},'s',now).currentSession!;
    const ig = src === 'ig' || src.includes('Instagram');
    const organic = med.trim().toLowerCase()==='organic_social';
    assert.equal(acquisitionKey(current),(ig?'instagram':'meta')+(organic?'':':paid_social'));
    assert.deepEqual(current.social,{state:'tagged',landing:path,source:ig?'instagram':src==='meta'?'meta':'facebook',
      medium:med.trim().toLowerCase(),campaign,content:content.toLowerCase()||null});
  }
});
test('bad or conflicting labels retain safely grouped funnel totals and never echo rejected text', () => {
  const e = evidence();
  const rejected = ['ds_2026_123456','deposit_20260229','jane_doe','person@example.org','212-555-1234','https://example.org','pi_abcdef','order_0001'];
  for (const s of rejected) {
    const t = tag(s);
    assert(!JSON.stringify(t).includes(s));
    for (const eventName of ['entry_viewed','draft_edit_started','checkout_viewed'])
      e.events.push({...event,eventName,...acq(t),sessionId:s});
  }
  const clash = socialTouch(path,new URLSearchParams('utm_source=ig&utm_source=fb&utm_medium=paid_social&utm_medium=organic_social'));
  e.events.push({...event,...acq(clash),eventName:'entry_viewed'});
  const result = socialReport(dec,e,config,environment);
  const r = result.rows.find(r=>r.utm_content==='other')!;
  assert.deepEqual([r.sessions,r.draft_starts,r.checkout_starts],[8,8,8]);
  assert.equal(result.coverage.tag_issues.content,24);
  assert.equal(result.coverage.tag_issues.conflicting_tags,1);
  assert.equal(result.rows.find(r=>r.utm_source==='unknown')?.utm_medium,'unknown');
  for(const s of rejected) assert(!JSON.stringify(result).includes(s));
  const t = tag('bespoke_creative');
  assert(t?.state==='tagged');
  assert.equal(publicLabel(t.content),'other');
  assert.equal(publicLabel(t.content,['bespoke_creative']),'bespoke_creative');
});
test('directory total is one visit, one edit and one checkout across template rows', () => {
  const e = evidence();
  const t = socialTouch('/letters',new URLSearchParams('utm_source=ig&utm_medium=organic_social&utm_content=bio'));
  for(const eventName of ['entry_viewed','draft_edit_started','checkout_viewed'])
    e.events.push({...event,...acq(t),eventName,noticeId:eventName==='entry_viewed'?undefined:jobs['security-deposit-letter']});
  const {rows} = socialReport(dec,e,config,environment);
  assert.equal(rows.length,2);
  for(const k of ['sessions','draft_starts','checkout_starts'] as const) assert.equal(rows.reduce((n,r)=>n+Number(r[k]),0),1);
});
test('stale or missing first touches stay out of the comparison and current attribution never changes', () => {
  for(const current of [tag('deposit_reel','paid_social'),{state:'no_utm' as const,landing:'/'}]) {
    for(const days of [1,30,null]) {
      const e = evidence();
      const firstObserved = days && {social:tag('bio'),observedAt:new Date(Date.parse(at)-days*86400000).toISOString()};
      e.orders.set('one',{serviceLevel:'FIRST-CLASS',acquisitionV2:{firstObserved,currentSession:{social:current}}});
      e.facts.push({...capture,orderId:'one',factId:'capture'});
      const result=socialReport(dec,e,config,environment);
      assert.equal(result.rows[0].bucket,current?.state==='tagged'?'campaign':'no_utm');
      assert.equal(result.rows[0].paid_by_tier.first_class,1);
      assert.equal(result.first_touch_comparison.rows.length,days===1?1:0);
      assert.equal(result.first_touch_comparison.additive,false);
    }
  }
});
test('ambiguous orders cannot hide valid captures, refunds, disputes or visits', () => {
  const e = evidence();
  e.events.push({...event,eventName:'entry_viewed'});
  for (const id of ['ok','missing','bad','unknown','duplicate','invalid']) {
    if(id!=='missing') e.orders.set(id,{...acq(),serviceLevel:'FIRST_CLASS'});
    e.facts.push({...capture,orderId:id,factId:id});
  }
  e.overrides.set('unknown','unresolved');
  e.facts.push({...capture,orderId:'duplicate',factId:'second'},
    {...capture,orderId:'bad',factId:'excess',kind:'refund',amountMinor:3000},
    {...capture,orderId:'invalid',factId:'invalid-amount',kind:'refund',amountMinor:-1},
    {...capture,orderId:'ok',factId:'debit',kind:'dispute_debit',amountMinor:500},
    {...capture,orderId:'ok',factId:'reversal',kind:'dispute_reversal',amountMinor:100});
  const result=socialReport(dec,e,config,environment);
  assert.equal(result.coverage.orders.status,'partial');
  assert.deepEqual([result.rows[0].sessions,result.rows[0].paid_mailings,result.rows[0].revenue_usd],[1,1,15.95]);
  assert.equal(Object.values(result.coverage.orders.issues).reduce((a,b)=>a+b,0),5);
  const unavailable=socialReport(dec,{...evidence(),events:e.events,financialFailure:true},config,environment);
  assert.equal(unavailable.rows[0].paid_mailings,null);
  assert.equal(unavailable.coverage.orders.status,'unavailable');
});
test('missing indexes and unavailable databases log only fixed diagnostics',async t=>{
  const key=randomBytes(32).toString('base64url');
  const log=t.mock.method(console,'error',()=>{});
  for(const code of [9,14]) {
    const handler=socialHandler(environment,async()=>({enabled:true,keySha256:createHash('sha256').update(key).digest('hex')}),
      async()=>{throw Object.assign(new Error('person@example.com '+key),{code})});
    const res=await handler(new Request('https://example.org/?since=2026-12-01&until=2026-12-31',{headers:{Authorization:'Bearer '+key}}));
    assert.equal(res.status,503);
    assert.deepEqual(await res.json(),{error:'report_unavailable'});
  }
  const output=JSON.stringify(log.mock.calls.map(c=>c.arguments));
  assert(!output.includes(key) && !output.includes('@'));
  assert.match(output,/query_precondition/);assert.match(output,/database_unavailable/);
});
test('pagination crosses prior volume limits and fails closed at its budget',async()=>{
  const { readPages, ReadLimit }=await import('../lib/stats/social-source');
  for (const total of [3001,20001,60001]) {
    let offset=0, limit=0;
    const q={orderBy(){return this},select(){return this},limit(n:number){limit=n;return this},
      startAfter(d:{i:number}){offset=d.i+1;return this},async get(){
        const size=Math.min(limit,total-offset);
        return {size,docs:Array.from({length:size},(_,i)=>({i:i+offset,data:()=>({at:at})}))};
      }};
    const data=await readPages(q as any,['at'],{left:total,deadline:Date.now()+5000});
    assert.equal(data.length,total);
    offset=0;
    await assert.rejects(readPages(q as any,['at'],{left:1000,deadline:Date.now()+5000}),ReadLimit);
  }
});
