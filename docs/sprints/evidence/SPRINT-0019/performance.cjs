// Run from the repository root. Synthetic, isolated Chrome profiles on staging only.
const {chromium}=require(process.cwd()+'/node_modules/playwright');
const assert=require('node:assert/strict');
const url='https://staging.docketstamp.com/ig?utm_source=instagram&utm_medium=organic_social&utm_campaign=docketstamp_launch&utm_content=bio_hub';
(async()=>{
 const b=await chromium.launch({channel:'chrome'});
 const runs=[];
 try {
  for(let i=0;i<5;i++){
   const c=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2,serviceWorkers:'block'});
   const p=await c.newPage(),cdp=await c.newCDPSession(p);
   await cdp.send('Network.enable');
   await cdp.send('Network.setCacheDisabled',{cacheDisabled:true});
   await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:80,downloadThroughput:1250000,uploadThroughput:625000,connectionType:'cellular4g'});
   await p.addInitScript(()=>{
     new PerformanceObserver(list=>{window.largest=list.getEntries().at(-1).startTime}).observe({type:'largest-contentful-paint',buffered:true});
     new PerformanceObserver(list=>{for(const e of list.getEntries())if(!e.hadRecentInput)window.shifts=(window.shifts||0)+e.value}).observe({type:'layout-shift',buffered:true});
     function check(){
       const a=[...document.querySelectorAll('a[data-ig-kind=button]')];
       if(a.length===2&&a.every(x=>{const r=x.getBoundingClientRect();return r.height>=44&&r.bottom<innerHeight&&x.contains(document.elementFromPoint(r.x+20,r.y+15))})){window.usable=performance.now();return}
       requestAnimationFrame(check);
     }
     requestAnimationFrame(check);
   });
   const res=await p.goto(url,{waitUntil:'load'});
   assert.equal(res.status(),200);
   await p.waitForFunction(()=>window.usable);
   await p.waitForTimeout(1200);
   runs.push(await p.evaluate(()=>({ctaMs:Math.round(window.usable),lcpMs:Math.round(window.largest),cls:window.shifts||0,
     bytes:['navigation','resource'].flatMap(k=>performance.getEntriesByType(k)).reduce((n,x)=>n+x.transferSize,0),
     tiles:document.querySelectorAll('[data-ig-kind=tile]').length})));
   await c.close();
  }
  console.log(JSON.stringify({browser:b.version(),viewport:390,profile:'10 Mbps down, 5 Mbps up, 80 ms latency, fresh contexts, disabled cache',runs,medianCtaMs:runs.map(x=>x.ctaMs).sort((a,b)=>a-b)[2]},null,2));
 } finally {await b.close()}
})().catch(e=>{console.error(e.name);process.exitCode=1})
