import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRange, socialReport, type Evidence } from '../lib/stats/social-report';
import { foldIgProjection } from '../lib/social/ig-projection';
import { socialTouch } from '../lib/stats/social-touch';

// Offline, in-memory evidence only. No credentials, SDKs, provider calls or production writes.
test('one selection gets one visit, edit, checkout and reconciled mailing across the landing/template split',()=>{
  const environment='production', sessionId='fixture', occurredAt='2026-12-08T15:00:00.000Z';
  const noticeId='security-deposit-accounting-request';
  const range=parseRange(new URLSearchParams('since=2026-12-08&until=2026-12-08'))!;
  const touch=(content:string)=>({source:'instagram' as const,medium:'social' as const,sessionId,touchId:'touch_fixture',
    entrySurface:'public_information' as const,evidence:'campaign_parameters' as const,observedAt:occurredAt,clicks:[],issues:[],
    social:socialTouch('/ig',new URLSearchParams({utm_source:'instagram',utm_medium:'organic_social',utm_campaign:'docketstamp_launch',utm_content:content}))});
  const initial=touch('bio_hub'), chosen=touch('deposit_carousel');
  const acq=(currentSession=initial)=>({firstObserved:initial,currentSession,persistence:'session_only' as const,schemaVersion:2 as const,missingReasons:[]});
  const base={sessionId,environment,occurredAt,emitter:'client',classification:{primary:'customer'}};
  const view={displayId:'display_fixture',revision:'r1',arrival:'eligible',sequence:0};
  const selected={...view,sequence:1,content:'deposit_carousel',destination:'/send/security-deposit-letter',kind:'tile',navigation:'same_tab'};
  const hub=['ig_hub_viewed','ig_hub_selected','ig_hub_pinned'].map((eventName,i)=>({
    ...base,eventName,eventId:eventName,safeProperties:i?selected:view}));
  const projection=hub.reduce<ReturnType<typeof foldIgProjection>>((p,e)=>foldIgProjection(p??undefined,e,'customer',acq()),null)!;
  const evidence:Evidence={igCohorts:[projection],igProjections:new Map([[sessionId,projection]]),igEvents:hub,
    events:['entry_viewed','draft_edit_started','checkout_viewed'].map((eventName,i)=>({
      ...base,eventName,noticeId:i?noticeId:undefined,acquisitionV2:acq(i?chosen:initial)})),
    orders:new Map([['fixture',{environment,acquisitionV2:acq(chosen),noticeType:noticeId,serviceLevel:'CERTIFIED'}]]),
    facts:[{...base,orderId:'fixture',effectiveAt:occurredAt,verification:'verified',kind:'capture',provider:'stripe',
      providerMode:'live',currency:'USD',amountMinor:1995,factId:'fixture'}],overrides:new Map(),free:[],reconciledThrough:occurredAt};
  const since='2026-12-01T00:00:00.000Z';
  const result=socialReport(range,evidence,{reliableSince:since,igHubReliableSince:since},environment,true);
  assert.equal(result.rows.length,2);
  assert(result.rows.every(r=>r.utm_content==='deposit_carousel'&&r.landing_page==='/ig'));
  for(const key of ['sessions','draft_starts','checkout_starts','paid_mailings'] as const)
    assert.equal(result.rows.reduce((n,r)=>n+Number(r[key]),0),1,key);
  assert.equal(result.first_touch_comparison.rows[0].utm_content,'bio_hub');
  assert.equal(result.coverage.tag_issues.conflicting_tags,0);
  assert.equal(result.ig_hub[0].tile_clicks?.deposit_carousel,1);
  assert.equal(result.ig_hub[0].hub_no_click,0);
});
