// Run with node --import tsx. Only create a synthetic staging draft, never a payment.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {STAGE_EXAMPLE}=require('../../../../src/lib/docket/agent-contract.ts');
const base='https://staging.docketstamp.com';
let step='create';
(async()=>{
 const res=await fetch(base+'/api/docket/stage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(STAGE_EXAMPLE)});
 assert.equal(res.status,201);
 const draft=await res.json();
 assert.equal(new URL(draft.reviewUrl).origin,base);
 const url=base+'/api/docket/stage/'+encodeURIComponent(draft.stageId);
 const original=await (await fetch(url)).json();
 assert(original.expiresAt===draft.expiresAt && original.previewText===draft.previewText && original.reviewUrl===draft.reviewUrl);
 step='conflicting queries';
 for(const query of ['propertyState=IN','consumerResidenceState=DC','propertyState=CA']){
  const r=await fetch(url+'?'+query);
  assert.equal(r.status,409);
  assert.deepEqual(Object.keys(await r.json()).sort(),['code','error']);
 }
 const browser=await chromium.launch({executablePath:process.env.DS_CHROME_PATH});
 try {
  const ctx=await browser.newContext({serviceWorkers:'block'});
  const page=await ctx.newPage();
  await ctx.route('**/*',r=>['GET','HEAD','OPTIONS'].includes(r.request().method())?r.continue():r.abort());
  page.setDefaultTimeout(12000);
  step='open original';
  await page.goto(draft.reviewUrl);
  const property=page.locator('[data-testid=rentalProperty-address-fields] select[name=propertyState]').first();
  await property.waitFor({state:'attached'});
  assert.equal(await property.inputValue(),'TX');
  step='change property';
  await property.selectOption('IN');
  const box=page.locator('[data-location-check]');
  await box.getByText(/differs from the saved draft/).waitFor();
  step='fresh draft';
  await box.getByRole('button',{name:'Start fresh'}).click();
  await box.locator('select[name=consumerResidenceState]').selectOption('DC');
  await box.locator('select[name=propertyState]').selectOption('IN');
  await property.waitFor({state:'attached'});
  assert.equal(await property.inputValue(),'IN');
  assert.equal(await page.locator('[name=senderFullName]').first().inputValue(),'');
  step='reopen original in a second tab';
  const second=await page.context().newPage();
  step='navigate second tab';
  await second.goto(draft.reviewUrl);
  step='verify second tab';
  await second.waitForFunction(()=>document.querySelector('[name=senderFullName]')?.value==='Alex Example',null,{timeout:12000});
  assert.equal(await second.locator('[data-testid=rentalProperty-address-fields] select[name=propertyState]').first().inputValue(),'TX');
  assert.deepEqual(await (await fetch(url)).json(),original);
  console.log('Three conflicts rejected. Fresh draft isolated. Original reopens unchanged in another tab with same link and expiry.');
 } finally {await browser.close()}
})().catch(e=>{console.log('Failed at',step,e.name);process.exitCode=1});
