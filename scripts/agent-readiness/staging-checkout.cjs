/** Synthetic QA only. Never enter card details or confirm payment. Run with node --import tsx. */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { SEND_JOBS } = require('../../src/lib/docket/send-jobs.ts');
const { isValidFrozenReview, frozenReviewText, frozenBodyText } = require('../../src/lib/docket/frozen-review.ts');
const base = 'https://staging.docketstamp.com';
const email = 'ds18-verification@example.com';
const widths = [320, 390, 1280];

async function run(browser, job, width, corporate) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(9500);
  const tier = corporate ? 'certified_return_receipt' : 'certified';
  const cents = corporate ? 2795 : 1995;
  const result = { job: job.jobSlug, width, cents, submitted: false, timings: {}, pageErrors: 0, outcome: 'fail' };
  const start = performance.now();
  let step = 'prepare', previous = start;
  function next(nextStep) {
    const now = performance.now();
    result.timings[step] = Math.round(now - previous);
    previous = now;
    step = nextStep;
  }
  const call = (name, input = {}) => page.evaluate(([key, args]) => window.qaTools[key].execute(args), [name, input]);
  const reflow = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  try {
    // Allow draft writes, CASS and paid locks only. Block checkout completion and all other mutations.
    await context.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      if (/\/(confirm|capture|dispatch|fulfill|complete-free-order|confirm-order|letters)(\/|$)/.test(url.pathname)) return route.abort();
      if (['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return route.continue();
      if (req.method() !== 'POST') return route.abort();
      if (url.origin === 'https://api.stripe.com' && url.pathname === '/v1/elements/sessions') return route.continue();
      if (url.origin !== base || !['/api/docket/verify-address', '/api/docket/stage', '/api/docket/lock-and-intent'].includes(url.pathname)) return route.abort();
      if (url.pathname.endsWith('lock-and-intent')) {
        const body = req.postDataJSON();
        if (body.tier !== tier || body.customerEmail !== email || /"(promoCode|discountCode|coupon|comp|free)"\s*:/i.test(JSON.stringify(body))) return route.abort();
      }
      return route.continue();
    });
    result.stageReads = 0;
    page.on('request', request => {
      if (new URL(request.url()).pathname.startsWith('/api/docket/stage/')) result.stageReads++;
    });
    page.on('pageerror', () => result.pageErrors++);
    await page.addInitScript(() => {
      window.qaTools = {};
      Object.defineProperty(document, 'modelContext', { value: {
        registerTool(tool) {
          window.qaTools[tool.name] = tool;
          return { unregister() { delete window.qaTools[tool.name]; } };
        },
      } });
    });
    const fields = { ...job.sampleValues };
    let url = base + '/notices/' + job.noticeSlug + '?tier=' + tier;
    if (corporate) {
      for (const key of Object.keys(fields)) if (key.startsWith('recipient')) delete fields[key];
    } else {
      const res = await context.request.post(base + '/api/docket/stage', { data: { noticeSlug: job.noticeSlug, fieldValues: fields, tier } });
      assert.equal(res.status(), 201);
      assert.match(res.headers()['cache-control'], /no-store/);
      const draft = await res.json();
      assert(draft.previewText.includes(fields.senderFullName) && draft.totalCents === cents);
      assert.equal(new URL(draft.reviewUrl).origin, base);
      url = draft.reviewUrl;
    }
    next('navigation');
    const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
    assert(response.ok() && new URL(page.url()).origin === base);
    assert.match(response.headers()['x-robots-tag'], /noindex/);
    if (!corporate) assert.equal(response.headers()['referrer-policy'], 'no-referrer');
    next('workspace');
    await page.waitForFunction(() => window.qaTools.get_docket_status);
    if (corporate) {
      assert((await call('fill_docket_fields', { fields, tier })).success);
      await page.waitForFunction(() => document.querySelector('[name=senderFullName]')?.value === 'Jordan Taylor');
      assert((await call('fill_docket_fields', { recipientId: 'leg_rku' })).success);
    } else {
      await page.waitForFunction(() => document.querySelector('[name=senderFullName]')?.value === 'Jordan Taylor');
    }
    next('draftStatus');
    // Staged navigation may re-register WebMCP when the policy nexus becomes known.
    await page.waitForFunction(async expected => {
      const status = await window.qaTools.get_docket_status?.execute({});
      return status?.nextAction === 'review_and_sign' && status.tier === expected;
    }, tier, { polling: 250 });
    if (corporate) {
      next('save');
      const saved = page.waitForResponse(r => r.url() === base + '/api/docket/stage' && r.request().method() === 'POST');
      await page.getByRole('button', { name: /Save draft.*copy review link/i }).click();
      const draft = await (await saved).json();
      assert.equal(draft.totalCents, cents);
      assert.equal(new URL(draft.reviewUrl).origin, base);
      next('resume');
      const resumed = await browser.newPage({ viewport: { width, height: 850 }, serviceWorkers: 'block' });
      try {
        await resumed.goto(draft.reviewUrl, { waitUntil: 'domcontentloaded', timeout: 9500 });
        await resumed.waitForFunction(() => document.querySelector('[name=senderFullName]')?.value === 'Jordan Taylor', null, { timeout: 9500 });
        assert(await reflow(resumed));
        assert(await resumed.evaluate(() => document.body.innerText.includes('Roku') && !document.body.innerText.includes('DS-STAGE-')));
      } finally { await resumed.close(); }
    }
    next('sign');
    const receipt = await call('fill_docket_fields', { receiptEmail: email });
    assert(receipt.success);
    if (!corporate) assert.equal(result.stageReads, 1);
    await page.locator('[name=signerName]').fill(fields.senderFullName);
    await page.locator('[name=affirmation]').check();
    await page.getByRole('button', { name: /Adopt & Sign Letter/i }).click();
    const button = page.getByRole('button', { name: /Lock and review letter/i });
    await button.waitFor();
    next('addressAndLock');
    const addressTimes = [];
    page.on('response', res => {
      if (new URL(res.url()).pathname === '/api/docket/verify-address') {
        const timing = res.request().timing();
        addressTimes.push(Math.round(timing.responseStart));
      }
    });
    const locked = page.waitForResponse(r => r.url() === base + '/api/docket/lock-and-intent', { timeout: 9900 });
    const suggestion = page.getByRole('button', { name: /Apply (?:suggested|USPS Standardized) Address/i });
    const [res] = await Promise.all([locked, (async () => {
      await button.click();
      for (let count = 0; count < 3; count++) {
        await suggestion.or(page.locator('#frozen-review-title')).first().waitFor();
        if (!await suggestion.isVisible()) break;
        await suggestion.click();
        await suggestion.waitFor({ state: 'hidden' });
        if (await button.isVisible() && await button.isEnabled()) await button.click();
      }
    })()]);
    result.cassResponseMs = addressTimes;
    result.lockResponseMs = Math.round(res.request().timing().responseStart);
    assert(res.ok() && /no-store/.test(res.headers()['cache-control']));
    next('review');
    const lock = await res.json();
    await page.locator('#frozen-review-title').waitFor();
    assert(isValidFrozenReview(lock) && lock.amountCents === cents && lock.tier === tier);
    const preview = await call('get_docket_preview');
    assert(preview.previewKind === 'frozen' && preview.previewText === frozenReviewText(lock));
    assert.equal(await page.locator('[aria-label="Frozen letter reading view"]').textContent(), frozenBodyText(lock.reviewPayload));
    assert(await reflow(page));
    next('recovery');
    const endpoint = base + '/api/docket/attempts/' + encodeURIComponent(lock.attemptId) + '/review';
    const data = { draftId: lock.draftId, draftRevision: lock.draftRevision };
    const denied = await context.request.post(endpoint, { data: { ...data, checkoutCapability: 'invalid' } });
    assert.equal(denied.status(), 404);
    const recovered = await context.request.post(endpoint, { data: { ...data, checkoutCapability: res.request().postDataJSON().checkoutCapability } });
    assert(recovered.ok() && (await recovered.json()).frozenReviewHash === lock.frozenReviewHash);
    next('stripeReady');
    await page.getByRole('button', { name: /I reviewed this exact letter/ }).click();
    await page.locator('iframe[src*="stripe.com"]').first().waitFor({ state: 'attached' });
    await page.getByText('Loading secure card fields...', { exact: true }).waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: /Pay .* and submit order/ }).waitFor();
    next('linkVisible');
    do {
      const frames = page.frames().filter(f => /^https:\/\/(?:[^/]+\.)?stripe\.com\//.test(f.url()));
      if ((await Promise.all(frames.map(f => f.getByText(/Link/i).first().isVisible().catch(() => false)))).some(Boolean)) {
        result.linkVisible = true;
        break;
      }
      await page.waitForTimeout(100);
    } while (performance.now() - previous < 9500);
    assert(result.linkVisible && !result.pageErrors);
    next('latency');
    assert(Object.values(result.timings).every(ms => ms < 10000));
    result.outcome = 'pass';
  } catch (e) {
    result.failure = { step, reason: e.name === 'TimeoutError' ? 'timeout' : 'contract', elapsedMs: Math.round(performance.now() - previous) };
  } finally {
    result.wallMs = Math.round(performance.now() - start);
    await context.close();
  }
  return result;
}

(async () => {
  assert(process.argv[2] === '--staging-only' && /^[a-f0-9]{7,40}$/.test(process.argv[3]));
  const browser = await chromium.launch({ executablePath: process.env.DS_CHROME_PATH });
  try {
    for (const width of widths) for (const corporate of [false, true]) {
      const job = SEND_JOBS.find(j => j.jobSlug === (corporate ? 'arbitration-opt-out-letter' : 'security-deposit-letter'));
      const result = await run(browser, job, width, corporate);
      console.log(JSON.stringify({ revision: process.argv[3], kind: 'synthetic-staging', ...result }));
      if (result.outcome !== 'pass') process.exitCode = 1;
    }
  } finally { await browser.close(); }
})().catch(() => { console.error('Staging browser setup failed. Check flags and browser installation.'); process.exitCode = 1; });
