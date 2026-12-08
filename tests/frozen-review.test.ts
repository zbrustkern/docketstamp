import { observeAcquisition } from '../lib/acquisition';
import { createHash } from 'node:crypto';
import { GOOGLE_CONVERSION_CONSENT_COOKIE, verifyConsentSessionToken } from '../lib/admin-console/advertising/consent';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { withVerifiedLockFixture } from './helpers/verified-lock-fixture';
import { computeFrozenReviewHash, frozenBodyText, frozenReviewText, isValidFrozenReview } from '../src/lib/docket/frozen-review';
import { persistedFrozenReview } from '../src/lib/docket/frozen-review-server';

function withConsentSigningKey(t: TestContext) {
  const previous = process.env.GOOGLE_CONVERSION_CONSENT_SIGNING_KEY;
  process.env.GOOGLE_CONVERSION_CONSENT_SIGNING_KEY = 'offline_frozen_review_signing_key_32_chars';
  t.after(() => {
    if (previous === undefined) delete process.env.GOOGLE_CONVERSION_CONSENT_SIGNING_KEY;
    else process.env.GOOGLE_CONVERSION_CONSENT_SIGNING_KEY = previous;
  });
}

const fixture = (suffix: string, discountCode?: string) => withVerifiedLockFixture({
  slug: 'arbitration-opt-out-procedure-request', tier: 'certified', customerEmail: 'synthetic@example.com',
  docketId: `DS-2026-${suffix}`, draftId: `review_${suffix}`, draftRevision: 1,
  checkoutCapability: `review_fixture_capability_${suffix}_00000000000000`, idempotencyKey: `review_fixture_request_${suffix}`, discountCode,
  signatureAdoption: { adopted: true, affirmed: true, signerName: 'Taylor Morgan' },
  userValues: {
    senderFullName: 'Taylor Morgan', senderAddressLine1: '42 Current Street', senderAddressLine2: 'Unit 6', senderCity: 'Indianapolis', senderState: 'IN', senderZip: '46204',
    recipientFormalName: 'Example Devices', recipientAddressLine1: '15 Market Square', recipientAddressLine2: 'Suite 3', recipientCity: 'Carmel', recipientState: 'IN', recipientZip: '46032',
    consumerResidenceState: 'IN', productOrPlatformName: 'Example & <Device>', accountIdentifier: 'test-account', termsEffectiveOrPurchaseDate: '2026-11-01',
  },
});
const request = (body: unknown, headers: Record<string, string> = {}) => new NextRequest('http://localhost/api/docket/lock-and-intent', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

test('frozen review survives fresh, reused, recovered and legacy locks without re-rendering; tampering blocks', async t => {
  withConsentSigningKey(t);
  const [{ POST }, { POST: recover }, db, { getAttempt }] = await Promise.all([
    import('../app/api/docket/lock-and-intent/route'), import('../app/api/docket/attempts/[attemptId]/review/route'),
    import('../lib/firebase-admin'), import('../src/lib/checkout-attempts/store'),
  ]);
  const touch = observeAcquisition({
    path: '/send/security-deposit-letter', surface: 'send_landing', sessionId: 'guest_session',
    search: '?utm_source=instagram&utm_medium=organic_social&utm_campaign=docketstamp_launch&utm_content=bio_deposit',
    origin: 'https://docketstamp.com', touchId: 'guest_touch', now: Date.now(),
  }).touch;
  const body = { ...fixture('REV001'), telemetrySessionId: 'guest_session',
    acquisitionV2: { schemaVersion: 2, firstObserved: touch, currentSession: touch, persistence: 'persistent', missingReasons: [] } };
  const firstResponse = await POST(request(body));
  const first = await firstResponse.json();
  assert.equal(firstResponse.status, 200, JSON.stringify(first));
  assert.equal(firstResponse.headers.get('cache-control'), 'private, no-store');
  assert.equal(firstResponse.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(firstResponse.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');
  const cookie = firstResponse.cookies.get(GOOGLE_CONVERSION_CONSENT_COOKIE)!;
  assert.ok(cookie?.value);
  const nonce = verifyConsentSessionToken(cookie.value);
  assert.ok(nonce);
  assert.match(firstResponse.headers.get('set-cookie')!, /HttpOnly/i);
  assert.match(firstResponse.headers.get('set-cookie')!, /SameSite=lax/i);
  const originalOrder = (await db.getOrderById(first.orderId))!;
  assert.equal(originalOrder.marketingConsentEvidence?.sessionBinding, createHash('sha256').update(nonce).digest('hex'));
  assert.equal(originalOrder.attribution?.utmSource, 'instagram');
  assert.equal(originalOrder.attribution?.utmMedium, 'organic_social');
  assert.equal(originalOrder.attribution?.utmCampaign, 'docketstamp_launch');
  assert.equal(originalOrder.attribution?.utmContent, 'bio_deposit');
  assert.deepEqual(originalOrder.acquisitionV2?.currentSession?.social, touch?.social);
  const originalSecret = first.clientSecret;
  assert.ok(isValidFrozenReview(first));
  assert.equal(first.frozenSenderAddress.addressLine2, 'Unit 6');
  assert.equal(first.frozenRecipientAddress.addressLine2, 'Suite 3');
  assert.ok(!first.reviewPayload.split('class="docket-stamp-box"')[0].includes('42 Current Street'), 'Lob physical clear zone has no sender address');
  const text = frozenReviewText(first);
  assert.ok(text.indexOf('42 Current Street') < text.indexOf('DOCKETSTAMP'));
  assert.match(text, /Example & <Device>/);
  assert.match(text, /\/s\/ Taylor Morgan/);
  assert.match(text, /not a law firm/);
  const replayResponse = await POST(request(body)); // Simulate a lost response, including its cookie.
  assert.equal(replayResponse.headers.get('set-cookie'), null);
  const replay = await replayResponse.json();
  assert.equal(replay.clientSecret, originalSecret);
  assert.deepEqual((await db.getOrderById(first.orderId))?.acquisitionV2, originalOrder.acquisitionV2);
  assert.equal(replay.orderId, first.orderId);
  assert.deepEqual((await db.getOrderById(first.orderId))?.marketingConsentEvidence, originalOrder.marketingConsentEvidence);
  const boundResponse = await POST(request(fixture('REV004'), { Cookie: `${GOOGLE_CONVERSION_CONSENT_COOKIE}=${cookie.value}` }));
  assert.equal(boundResponse.status, 200);
  assert.equal(boundResponse.headers.get('set-cookie'), null, 'existing signed binding is not rotated');
  const bound = await boundResponse.json();
  assert.equal((await db.getOrderById(bound.orderId))?.marketingConsentEvidence?.sessionBinding, originalOrder.marketingConsentEvidence?.sessionBinding);
  assert.equal(replay.attemptId, first.attemptId);
  assert.equal(replay.reviewPayload, first.reviewPayload);
  assert.equal(replay.frozenReviewHash, first.frozenReviewHash);
  const context = { params: Promise.resolve({ attemptId: first.attemptId }) };
  const recoverBody = { checkoutCapability: body.checkoutCapability, draftId: body.draftId, draftRevision: body.draftRevision };
  const recovered = await recover(request(recoverBody), context);
  assert.equal(recovered.status, 200);
  assert.deepEqual(await recovered.json(), persistedFrozenReview((await db.getOrderById(first.orderId))!, (await getAttempt(first.attemptId))!));
  assert.equal((await recover(request({ ...recoverBody, checkoutCapability: 'wrong' }), context)).status, 404);
  assert.equal((await recover(request({ ...recoverBody, draftRevision: 2 }), context)).status, 409);
  const order = (await db.getOrderById(first.orderId))!;
  const attempt = (await getAttempt(first.attemptId))!;
  const reordered = Object.fromEntries(Object.entries(order.frozenSenderAddress!).reverse());
  assert.ok(isValidFrozenReview(persistedFrozenReview({ ...order, frozenSenderAddress: reordered } as typeof order, attempt)));
  const legacy = { ...order }; delete legacy.frozenSenderAddress; delete legacy.frozenRecipientAddress; delete legacy.frozenReviewHash;
  assert.ok(isValidFrozenReview(persistedFrozenReview(legacy, attempt)));
  assert.equal(legacy.frozenReviewHash, undefined, 'legacy record is never rewritten');
  for (const change of [{ reviewPayload: first.reviewPayload + 'x' }, { amountCents: 1 }, { attemptId: 'other' }, { quoteVersion: 'changed' }, { frozenRecipientAddress: { ...first.frozenRecipientAddress, addressLine2: 'Other unit' } }]) {
    assert.equal(isValidFrozenReview({ ...first, ...change }), false);
  }
  assert.throws(() => persistedFrozenReview({ ...order, returnAddress: { ...order.returnAddress, street2: 'Other unit' } }, attempt));
  await db.firestoreDb.collection('orders').doc(first.orderId).update({ documentHtml: '' });
  const missing = await recover(request(recoverBody), context);
  assert.equal(missing.status, 503);
  assert.equal(missing.headers.get('cache-control'), 'private, no-store');
});

test('free and discounted locks bind the final cents and saved addresses on replay', async t => {
  withConsentSigningKey(t);
  const [{ POST }, db] = await Promise.all([import('../app/api/docket/lock-and-intent/route'), import('../lib/firebase-admin')]);
  for (const [suffix, percent, cents] of [['REV002', 100, 0], ['REV003', 20, 1596]] as const) {
    const discountCode = `FROZEN${suffix}`;
    await db.firestoreDb.collection('discount_codes').doc(discountCode).set({ code: discountCode, type: 'PERCENTAGE', value: percent, isActive: true, usedCount: 0 });
    const body = fixture(suffix, discountCode);
    const response = await POST(request(body)); const data = await response.json();
    assert.equal(response.status, 200, JSON.stringify(data));
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');
    assert.equal(Boolean(response.cookies.get(GOOGLE_CONVERSION_CONSENT_COOKIE)), cents > 0);
    assert.equal(data.amountCents, cents);
    if (cents === 0) assert.equal(data.clientSecret, null);
    assert.ok(isValidFrozenReview(data));
    assert.equal(computeFrozenReviewHash(data), data.frozenReviewHash);
    const replay = await (await POST(request(body))).json();
    assert.equal(replay.frozenReviewHash, data.frozenReviewHash);
    assert.deepEqual(replay.frozenRecipientAddress, data.frozenRecipientAddress);
  }
});

test('reading text decodes escaped markup only after removing document markup', () => {
  assert.equal(frozenBodyText('<html><head><title>Not body</title></head><body><p>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p><p>A &amp; B &#039;ok&#039;</p><script>not text</script></body></html>'), '<script>alert("x")</script>\n\nA & B \'ok\'');
});

test('missing consent secret preserves checkout without inventing a session or conversion', async () => {
  const keys = ['GOOGLE_CONVERSION_CONSENT_SIGNING_KEY', 'ADMIN_SESSION_SIGNING_KEY'] as const;
  const saved = keys.map(key => process.env[key]);
  keys.forEach(key => delete process.env[key]);
  try {
    const [{ POST }, db, { POST: purchase }] = await Promise.all([import('../app/api/docket/lock-and-intent/route'), import('../lib/firebase-admin'), import('../app/api/marketing/purchase/route')]);
    const response = await POST(request(fixture('REV005')));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('set-cookie'), null);
    const data = await response.json();
    assert.ok(isValidFrozenReview(data));
    const order = (await db.getOrderById(data.orderId))!;
    assert.equal(order.marketingConsentEvidence?.sessionBinding, '');
    assert.equal(order.marketingConsentEvidence?.status, 'unknown');
    const conversion = await purchase(new NextRequest('http://localhost/api/marketing/purchase', { method: 'POST', headers: { Origin: 'http://localhost' }, body: JSON.stringify({ orderId: data.orderId }) }));
    assert.equal(conversion.status, 204);
  } finally {
    keys.forEach((key, index) => { if (saved[index] === undefined) delete process.env[key]; else process.env[key] = saved[index]; });
  }
});
