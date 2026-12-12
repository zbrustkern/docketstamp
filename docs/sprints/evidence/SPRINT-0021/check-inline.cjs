// Shared, read-only hosted UX checks. Never submit a draft or a payment.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const message = 'DocketStamp is not currently available for residents of, or rental properties in, Arizona, California, or North Carolina.';
const coverage = '47 states and Washington, D.C.';
const deposit = 'security-deposit-accounting-request';
const arbitration = 'arbitration-opt-out-procedure-request';
const tenants = [deposit, 'tenant-notice-of-intent-to-vacate', 'tenant-repair-and-maintenance-notice'];
const expected = [...tenants, 'debt-dispute-information-request', 'service-cancellation-request',
  'product-complaint-refund-request', arbitration, 'personal-data-deletion-request'];
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

function controls(page) {
  const workspace = page.getByTestId('letter-workspace');
  const section = workspace.locator('[data-location-check]');
  return {
    workspace, section,
    residence: section.locator('select[name=consumerResidenceState]'),
    property: section.locator('select[name=propertyState]'),
    paper: workspace.getByTestId('letter-canvas').getByTestId('live-paper-sheet'),
    sender: workspace.locator('[name=senderFullName]').first(),
    save: workspace.getByRole('button', { name: /Save draft/i }),
  };
}

async function assertAnonymous(page, slug) {
  const { workspace, section, paper } = controls(page);
  await section.waitFor();
  assert((await section.innerText()).includes(coverage));
  assert.equal(await workspace.getByRole('button', { name: /Next detail/ }).count(), 0);
  assert.equal(await workspace.getByRole('progressbar').count(), 0);
  assert.equal(await section.locator('select').count(), tenants.includes(slug) ? 2 : 1);
  assert.equal(await workspace.locator('[name=senderFullName]:enabled:not([readonly])').count(), 0);
  assert.equal(await page.getByRole('button', { name: /Save draft/i, disabled: false }).count(), 0);
  // An opaque draft identity is harmless. No recoverable draft may be written yet.
  assert(await page.evaluate(slug => [sessionStorage, localStorage].every(storage =>
    !Object.keys(storage).some(key => key.startsWith('docketstamp_draft_v2_' + slug) && !key.endsWith('_identity'))
  ), slug), 'A draft was saved before both required declarations were accepted');
  await paper.waitFor({ state: 'attached' });
  const text = await paper.textContent();
  for (const name of ['SENDER', 'RECIPIENT']) {
    assert(text.includes('[' + name + ' NAME]') && text.includes('[' + name + ' ADDRESS]'), 'Expected anonymous mailing placeholders');
  }
  assert.equal(await paper.locator('.editable-token-filled').count(), 0, 'Personalized facts or a property citation appeared before eligibility');
  assert(!/Roku|San Jose|95110/i.test(text), 'A directory prefill leaked into the anonymous preview');
  assert(text.includes('ADDRESS VERIFICATION NOT CONFIRMED'));
  assert(text.includes('not a law firm'));
  assert(await fits(page));
}

async function checkKeyboard(page) {
  const { workspace, paper, residence, property } = controls(page);
  const mobile = page.viewportSize().width < 768;
  if (mobile && !await paper.isVisible()) {
    await workspace.getByRole('button', { name: /View letter/i }).press('Enter');
  }
  await paper.waitFor();
  const first = paper.getByRole('button').first();
  await first.focus();
  assert(await first.evaluate(el => document.activeElement === el && el.tabIndex >= 0));
  await page.keyboard.press('Tab');
  assert(await paper.evaluate(el => el.contains(document.activeElement)), 'Paper controls must support keyboard navigation');
  assert(await fits(page));
  if (mobile && !await residence.isVisible()) {
    await workspace.getByRole('button', { name: /Edit details/i }).press('Enter');
  }
  await residence.focus();
  assert(await residence.evaluate(el => el === document.activeElement && Boolean(el.labels?.length)));
  await page.keyboard.press('Tab');
  assert(await property.evaluate(el => el === document.activeElement && Boolean(el.labels?.length)));
}

async function assertAdvanced(page) {
  const { section, sender, save } = controls(page);
  await section.waitFor({ state: 'detached' });
  await sender.waitFor();
  assert(await sender.isEditable());
  await save.waitFor();
  assert(await save.isEnabled());
  assert(await fits(page));
}

async function checkInline({ staging }) {
  const origin = staging ? 'https://staging.docketstamp.com' : 'https://docketstamp.com';
  const prefix = '/private/tmp/ds21-' + (staging ? '' : 'prod-');
  const browser = await chromium.launch({ executablePath: process.env.DS_CHROME_PATH });
  try {
    const errors = [];
    const readOnly = route => {
      const request = route.request();
      if (['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.continue();
      if (/^\/api\/docket\/(stage|lock-and-intent|verify-address)\/?$/.test(new URL(request.url()).pathname)) {
        errors.push('Unexpected draft, checkout or verification request');
      }
      return route.abort();
    };
    const qa = await browser.newContext({ serviceWorkers: 'block' });
    await qa.route('**/*', readOnly);
    const { templates, revision } = await (await qa.request.get(origin + '/api/docket/availability')).json();
    const active = templates.filter(t => t.available);
    assert.deepEqual(active.map(t => t.slug).sort(), expected.slice().sort());
    for (const t of active) {
      assert(t.requiresResidence && t.requiresProperty === tenants.includes(t.slug));
      for (const rules of [t.residenceRules, ...(t.requiresProperty ? [t.propertyRules] : [])]) {
        assert.deepEqual(rules.filter(r => r.mode !== 'all'), [{ mode: 'blocklist', states: ['AZ', 'CA', 'NC'] }]);
      }
    }
    console.log({ revision, active: active.length });
    let page;
    for (const width of [390, 1280, 320]) {
      if (page) await page.context().close();
      page = await browser.newPage({ serviceWorkers: 'block', viewport: { width, height: 900 } });
      await page.context().route('**/*', readOnly);
      page.setDefaultTimeout(16000);
      page.on('pageerror', err => errors.push(err.name));
      const res = await page.goto(origin + '/send/security-deposit-letter');
      if (staging) assert.match(res.headers()['x-robots-tag'], /noindex/);
      else assert.doesNotMatch(res.headers()['x-robots-tag'] || '', /noindex/);
      assert((await page.locator('body').innerText()).includes(coverage));
      await page.getByRole('link', { name: /Start my letter/ }).first().click();
      const { section, residence, property, workspace } = controls(page);
      await residence.waitFor();
      await page.evaluate(() => document.fonts.ready);
      await assertAnonymous(page, deposit);
      await page.screenshot({ path: prefix + 'gate-' + width + '.png', fullPage: true });
      await checkKeyboard(page);
      const denial = section.getByText(message, { exact: true });
      for (const state of ['CA', 'NC']) {
        await residence.selectOption(state);
        await denial.waitFor();
        await assertAnonymous(page, deposit);
      }
      await residence.selectOption('DC');
      await denial.waitFor({ state: 'hidden' });
      await assertAnonymous(page, deposit);
      for (const state of ['CA', 'AZ']) {
        await property.selectOption(state);
        await denial.waitFor();
        await assertAnonymous(page, deposit);
      }
      await page.screenshot({ path: prefix + 'block-' + width + '.png', fullPage: true });
      await property.selectOption('TX');
      await assertAdvanced(page);
      const carried = workspace.getByTestId('rentalProperty-address-fields').locator('select[name=propertyState]').first();
      await carried.waitFor({ state: 'attached' });
      assert.equal(await carried.inputValue(), 'TX');
      console.log(width, 'inline paper, keyboard, denials, automatic advancement, rental state carryover and width passed');
    }

    for (const [key, button] of [['propertyState', 'I also live in Texas'], ['consumerResidenceState', 'My rental is also in Texas']]) {
      const fresh = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
      await fresh.context().route('**/*', readOnly);
      await fresh.goto(origin + '/notices/' + deposit + '?field.' + key + '=TX');
      const step = controls(fresh);
      await assertAnonymous(fresh, deposit);
      assert.equal(await step.property.inputValue(), key === 'propertyState' ? 'TX' : '');
      assert.equal(await step.residence.inputValue(), key === 'consumerResidenceState' ? 'TX' : '');
      const shortcut = step.section.getByRole('button', { name: button });
      const box = await shortcut.boundingBox();
      assert.ok(box && box.y >= 0 && box.y + box.height <= 844);
      if (key === 'propertyState') await fresh.screenshot({ path: prefix + 'shortcut-390.png' });
      await shortcut.click();
      await assertAdvanced(fresh);
      assert.equal(await step.workspace.getByTestId('rentalProperty-address-fields').locator('select[name=propertyState]').inputValue(), 'TX');
      await fresh.context().close();
    }
    console.log('Explicit single-state prefill and one-tap confirmation in both directions passed');
    await page.goto(origin + '/notices/' + arbitration + '?recipientId=leg_rku');
    const { residence, paper, section } = controls(page);
    await residence.waitFor();
    await assertAnonymous(page, arbitration);
    await residence.selectOption('NC');
    await section.getByText(message, { exact: true }).waitFor();
    await assertAnonymous(page, arbitration);
    await residence.selectOption('TX');
    await assertAdvanced(page);
    await paper.filter({ hasText: /Roku/i }).waitFor({ state: 'attached' });
    assert((await page.locator('body').innerText()).includes('Roku'));
    console.log('Directory recipient hidden until eligible, then restored across state lines');

    for (const path of ['/letters', '/terms', '/disclaimer', ...(staging ? [] : ['/ig'])]) {
      await page.goto(origin + path);
      assert((await page.locator('body').innerText()).includes(coverage), path);
      if (path === '/ig') assert.equal(await page.locator('[data-ig-kind=button]').count(), 2);
    }
    for (const slug of ['credit-report-dispute-request', 'fcra-credit-dispute', 'fcra-credit-bureau-written-dispute-letter']) {
      const res = await page.goto(origin + '/notices/' + slug);
      if (res.status() !== 404) await page.locator('[data-location-check] [role=alert]').waitFor();
      assert.equal(await page.locator('[name=senderFullName], [name=consumerResidenceState], [data-testid=letter-workspace]').count(), 0);
    }
    assert.deepEqual(errors, []);
    console.log('Library, terms, disclaimer, credit hold and read-only checks passed');
  } finally {
    await browser.close();
  }
}

module.exports = checkInline;
