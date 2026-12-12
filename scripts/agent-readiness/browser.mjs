#!/usr/bin/env node
/** Chromium regression evidence only. Never submits a payment or dispatches mail. */
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
export const JOBS = [
  ['security-deposit-letter', 'security-deposit-accounting-request'],
  ['move-out-notice', 'tenant-notice-of-intent-to-vacate'],
  ['landlord-repair-request', 'tenant-repair-and-maintenance-notice'],
  ['credit-bureau-dispute-letter', 'credit-report-dispute-request'],
  ['debt-validation-letter', 'debt-dispute-information-request'],
  ['contract-cancellation-letter', 'service-cancellation-request'],
  ['product-refund-dispute-letter', 'product-complaint-refund-request'],
  ['arbitration-opt-out-letter', 'arbitration-opt-out-procedure-request'],
  ['data-deletion-request-letter', 'personal-data-deletion-request'],
];
// Independent oracle for hosted checks, including policies stricter than the launch rules.
const states = 'AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'.split(' ');
export function expectedListing(entry) {
  const hasLocation = rules => Array.isArray(rules) && rules.length > 0 && states.some(code =>
    rules.every(rule => rule.mode === 'all' || (rule.mode === 'allowlist' && rule.states.includes(code))
      || (rule.mode === 'blocklist' && !rule.states.includes(code))));
  return entry.available === true && hasLocation(entry.residenceRules)
    && (entry.category !== 'tenant' || hasLocation(entry.propertyRules));
}
const TIERS = { first_class: 1295, certified: 1995, certified_return_receipt: 2795 };
const assertionErrors = new WeakSet();
export const FAILURE_CODES = new Map([
  ['Non-success HTML response', 'HTTP_FAILURE'], ['Journey entry failed', 'HTTP_FAILURE'],
  ['Current policy unavailable; cannot claim HTML parity', 'POLICY_UNAVAILABLE'],
  ['Invalid policy response', 'INVALID_POLICY'], ['Missing policy template', 'MISSING_POLICY_TEMPLATE'],
  ['Missing robot rules', 'MISSING_ROBOTS'], ['Private crawler path allowed', 'PRIVATE_ROBOTS_ALLOWED'],
  ['Public crawler path blocked', 'PUBLIC_ROBOTS_BLOCKED'], ['Sitemap eligibility divergence', 'SITEMAP_DIVERGENCE'],
  ['Loading-only or empty first response', 'EMPTY_FIRST_RESPONSE'],
  ['Non-canonical public URL', 'NON_CANONICAL_URL'],
  ['Missing self-help disclosure', 'MISSING_DISCLOSURE'],
  ['Invalid JSON-LD', 'INVALID_JSON_LD'],
  ['Global Product markup remains', 'GLOBAL_PRODUCT_SCHEMA'],
  ['Withdrawn offer leak', 'WITHDRAWN_OFFER_LEAK'],
  ['Missing job schema', 'MISSING_JOB_SCHEMA'],
  ['Missing direct tier link', 'MISSING_TIER_LINK'],
  ['Price absent from first-response body', 'PRICE_MISSING_IN_BODY'],
  ['Schema price mismatch', 'SCHEMA_PRICE_MISMATCH'],
  ['Missing specimen/footer', 'MISSING_SPECIMEN'],
  ['JS-disabled horizontal overflow', 'HORIZONTAL_OVERFLOW'],
  ['Stylesheet failed to load', 'STYLESHEET_FAILURE'],
  ['Frozen text parity failure', 'FROZEN_BODY_MISMATCH'], ['Frozen address mismatch', 'FROZEN_ADDRESS_MISMATCH'],
  ['Frozen address not visible', 'FROZEN_ADDRESS_HIDDEN'], ['Wrong selected tier/amount', 'QUOTE_MISMATCH'],
  ['Site challenge encountered', 'SITE_CHALLENGE'], ['Payment form not ready', 'STRIPE_NOT_READY'],
  ['Stripe Link not visibly available', 'LINK_NOT_VISIBLE'], ['Invalid frozen response', 'INVALID_LOCK'],
  ['No frozen lock observed', 'LOCK_NOT_OBSERVED'], ['Transition reached 10 seconds', 'TRANSITION_TOO_SLOW'],
  ['HTML transition reached 10 seconds', 'TRANSITION_TOO_SLOW'], ['Journey exceeds 90 seconds', 'JOURNEY_TOO_SLOW'],
  ['Private header failure', 'PRIVATE_HEADERS'], ['Private canonical failure', 'PRIVATE_CANONICAL'],
  ['Keyboard reachability or occlusion failure', 'KEYBOARD_ACCESSIBILITY'],
  ['Reflow, required control, accessible name or inline error failure', 'FORM_ACCESSIBILITY'],
]);
const assert = (ok, message) => { if (!ok) { const error = new Error(message); assertionErrors.add(error); throw error; } };
const norm = s => s.replace(/\s+/g, ' ').trim();
const STEPS = new Set(['startup', 'policy', 'navigation', 'server-response', 'html-validation', 'private-response', 'usable-form', 'cass', 'lock', 'review', 'stripe-ready', 'link-visible', 'accessibility']);
export function routeTemplate(value) {
  let path; try { path = new URL(value, 'https://redacted.invalid').pathname; } catch { return 'unknown'; }
  if (['/', '/letters', '/companies', '/sitemap.xml', '/robots.txt', '/api/docket/availability', '/api/docket/verify-address', '/api/docket/lock-and-intent'].includes(path)) return path;
  if (JOBS.some(([job]) => path === `/send/${job}`)) return '/send/:job';
  if (JOBS.some(([, slug]) => path === `/notices/${slug}`)) return '/notices/:slug';
  if (/^\/api\/docket\/attempts\/[^/]+\/review$/.test(path)) return '/api/docket/attempts/:attempt/review';
  return 'unknown';
}
const revision = value => typeof value === 'number' && Number.isSafeInteger(value) ? value : typeof value === 'string' && /^(?:[a-f0-9]{7,64}|[0-9]{1,12})$/.test(value) ? value : 'unrecorded';
export function diagnostic(error, details = {}) {
  return { failureCode: error ? assertionErrors.has(error) ? FAILURE_CODES.get(error.message) || 'CHECK_FAILED' : error?.name === 'TimeoutError' ? 'TIMEOUT' : 'RUNNER_ERROR' : null,
    routeTemplate: routeTemplate(details.route), step: STEPS.has(details.step) ? details.step : 'startup',
    width: [320, 390, 1280].includes(details.width) ? details.width : null,
    httpStatus: Number.isInteger(details.httpStatus) && details.httpStatus >= 100 && details.httpStatus <= 599 ? details.httpStatus : null,
    durationMs: Number.isFinite(details.durationMs) && details.durationMs >= 0 ? Math.round(details.durationMs) : null,
    build: revision(details.build), policyRevision: revision(details.policyRevision) };
}
export function assertNoOverflow(dom) {
  assert(!dom.overflow, 'JS-disabled horizontal overflow');
}
export function validateFrozenText(body, review, addresses, addressTexts) {
  assert(norm(body) === norm(review), 'Frozen text parity failure');
  for (let i = 0; i < addresses.length; i++) {
    const address = addresses[i];
    const expected = [address.name, address.addressLine1, address.addressLine2, `${address.city}, ${address.state} ${address.zip}`, address.country].filter(Boolean).join(' ');
    assert(norm(addressTexts[i]) === norm(expected), 'Frozen address mismatch');
  }
}
export function parseOptions(argv, env = process.env) {
  const [mode, ...args] = argv;
  assert(['html', 'journey', 'edge'].includes(mode), 'Mode must be html, journey or edge');
  const opts = { mode, stopBeforeSubmit: false, stripeTest: false };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--stop-before-submit') opts.stopBeforeSubmit = true;
    else if (args[i] === '--stripe-test') opts.stripeTest = true;
    else if (['--base', '--fixture', '--network', '--build', '--policy-revision'].includes(args[i])) { assert(args[i + 1] && !args[i + 1].startsWith('--'), 'Missing option value'); opts[args[i].slice(2)] = args[++i]; }
    else throw new Error('Unknown option');
  }
  const url = new URL(opts.base);
  assert(!url.username && !url.password && !url.search && !url.hash && url.pathname === '/', 'base must be a bare origin');
  assert(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)), 'HTTPS required outside loopback');
  opts.base = url.origin;
  if (mode !== 'html') assert(opts.fixture && (opts.stopBeforeSubmit || opts.stripeTest), 'journey/edge requires --fixture and --stop-before-submit or --stripe-test');
  if (mode === 'edge') assert(['residential', 'hosted'].includes(opts.network), 'edge requires --network residential|hosted');
  if (opts.stripeTest) {
    const allowed = (env.DS_STAGING_ORIGINS || '').split(',').map(s => s.trim());
    assert((url.hostname === 'staging.docketstamp.com' || !/(^|\.)docketstamp\.com$/.test(url.hostname)) && allowed.includes(url.origin), 'Stripe test requires exact DS_STAGING_ORIGINS allowlist; production forbidden');
    assert(/^pk_test_/.test(env.DS_STRIPE_TEST_PUBLISHABLE_KEY || '') && env.LOB_ENV === 'staging_mock_cass' && env.DS_SIMULATED_FULFILLMENT === 'true', 'Test credentials, mock CASS and simulated fulfillment acknowledgement required');
  }
  return opts;
}
export function requestAllowed(url, method, base, interactive = false) {
  const u = new URL(url);
  if (!['http:', 'https:'].includes(u.protocol)) return false;
  // Block irreversible routes even if a future application incorrectly uses GET.
  if (/\/(?:confirm|capture|dispatch|fulfill|fulfillment|webhooks?|cron)(?:\/|$)/i.test(u.pathname) || /\/v1\/(?:letters|postcards)(?:\/|$)/.test(u.pathname)) return false;
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return true;
  if (method === 'POST' && u.origin === 'https://api.stripe.com' && u.pathname === '/v1/elements/sessions') return true;
  if (u.origin !== base || !interactive || method !== 'POST') return false;
  return ['/api/docket/verify-address', '/api/docket/stage', '/api/docket/lock-and-intent', ].includes(u.pathname) || /^\/api\/docket\/attempts\/[A-Za-z0-9_-]+\/review$/.test(u.pathname);
}
export function robotsAllowed(text, agent, path) {
  const groups = []; let group = { agents: [], rules: [] };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim(); const colon = line.indexOf(':'); if (colon < 0) continue;
    const name = line.slice(0, colon).toLowerCase(), value = line.slice(colon + 1).trim();
    if (name === 'user-agent') { if (group.rules.length) { groups.push(group); group = { agents: [], rules: [] }; } group.agents.push(value.toLowerCase()); }
    else if (['allow', 'disallow'].includes(name) && value) group.rules.push({ allow: name === 'allow', value });
  }
  groups.push(group);
  const exact = groups.filter(g => g.agents.includes(agent.toLowerCase()));
  const selected = exact.length ? exact : groups.filter(g => g.agents.includes('*'));
  const matches = selected.flatMap(g => g.rules).filter(r => {
    const end = r.value.endsWith('$'); const source = (end ? r.value.slice(0, -1) : r.value).split('*').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
    return new RegExp('^' + source + (end ? '$' : '')).test(path);
  }).sort((a, b) => b.value.replace(/[*$]/g, '').length - a.value.replace(/[*$]/g, '').length || Number(b.allow) - Number(a.allow));
  return matches[0]?.allow ?? true;
}
export function privateHeaders(headers) {
  return /private/i.test(headers['cache-control'] || '') && /no-store/i.test(headers['cache-control'] || '') && headers['referrer-policy'] === 'no-referrer' && ['noindex', 'nofollow', 'noarchive'].every(v => (headers['x-robots-tag'] || '').includes(v));
}
export function validateLock(data) {
  assert(typeof data.reviewPayload === 'string' && data.reviewPayload.length > 0, 'Missing frozen payload');
  assert(typeof data.attemptId === 'string' && data.attemptId.length > 0, 'Missing attempt binding');
  assert(createHash('sha256').update(data.reviewPayload).digest('hex') === data.snapshotHash, 'Frozen snapshot hash mismatch');
  for (const name of ['frozenSenderAddress', 'frozenRecipientAddress']) assert(data[name] && ['name', 'addressLine1', 'city', 'state', 'zip'].every(k => typeof data[name][k] === 'string' && data[name][k].trim()), 'Missing frozen structured address');
  assert(Number.isInteger(data.amountCents) && data.amountCents > 0 && data.tier in TIERS, 'Invalid frozen quote');
}
export async function waitForPageStyles(page) {
  await page.waitForLoadState('load', { timeout: 5000 });
  const stylesReady = await page.evaluate(() => [...document.querySelectorAll('link[rel~="stylesheet"]:not([disabled])')].every(link => !!link.sheet));
  assert(stylesReady, 'Stylesheet failed to load');
}
export async function inspectDOM(page) {
  return page.evaluate(() => {
    const visible = e => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const controls = [...document.querySelectorAll('input:not([type=hidden]),select,textarea,button,[role=button]')];
    const name = e => e.getAttribute('aria-label') || (e.getAttribute('aria-labelledby') || '').split(' ').map(id => document.getElementById(id)?.textContent || '').join('').trim() || [...(e.labels || [])].map(l => l.textContent).join('').trim() || (e.tagName === 'BUTTON' ? e.textContent?.trim() : '');
    return { text: document.body.innerText, links: [...document.querySelectorAll('a[href]')].map(e => e.getAttribute('href')), canonical: document.querySelector('link[rel=canonical]')?.href, schemas: [...document.querySelectorAll('script[type="application/ld+json"]')].map(e => { try { return JSON.parse(e.textContent); } catch { return null; } }), overflow: document.documentElement.scrollWidth > innerWidth + 1, hiddenRequired: controls.filter(e => e.required && !visible(e)).length, unnamed: controls.filter(e => visible(e) && !name(e)).length, brokenErrors: controls.filter(e => e.getAttribute('aria-invalid') === 'true' && !(e.getAttribute('aria-describedby') || '').split(' ').some(id => document.getElementById(id)?.textContent?.trim())).length };
  });
}
async function keyboardAudit(page) {
  // Enumerate the active dialog, or the document; tab through all targets and check actual focus/occlusion.
  const expected = await page.evaluate(() => {
    const root = [...document.querySelectorAll('[role=dialog]')].find(e => e.getBoundingClientRect().width) || document;
    return [...root.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,[tabindex]')].filter(e => !e.disabled && e.tabIndex >= 0 && e.getBoundingClientRect().width && e.getBoundingClientRect().height).map(e => { e.dataset.readinessFocus = String(Math.random()); return e.dataset.readinessFocus; });
  });
  const seen = new Set(); let occluded = 0;
  for (let i = 0; i < expected.length + 3; i++) {
    await page.keyboard.press('Tab');
    const state = await page.evaluate(() => { const e = document.activeElement; const r = e.getBoundingClientRect(); const x = r.x + r.width / 2, y = r.y + r.height / 2; const top = document.elementFromPoint(x, y); return { id: e.dataset?.readinessFocus, obscured: e !== document.body && !(top === e || e.contains(top)) }; });
    if (state.id) seen.add(state.id);
    if (state.obscured) occluded++;
  }
  return { targets: expected.length, missed: expected.filter(id => !seen.has(id)).length, occluded };
}
async function uiAudit(page) {
  const dom = await inspectDOM(page), keyboard = await keyboardAudit(page);
  assert(!dom.overflow && !dom.hiddenRequired && !dom.unnamed && !dom.brokenErrors, 'Reflow, required control, accessible name or inline error failure');
  assert(keyboard.targets > 0 && keyboard.missed === 0 && keyboard.occluded === 0, 'Keyboard reachability or occlusion failure');
  const tree = await page.locator('body').ariaSnapshot();
  assert(tree.length > 20, 'Empty accessibility tree');
  return { keyboard, accessibilityTreeCharacters: tree.length };
}
function schemaNodes(value) { return Array.isArray(value) ? value.flatMap(schemaNodes) : value && typeof value === 'object' ? [value, ...Object.values(value).flatMap(schemaNodes)] : []; }
async function htmlChecks(browser, opts, report) {
  const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: 'block' });
  await context.route('**/*', r => requestAllowed(r.request().url(), r.request().method(), opts.base) ? r.continue() : r.abort());
  const policyResponse = await context.request.get(`${opts.base}/api/docket/availability`, { timeout: 10000 });
  assert(policyResponse.ok(), 'Current policy unavailable; cannot claim HTML parity');
  const policy = await policyResponse.json();
  assert(Array.isArray(policy.templates), 'Invalid policy response');
  report.policyRevision = revision(policy.revision);
  const allowed = slug => { const p = policy.templates.find(t => t.slug === slug); assert(p, 'Missing policy template'); return expectedListing(p); };
  const sitemap = await (await context.request.get(`${opts.base}/sitemap.xml`)).text();
  const robots = await (await context.request.get(`${opts.base}/robots.txt`)).text();
  assert(/User-agent:/i.test(robots), 'Missing robot rules');
  const agents = ['*', 'Googlebot', 'Google-Extended', 'Bingbot', 'OAI-SearchBot', 'ChatGPT-User', 'GPTBot', 'Claude-SearchBot', 'Claude-User', 'Claude-Agent', 'ClaudeBot', 'PerplexityBot', 'Perplexity-User', 'Meta-ExternalAgent', 'Meta-ExternalFetcher'];
  const production = new URL(opts.base).hostname === 'docketstamp.com';
  for (const agent of agents) {
    for (const path of ['/admin', '/api/admin', '/api/cron', '/order/test', '/docket', '/account', '/measurement', '/api/docket/stage', '/api/docket/attempts', '/notices/test?stage=x', '/notices/test?tier=certified&field.senderFullName=x']) assert(!robotsAllowed(robots, agent, path), 'Private crawler path allowed');
    if (production) for (const path of ['/', '/letters', '/companies', '/llms.txt']) assert(robotsAllowed(robots, agent, path), 'Public crawler path blocked');
  }
  for (const [job, slug] of JOBS) {
    const visible = allowed(slug);
    assert(sitemap.includes(`/notices/${slug}`) === visible && sitemap.includes(`/send/${job}`) === visible, 'Sitemap eligibility divergence');
  }
  const paths = ['/', '/letters', '/companies', ...JOBS.map(([p]) => `/send/${p}`), ...[JOBS[0], JOBS[3], JOBS[7]].map(([, s]) => `/notices/${s}`)];
  for (const path of paths) {
    const page = await context.newPage(); const start = performance.now(); let step = 'navigation', httpStatus = null, width = null;
    try {
      const response = await page.goto(opts.base + path, { waitUntil: 'domcontentloaded', timeout: 10000 });
      httpStatus = response?.status() ?? null; step = 'html-validation';
      report.checks.push({ check: 'timing', outcome: 'pass', ...diagnostic(null, { route: path, step: 'navigation', httpStatus, durationMs: performance.now() - start, build: report.build, policyRevision: report.policyRevision }) });
      assert(response && response.ok(), 'Non-success HTML response');
      const raw = await response.text();
      // Parse only the first response, with scripts/templates removed; never count hydration payload as HTML facts.
      const rawPage = await context.newPage();
      await rawPage.setContent(raw.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ''), { waitUntil: 'domcontentloaded' });
      const rawText = norm(await rawPage.locator('body').innerText()); await rawPage.close();
      let dom = await inspectDOM(page);
      assert(rawText.length > 180 && norm(dom.text).length > 180, 'Loading-only or empty first response');
      assert(dom.canonical === opts.base + path, 'Non-canonical public URL');
      assert(/not a law firm/i.test(rawText), 'Missing self-help disclosure');
      assert(!dom.schemas.includes(null), 'Invalid JSON-LD');
      assert(!dom.schemas.flatMap(schemaNodes).some(n => n['@type'] === 'Product'), 'Global Product markup remains');
      for (const [route, slug] of JOBS) {
        const links = dom.links.filter(l => l?.includes(`/notices/${slug}`));
        if (!allowed(slug)) assert(links.length === 0 && !JSON.stringify(dom.schemas).includes(`/notices/${slug}`), 'Withdrawn offer leak');
        if (path === `/send/${route}` && allowed(slug)) {
          const nodes = dom.schemas.flatMap(schemaNodes);
          assert(nodes.some(n => n['@type'] === 'Service') && nodes.some(n => n['@type'] === 'FAQPage'), 'Missing job schema');
          for (const [tier, cents] of Object.entries(TIERS)) {
            assert(links.some(l => new URL(l, opts.base).searchParams.get('tier') === tier), 'Missing direct tier link');
            assert(rawText.includes((cents / 100).toFixed(2)), 'Price absent from first-response body');
            assert(nodes.some(n => n['@type'] === 'Offer' && n.priceCurrency === 'USD' && Math.round(Number(n.price) * 100) === cents), 'Schema price mismatch');
          }
          assert(/fictional sample/i.test(rawText) && /DS-2026-SAMPLE/.test(rawText), 'Missing specimen/footer');
        }
      }
      const elapsedMs = performance.now() - start; assert(elapsedMs < 10000, 'HTML transition reached 10 seconds');
      await waitForPageStyles(page);
      for (const viewportWidth of [320, 390, 1280]) { width = viewportWidth; await page.setViewportSize({ width, height: 900 }); assertNoOverflow(await inspectDOM(page)); }
      width = null;
      report.checks.push({ check: 'html', path, outcome: 'pass', elapsedMs, ...diagnostic(null, { route: path, step, httpStatus, durationMs: elapsedMs, build: report.build, policyRevision: report.policyRevision }) });
    } catch (error) { report.checks.push({ check: 'html', outcome: 'fail', ...diagnostic(error, { route: path, step, width, httpStatus, durationMs: performance.now() - start, build: report.build, policyRevision: report.policyRevision }) }); }
    finally { await page.close(); }
  }
  // Synthetic private query variants; never output their URLs or bodies.
  for (const query of ['stage=DS-STAGE-invalid', 'stageId=DS-STAGE-invalid', 'field.senderFullName=Synthetic', 'senderFullName=Synthetic', 'senderAddressLine1=Synthetic']) {
    const page = await context.newPage(); const start = performance.now(); let httpStatus = null;
    try { const response = await page.goto(`${opts.base}/notices/${JOBS[0][1]}?${query}`); httpStatus = response?.status() ?? null; assert(privateHeaders(response.headers()), 'Private header failure'); assert((await inspectDOM(page)).canonical === `${opts.base}/notices/${JOBS[0][1]}`, 'Private canonical failure'); report.checks.push({ check: 'private-response', outcome: 'pass', ...diagnostic(null, { route: `/notices/${JOBS[0][1]}`, step: 'private-response', httpStatus, durationMs: performance.now() - start, build: report.build, policyRevision: report.policyRevision }) }); }
    catch (error) { report.checks.push({ check: 'private-response', outcome: 'fail', ...diagnostic(error, { route: `/notices/${JOBS[0][1]}`, step: 'private-response', httpStatus, durationMs: performance.now() - start, build: report.build, policyRevision: report.policyRevision }) }); }
    finally { await page.close(); }
  }
  await context.close();
}
function locator(page, target) {
  assert(target && typeof target === 'object', 'Step needs target');
  if (target.label) return page.getByLabel(target.label, { exact: true });
  if (target.role && target.name) return page.getByRole(target.role, { name: target.name, exact: true });
  if (target.testId) return page.getByTestId(target.testId);
  throw new Error('Use an accessible label, role/name, or testId');
}
async function journeyChecks(browser, opts, report) {
  const fixture = JSON.parse(await readFile(opts.fixture, 'utf8'));
  assert(fixture.synthetic === true && fixture.authorized === true && Array.isArray(fixture.scenarios) && fixture.scenarios.length, 'Explicit authorized synthetic fixture required');
  for (const scenario of fixture.scenarios) assert(/^[a-z0-9-]{1,64}$/.test(scenario.id) && Array.isArray(scenario.steps) && scenario.steps.length, 'Invalid scenario identifier or empty steps');
  for (const scenario of fixture.scenarios) for (const width of [320, 390, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
    let blocked = 0, lock, lockError = false; const pending = [];
    await context.route('**/*', async route => {
      const req = route.request();
      if (!requestAllowed(req.url(), req.method(), opts.base, true)) { blocked++; return route.abort(); }
      // Free/complimentary locks can dispatch without Stripe: forbid them before network I/O.
      if (new URL(req.url()).pathname === '/api/docket/lock-and-intent') {
        let body; try { body = req.postDataJSON(); } catch { blocked++; return route.abort(); }
        if (/"(?:promoCode|discountCode|coupon|comp|free)"\s*:/i.test(JSON.stringify(body))) { blocked++; return route.abort(); }
      }
      return route.continue();
    });
    const page = await context.newPage(); page.setDefaultTimeout(9500);
    page.on('response', response => {
      if (new URL(response.url()).pathname === '/api/docket/lock-and-intent' && response.ok()) pending.push((async () => { try { const data = await response.json(); validateLock(data); if (opts.stripeTest) assert(data.clientSecret?.startsWith('pi_'), 'Invalid test lock'); lock = data; } catch { lockError = true; } })());
    });
    const transitionsMs = []; const start = performance.now(); let currentStep = 'navigation', stepStart = start, httpStatus = null;
    const recordTiming = (step, durationMs, route = scenario.path, status = httpStatus) => report.checks.push({ check: 'timing', outcome: 'pass', ...diagnostic(null, { route, step, width, httpStatus: status, durationMs, build: report.build, policyRevision: report.policyRevision }) });
    page.on('requestfinished', request => {
      const path = new URL(request.url()).pathname; const step = path === '/api/docket/verify-address' ? 'cass' : path === '/api/docket/lock-and-intent' ? 'lock' : null;
      if (step) { const timing = request.timing(); recordTiming(step, timing.responseEnd, path, null); }
    });
    try {
      assert(typeof scenario.path === 'string' && scenario.path.startsWith('/') && !scenario.path.startsWith('//') && new URL(scenario.path, opts.base).origin === opts.base, 'Same-origin fixture path required');
      const response = await page.goto(opts.base + scenario.path, { waitUntil: 'domcontentloaded', timeout: 9500 });
      httpStatus = response?.status() ?? null; recordTiming('navigation', performance.now() - start);
      recordTiming('server-response', (await response?.request().timing())?.responseStart ?? 0);
      assert(response?.ok(), 'Journey entry failed');
      report.edge = { network: opts.network || 'unspecified',  cloudflare: Boolean(response.headers()['cf-ray']), vercel: Boolean(response.headers()['x-vercel-id']) };
      for (const step of scenario.steps) {
        assert(step.ready, 'Every step requires a next usable-state locator');
        currentStep = STEPS.has(step.phase) ? step.phase : 'usable-form'; stepStart = performance.now();
        const t = stepStart; const target = step.target ? locator(page, step.target) : null;
        if (step.action === 'fill') await target.fill(step.value);
        else if (step.action === 'select') await target.selectOption(step.value);
        else if (step.action === 'check') await target.check();
        else if (step.action === 'click') {
          const text = await target.innerText();
          assert(!/^(?:pay|send|submit|place order|complete purchase|confirm payment|dispatch)\b/i.test(text.trim()), 'Payment/dispatch button prohibited');
          await target.click();
        } else if (step.action === 'press') { assert(['Tab', 'Shift+Tab', 'ArrowDown', 'ArrowUp', 'Escape', 'Space'].includes(step.key), 'Unsafe keyboard action'); await target.press(step.key); }
        else if (step.action === 'back') await page.goBack();
        else if (step.action === 'reload') await page.reload();
        else if (step.action !== 'assert') throw new Error('Unknown fixture action');
        const ready = locator(page, step.ready); await ready.waitFor({ state: step.hidden ? 'hidden' : 'visible' });
        if (step.text !== undefined) assert(norm(await ready.innerText()).includes(step.text), 'Expected text missing');
        if (step.valueEquals !== undefined) assert(await ready.inputValue() === step.valueEquals, 'Input changed unexpectedly');
        const elapsed = performance.now() - t; transitionsMs.push(elapsed); recordTiming(currentStep, elapsed); assert(elapsed < 10000, 'Transition reached 10 seconds');
        const body = await page.locator('body').innerText();
        assert(!/verify you are human|checking your browser|complete the captcha|access denied/i.test(body), 'Site challenge encountered');
        if (step.audit) await uiAudit(page);
      }
      currentStep = 'review'; stepStart = performance.now();
      await Promise.all(pending); assert(!lockError, 'Invalid frozen response');
      await uiAudit(page);
      await page.evaluate(() => { document.documentElement.style.zoom = '2'; }); await uiAudit(page); await page.evaluate(() => { document.documentElement.style.zoom = ''; });
      if (scenario.expected === 'payment-ready') {
        assert(lock, 'No frozen lock observed');
        assert(lock.tier === scenario.tier && lock.amountCents === scenario.amountCents, 'Wrong selected tier/amount');
        const frozen = locator(page, scenario.frozenText); assert(await frozen.isVisible(), 'Frozen reading view not visible');
        const parsed = await context.newPage(); await parsed.setContent(lock.reviewPayload.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ''));
        const text = norm(await parsed.locator('body').innerText()); await parsed.close();
        const review = await frozen.innerText();
        const addressTexts = await Promise.all(['From', 'To'].map(async name => { const block = page.getByRole('heading', { name, exact: true }).locator('..').locator('p'); assert(await block.isVisible(), 'Frozen address not visible'); return block.innerText(); }));
        validateFrozenText(text, review, [lock.frozenSenderAddress, lock.frozenRecipientAddress], addressTexts);
        recordTiming('review', performance.now() - stepStart);
        currentStep = 'stripe-ready'; stepStart = performance.now();
        assert(await locator(page, scenario.paymentReady).isEnabled(), 'Payment form not ready');
        recordTiming('stripe-ready', performance.now() - stepStart);
        currentStep = 'link-visible'; stepStart = performance.now();
        const frames = page.frames().filter(f => /^https:\/\/(?:[^/]+\.)?stripe\.com\//.test(f.url()));
        assert(frames.length && (await Promise.all(frames.map(async f => (await f.getByText('Link', { exact: true }).count()) > 0 && await f.getByText('Link', { exact: true }).first().isVisible()))).some(Boolean), 'Stripe Link not visibly available');
        recordTiming('link-visible', performance.now() - stepStart);
      } else assert(scenario.expected === 'blocked' && scenario.blockedMessage && await locator(page, scenario.blockedMessage).isVisible(), 'Negative scenario lacks visible rejection');
      const activeMs = transitionsMs.reduce((sum, ms) => sum + ms, 0); const elapsedMs = performance.now() - start; assert(activeMs < 90000, 'Journey exceeds 90 seconds');
      report.checks.push({ check: opts.mode, scenarioIndex: fixture.scenarios.indexOf(scenario), width, outcome: 'pass', activeMs, elapsedMs, transitionsMs, blockedRequests: blocked, liveSubmitted: false });
    } catch (error) { report.checks.push({ check: opts.mode, width, outcome: 'fail', transitionsMs, activeMs: transitionsMs.reduce((sum, ms) => sum + ms, 0) + performance.now() - stepStart, elapsedMs: performance.now() - start, blockedRequests: blocked, liveSubmitted: false, ...diagnostic(error, { route: scenario.path, step: currentStep, width, httpStatus, durationMs: performance.now() - stepStart, build: report.build, policyRevision: report.policyRevision }) }); }
    finally { await context.close(); }
  }
}
export async function main(argv) {
  const opts = parseOptions(argv);
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true, executablePath: process.env.DS_CHROME_PATH });
  const report = { evidenceKind: 'chromium-regression', date: new Date().toISOString(), origin: opts.base, browser: browser.version(), build: revision(opts.build), policyRevision: revision(opts['policy-revision']), liveSubmitted: false, checks: [] };
  try { if (opts.mode === 'html') await htmlChecks(browser, opts, report); else await journeyChecks(browser, opts, report); }
  catch (error) { report.checks.push({ check: 'runner', outcome: 'fail', ...diagnostic(error, { build: report.build, policyRevision: report.policyRevision }) }); }
  finally { await browser.close(); }
  console.log(JSON.stringify(report, null, 2));
  if (!report.checks.length || report.checks.some(c => c.outcome !== 'pass')) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(process.argv.slice(2)).catch(() => { console.error('Browser runner failed configuration or startup; private details suppressed.'); process.exitCode = 1; });
