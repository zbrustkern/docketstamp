// Offline-only smoke check. The panel runs in memory with a fake API. Deny all network.
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const { chromium } = require('playwright');
const postcss = require('postcss');
const tailwind = require('tailwindcss');

async function main() {
  const js = buildSync({
    stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { TemplateGovernancePanel } from './components/admin/TemplateGovernancePanel';
      const guard = React.createRef();
      window.testLeave = () => guard.current();
      createRoot(document.getElementById('root')).render(<TemplateGovernancePanel leaveGuard={guard} />);
    ` },
    bundle: true, write: false, define: { 'process.env.NODE_ENV': '"production"' },
  }).outputFiles[0].text;
  const { css } = await postcss([tailwind({ content: ['components/admin/TemplateGovernancePanel.tsx'] })])
    .process('@tailwind base; @tailwind components; @tailwind utilities;', { from: undefined });
  const browser = await chromium.launch({ executablePath: process.env.DS_CHROME_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 720 }, offline: true });
    page.setDefaultTimeout(3000);
    await page.route('**/*', route => route.abort());
    await page.setContent('<main id="root" style="padding:12px"></main>');
    await page.addStyleTag({ content: css });
    await page.evaluate(() => {
      // The about:blank document has no secure origin.
      if (!crypto.randomUUID) crypto.randomUUID = () => 'fixture-' + Math.random().toString(16).slice(2);
      const all = { mode: 'all', states: [] };
      const global = { enabled: true, requireCurrentReview: false, residence: all, property: all };
      const credit = 'credit-report-dispute-request';
      const templates = [
        ['deposit', 'Security Deposit Return Demand Letter'],
        [credit, 'Credit Report Dispute Request'],
        ...Array.from({ length: 7 }, (_, i) => ['other-' + i, 'Another letter ' + i]),
      ].map(([slug, title]) => ({
        title, slug, category: slug === 'deposit' ? 'tenant' : 'credit_debt', contentDigest: 'a'.repeat(64),
        fields: [], bodyParagraphs: ['Fixed template text'], documentHeaderTitle: title, reLineTemplate: 'Example',
        policy: { ...global, enabled: slug !== credit, sources: [{
          title: 'Original content', kind: 'original', jurisdiction: 'US', url: '', retrievedAt: '2026-01-01',
          reuseStatus: 'unverified', notes: '',
        }], review: { status: 'unreviewed', reviewer: '', notes: '', reviewBy: null, reviewedAt: null, evidenceUrl: '' } },
      }));
      const data = window.fixture = {
        canManage: true, policy: { global, environment: 'local', revision: 1, updatedAt: '2026-01-01', templates: Object.fromEntries(templates.map(t => [t.slug, t.policy])) },
        templates, recentChanges: [], complianceFooter: 'Fixture compliance footer',
      };
      window.posts = [];
      window.fetch = async (url, init) => {
        if (url !== '/api/admin/console/templates') throw Error('Unexpected request');
        if (init.method !== 'POST') return Response.json(data);
        window.posts.push(init.body);
        const body = JSON.parse(init.body);
        if (window.fail) return Response.json({}, { status: window.fail });
        if (body.global) data.policy.global = body.global;
        if (body.settings) Object.assign(data.policy.templates[body.slug], body.settings);
        return Response.json({ success: true, revision: ++data.policy.revision, auditId: 'fixture' });
      };
    });
    await page.addScriptTag({ content: js });
    const dialogs = [];
    let approve = true;
    page.on('dialog', async dialog => { dialogs.push(dialog.message()); await (approve ? dialog.accept() : dialog.dismiss()); });
    const button = name => page.getByRole('button', { name, exact: true });
    const toggle = label => page.locator('summary').filter({ hasText: label }).first().click();
    const letter = page.locator('select').first();
    const enabled = page.getByRole('checkbox', { name: /Enable this letter/ });
    const noOverflow = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'horizontal overflow');
    await enabled.waitFor();
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 720 });
      await noOverflow();
      assert.ok((await enabled.boundingBox()).y < 570);
      assert.equal(await page.locator('select:visible').count(), 1);
    }
    await page.setViewportSize({ width: 320, height: 720 });
    await enabled.uncheck();
    approve = false;
    await button('All letters').click();
    assert.equal(await letter.inputValue(), 'deposit');
    assert.equal(await page.evaluate(() => window.testLeave()), false);
    await letter.selectOption('other-2');
    assert.equal(await letter.inputValue(), 'deposit');
    approve = true;
    await toggle('Review and evidence');
    await page.getByRole('checkbox', { name: /Require current review/ }).check();
    await toggle('Sources');
    await toggle('Location rules');
    await toggle('Letter text');
    await noOverflow();
    await button('Remove source record').click();
    const reason = page.locator('#letter-reason');
    await reason.fill('short');
    assert.ok(await button('Save this letter').isDisabled());
    await reason.fill('Testing a multi-field change');
    await page.evaluate(() => { window.fail = 503; });
    await button('Save this letter').click();
    for (const part of ['Enabled → Paused', 'Require current review · Off → On', 'Remove source #1 · Original content']) {
      assert.ok(dialogs.at(-1).includes(part), part);
    }
    await button('Retry exact save').waitFor();
    assert.ok(await letter.isDisabled());
    await page.evaluate(() => { window.fail = 0; });
    await button('Retry exact save').click();
    await page.getByText(/Audit fixture/).waitFor();
    const posts = await page.evaluate(() => window.posts);
    assert.equal(posts[0], posts[1]);
    const body = JSON.parse(posts[0]);
    assert.equal(body.action, 'set_template');
    assert.equal(body.settings.enabled, false);
    assert.equal(body.settings.requireCurrentReview, true);
    assert.deepEqual(body.settings.sources, []);
    assert.equal(body.review, undefined);
    await letter.selectOption('credit-report-dispute-request');
    assert.ok(await enabled.isDisabled());
    await button('All letters').click();
    await button('Reload and prepare exclusions').click();
    await page.locator('#global-reason').waitFor();
    assert.equal(await page.locator('#global-reason').inputValue(), '');
    await toggle('Coverage by letter');
    await noOverflow();
    await page.locator('#global-reason').fill('Testing geographic exclusions');
    await button('Save site-wide settings').click();
    await page.getByText(/Audit fixture/).waitFor();
    const global = await page.evaluate(() => JSON.parse(window.posts.at(-1)));
    assert.equal(global.action, 'set_global');
    assert.equal(global.expectedRevision, 2);
    assert.equal(global.settings, undefined);
    for (const key of ['residence', 'property']) assert.deepEqual(global.global[key].states, ['AZ','CA','NC']);
    if (process.env.DS_ADMIN_PREVIEWS) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: '/private/tmp/ds21-admin-global.png', fullPage: true });
      await button('One letter').click();
      await page.screenshot({ path: '/private/tmp/ds21-admin-letter.png', fullPage: true });
      await button('All letters').click();
      await page.setViewportSize({ width: 320, height: 720 });
    }
    await toggle('Location rules');
    await page.getByRole('textbox', { name: 'State codes' }).first().fill('XX');
    await page.getByText(/Unknown codes/).waitFor();
    assert.ok(await button('Save site-wide settings').isDisabled());
    await page.getByRole('textbox', { name: 'State codes' }).first().fill('AZ, CA');
    await page.getByText(/cannot reopen NC/).waitFor();
    await button('Discard edits').click();
    await page.evaluate(() => { window.fixture.canManage = false; });
    await button('Reload').click();
    await page.getByText(/Read-only access/).waitFor();
    assert.ok(await page.getByRole('checkbox', { name: /Enable the service/ }).isDisabled());
    console.log('Offline template editor passed 320, 390, 1280 px, combined edits, safe navigation, retry, scope, exclusions and permissions.');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
