// Run from the repo root with Playwright WebKit and Chrome available.
// Exercises the real staging anchor. Only a public page screenshot is saved.
const {chromium,webkit}=require(process.cwd()+'/node_modules/playwright');
const assert=require('node:assert/strict');
const base='https://staging.docketstamp.com';
const tags='?utm_source=instagram&utm_medium=organic_social&utm_campaign=docketstamp_launch&utm_content=';
const title='Moved out a month ago. Still no deposit.';
(async()=>{
 for (const engine of [chromium,webkit]) {
  const browser=await engine.launch(engine===chromium?{channel:'chrome'}:{});
  try {
   for(const width of [390,320]){
    const page=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2,
      userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.name));
    const res=await page.goto(base+'/ig'+tags+'bio_hub');
    assert.equal(res.status(),200);
    const target=page.locator('a[data-ig-content=deposit_carousel]');
    assert.equal(await target.count(),1);
    assert.equal((await target.innerText()).trim(),title);
    const path='/send/security-deposit-letter'+tags+'deposit_carousel';
    assert.equal(await target.getAttribute('href'),path);
    await target.locator('img').evaluate(i=>i.decode());
    const result=await target.evaluate(a=>({natural:a.querySelector('img').naturalWidth,fit:document.documentElement.scrollWidth<=innerWidth,
      tileWidth:a.offsetWidth,titleContained:a.scrollWidth<=a.clientWidth+1,revision:a.closest('main').dataset.igRevision}));
    assert(result.fit&&result.titleContained&&result.natural===600);
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    await page.waitForTimeout(700);
    await page.screenshot({path:'/private/tmp/ds19r-'+engine.name()+'-'+width+'.png',scale:'css'});
    await target.click();
    await page.waitForURL(base+path);
    await page.waitForTimeout(1700);
    const attribution=await page.evaluate(()=>{
      const s=JSON.parse(sessionStorage.getItem('docketstamp_current_touch_v2')).snapshot;
      return [s.firstObserved.social.content,s.currentSession.social.content,s.currentSession.sessionId===s.firstObserved.sessionId];
    });
    assert.deepEqual(attribution,['bio_hub','deposit_carousel',true]);
    assert.equal(errors.length,0);
    console.log(JSON.stringify({engine:engine.name(),width,...result,attribution,errors}));
    await page.close();
   }
  } finally {await browser.close()}
 }
})().catch(e=>{console.error(e.message.slice(0,180));process.exitCode=1})
