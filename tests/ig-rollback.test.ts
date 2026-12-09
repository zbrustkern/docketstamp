import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { firestoreDb as db, isFirestoreMock } from '../lib/firebase-admin';
import { assertRollbackTarget, rollbackPrevious } from '../lib/social/ig-rollback';
import { getPolicyDocument } from '../lib/template-policy-store';

const options = {environment:'staging', project:'docketstamp-staging', expectedRevision:'r3'};
const ref = (c:string, id='') => db.collection('ig_hub_'+c+'_v1').doc('staging'+(id?'_'+id:''));
const tile = (n:number) => ({title:'Deposit checklist',utm_content:`post_20261208_0${n}`,posted_at:'2026-12-08',image:String(n).repeat(32),destination:'/send/security-deposit-letter'});
const old = {revision:'r2',tiles:[tile(2)]}, current = {revision:'r3',tiles:[tile(3)]};
async function seed() {
  assert(isFirestoreMock && process.env.MOCK_FIRESTORE_MEMORY_ONLY === 'true' && process.env.NODE_ENV === 'test',
    'Rollback fixtures require an isolated in-memory datastore');
  process.env.ENVIRONMENT='staging';
  process.env.FIREBASE_PROJECT_ID='docketstamp-staging';
  Object.defineProperty(db,'projectId',{value:'docketstamp-staging',configurable:true});
  await db.collection('ig_hub_v1').doc('staging').set({...current,previous:old});
  for(const m of [old,current]) {
    await ref('revisions',m.revision).set({...m,expiresAt:null});
    await ref('codes',m.tiles[0].utm_content).set({firstRevision:m.revision});
    const payload=(await sharp({create:{width:600,height:600,channels:3,background:'#0284C7'}}).webp().toBuffer()).toString('base64');
    await ref('assets',m.tiles[0].image).set({payload,published:true,expiresAt:null});
  }
  await ref('revisions','r4').delete();
  await db.collection('template_availability_v1').doc('policy_staging').delete();
}
async function snapshot() {
  const names=['ig_hub_v1','ig_hub_revisions_v1','ig_hub_assets_v1','ig_hub_codes_v1'];
  return Promise.all(names.map(async name=>(await db.collection(name).get()).docs.map(d=>[d.id,d.data()])));
}
test('trusted target rejects mismatches and requires an explicit production runtime',()=>{
  const env={ENVIRONMENT:'staging',FIREBASE_PROJECT_ID:'docketstamp-staging'};
  assert.doesNotThrow(()=>assertRollbackTarget('staging','docketstamp-staging',env));
  for(const changes of [{ENVIRONMENT:'production'},{FIREBASE_PROJECT_ID:'docketstamp'},{GOOGLE_CLOUD_PROJECT:'docketstamp'},{FIREBASE_CONFIG:'{}'},{FIRESTORE_EMULATOR_HOST:'localhost'},{NEXT_PUBLIC_APP_URL:'https://docketstamp.com'}])
    assert.throws(()=>assertRollbackTarget('staging','docketstamp-staging',{...env,...changes}));
  assert.throws(()=>assertRollbackTarget('production','docketstamp',env));
  const live={NODE_ENV:'production',ENVIRONMENT:'production',FIREBASE_PROJECT_ID:'docketstamp',GOOGLE_CLOUD_PROJECT:'docketstamp'};
  assert.doesNotThrow(()=>assertRollbackTarget('production','docketstamp',live));
  for (const changes of [{NODE_ENV:'test'},{FIREBASE_PROJECT_ID:'docketstamp-staging'},{NEXT_PUBLIC_ENVIRONMENT:'staging'},
    {GOOGLE_CLOUD_PROJECT:'docketstamp-staging'},{NEXT_PUBLIC_APP_URL:'https://staging.docketstamp.com'}])
    assert.throws(()=>assertRollbackTarget('production','docketstamp',{...live,...changes}));
  assert.throws(()=>assertRollbackTarget('staging','docketstamp-staging',{}));
});
test('dry run is immutable; apply restores exact retired tiles under fresh revision and atomic TTL protection',async()=>{
  await seed();const before=await snapshot();
  assert.equal((await rollbackPrevious(db,options)).mode,'dry-run');
  assert.deepEqual(await snapshot(),before);
  const result=await rollbackPrevious(db,{...options,apply:true});
  assert.deepEqual((await db.collection('ig_hub_v1').doc('staging').get()).data(),{revision:'r4',tiles:old.tiles,previous:current});
  assert.equal((await ref('revisions','r4').get()).data()?.expiresAt,null);
  assert.equal((await ref('revisions','r3').get()).data()?.expiresAt,null);
  assert(Date.parse(String((await ref('revisions','r2').get()).data()?.expiresAt))>=Date.now()+47.99*3600000);
  for(const t of [...old.tiles,...current.tiles]) assert.equal((await ref('assets',t.image).get()).data()?.expiresAt,null);
  assert.equal((await ref('codes',old.tiles[0].utm_content).get()).data()?.firstRevision,'r2');
  assert.doesNotMatch(JSON.stringify(result),/Deposit|post_|payload|image|title/);
  await assert.rejects(rollbackPrevious(db,{...options,apply:true}),/stale_revision/);
});
test('invalid provenance, missing protection, policy denial and stale revisions leave all data unchanged',async()=>{
  const cases=[
    async()=>{options.expectedRevision='r1'},
    async()=>{await ref('revisions','r2').update({tiles:[tile(1)]})},
    async()=>{await ref('revisions','r2').update({expiresAt:new Date(Date.now()+3600000)})},
    async()=>{await db.collection('ig_hub_v1').doc('staging').update({previous:{revision:'r0',tiles:[]}})},
    async()=>{await ref('assets',tile(2).image).delete()},
    async()=>{await ref('assets',tile(2).image).update({published:false})},
    async()=>{await ref('assets',tile(2).image).update({expiresAt:new Date(Date.now()-1)})},
    async()=>{await ref('codes',tile(2).utm_content).delete()},
    async()=>{await ref('codes',tile(2).utm_content).update({firstRevision:'r3'})},
    async()=>{const p=await getPolicyDocument();await db.collection('template_availability_v1').doc('policy_staging').set({...p,revision:1,global:{...p.global,enabled:false}})},
    async()=>{await db.collection('template_availability_v1').doc('policy_staging').set({revision:1})},
  ];
  for(const corrupt of cases) {
    await seed();options.expectedRevision='r3';await corrupt();const before=await snapshot();
    await assert.rejects(rollbackPrevious(db,{...options,apply:true}));assert.deepEqual(await snapshot(),before);
  }
  options.expectedRevision='r3';
});
test('competing operators yield one commit and one stale refusal',async()=>{
  await seed();const results=await Promise.allSettled([rollbackPrevious(db,{...options,apply:true}),rollbackPrevious(db,{...options,apply:true})]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.filter(r=>r.status==='rejected').length,1);
});

test('transaction failure does not leave partial head, history, reservations or TTL writes',async()=>{
  await seed();const before=await snapshot();const original=db.runTransaction.bind(db);
  db.runTransaction=((callback:any)=>original(async tx=>{await callback(tx);throw Error('simulated_commit_failure')})) as typeof db.runTransaction;
  try { await assert.rejects(rollbackPrevious(db,{...options,apply:true}),/simulated_commit_failure/); }
  finally { db.runTransaction=original; }
  assert.deepEqual(await snapshot(),before);
});
