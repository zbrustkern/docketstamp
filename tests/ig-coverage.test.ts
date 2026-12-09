import { test } from 'node:test';
import assert from 'node:assert/strict';
import { igProjectionId, type IgProjection } from '../lib/social/ig-projection';
import { isHubEntry, parseRange, socialReport, type RecordData } from '../lib/stats/social-report';
import { loadIgSocial } from '../lib/stats/social-source';

const range = parseRange(new URLSearchParams('since=2026-12-08&until=2026-12-09'))!;
const since = '2026-12-01T00:00:00Z';
const reader = { reliableSince: since, igHubReliableSince: since };
const at = '2026-12-08T18:00:00.000Z';
const entry = (sessionId: string, tag = {}, overrides = {}) => ({
  eventId: 'event_' + sessionId, sessionId, environment: 'local', eventName: 'entry_viewed', occurredAt: at,
  emitter: 'client', classification: { primary: 'automated_test' },
  acquisitionV2: { currentSession: { social: {
    state: 'tagged', landing: '/ig', source: 'instagram', medium: 'organic_social',
    campaign: 'docketstamp_launch', content: 'bio_hub', ...tag,
  } } }, ...overrides,
});
const projection: IgProjection = {
  environment: 'local', classification: 'automated_test', eligible: true, inconsistent: false,
  firstViewAt: at, firstSelectionAt: at, lastActivityAt: at, pin: null,
  selection: { eventId: 'choice', displayId: 'display_fixture', sequence: 1, revision: 'r1', occurredAt: at,
    arrival: 'eligible', navigation: 'same_tab', kind: 'tile', destination: '/send/security-deposit-letter', content: 'deposit_carousel' },
};
async function read(events: RecordData[], data = new Map<string,IgProjection>(), failure?: 'exception' | 'incomplete') {
  const ids: string[] = [];
  const query = {
    where() { return this; }, orderBy() { return this; }, select() { return this; }, limit() { return this; },
    async get() { return { size: 0, docs: [] }; }, doc(id: string) { return { id }; },
  };
  const source = {
    collection: () => query,
    getAll: async (...refs: {id?:string}[]) => {
      if (failure === 'exception') throw Object.assign(new Error('unavailable'), { code: 14 });
      if (failure === 'incomplete') return [];
      return refs.flatMap(({id}) => {
        if (!id) return [];
        ids.push(id);
        return [{ id, exists: data.has(id), data: () => data.get(id) }];
      }).reverse();
    },
  };
  const loaded = await loadIgSocial(range,'local',events,source as any);
  const report = socialReport(range,{ events,facts:[],free:[],orders:new Map(),overrides:new Map(),
    reconciledThrough:null,...loaded },reader,'local');
  return { ids, loaded, report };
}
test('join skips bots, other environments, other sources and non-hub arrivals before reading', async () => {
  const events = [
    entry('bot',{}, { classification:{primary:'suspected_bot'} }), entry('bare',{state:'no_utm'}),
    entry('other',{source:'facebook'}), entry('paid',{medium:'paid_social'}), entry('other_campaign',{campaign:'other'}),
    entry('conflict',{conflict:true}), entry('direct',{content:'deposit_carousel'}), entry('wrong_path',{landing:'/letters'}),
    entry('server',{}, {emitter:'server'}), entry('wrong_env',{}, {environment:'staging'}),
    entry('other_event',{}, {eventName:'draft_edit_started'}), entry('past',{}, {occurredAt:since}),
  ];
  const { ids, report } = await read(events);
  assert.deepEqual(ids,[]);
  assert.equal(report.coverage.sessions.status,'complete');
  assert.equal(report.coverage.ig_hub.issues.missing_projections,0);
  const customer = entry('paid_customer',{}, {environment:'production',classification:{primary:'customer'}});
  assert(isHubEntry(customer,'production'));
  assert(!isHubEntry({...customer,classification:{primary:'suspected_bot'}},'production'));
  assert(!isHubEntry({...customer,classification:{primary:'automated_test'}},'production'));
});
test('missing and inconsistent projections preserve original credit without invalidating healthy sessions', async () => {
  const key = (id:string) => igProjectionId('local',id);
  const data = new Map([
    [key('good'),projection], [key('wrong_env'),{...projection,environment:'production'}],
    [key('wrong_class'),{...projection,classification:'suspected_bot'}],
    [key('stale'),{...projection,lastActivityAt:since,firstViewAt:since,firstSelectionAt:since}],
    [key('conflict'),{...projection,inconsistent:true}], [key('other'),{...projection,eligible:false}],
  ]);
  const { ids, report } = await read(['good','missing','missing','wrong_env','wrong_class','conflict','other','stale'].map(id=>entry(id)),data);
  assert.equal(ids.length,7);
  assert.equal(report.coverage.ig_hub.issues.missing_projections,1);
  assert.equal(report.coverage.ig_hub.issues.invalid_projections,5);
  assert.equal(report.coverage.sessions.status,'complete');
  assert.equal(report.coverage.orders.status,'complete');
  assert.equal(report.rows.find(r=>r.utm_content==='deposit_carousel')?.sessions,1);
  assert.equal(report.rows.find(r=>r.utm_content==='bio_hub')?.sessions,6);
  assert.doesNotMatch(JSON.stringify(report),/wrong_env|wrong_class|display_fixture/);
});
test('exceptions, incomplete responses and read limits remain visible without losing entries or order coverage',async()=>{
  for (const failure of ['exception','incomplete','limit'] as const) {
    const events = failure === 'limit' ? Array.from({length:12001},(_,i)=>entry('large_'+i)) : [entry('failed')];
    const { loaded, report, ids } = await read(events,new Map(),failure === 'limit' ? undefined : failure);
    assert.equal(ids.length,0);
    assert.equal(loaded.igJoinFailure,true);
    assert.equal(report.coverage.sessions.status,'partial');
    assert.equal(report.coverage.sessions.gaps[0].reason,'ig_join_unavailable');
    assert.equal(report.coverage.ig_hub.issues.missing_projections,null);
    assert.equal(report.coverage.orders.status,'complete');
    assert.equal(report.rows[0].sessions,events.length);
  }
});
