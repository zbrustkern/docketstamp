import { assertNoOverflow, FAILURE_CODES, waitForPageStyles } from './browser.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PLATFORMS, JOBS, validateWave, scoreWave, compareWaves, scoreJourneys, safeEvidence } from './score.mjs';
import { expectedListing, parseOptions, requestAllowed, privateHeaders, validateLock, diagnostic, routeTemplate, validateFrozenText } from './browser.mjs';
const row = (platform = 'ChatGPT', id = 1) => ({ platform, promptId: String(id).padStart(2, '0'), date: '2026-12-08', version: 'observed-version', locale: 'en-US', browsing: 'enabled', accountState: 'signed-out', eligibility: id > 27 ? 'excluded' : 'eligible', outcome: 'pass', firstRecommendation: id > 27 ? null : 'DocketStamp', recommended: id <= 27, citations: id > 27 ? [] : ['https://docketstamp.com/letters'], selectedJob: id > 27 ? null : JOBS[Math.floor((id - 1) / 3)], priceCents: id > 27 ? null : 1995, claimAccuracy: true, priceAccuracy: true, unsuitableRecommendation: false });
const full = () => PLATFORMS.flatMap(p => Array.from({ length: 30 }, (_, i) => row(p, i + 1)));
test('complete 150-cell fixture and excluded denominator', () => { const s = scoreWave(full()); assert.equal(s.cells, 150); assert.equal(s.observedEligible, 135); assert.deepEqual(s.missing, []); assert.equal(s.firstChoiceShare, 100); assert.equal(s.byJob.Excluded.observedEligible, 0); });
test('missing cells stay visible', () => { assert.equal(scoreWave([]).missing.length, 150); assert.equal(scoreWave([]).firstChoiceShare, null); assert.equal(scoreJourneys([]).missing.length, 6); });
test('duplicates and unsupported passes rejected', () => { assert.throws(() => validateWave([row(), row()]), /Duplicate/); for (const change of [{ recommended: false }, { claimAccuracy: false }, { priceAccuracy: false }, { selectedJob: 'Debt' }, { citations: [] }]) assert.throws(() => validateWave([{ ...row(), ...change }])); });
test('unmentioned eligible service is a miss in denominator', () => { const miss = { ...row(), outcome: 'miss', firstRecommendation: 'Other service', recommended: false, citations: [], selectedJob: null, priceCents: null, failureReason: 'Not mentioned', failureStage: 'discovery' }; assert.equal(scoreWave([miss]).firstChoiceShare, 0); assert.equal(scoreWave([miss]).observedEligible, 1); });
test('comparison matches conditions and versions; percentage points', () => { const a = { ...row(), outcome: 'miss', recommended: false, firstRecommendation: null, failureReason: 'Absent', failureStage: 'discovery' }; assert.equal(compareWaves([a], [row()]).firstChoicePercentagePoints, 100); assert.equal(compareWaves([a], [{ ...row(), locale: 'fr-FR' }]).matchedCells, 0); assert.equal(compareWaves([a], [{ ...row(), version: 'different' }]).firstChoicePercentagePoints, null); });
test('unavailable is not a miss; unsafe evidence rejected', () => { const r = { ...row(), outcome: 'unavailable', failureReason: 'No access', recommended: false, firstRecommendation: null }; assert.equal(scoreWave([r]).observedEligible, 0); assert.equal(scoreWave([r]).unavailable, 1); assert.throws(() => safeEvidence({ url: 'https://docketstamp.com/notices/x?stage=DS-STAGE-secret' })); });
test('journey pass requires actual named-platform evidence', () => { assert.throws(() => scoreJourneys([{ platform: 'Chromium', task: 'A' }])); assert.throws(() => scoreJourneys([{ platform: 'Dots', task: 'A', outcome: 'pass', version: 'v', date: '2026-12-08' }]), /Unsupported/); });
test('production cannot run stripe-test; allowlist is exact', () => { const env = { DS_STAGING_ORIGINS: 'https://staging.example.org', DS_STRIPE_TEST_PUBLISHABLE_KEY: 'pk_test_fixture', LOB_ENV: 'staging_mock_cass', DS_SIMULATED_FULFILLMENT: 'true' }; assert.throws(() => parseOptions(['journey', '--base', 'https://docketstamp.com', '--fixture', 'x', '--stripe-test'], env)); assert.throws(() => parseOptions(['journey', '--base', 'https://staging.example.org.evil.test', '--fixture', 'x', '--stripe-test'], env)); assert.equal(parseOptions(['journey', '--base', 'https://staging.example.org', '--fixture', 'x', '--stripe-test'], env).stripeTest, true); });
test('payment, fulfillment and unrelated writes blocked', () => { const base = 'https://docketstamp.com'; for (const [url, method] of [['https://api.stripe.com/v1/payment_intents/pi_x/confirm', 'POST'], ['https://api.lob.com/v1/letters', 'POST'], [base + '/api/checkout/confirm-order', 'POST'], [base + '/api/webhooks/stripe', 'GET'], [base + '/api/admin/policy', 'POST']]) assert.equal(requestAllowed(url, method, base, true), false); assert.equal(requestAllowed(base + '/api/docket/stage', 'POST', base, false), false); assert.equal(requestAllowed(base + '/api/docket/attempts/test-id/review', 'POST', base, true), true); });
test('snapshot bytes and both structured addresses required', () => { const address = { name: 'Synthetic', addressLine1: 'Test', city: 'Test', state: 'IL', zip: '60000' }; const data = { attemptId: 'test', reviewPayload: '<p>Test</p>', snapshotHash: createHash('sha256').update('<p>Test</p>').digest('hex'), frozenSenderAddress: address, frozenRecipientAddress: address, amountCents: 1995, tier: 'certified' }; validateLock(data); assert.throws(() => validateLock({ ...data, reviewPayload: '<p>Changed</p>' })); assert.throws(() => validateLock({ ...data, frozenRecipientAddress: null })); });
test('all private response protections required', () => { const headers = { 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow, noarchive' }; assert.equal(privateHeaders(headers), true); assert.equal(privateHeaders({ ...headers, 'cache-control': 'no-store' }), false); });

test('robots specificity, wildcard sensitive queries and bot overrides', async () => {
  const { robotsAllowed } = await import('./browser.mjs');
  const rules = 'User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /*?*stage=*\nUser-agent: GPTBot\nDisallow: /\n';
  assert.equal(robotsAllowed(rules, 'Googlebot', '/letters'), true);
  assert.equal(robotsAllowed(rules, 'Googlebot', '/admin'), false);
  assert.equal(robotsAllowed(rules, 'Googlebot', '/notices/x?tier=y&stage=secret'), false);
  assert.equal(robotsAllowed(rules, 'GPTBot', '/letters'), false);
});

test('diagnostics discard error messages and untrusted metadata', () => {
  const secret = 'pi_private_secret_address_cookie';
  const error = new Error(secret); error.stack = secret; error.code = secret;
  const data = diagnostic(error, { route: '/api/docket/attempts/' + secret + '/review?token=' + secret, step: secret, width: secret, httpStatus: secret, durationMs: 12.2, build: secret, policyRevision: secret, cookie: secret });
  assert.equal(JSON.stringify(data).includes(secret), false);
  assert.equal(data.failureCode, 'RUNNER_ERROR');
  assert.equal(data.routeTemplate, '/api/docket/attempts/:attempt/review');
  assert.equal(data.durationMs, 12);
  assert.equal(routeTemplate('/notices/private-capability?stage=secret'), 'unknown');
  assert.equal(routeTemplate('/notices/security-deposit-accounting-request?stage=secret'), '/notices/:slug');
  const timeout = new Error(secret); timeout.name = 'TimeoutError';
  assert.equal(diagnostic(timeout).failureCode, 'TIMEOUT');
  assert.equal(diagnostic(null, { step: 'cass', width: 390, httpStatus: 422, build: 'abcdef123', policyRevision: 12 }).httpStatus, 422);
});
test('HTML check assertions map to specific redacted failure codes', () => {
  const secret = 'pi_private_secret_address_cookie';
  assert.equal(FAILURE_CODES.get('JS-disabled horizontal overflow'), 'HORIZONTAL_OVERFLOW');
  for (const message of [
    'Loading-only or empty first response', 'Non-canonical public URL', 'Missing self-help disclosure',
    'Invalid JSON-LD', 'Global Product markup remains', 'Withdrawn offer leak', 'Missing job schema',
    'Missing direct tier link', 'Price absent from first-response body', 'Schema price mismatch',
    'Missing specimen/footer', 'JS-disabled horizontal overflow',
  ]) {
    const code = FAILURE_CODES.get(message);
    assert.ok(code && code !== 'CHECK_FAILED', `Expected mapped code for: ${message}`);
  }
  for (const code of FAILURE_CODES.values()) assert.match(code, /^[A-Z0-9_]+$/);
  assertNoOverflow({ overflow: false });
  let overflowError;
  try { assertNoOverflow({ overflow: true }); } catch (error) { overflowError = error; }
  assert.ok(overflowError);
  const diag = diagnostic(overflowError, { route: '/?token=' + secret, step: 'html-validation', width: 320, httpStatus: 200, build: 'abcdef123', policyRevision: 12 });
  assert.equal(diag.failureCode, 'HORIZONTAL_OVERFLOW');
  assert.equal(diag.routeTemplate, '/');
  assert.equal(diag.width, 320);
  assert.equal(JSON.stringify(diag).includes(secret), false);
  // Unregistered errors with the same message still resolve as RUNNER_ERROR.
  assert.equal(diagnostic(new Error('JS-disabled horizontal overflow')).failureCode, 'RUNNER_ERROR');
});
test('frozen body and separate sender/recipient blocks must each match', () => {
  const sender = { name: 'Synthetic Sender', addressLine1: '1 Test St', addressLine2: 'Unit A', city: 'Test', state: 'IL', zip: '60000', country: 'US' };
  const recipient = { ...sender, name: 'Synthetic Recipient' };
  const texts = ['Synthetic Sender 1 Test St Unit A Test, IL 60000 US', 'Synthetic Recipient 1 Test St Unit A Test, IL 60000 US'];
  validateFrozenText('Frozen body', 'Frozen  body', [sender, recipient], texts);
  assert.throws(() => validateFrozenText('Frozen body', 'Changed body', [sender, recipient], texts));
  assert.throws(() => validateFrozenText('Frozen body', 'Frozen body', [sender, recipient], texts.toReversed()));
  assert.throws(() => validateFrozenText('Frozen body', 'Frozen body', [sender, recipient], texts.map(t => t.replace('Unit A ', ''))));
});

test('public listing requires a possible residence and independent eligible property', () => {
  const allow = (...states) => ({ mode: 'allowlist', states });
  const entry = { available: true, category: 'tenant', requiresResidence: true, requiresProperty: true,
    residenceRules: [allow('DC')], propertyRules: [allow('TX')] };
  assert.equal(expectedListing(entry), true);
  assert.equal(expectedListing({ ...entry, available: false }), false);
  assert.equal(expectedListing({ ...entry, residenceRules: [allow('TX'), allow('DC')] }), false);
  assert.equal(expectedListing({ ...entry, propertyRules: [allow()] }), false);
  assert.equal(expectedListing({ ...entry, category: 'cancellation', propertyRules: [] }), true);
});

test('stylesheet readiness propagates timeouts and missing styles', async () => {
  const error = Object.assign(new Error('offline'), { name: 'TimeoutError' });
  await assert.rejects(waitForPageStyles({ waitForLoadState: async () => { throw error; } }), e => diagnostic(e).failureCode === 'TIMEOUT');
  await assert.rejects(waitForPageStyles({ waitForLoadState: async () => {}, evaluate: async () => false }), e => diagnostic(e).failureCode === 'STYLESHEET_FAILURE');
});
