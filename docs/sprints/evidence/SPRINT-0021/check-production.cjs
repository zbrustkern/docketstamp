// Read-only hosted UX check. Disallow mutations and use only fictional locations.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const origin = 'https://docketstamp.com';
const message = 'DocketStamp is not currently available for residents of, or rental properties in, Arizona, California, or North Carolina.';
const coverage = '47 states and Washington, D.C.';
const expected = ['security-deposit-accounting-request','tenant-notice-of-intent-to-vacate','tenant-repair-and-maintenance-notice','debt-dispute-information-request','service-cancellation-request','product-complaint-refund-request','arbitration-opt-out-procedure-request','personal-data-deletion-request'];
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
(async () => {
 const browser = await chromium.launch({executablePath: process.env.DS_CHROME_PATH});
 try {
  const qa = await browser.newContext({serviceWorkers:'block'});
  await qa.route('**/*', route => ['GET','HEAD','OPTIONS'].includes(route.request().method()) ? route.continue() : route.abort());
  const {templates, revision} = await (await qa.request.get(origin+'/api/docket/availability')).json();
  const active = templates.filter(t=>t.available);
  assert.deepEqual(active.map(t=>t.slug).sort(),expected.slice().sort());
  for (const t of active) {
   assert(t.requiresResidence && t.requiresProperty === expected.slice(0,3).includes(t.slug));
   for(const rules of [t.residenceRules,...(t.requiresProperty?[t.propertyRules]:[])]) {
    assert.deepEqual(rules.filter(r=>r.mode!=='all'),[{mode:'blocklist',states:['AZ','CA','NC']}]);
   }
  }
  console.log({revision,active:active.length});
  const errors = [];
  let page;
  for(const width of [390,1280,320]) {
    if(page) await page.context().close();
    page=await browser.newPage({serviceWorkers:'block'});
    await page.route('**/*', route => ['GET','HEAD','OPTIONS'].includes(route.request().method()) ? route.continue() : route.abort());
    page.setDefaultTimeout(16000);
    page.on('pageerror', err=>errors.push(err.name));
    await page.setViewportSize({width,height:900});
    const res=await page.goto(origin+'/send/security-deposit-letter');
    assert.doesNotMatch(res.headers()['x-robots-tag']||'', /noindex/);
    assert((await page.locator('body').innerText()).includes(coverage));
    await page.getByRole('link',{name:/Start my letter/}).first().click();
    const box=page.locator('[data-location-check]');
    const residence=box.locator('select[name=consumerResidenceState]');
    const property=box.locator('select[name=propertyState]');
    await residence.waitFor();
    await page.evaluate(()=>document.fonts.ready);
    assert((await box.innerText()).includes(coverage));
    assert(await fits(page));
    await page.screenshot({path:'/private/tmp/ds21-prod-gate-'+width+'.png',fullPage:true});
    await residence.focus();
    await page.keyboard.press('Tab');
    assert(await property.evaluate(el=>el===document.activeElement));
    await residence.selectOption('CA');
    await box.getByText(message,{exact:true}).waitFor();
    await residence.selectOption('NC');
    await box.getByText(message,{exact:true}).waitFor();
    await residence.selectOption('DC');
    await box.getByText(message,{exact:true}).waitFor({state:'hidden'});
    for(const state of ['CA','AZ']){
      await property.selectOption(state);
      await box.getByText(message,{exact:true}).waitFor();
      assert(await fits(page));
    }
    await page.screenshot({path:'/private/tmp/ds21-prod-block-'+width+'.png',fullPage:true});
    await property.selectOption('TX');
    const editor=page.locator('[data-testid=rentalProperty-address-fields] select[name=propertyState]');
    await editor.first().waitFor({state:'attached'});
    assert.equal(await editor.first().inputValue(),'TX');
    assert.equal(await box.count(),0);
    assert(await fits(page));
    console.log(width,'keyboard, denials, automatic editor, TX carryover and width passed');
  }
  await page.goto(origin+'/notices/arbitration-opt-out-procedure-request?recipientId=leg_rku');
  await page.locator('[data-location-check] select[name=consumerResidenceState]').selectOption('TX');
  await page.locator('[name=senderFullName]').first().waitFor({state:'attached'});
  assert((await page.locator('body').innerText()).includes('Roku'));
  console.log('TX residence with California Roku recipient passed');
  for (const path of ['/letters','/terms','/disclaimer','/ig']){
    await page.goto(origin+path);
    assert((await page.locator('body').innerText()).includes(coverage),path);
    if(path==='/ig')assert.equal(await page.locator('[data-ig-kind=button]').count(),2);
  }
  for (const slug of ['credit-report-dispute-request','fcra-credit-dispute','fcra-credit-bureau-written-dispute-letter']){
   const res=await page.goto(origin+'/notices/'+slug);
   if(res.status()!==404) await page.locator('[data-location-check] [role=alert]').waitFor();
   assert.equal(await page.locator('[name=senderFullName], [name=consumerResidenceState]').count(),0);
  }
  assert.deepEqual(errors,[]);
  console.log('Library, terms, disclaimer and credit hold passed');
 } finally {await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
