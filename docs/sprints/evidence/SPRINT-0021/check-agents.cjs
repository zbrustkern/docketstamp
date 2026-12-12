const assert = require('node:assert/strict');
const origin='https://staging.docketstamp.com';
const headers={'Content-Type':'application/json','Accept':'application/json, text/event-stream'};
const rpc=async (name,args={})=>{
 const res=await fetch(origin+'/api/mcp',{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})});
 assert(res.ok,String(res.status));
 const {result}=await res.json();
 return JSON.parse(result.content[0].text);
};
(async()=>{
 const jobs=await rpc('list_docket_notices');
 const spec=await (await fetch(origin+'/.well-known/openapi.json')).json();
 const guide=await (await fetch(origin+'/llms.txt')).text();
 assert.equal(jobs.length,8);
 assert.deepEqual(spec['x-public-jobs'].map(j=>j.noticeSlug).sort(),jobs.map(j=>j.slug).sort());
 for(const job of jobs) {
  assert(guide.includes('Slug: '+job.slug));
  const keys=job.category==='tenant'?['consumerResidenceState','propertyState']:['consumerResidenceState'];
  assert.deepEqual(job.requiredLocationFields,keys);
  for(const key of keys) {
   const states=job.allowedLocationValues[key];
   assert(states.length===48 && states.includes('DC') && !states.some(code=>['AZ','CA','NC'].includes(code)));
  }
 }
 console.log('MCP, OpenAPI and llms.txt agree on eight offers');
 for (const [state,property,code,slug] of [['CA','TX'],['TX','AZ'],['NC'],[undefined,'TX','LOCATION_REQUIRED'],['TX',undefined,'TEMPLATE_UNAVAILABLE','fcra-credit-bureau-written-dispute-letter']]){
  const input={noticeSlug:slug||'security-deposit-accounting-request',sender:{name:'Alex Example',addressLine1:'123 Example Street',city:'Austin',state:'TX',zip:'78701'},fieldValues:{consumerResidenceState:state,propertyState:property}};
  const res=await fetch(origin+'/api/docket/stage',{method:'POST',headers,body:JSON.stringify(input)});
  assert.equal(res.status,403);
  const denied=await res.json();
  assert.equal(denied.code,code||'LOCATION_UNAVAILABLE');
  assert.deepEqual(Object.keys(denied).sort(),['code','details','error']);
  for(const name of ['preview_docket_notice','stage_certified_notice'])assert.deepEqual(await rpc(name,input),denied);
  console.log(state,property,denied.code,'REST and MCP denied as expected');
 }
})().catch(err=>{console.error(err.message.slice(0,180));process.exitCode=1});
