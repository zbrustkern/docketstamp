import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes,createHash } from 'node:crypto';
import sharp from 'sharp';
import { firestoreDb as db } from '../lib/firebase-admin';
import { handleHub, validSelection, publishedImage, parseList, allowedPaths } from '../lib/social/ig-hub';
import { socialHandler } from '../lib/stats/social-handler';

const key=randomBytes(32).toString('base64url'), reader=randomBytes(32).toString('base64url');
const config=(k:string)=>({enabled:true,keySha256:createHash('sha256').update(k).digest('hex')});
const api='https://example.org/api/social/ig-hub';
const call=(method='GET',data?:any,etag?:string,token=key,env='local',mime='application/json')=>
  handleHub(env,new Request(api,{method,headers:{Authorization:'Bearer '+token,'content-type':mime,
    ...(etag?{'If-Match':etag}:{})},body:Buffer.isBuffer(data)?new Uint8Array(data):JSON.stringify(data)}),method==='POST');
const sample={title:'Moved out. Still no deposit?',image:'a'.repeat(32),posted_at:'2026-12-08',
  utm_content:'deposit_carousel',destination:'/send/security-deposit-letter'};
test('closed publication schema, policy and privacy',()=>{
  const paths=new Set([sample.destination,'/letters']);
  const list=(changes={})=>parseList({tiles:[{...sample,...changes}]},paths);
  assert.equal(list().length,1);
  for(const destination of ['//evil.test','/api/stats/social','/letters?stage=a','/letters#hash','/send/../letters','/send/%2e','/\\evil','https://example.org/letters'])
    assert.throws(()=>list({destination}));
  for(const utm_content of ['bio_hub','bio_hub_deposit','bio_hub_letters','other','private_person','order_23456','planet_fitness','a--b','DEPOSIT','post_20260230_01'])
    assert.throws(()=>list({utm_content}));
  for(const title of ['<script>','test@example.org','312-555-0123','Planet Fitness','Guaranteed refund','x'.repeat(61),' '])
    assert.throws(()=>list({title}));
  for(const utm_content of ['post_20261208_02','certified_mail_reel','deposit_deadline_carousel','ds_certified','re_deadline']) list({utm_content});
  for(const utm_content of ['ds_20261208','re_123','ds_private_name']) assert.throws(()=>list({utm_content}));
  for(const title of ['How USPS tracking works','USPS tracking explained!','How to track your order','What is a docket?']) list({title});
  for(const title of ['How USPS tracking works #AB123','Order ABC123','USPS tracking 9400 1234 5678','Tracking explained: Jane Smith','Docket XY-19'])
    assert.throws(()=>list({title}));
  assert.throws(()=>list({posted_at:'2026-02-30'}));
  assert.throws(()=>list({secret:1}));
  assert.throws(()=>parseList({tiles:[sample,sample]},paths));
  assert.throws(()=>parseList({tiles:[sample]},allowedPaths([])));
});
test('authenticated conditional publication, immutable bytes, retries and retention',async()=>{
  const pub=db.collection('ig_hub_publishers_v1').doc('local');
  await pub.set(config(key));
  await db.collection('social_readers_v1').doc('local').set(config(reader));
  const stats=socialHandler('local',async()=>config(reader),async()=>{throw Error('must not read');});
  assert.equal((await stats(new Request(api,{headers:{Authorization:'Bearer '+key}}))).status,401);
  for (const method of ['GET','POST','PUT']) {
    for (const token of [reader,'']) assert.equal((await call(method,undefined,undefined,token)).status,401);
    assert.equal((await call(method,undefined,undefined,key,'staging')).status,401);
    assert.equal((await call(method,undefined,undefined,key,'production')).status,401);
  }
  const start=await call();
  assert.equal(start.headers.get('etag'),'"0"');
  assert.deepEqual(await start.json(),{tiles:[]});
  const upload=(b:Buffer,mime='image/jpeg')=>call('POST',b,undefined,key,'local',mime);
  assert.equal((await upload(Buffer.alloc(2000001))).status,413);
  assert.equal((await upload(Buffer.from('invalid'))).status,400);
  assert.equal((await upload(Buffer.from('<svg/>'),'image/svg+xml')).status,415);
  const jpg=await sharp({create:{width:850,height:500,channels:3,background:'#0284C7'}}).jpeg().withMetadata().toBuffer();
  assert.equal((await upload(jpg,'image/png')).status,400);
  const image=(await (await upload(jpg)).json()).image;
  assert.match(image,/^[a-f0-9]{32}$/);
  assert.equal(await publishedImage('local',image),null);
  const first={...sample,image};
  const put=(tiles:any[],etag?:string)=>call('PUT',{tiles},etag);
  assert.equal((await call('PUT',{tiles:[first],padding:'x'.repeat(65536)},'"0"')).status,413);
  assert.equal((await put([first])).status,428);
  const pair=await Promise.all([put([first],'"0"'),put([first],'"0"')]);
  assert.deepEqual(pair.map(p=>p.status).sort(),[200,412]);
  const meta=await sharp((await publishedImage('local',image))!).metadata();
  assert.deepEqual([meta.width,meta.height,meta.format,meta.exif],[600,600,'webp',undefined]);
  for (const tiles of [[],[sample],[{...first,destination:'//evil'}],[{...first,utm_content:'bio_hub'}]]) {
    assert.equal((await put(tiles,'"1"')).status,400);
    assert.deepEqual(await (await call()).json(),{tiles:[first]});
  }
  const bad=await put([{...first,utm_content:'example_person'}],'"1"');
  assert.deepEqual(await bad.json(),{error:'unsupported_placement',index:0,suggested:'post_20261208_01'});
  const nine=Array.from({length:9},(_,i)=>({...first,utm_content:'post_20261208_0'+(i+1)}));
  assert.equal((await put(nine,'"1"')).status,200);
  assert.equal((await put([first],'"2"')).status,409);
  assert.equal((await put(nine.slice(0,1),'"2"')).status,200);
  const saved=(await db.collection('ig_hub_v1').doc('local').get()).data()!;
  assert.deepEqual(saved.previous,{revision:'r2',tiles:nine});
  const now=Date.now;
  try {
    Date.now=()=>now()+23*3600000;
    assert(await validSelection('local','r1','tile',first.utm_content,first.destination));
    Date.now=()=>now()+49*3600000;
    assert(!await validSelection('local','r1','tile',first.utm_content,first.destination));
    assert(!await validSelection('local','r1','button','bio_hub_letters','/letters'));
    assert(await validSelection('local','r2','tile',nine[8].utm_content,first.destination));
    assert(await publishedImage('local',image));
  } finally { Date.now=now; }
  assert(await validSelection('local','r1','tile',first.utm_content,first.destination));
  for (const revision of ['r0','r1','r3'])
    assert(await validSelection('local',revision,'button','bio_hub_letters','/letters'));
  assert(!await validSelection('local','r4','button','bio_hub_letters','/letters'));
  assert(!await validSelection('local','r1','button','bio_hub_letters',first.destination));
  assert(!await validSelection('local','r1','tile',first.utm_content,'/letters'));
  assert(!await validSelection('staging','r1','tile',first.utm_content,first.destination));
  assert(await publishedImage('local',image));
  // A 4:5 carousel should keep its stamp and footer inside the square.
  const strip = {create:{width:400,height:30,channels:3 as const,background:'#ff0000'}};
  const portrait = await sharp({create:{width:400,height:500,channels:3,background:'#ffffff'}})
    .composite([{input:strip,top:0,left:0},{input:strip,top:470,left:0}]).jpeg().withMetadata().toBuffer();
  const portraitId = (await (await upload(portrait)).json()).image;
  assert.equal((await put([{...nine[0],image:portraitId}],'"3"')).status,200);
  const rendered=sharp((await publishedImage('local',portraitId))!);
  const {data,info}=await rendered.removeAlpha().raw().toBuffer({resolveWithObject:true});
  assert.deepEqual([info.width,info.height,info.channels],[600,600,3]);
  for (const y of [10,589]) {
    const offset=(y*600+300)*3;
    assert(data[offset]>220 && data[offset+1]<40,'edge strip must survive resizing');
  }
  assert(data[(300*600+10)*3]<40,'navy side margin');
  await pub.set(config(reader));
  assert.equal((await call('GET',undefined,undefined,reader)).status,401);
  await pub.set({...config(key),enabled:false});
  assert.equal((await call()).status,401);
});

test('production and staging have isolated publishers and respect the emergency switch',async()=>{
  const previous=process.env.IG_HUB_DISABLED;
  const prod=randomBytes(32).toString('base64url');
  const stage=randomBytes(32).toString('base64url');
  const live=db.collection('ig_hub_publishers_v1').doc('production');
  const testPub=db.collection('ig_hub_publishers_v1').doc('staging');
  const {isFirestoreMock}=await import('../lib/firebase-admin');
  assert(isFirestoreMock && process.env.MOCK_FIRESTORE_MEMORY_ONLY==='true');
  await live.set(config(prod));await testPub.set(config(stage));
  try {
    delete process.env.IG_HUB_DISABLED;
    for(const [env,yes,no] of [['production',prod,stage],['staging',stage,prod]]){
      assert.equal((await call('GET',undefined,undefined,yes,env)).status,200);
      for(const method of ['GET','PUT','POST'])
        assert.equal((await call(method,undefined,undefined,no,env)).status,401);
    }
    process.env.IG_HUB_DISABLED='true';
    assert.equal((await call('GET',undefined,undefined,prod,'production')).status,404);
    assert.equal((await call('GET',undefined,undefined,stage,'staging')).status,404);
    assert.equal((await call('GET',undefined,undefined,prod,'unknown')).status,404);
  } finally {
    if(previous===undefined) delete process.env.IG_HUB_DISABLED; else process.env.IG_HUB_DISABLED=previous;
  }
});
