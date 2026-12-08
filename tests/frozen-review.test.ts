import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { withVerifiedLockFixture } from './helpers/verified-lock-fixture';
import { computeFrozenReviewHash, frozenBodyText, frozenReviewText, isValidFrozenReview } from '../src/lib/docket/frozen-review';
import { persistedFrozenReview } from '../src/lib/docket/frozen-review-server';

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
const request = (body: unknown) => new NextRequest('http://localhost/api/docket/lock-and-intent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('frozen review survives fresh, reused, recovered and legacy locks without re-rendering; tampering blocks', async () => {
  const [{ POST }, { POST: recover }, db, { getAttempt }] = await Promise.all([
    import('../app/api/docket/lock-and-intent/route'), import('../app/api/docket/attempts/[attemptId]/review/route'),
    import('../lib/firebase-admin'), import('../src/lib/checkout-attempts/store'),
  ]);
  const body = fixture('REV001');
  const firstResponse = await POST(request(body));
  const first = await firstResponse.json();
  assert.equal(firstResponse.status, 200, JSON.stringify(first));
  assert.equal(firstResponse.headers.get('cache-control'), 'private, no-store');
  assert.ok(isValidFrozenReview(first));
  assert.equal(first.frozenSenderAddress.addressLine2, 'Unit 6');
  assert.equal(first.frozenRecipientAddress.addressLine2, 'Suite 3');
  assert.ok(!first.reviewPayload.split('class="docket-stamp-box"')[0].includes('42 Current Street'), 'Lob physical clear zone has no sender address');
  const text = frozenReviewText(first);
  assert.ok(text.indexOf('42 Current Street') < text.indexOf('DOCKETSTAMP'));
  assert.match(text, /Example & <Device>/);
  assert.match(text, /\/s\/ Taylor Morgan/);
  assert.match(text, /not a law firm/);
  const replay = await (await POST(request(body))).json();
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

test('free and discounted locks bind the final cents and saved addresses on replay', async () => {
  const [{ POST }, db] = await Promise.all([import('../app/api/docket/lock-and-intent/route'), import('../lib/firebase-admin')]);
  for (const [suffix, percent, cents] of [['REV002', 100, 0], ['REV003', 20, 1596]] as const) {
    const discountCode = `FROZEN${suffix}`;
    await db.firestoreDb.collection('discount_codes').doc(discountCode).set({ code: discountCode, type: 'PERCENTAGE', value: percent, isActive: true, usedCount: 0 });
    const body = fixture(suffix, discountCode);
    const response = await POST(request(body)); const data = await response.json();
    assert.equal(response.status, 200, JSON.stringify(data));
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
