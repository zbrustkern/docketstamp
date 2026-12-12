const assert = require('node:assert/strict');
const origin = process.argv[2]==='production' ? 'https://docketstamp.com' : 'https://staging.docketstamp.com';
const headers={'Content-Type':'application/json','Accept':'application/json, text/event-stream'};
const rpc=async (name,args={})=>{
 assert.equal(name,'list_docket_notices');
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

 assert(!jobs.some(j=>j.slug==='credit-report-dispute-request'));
 const sitemap=await (await fetch(origin+'/sitemap.xml')).text();
 for(const job of jobs)assert(sitemap.includes('/notices/'+job.slug+'</loc>'));
 assert.equal((sitemap.match(/<loc>[^<]+\/send\//g)||[]).length,8);
 assert.equal((sitemap.match(/<loc>[^<]+\/notices\//g)||[]).length,8);
 const poppy=await (await fetch(origin+'/.well-known/poppy.json')).json();
 console.log(origin,'sitemap: 8 send and 8 notice URLs; Poppy discovery',Object.keys(poppy),'versions',poppy.supported_versions?.length??0,'extensions',Object.keys(poppy.extensions||{}).length);
})().catch(err=>{console.error(err.message.slice(0,180));process.exitCode=1});
