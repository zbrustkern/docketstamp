// Synthetic staging visits only. Outputs counts and public placement codes.
const { chromium } = require(process.cwd() + '/node_modules/playwright');
const assert = require('node:assert/strict');
const base = 'https://staging.docketstamp.com';
const url = base + '/ig?utm_source=instagram&utm_medium=organic_social&utm_campaign=docketstamp_launch&utm_content=bio_hub';
const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 355.0';
(async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    for (const mode of ['gpc','ads','marketing','storage','normal','bot','missing']) {
      const restricted = ['gpc','ads','marketing','storage'].includes(mode);
      const context = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,
        userAgent:mode==='bot' ? 'HeadlessChrome' : ua, serviceWorkers:'block',
        extraHTTPHeaders:mode==='gpc' ? {'Sec-GPC':'1'} : {}});
      await context.addInitScript(mode => {
        if (mode === 'gpc') Object.defineProperty(navigator,'globalPrivacyControl',{value:true});
        if (mode === 'ads') localStorage.setItem('docketstamp_google_measurement_denied_v1','1');
        if (mode === 'marketing') localStorage.setItem('docketstamp_marketing_consent_v1','denied');
        if (mode === 'storage') Object.defineProperty(window,'sessionStorage',{get(){throw new DOMException('Blocked','SecurityError')}});
      },mode);
      const page = await context.newPage();
      const entries = new Map(), hub = new Set(), errors = [], failures = [];
      let automationHints = 0;
      if (mode === 'missing') await page.route('**/api/telemetry',route => {
        // Drop the view while delivering entry_viewed to test an absent projection.
        if (route.request().postDataJSON()?.eventName === 'ig_hub_viewed') return route.abort();
        return route.continue();
      });
      page.on('pageerror',err => errors.push(err.name));
      page.on('response',res => {
        if (new URL(res.url()).pathname !== '/api/telemetry') return;
        const body = res.request().postDataJSON();
        if (res.request().headers()['x-ds-ig-automation'] === '1') automationHints++;
        if (!res.ok()) failures.push(res.status());
        if (body.eventName === 'entry_viewed') entries.set(body.eventId,body.acquisitionV2?.currentSession?.social?.content);
        if (body.eventName?.startsWith('ig_hub_')) hub.add(body.eventName);
      });
      await page.goto(url,{waitUntil:'domcontentloaded'});
      await page.waitForTimeout(1600);
      const hubState = await page.evaluate(()=>{try{return !!sessionStorage.getItem('docketstamp_ig_v1')}catch{return false}});
      const initialEntries = entries.size;
      if (restricted || mode === 'normal') {
        await page.locator('[data-ig-content="deposit_carousel"]').click();
        await page.waitForURL('**/*utm_content=deposit_carousel');
        await page.waitForTimeout(2100);
      }
      const result = { mode,hubState,initialEntries,placements:[...entries.values()],hub:[...hub],automationHints,errors,failures };
      console.log(JSON.stringify(result));
      assert.equal(failures.length,0);
      assert.equal(errors.length,0);
      assert.equal(automationHints > 0,mode === 'bot');
      assert.equal(entries.size,1);
      if (restricted) {
        assert(!hubState && !hub.size && !initialEntries);
        assert.equal([...entries.values()][0],'deposit_carousel');
      } else if (mode === 'normal') {
        assert(hubState && hub.has('ig_hub_selected') && hub.has('ig_hub_viewed'));
      }
      await context.close();
    }
  } finally { await browser.close(); }
})().catch(e => {console.error(e.message.slice(0,180));process.exitCode=1});
