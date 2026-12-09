import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEnvelopeSchema } from '../lib/admin-console/contracts';
import { isPublicPlacement, socialTouch, placementWords, jobs } from '../lib/stats/social-touch';
import { foldIgProjection, resolvedIgContent, igProjectionId, type IgProjection } from '../lib/social/ig-projection';
import { igProperties } from '../lib/social/ig-contract';
import { IG_KEY, igInitialTouch, type IgState } from '../lib/social/ig-state';
import { parseRange, socialReport, type Evidence } from '../lib/stats/social-report';
import { installIgEarly } from '../lib/social/ig-early';
import { captureCurrentAcquisition, pinCurrentAcquisition, CURRENT_KEY, FIRST_KEY } from '../lib/acquisition-client';
import { getBusinessSessionId } from '../lib/admin-console/measurement/session';
import { adoptIgCapture, drainIgObservations, emitBusinessEvent, compactEventForTransport } from '../lib/admin-console/measurement/client';
import { firestoreDb } from '../lib/firebase-admin';
import { acceptBusinessEvent } from '../lib/admin-console/measurement/store';
import { loadIgSocial } from '../lib/stats/social-source';
import { POST } from '../app/api/telemetry/route';
import { NextRequest } from 'next/server';

const destination = '/send/security-deposit-letter';
const params = (content = 'bio_hub') => '?'+new URLSearchParams({ utm_source:'instagram',utm_medium:'organic_social',utm_campaign:'docketstamp_launch',utm_content:content });
const at = '2026-12-09T05:59:59.000Z';
const state = (sessionId='sess_fixture'): IgState => ({ sessionId, arrival:'eligible',sequence:0,lastAt:Date.now(),startedAt:Date.parse(at),
  displayId:'display_fixture',revision:'r1',queue:[],accepted:[] });
const acq = (s=state()) => ({schemaVersion:2 as const, firstObserved:igInitialTouch(s), currentSession:igInitialTouch(s),persistence:'session_only' as const,missingReasons:[]});
const viewProps = {displayId:'display_fixture', revision:'r1',sequence:0,arrival:'eligible'};
const choice = (sequence=1,content='deposit_carousel') => ({...viewProps,sequence,kind:'tile',navigation:'same_tab',content,destination});
const event = (name='ig_hub_viewed',props:Record<string,any>=viewProps,time=at,id=name) => EventEnvelopeSchema.parse({
  schemaVersion:1,product:'docketstamp',environment:'local',eventVersion:1,emitter:'client',sessionId:'sess_fixture',
  eventName:name,eventId:id,occurredAt:time,receivedAt:time,safeProperties:props,
});
const classification = { primary:'automated_test' as const,evidenceClass:'inferred' as const,policyVersion:1 as const,evidenceRef:'server_nonproduction_environment_v1' };
const evidence = (): Evidence => ({ events:[],facts:[],free:[],orders:new Map(),overrides:new Map(),reconciledThrough:null });
const range = (since='2026-12-08',until=since) => parseRange(new URLSearchParams({since,until}))!;
const reader = {reliableSince:'2026-12-01T00:00:00.000Z',igHubReliableSince:'2026-12-01T00:00:00.000Z'};

test('public placement vocabulary admits reviewed posts and dated fallback without expanding campaigns', () => {
  for (const code of ['bio_hub','bio_hub_deposit','bio_hub_letters','deposit_carousel','deadline_checklist','certified_mail_guide','lease_tips','warranty_guide','post_20261208_02','post_20240229_99']) {
    assert(isPublicPlacement(code),code);
    assert.equal((socialTouch('/ig',new URLSearchParams(params(code))) as any).content,code);
  }
  for (const code of ['jane_smith','fitness_club','other','hash_'+'a'.repeat(64),'post_20260229_01','a__b','guide_2125551234','ord_1234','deposit_20261301','bio_hub_unknown']) assert(!isPublicPlacement(code),code);
  assert.match((socialTouch('/ig',new URLSearchParams('utm_source=ig&utm_campaign=certified_mail')) as any).campaign,/^hash_/);
});
test('strict hub contracts reject private properties, mismatched buttons, unknown routes and forged authority', () => {
  assert(event()); assert(event('ig_hub_selected',choice()));
  assert.equal(igProperties('ig_hub_pinned',{...choice(),navigation:'new_tab'}),null);
  assert.equal(igProperties('ig_hub_pinned',{...choice(),arrival:'bare'}),null);
  for (const props of [{...choice(),email:'private@example.org'},{...choice(),destination:destination+'?x=1'},
    {...choice(),kind:'button'}, {...choice(),content:'jane_smith'}, {...choice(),sequence:0}, {...choice(),revision:'r01'}])
    assert.equal(igProperties('ig_hub_selected',props),null);
  assert(!EventEnvelopeSchema.safeParse({...event(),emitter:'server'}).success);
  assert(!EventEnvelopeSchema.safeParse({...event(),eventName:'entry_viewed'}).success);
  const envelope = compactEventForTransport({...event('ig_hub_selected',choice()),acquisitionV2:acq()});
  assert(envelope); assert(Buffer.byteLength(JSON.stringify(envelope))<=3500);
});
test('reordered projection converges, earliest pin wins, missing selection cannot fabricate clicks', () => {
  const observations = [event(), event('ig_hub_selected',choice(1),'2026-12-09T05:59:59.100Z','A'),
    event('ig_hub_selected',choice(2,'lease_tips'),'2026-12-09T06:00:00.000Z','B'),
    event('ig_hub_pinned',choice(2,'lease_tips'),'2026-12-09T06:00:01.000Z','pin'),
    event('ig_hub_selected',choice(3,'warranty_guide'),'2026-12-09T06:00:02.000Z','C')];
  let expected:IgProjection|undefined;
  for(const e of observations) expected=foldIgProjection(expected,e,'automated_test',acq())!;
  for(const ordering of [observations.slice().reverse(),[observations[3],observations[1],observations[4],observations[0],observations[2]]]) {
    let actual:IgProjection|undefined;
    for(const e of ordering) actual=foldIgProjection(actual,e,'automated_test',acq())!;
    assert.deepEqual(actual,expected);
  }
  assert.equal(resolvedIgContent(expected),'lease_tips');
  let missing = foldIgProjection(undefined,observations[0],'automated_test',acq())!;
  missing = foldIgProjection(missing,observations[3],'automated_test',acq())!;
  assert.equal(missing.firstSelectionAt,null); assert.equal(resolvedIgContent(missing),'lease_tips');
  const e = {...evidence(),igEvents:[{...observations[0],classification}],igCohorts:[missing],asOf:Date.parse('2026-12-12T00:00:00Z')};
  const report = socialReport(range(),e,reader,'local');
  assert.equal(report.ig_hub[0].hub_no_click,null);
  assert.equal(report.coverage.ig_hub.status,'partial');
  assert.equal(report.ig_hub[0].tile_clicks,null);
});
test('hub reports use first-view cohorts across midnight, isolate outages and preserve retired labels', () => {
  const view={...event(),classification};
  const tap={...event('ig_hub_selected',choice(1,'post_20261208_02'),'2026-12-09T06:00:01.000Z','tap'),classification};
  const p=foldIgProjection(foldIgProjection(undefined,view,'automated_test',acq())!,tap,'automated_test',acq())!;
  const e={...evidence(),igEvents:[view,tap,tap],igCohorts:[p],asOf:Date.parse('2026-12-12T00:00:00Z')};
  const wide=socialReport(range('2026-12-08','2026-12-09'),e,reader,'local');
  assert.equal(wide.ig_hub[0].hub_views,1); assert.equal(wide.ig_hub[0].hub_sessions,1); assert.equal(wide.ig_hub[0].hub_no_click,0);
  assert.deepEqual(wide.ig_hub[1].tile_clicks,{'post_20261208_02':1});
  assert.equal(wide.ig_hub[1].hub_sessions,0); assert.equal(wide.ig_hub[0].hub_no_click_provisional,false);
  assert.deepEqual(socialReport(range(),e,reader,'local').ig_hub[0],wide.ig_hub[0]);
  const partial=socialReport(range(),e,{...reader,igHubReliableSince:'2026-12-09T05:59:58.000Z'},'local');
  assert.equal(partial.ig_hub[0].hub_views,1); assert.equal(partial.ig_hub[0].hub_no_click,null);
  assert.equal(partial.ig_hub[0].tile_clicks,null); assert.equal(partial.coverage.sessions.status,'complete');
  const outage=socialReport(range(),e,{...reader,igHubOutages:[{start:at,end:'2026-12-09T06:00:00Z'}]},'local');
  assert.equal(outage.coverage.ig_hub.status,'partial'); assert.equal(outage.ig_hub[0].hub_no_click,null);
  assert.equal(socialReport(range(),e,reader,'production').ig_hub[0].hub_views,null);
});

function browser() {
  const keys=['window','document','navigator','location','localStorage','sessionStorage','performance','MutationObserver'];
  const prior=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  const put=(k:string,v:any)=>Object.defineProperty(globalThis,k,{value:v,configurable:true,writable:true});
  const storage=()=>{const data=new Map<string,string>();return {data,getItem:(k:string)=>data.get(k)||null,setItem:(k:string,v:string)=>{data.set(k,v)},removeItem:(k:string)=>{data.delete(k)}}};
  const session=storage(),local=storage();
  put('sessionStorage',session);put('localStorage',local);put('navigator',{onLine:false});
  const listeners = new Map<string,Set<Function>>();
  const events={addEventListener:(k:string,f:Function)=>{if(!listeners.has(k))listeners.set(k,new Set());listeners.get(k)!.add(f)},removeEventListener:(k:string,f:Function)=>listeners.get(k)?.delete(f)};
  let nav='navigate';
  const wrapper={getAttribute:()=> 'r1'};
  let doc:any;
  const setLocation=(path='/ig',search=params(),type='navigate',sameDocument=false)=>{
    nav=type; const url=new URL(path+search,'https://staging.docketstamp.com');
    put('location',url); (window as any).location=url;
    if(!sameDocument) { doc={...events,referrer:'',documentElement:{},querySelector:()=>path==='/ig'?wrapper:null};put('document',doc); }
  };
  put('window',{...events});put('performance',{getEntriesByType:()=>[{type:nav}]});
  put('MutationObserver',class{observe(){}disconnect(){}});setLocation();
  const dispatch=(name:string,arg:any={})=>{for(const fn of [...listeners.get(name)||[]]) fn(arg)};
  const tap=(content='deposit_carousel',extra:any={})=>{
    const kind=content.startsWith('bio_hub')?'button':'tile',path=content==='bio_hub_letters'?'/letters':destination;
    const a={href:new URL(path+params(content),location.origin).href,target:'',hasAttribute:()=>false,
      closest:()=>wrapper,getAttribute:(k:string)=>k==='data-ig-kind'?kind:content};
    const ev={target:{closest:()=>a},button:0,type:'click',defaultPrevented:false,...extra};dispatch('click',ev);
  };
  return {session,local,setLocation,tap,dispatch,restore(){(window as any).__dsIg?.stop();for(const [k,d] of prior){if(d)Object.defineProperty(globalThis,k,d);else delete(globalThis as any)[k]}}};
}

test('early fast taps preserve one session, first touch, selected pin, history and subsequent directory traversal', () => {
  const b=browser();
  try {
    installIgEarly(placementWords,['/letters',...Object.keys(jobs).map(j=>'/send/'+j)]);
    const session=getBusinessSessionId();
    b.tap(); // before hydration and before acquisition code runs
    const pending=JSON.parse(b.session.getItem(IG_KEY)!);assert.equal(pending.queue.length,2);
    b.setLocation(destination,params('deposit_carousel')); drainIgObservations();
    const first=captureCurrentAcquisition().snapshot;
    assert.equal(first.currentSession?.sessionId,session); assert.equal((first.firstObserved?.social as any).content,'bio_hub');
    assert.equal((first.currentSession?.social as any).content,'deposit_carousel');
    assert.equal(first.currentSession?.social?.landing,'/ig');
    const queue=JSON.parse(b.session.getItem('docketstamp_business_events_v1')!);
    assert.equal(queue.filter((r:any)=>r.envelope.eventName==='entry_viewed').length,1);
    assert.equal(queue.filter((r:any)=>r.envelope.eventName==='ig_hub_selected').length,1);
    assert.equal(captureCurrentAcquisition().snapshot.currentSession?.sessionId,session);
    b.setLocation('/ig',params(),'back_forward');b.dispatch('pageshow',{persisted:true});captureCurrentAcquisition();
    b.tap('bio_hub_letters');b.setLocation('/letters',params('bio_hub_letters'));drainIgObservations();
    assert.equal((captureCurrentAcquisition().snapshot.currentSession?.social as any).content,'bio_hub_letters');
    pinCurrentAcquisition();emitBusinessEvent({eventName:'draft_edit_started',noticeId:jobs['security-deposit-letter']});
    b.setLocation('/ig',params(),'back_forward');b.dispatch('pageshow',{persisted:true});captureCurrentAcquisition();
    b.tap('warranty_guide');b.setLocation(destination,params('warranty_guide'));drainIgObservations();
    const pinned=captureCurrentAcquisition().snapshot;
    assert.equal(pinned.currentSession?.sessionId,session);assert.equal((pinned.currentSession?.social as any).content,'bio_hub_letters');
    assert.deepEqual(pinned.firstObserved,first.firstObserved);
    b.setLocation('/notices/security-deposit-accounting-request','','navigate',true);
    assert.equal((pinCurrentAcquisition().snapshot.currentSession?.social as any).content,'bio_hub_letters');
    b.setLocation(destination,params('deposit_reel').replace('instagram','facebook'));
    assert.notEqual(captureCurrentAcquisition().snapshot.currentSession?.sessionId,session);
    assert.equal(b.session.getItem(IG_KEY),null);
  } finally { b.restore(); }
});
test('hydration adopts view IDs, keyboard activation counts once, modified click cannot refine original tab', () => {
  const b=browser();try {
    installIgEarly(placementWords,['/letters',destination]);const before=JSON.parse(b.session.getItem(IG_KEY)!);
    adoptIgCapture();captureCurrentAcquisition();adoptIgCapture();
    b.tap('deposit_carousel',{detail:0,ctrlKey:true});
    const after=JSON.parse(b.session.getItem(IG_KEY)!);
    assert.equal(after.displayId,before.displayId);assert(!after.transition);assert(!after.selection);
    const rows=JSON.parse(b.session.getItem('docketstamp_business_events_v1')!);
    assert.equal(rows.filter((r:any)=>r.envelope.eventName==='ig_hub_viewed').length,1);
    assert.equal(rows.filter((r:any)=>r.envelope.eventName==='ig_hub_selected').length,1);
    b.local.setItem('docketstamp_marketing_consent_v1','denied');b.dispatch('docketstamp:marketing-consent-changed');
    b.tap();assert.equal(b.session.getItem(IG_KEY),null);
  }finally{b.restore()}
});
test('bare hub stays bare; missing continuity, expiry, ambiguous tags and storage denial use ordinary navigation',()=>{
  for(const mode of ['bare','duplicate','expired','no-transition','denied']) {
    const b=browser();try {
      b.setLocation('/ig',mode==='bare'?'':mode==='duplicate'?params()+'&utm_content=bio_hub':params());
      if(mode==='denied') { b.session.getItem=()=>{throw Error('blocked')}; }
      installIgEarly(placementWords,['/letters',destination]);
      const initial=captureCurrentAcquisition().snapshot.currentSession;
      b.tap();
      if(mode==='expired') b.session.setItem('docketstamp_session_activity_v2',String(Date.now()-1800001));
      if(mode==='no-transition') {const s=JSON.parse(b.session.getItem(IG_KEY)!);delete s.transition;b.session.setItem(IG_KEY,JSON.stringify(s));}
      b.setLocation(destination,params('deposit_carousel'));drainIgObservations();
      const result=captureCurrentAcquisition().snapshot.currentSession;
      assert.equal(result?.social?.landing,destination,mode);
      if(mode!=='denied') assert.notEqual(result?.sessionId,initial?.sessionId,mode);
    }finally{b.restore()}
  }
});

test('restricted hub landings count only the tagged destination and never create a hub marker',async()=>{
  for (const mode of ['gpc','google','marketing','local-blocked','session-blocked','hub-write-blocked']) {
    const b=browser(), originalFetch=globalThis.fetch;
    try {
      const blocked=()=>{throw Error('storage blocked')};
      if(mode==='gpc') (navigator as any).globalPrivacyControl=true;
      if(mode==='google') b.local.setItem('docketstamp_google_measurement_denied_v1','1');
      if(mode==='marketing') b.local.setItem('docketstamp_marketing_consent_v1','denied');
      if(mode==='local-blocked') b.local.getItem=b.local.setItem=blocked;
      if(mode==='session-blocked') b.session.getItem=b.session.setItem=blocked;
      if(mode==='hub-write-blocked') {
        const write=b.session.setItem;
        b.session.setItem=(key,value)=>{if(key===IG_KEY)blocked();write(key,value)};
      }
      const sent:any[]=[];
      globalThis.fetch=async(_url,init)=>{sent.push(JSON.parse(String(init?.body)));return new Response('',{status:201})};
      const visit=()=>{
        adoptIgCapture();
        const result=captureCurrentAcquisition();
        emitBusinessEvent({eventName:'entry_viewed',entrySurface:'public_information',logicalKey:'session-entry'});
        return result;
      };
      installIgEarly(placementWords,['/letters',destination]);
      const hub=visit();
      assert.equal(hub.snapshot.currentSession,null,mode);
      assert(!b.local.data.has(FIRST_KEY),mode);
      b.tap();
      assert(!b.session.data.has(IG_KEY),mode);
      b.setLocation(destination,params('deposit_carousel'));
      const arrival=visit();
      assert.equal(arrival.snapshot.currentSession?.social?.landing,destination,mode);
      assert.deepEqual(arrival.rawClicks,[],mode);
      (navigator as any).onLine=true;
      await flushBusinessEventQueue();
      assert.deepEqual(sent.map(e=>e.eventName),['entry_viewed'],mode);
      assert.equal(sent[0].acquisitionV2.currentSession.social.content,'deposit_carousel',mode);
      assert.equal(sent[0].acquisitionV2.firstObserved.social.landing,destination,mode);
    }finally{globalThis.fetch=originalFetch;b.restore()}
  }
});
test('restricted hub fallback leaves separate campaigns and ordinary entries measurable without click IDs',()=>{
  const b=browser();try {
    (navigator as any).globalPrivacyControl=true;
    b.setLocation('/ig',params().replace('instagram','facebook')+'&gclid=synthetic-ad-id');
    adoptIgCapture();
    const first=captureCurrentAcquisition();
    assert.deepEqual(first.rawClicks,[]);
    assert.deepEqual(first.snapshot.currentSession?.clicks,[]);
    emitBusinessEvent({eventName:'entry_viewed',entrySurface:'public_information',logicalKey:'session-entry'});
    const rows=JSON.parse(b.session.getItem('docketstamp_business_events_v1')!);
    assert.equal(rows.length,1);
    assert.equal(rows[0].envelope.acquisitionV2.currentSession.social.source,'facebook');
    assert(!JSON.stringify(rows).includes('synthetic-ad-id'));
    b.setLocation('/ig',params());
    assert.equal(captureCurrentAcquisition().snapshot.currentSession?.sessionId,first.snapshot.currentSession?.sessionId);
  }finally{b.restore()}
});

test('accepted transaction deduplicates evidence and projection; reordered pin and click joins retain one visit',async()=>{
  const sid='sess_transaction_'+crypto.randomUUID();const s=state(sid);const snapshot=acq(s);
  const observations=[event('ig_hub_pinned',choice(2,'lease_tips'),'2026-12-09T06:00:01Z','pin_'+sid),event('ig_hub_selected',choice(2,'lease_tips'),'2026-12-09T06:00:00Z','click_'+sid),event('ig_hub_viewed',viewProps,at,'view_'+sid)];
  for(const ev of observations) {
    const input={...ev,sessionId:sid};
    assert.equal(await acceptBusinessEvent(input,{classification,acquisitionV2:snapshot}),'accepted');
    assert.equal(await acceptBusinessEvent(input,{classification,acquisitionV2:snapshot}),'duplicate');
  }
  const p=(await firestoreDb.collection('ig_hub_sessions_v1').doc(igProjectionId('local',sid)).get()).data() as IgProjection;
  assert.equal(resolvedIgContent(p),'lease_tips');assert.equal(p.firstViewAt,at);
  const input={...observations[2],sessionId:sid,safeProperties:{...viewProps,revision:'r2'}};
  assert.equal(await acceptBusinessEvent(input,{classification,acquisitionV2:snapshot}),'conflict');
  const entries=[{...event('entry_viewed',{},at,'entry_'+sid),sessionId:sid,classification,acquisitionV2:snapshot}];
  // Adapt only the mock's missing field-mask/getAll surface; production reads retain real Firestore APIs.
  const query = (q:any):any => new Proxy(q,{get(target,key){
    if(key==='select') return ()=>query(target);
    const v=target[key];if(typeof v!=='function')return v;
    return (...args:any[])=>{const result=v.apply(target,args);return ['where','orderBy','limit','startAfter'].includes(String(key))?query(result):result};
  }});
  const source={collection:(name:string)=>query(firestoreDb.collection(name)),getAll:async(...refs:any[])=>(await Promise.all(refs.filter(r=>typeof r.get==='function').map(r=>r.get()))).reverse()};
  const loaded=await loadIgSocial(range(),'local',entries,source as any);
  assert.equal(loaded.igProjections?.get(sid)?.pin?.content,'lease_tips');
  assert(!loaded.igFailure);assert(!loaded.igJoinFailure);
  const report=socialReport(range(),{...evidence(),...loaded,events:entries},reader,'local');
  assert.equal(report.rows[0].utm_content,'lease_tips');assert.equal(report.rows[0].sessions,1);
});
test('ingestion validates historical manifest, derives environment/classification and rejects unsupported properties',async()=>{
  const now=new Date().toISOString(),sid='sess_ingestion_'+crypto.randomUUID();
  await firestoreDb.collection('ig_hub_revisions_v1').doc('local_r19').set({revision:'r19',tiles:[{utm_content:'lease_tips',destination}],expiresAt:null});
  const request=async(props:any,ua='Browser')=>POST(new NextRequest('http://localhost/api/telemetry',{method:'POST',headers:{'content-type':'application/json','user-agent':ua,'x-forwarded-for':sid},body:JSON.stringify({
    ...event('ig_hub_selected',choice(),now,'evt_'+crypto.randomUUID()),sessionId:sid,environment:'production',classification:{primary:'customer'},safeProperties:props,acquisitionV2:acq({...state(sid),startedAt:Date.now()})})}));
  assert.equal((await request({...choice(1,'lease_tips'),revision:'r19'})).status,201);
  assert.equal((await request({...choice(1,'lease_tips'),revision:'r18'})).status,400);
  assert.equal((await request({...choice(1,'lease_tips'),revision:'r19',private:'name'})).status,400);
  assert.equal((await request({...choice(1,'lease_tips'),revision:'r19'},'HeadlessChrome')).status,201);
  const p=(await firestoreDb.collection('ig_hub_sessions_v1').doc(igProjectionId('local',sid)).get()).data()!;
  assert.equal(p.environment,'local');assert.equal(p.classification,'automated_test');
});

import { resolveHubEntry } from '../lib/stats/social-report';
import { acquisitionKey } from '../lib/acquisition';
test('isolated positive financial fixture reconciles one visit, draft, checkout and verified paid mailing', () => {
  const initial=acq();
  const chosen={...initial,currentSession:{...initial.currentSession!,social:{...(initial.currentSession!.social as any),content:'deposit_carousel'}}};
  let p=foldIgProjection(undefined,event(),'automated_test',initial)!;
  p=foldIgProjection(p,event('ig_hub_pinned',choice()),'automated_test',initial)!;
  const e=evidence();
  const entry={...event('entry_viewed',{}),environment:'production',classification:{primary:'customer'},acquisitionV2:initial};
  // Pure projection resolution is testable without enabling any production acquisition or ingestion.
  e.events.push(resolveHubEntry(entry,p));
  for(const eventName of ['draft_edit_started','checkout_viewed']) e.events.push({...entry,eventName,noticeId:jobs['security-deposit-letter'],acquisitionV2:chosen});
  e.orders.set('opaque-order',{environment:'production',noticeType:jobs['security-deposit-letter'],serviceLevel:'CERTIFIED',acquisitionV2:chosen,paymentFactId:'verified-capture'});
  e.facts.push({environment:'production',factId:'verified-capture',orderId:'opaque-order',kind:'capture',provider:'stripe',providerMode:'live',
    currency:'USD',amountMinor:1995,verification:'verified',classification:{primary:'customer'},effectiveAt:at});
  const report=socialReport(range(),e,reader,'production');
  const rows=report.rows.filter(r=>r.utm_content==='deposit_carousel');
  for(const metric of ['sessions','draft_starts','checkout_starts','paid_mailings'] as const) assert.equal(rows.reduce((sum,r)=>sum+Number(r[metric]),0),1,metric);
  assert.equal(report.coverage.tag_issues.conflicting_tags,0);
  assert.equal(report.first_touch_comparison.rows[0].utm_content,'bio_hub');
  assert.equal(acquisitionKey(initial.currentSession),acquisitionKey(chosen.currentSession),'executive channel attribution remains consistent');
  assert.equal(report.rows.reduce((n,r)=>n+Number(r.revenue_usd),0),19.95);
  assert.doesNotMatch(JSON.stringify(report),/opaque-order|sess_fixture|display_fixture|eventId/);
  const staging={...e,events:e.events.map(r=>({...r,environment:'local',classification})),facts:e.facts.map(r=>({...r,environment:'local',providerMode:'test'})),
    orders:new Map([...e.orders].map(([id,o])=>[id,{...o,environment:'local'}]))};
  const testReport=socialReport(range(),staging,reader,'local');
  assert.equal(testReport.rows.reduce((n,r)=>n+Number(r.excluded_test),0),1);
  assert.equal(testReport.rows.reduce((n,r)=>n+Number(r.paid_mailings),0),0);
});
test('conflicting sequence evidence converges even when higher selections arrive first; pin recovers credit without click',()=>{
  const observations=[event(),event('ig_hub_selected',choice(1),'2026-12-09T05:59:59.100Z','one'),
    event('ig_hub_selected',choice(1,'lease_tips'),'2026-12-09T05:59:59.100Z','two'),
    event('ig_hub_selected',choice(2,'warranty_guide'),'2026-12-09T05:59:59.200Z','three')];
  const fold=(rows:typeof observations)=>rows.reduce<IgProjection|undefined>((p,e)=>foldIgProjection(p,e,'automated_test',acq())!,undefined)!;
  const a=fold(observations),b=fold(observations.slice().reverse());
  assert.deepEqual(a,b);assert(a.inconsistent);assert.equal(resolvedIgContent(a),null);
});
test('cohort/report read failures keep positive evidence and financial facts; no-click provisional crosses DST',async()=>{
  for(const day of ['2026-03-08','2026-11-01']) {
    const r=range(day);const e=evidence();e.asOf=r.end+86400000-1;
    const report=socialReport(r,e,{igHubReliableSince:'2026-01-01T00:00:00Z'},'local');
    assert.equal(report.ig_hub[0].hub_no_click_provisional,true);
    e.asOf++;assert.equal(socialReport(r,e,{igHubReliableSince:'2026-01-01T00:00:00Z'},'local').ig_hub[0].hub_no_click_provisional,false);
  }
  const e={...evidence(),igEvents:[{...event(),classification}],igFailure:true,igJoinFailure:true};
  const report=socialReport(range(),e,reader,'local');
  assert.equal(report.ig_hub[0].hub_views,1);assert.equal(report.ig_hub[0].hub_no_click,null);
  assert.equal(report.coverage.sessions.status,'partial');assert.equal(report.coverage.orders.status,'complete');
  const q:any={where(){return this},orderBy(){return this},select(){return this},limit(){return this},async get(){throw Object.assign(new Error('private@example.org'),{code:9})}};
  const loaded=await loadIgSocial(range(),'local',[],{collection:()=>q} as any);
  assert(loaded.igFailure);assert(!loaded.financialFailure);
});
test('refresh and ordinary direct links never create a hub selection; new tags cannot reuse a consumed transition',()=>{
  const b=browser();try {
    installIgEarly(placementWords,['/letters',destination]);captureCurrentAcquisition();b.tap();
    b.setLocation(destination,params('deposit_carousel'));drainIgObservations();const first=captureCurrentAcquisition().snapshot.currentSession!;
    b.setLocation(destination,params('deposit_carousel'),'reload');assert.equal(captureCurrentAcquisition().snapshot.currentSession?.sessionId,first.sessionId);
    b.setLocation(destination,params('lease_tips'));const other=captureCurrentAcquisition().snapshot.currentSession!;
    assert.notEqual(other.sessionId,first.sessionId);assert.equal(other.social?.landing,destination);
    const rows=JSON.parse(b.session.getItem('docketstamp_business_events_v1')!);
    assert.equal(rows.filter((r:any)=>r.envelope.eventName==='ig_hub_selected').length,1);
    b.local.setItem('docketstamp_marketing_consent_v1','denied');
    emitBusinessEvent({eventName:'workspace_viewed'});
    const purged=JSON.parse(b.session.getItem('docketstamp_business_events_v1')!);
    assert.equal(purged.filter((r:any)=>r.envelope.eventName.startsWith('ig_hub_')).length,0);
  }finally{b.restore()}
});

import { flushBusinessEventQueue } from '../lib/admin-console/measurement/client';
test('accepted-but-lost response retries the same activation and ingestion converges without duplicate entry or pin',async()=>{
  const b=browser(), originalFetch=globalThis.fetch;
  try {
    await firestoreDb.collection('ig_hub_revisions_v1').doc('local_r1').set({revision:'r1',tiles:[{utm_content:'deposit_carousel',destination}],expiresAt:null});
    installIgEarly(placementWords,['/letters',destination]);b.tap();
    b.setLocation(destination,params('deposit_carousel'));drainIgObservations();captureCurrentAcquisition();
    emitBusinessEvent({eventName:'draft_edit_started',noticeId:jobs['security-deposit-letter']});
    emitBusinessEvent({eventName:'checkout_viewed',noticeId:jobs['security-deposit-letter']});
    const sid=getBusinessSessionId();const requests:string[]=[];const dispositions:string[]=[];
    globalThis.fetch=async(_url,init)=>{
      const body=String(init?.body);requests.push(body);
      const response=await POST(new NextRequest('http://localhost/api/telemetry',{method:'POST',headers:{'content-type':'application/json','user-agent':'Browser','x-forwarded-for':sid},body}));
      const result=await response.clone().json();dispositions.push(result.disposition);
      return requests.length===1?new Response('',{status:503}):response;
    };
    (navigator as any).onLine=true;await flushBusinessEventQueue();
    const pending=JSON.parse(b.session.getItem('docketstamp_business_events_v1')!);pending[0].nextAttemptAt=0;
    b.session.setItem('docketstamp_business_events_v1',JSON.stringify(pending));await flushBusinessEventQueue();
    assert.equal(requests[0],requests[1]);assert.equal(dispositions[0],'accepted');assert.equal(dispositions[1],'duplicate');
    assert.deepEqual(JSON.parse(b.session.getItem('docketstamp_business_events_v1')!),[]);
    const names=requests.slice(1).map(r=>JSON.parse(r).eventName);
    for(const name of ['ig_hub_viewed','ig_hub_selected','ig_hub_pinned','entry_viewed','draft_edit_started','checkout_viewed']) assert.equal(names.filter(n=>n===name).length,1,name);
    const p=(await firestoreDb.collection('ig_hub_sessions_v1').doc(igProjectionId('local',sid)).get()).data() as IgProjection;
    assert.equal(resolvedIgContent(p),'deposit_carousel');assert(!p.inconsistent);
    b.setLocation('/ig',params(),'back_forward');b.dispatch('pageshow',{persisted:true});drainIgObservations();
    assert.equal(JSON.parse(b.session.getItem('docketstamp_business_events_v1')!).filter((r:any)=>r.envelope.eventName==='entry_viewed').length,0,'Back cannot create another logical entry');
  }finally{globalThis.fetch=originalFetch;b.restore()}
});

test('SPA departure retires the listener and a genuine return records a new display without hydration replay',()=>{
  const b=browser();try {
    installIgEarly(placementWords,['/letters',destination]);adoptIgCapture();captureCurrentAcquisition();
    const first=JSON.parse(b.session.getItem(IG_KEY)!).displayId;
    b.setLocation('/privacy','','navigate',true);adoptIgCapture();assert.equal((window as any).__dsIg,undefined);
    b.setLocation('/ig',params(),'back_forward');adoptIgCapture();captureCurrentAcquisition();adoptIgCapture();
    const second=JSON.parse(b.session.getItem(IG_KEY)!).displayId;assert.notEqual(first,second);
    const rows=JSON.parse(b.session.getItem('docketstamp_business_events_v1')!);
    assert.equal(rows.filter((r:any)=>r.envelope.eventName==='ig_hub_viewed').length,2);
    assert.equal(rows.filter((r:any)=>r.envelope.eventName==='entry_viewed').length,1);
  }finally{b.restore()}
});

test('tap on an expired open hub follows ordinary tagged arrival without synthesizing a new hub view',()=>{
  const b=browser();try {
    installIgEarly(placementWords,['/letters',destination]);adoptIgCapture();captureCurrentAcquisition();
    b.session.setItem('docketstamp_session_activity_v2',String(Date.now()-1800001));
    b.tap();b.setLocation(destination,params('deposit_carousel'));drainIgObservations();
    assert.equal(captureCurrentAcquisition().snapshot.currentSession?.social?.landing,destination);
    const rows=JSON.parse(b.session.getItem('docketstamp_business_events_v1')!);
    assert.equal(rows.filter((r:any)=>r.envelope.eventName==='ig_hub_viewed').length,1);
  }finally{b.restore()}
});

test('prefixed creative names agree before hydration and at ingestion without expanding campaign vocabulary',()=>{
  for(const [content,accepted] of [['ds_certified',true],['re_deadline',true],['ds_20261208',false],['re_123',false],['ds_private_name',false]] as const){
    const b=browser();
    try {
      installIgEarly(placementWords,['/letters',destination]);
      b.tap(content);
      const selected=JSON.parse(b.session.getItem(IG_KEY)!).transition;
      assert.equal(!!selected,accepted,content);
      assert.equal(isPublicPlacement(content),accepted,content);
      if(accepted) {
        assert.equal(selected.content,content);
        assert.equal((socialTouch('/ig',new URLSearchParams(params(content))) as any).content,content);
        assert.notEqual((socialTouch('/ig',new URLSearchParams({utm_source:'instagram',utm_campaign:content})) as any).campaign,content);
      }
    } finally { b.restore(); }
  }
});

test('a proxy-safe automation signal can exclude hub traffic but never promote a bot or change a different campaign',async()=>{
  const now=new Date().toISOString();
  for(const [agent,hint,landing,expected] of [
    ['Google','1','/ig','suspected_bot'],['HeadlessChrome','0','/ig','suspected_bot'],
    ['Google','0','/ig','automated_test'],['Google','1','/letters','automated_test']
  ]){
    const sessionId='sess_'+crypto.randomUUID(),eventId='evt_'+crypto.randomUUID();
    const acquisitionV2=acq({...state(sessionId),startedAt:Date.now()});
    acquisitionV2.currentSession!.social!.landing=landing;
    const res=await POST(new NextRequest('http://localhost/api/telemetry',{method:'POST',headers:{
      'content-type':'application/json','x-forwarded-for':sessionId,'user-agent':agent,'x-ds-ig-automation':hint
    },body:JSON.stringify({...event('entry_viewed',{},now,eventId),sessionId,acquisitionV2})}));
    assert.equal(res.status,201);
    assert.equal((await firestoreDb.collection('business_events_v1').doc(eventId).get()).data()?.classification.primary,expected);
  }
});
