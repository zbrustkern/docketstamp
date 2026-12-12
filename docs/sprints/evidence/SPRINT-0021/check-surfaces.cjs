// Read-only acceptance for both hosts after promotion. Never sends user inputs.
const assert = require('node:assert/strict');
const env = process.argv[2];
assert(['production','staging'].includes(env));
const prod = env==='production';
const base=prod?'https://docketstamp.com':'https://staging.docketstamp.com';
async function read(path){
  const r=await fetch(base+path,{redirect:'error',signal:AbortSignal.timeout(20000)});
  assert.equal(r.status,200,path);
  return r;
}
(async()=>{
  const p=await (await read('/api/docket/availability')).json();
  const templates=p.templates.filter(t=>t.available);
  assert.equal(templates.length,8);
  assert.equal(templates.filter(t=>t.requiresProperty).length,3);
  assert(!templates.some(t=>t.slug==='credit-report-dispute-request'));
  for(const t of templates){
    assert(t.requiresResidence);
    for(const rules of [t.residenceRules,...(t.requiresProperty?[t.propertyRules]:[])]) {
      assert.deepEqual(rules.filter(r=>r.mode!=='all'),[{mode:'blocklist',states:['AZ','CA','NC']}]);
    }
  }
  const poppy=await (await read('/.well-known/poppy.json')).json();
  assert.deepEqual(poppy,{protocol_version:'1.0',organization:{name:'DocketStamp',domain:new URL(base).hostname},web:{}});
  const routes=['/','/terms','/disclaimer','/ig','/letters','/send/security-deposit-letter','/send/arbitration-opt-out-letter','/send/credit-bureau-dispute-letter','/admin'];
  await Promise.all(routes.map(async path=>{
    const res=await read(path), body=(await res.text()).split('<script').join('\n<script').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
    const credit=path.endsWith('/credit-bureau-dispute-letter');
    if(path==='/'){
      const proof=body.includes('name="google-site-verification" content="aumAiUdkbXWnLrh619aqp-oNF_mi5CBNb0Wt1FJqs7c"');
      assert.equal(proof,prod&&process.argv[3]==='verified-host','Search Console tag scope');
    }
    if(path==='/ig')assert.equal((body.match(/data-ig-kind="button"/g)||[]).length,2);
    if(path.startsWith('/send/')){
      assert.equal(body.includes('Start my letter'),!credit);
      if(prod && !credit){
        assert(!/noindex/i.test(res.headers.get('x-robots-tag')||''));
        assert(!/<meta name="robots" content="[^"]*noindex/.test(body));
        assert(body.includes('rel="canonical" href="'+base+path+'"'));
      }
    }
    if(!credit && path!=='/admin'&&path!=='/')assert(body.includes('47 states and Washington, D.C.'),path);
    if(!prod)assert.match(res.headers.get('x-robots-tag')||'',/noindex/);
  }));
  console.log(new Date().toISOString(),env,'PASS',routes.length,'routes, availability revision',p.revision,'8 active, 3 tenant, Poppy website-only, verification tag scope');
})().catch(e=>{console.error(e.name,e.message.slice(0,140));process.exitCode=1});
