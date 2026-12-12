import { seedHistoricalUnrestrictedPolicyForTests } from './helpers/historical-policy';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { withVerifiedLockFixture } from './helpers/verified-lock-fixture';

Object.assign(process.env, {
  NODE_ENV: 'test', ENVIRONMENT: 'local', USE_MOCK_FIRESTORE: 'true', MOCK_FIRESTORE_MEMORY_ONLY: 'true',
  ALLOW_LOCAL_MOCK_PAYMENTS: 'true', LOB_ENV: 'staging_mock_cass',
});
delete process.env.STRIPE_SECRET_KEY;
delete process.env['stripe-secret-key'];

const checkout = (key: string, consumerResidenceState: string) => withVerifiedLockFixture({
  slug: '30-day-mandatory-arbitration-opt-out-notice', tier: 'certified', draftId: 'geography_' + key,
  idempotencyKey: 'geography_' + key, checkoutCapability: 'cc_geography_synthetic_fixture_only_' + key,
  customerEmail: 'fixture@example.test', docketId: 'DS-2026-ALT001',
  userValues: {
    consumerResidenceState, senderFullName: 'Alex Example', senderAddressLine1: '123 Example Street',
    senderCity: 'Austin', senderState: 'TX', senderZip: '78701',
    recipientFormalName: 'Example Devices', recipientAddressLine1: '1 Sample Way',
    recipientCity: 'San Jose', recipientState: 'CA', recipientZip: '95110',
    productOrPlatformName: 'Example Device', accountIdentifier: 'fixture', termsEffectiveOrPurchaseDate: '2026-11-01',
  },
  signatureAdoption: { signerName: 'Alex Example', affirmed: true, adopted: true },
});

async function lock(body: unknown) {
  const { POST } = await import('../app/api/docket/lock-and-intent/route');
  return POST(new NextRequest('http://localhost/api/docket/lock-and-intent', { method: 'POST', body: JSON.stringify(body) }));
}

async function counts() {
  const { firestoreDb } = await import('../lib/firebase-admin');
  return Promise.all(['orders', 'checkout_attempts_v1', 'checkout_drafts_v1', 'checkout_idempotency_v1', 'staged_drafts_v1']
    .map(async collection => (await firestoreDb.collection(collection).get()).size));
}

test('new denials precede address verification and leave no checkout attempt, key or frozen order', async () => {
  const before = await counts();
  for (const [value, code] of [['CA', 'LOCATION_UNAVAILABLE'], ['', 'LOCATION_REQUIRED'], ['ZZ', 'INVALID_LOCATION']]) {
    const body = checkout('rejected', value);
    const response = await lock({ ...body, verificationEvidence: { sender: 'stale' } });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).code, code);
  }
  // A known exclusion must win even when the deposit schema also needs the property.
  const partial = await lock({ slug: 'security-deposit-accounting-request', userValues: { consumerResidenceState: 'NC' } });
  assert.equal(partial.status, 403);
  assert.equal((await partial.json()).code, 'LOCATION_UNAVAILABLE');
  assert.deepEqual(await counts(), before);
});

test('a later policy cutoff preserves exact frozen checkout replay, never a changed payload or fresh lock', async () => {
  const { firestoreDb } = await import('../lib/firebase-admin');
  const policy = await import('../lib/template-policy-store');
  const before = await seedHistoricalUnrestrictedPolicyForTests();
  const body = checkout('prior', 'CA');
  const first = await lock(body);
  assert.equal(first.status, 200);
  const original = await first.json();
  const existing = await counts();
  const ref = firestoreDb.collection('template_availability_v1').doc('policy_' + before.environment);
  try {
    await policy.commitTemplateMutation('fixture@example.test', {
      action: 'set_global', expectedRevision: before.revision, requestId: 'checkout-cutoff',
      reason: 'Exercise local policy cutoff', global: { ...before.global, residence: { mode: 'blocklist', states: ['AZ', 'CA', 'NC'] } },
    });
    const replay = await lock(body);
    assert.equal(replay.status, 200);
    const restored = await replay.json();
    for (const key of ['orderId', 'attemptId', 'clientSecret', 'reviewPayload', 'frozenReviewHash']) {
      assert.equal(restored[key], original[key]);
    }
    const order = await firestoreDb.collection('orders').doc(original.orderId).get();
    assert.equal(restored.paymentIntentId, order.data()?.stripePaymentId);
    const changed = await lock({ ...body, userValues: { ...body.userValues, consumerResidenceState: 'TX' } });
    assert.equal((await changed.json()).code, 'IDEMPOTENCY_KEY_REUSED');
    const denied = await lock(checkout('new', 'CA'));
    assert.equal((await denied.json()).code, 'LOCATION_UNAVAILABLE');
    assert.deepEqual(await counts(), existing);
  } finally {
    await ref.delete();
  }
});

for (const path of ['checkout', 'stage']) {
  test(`a policy update before the ${path} transaction denies the save without side effects`, async t => {
    const { firestoreDb } = await import('../lib/firebase-admin');
    const { getPolicyDocument, commitTemplateMutation } = await import('../lib/template-policy-store');
    const { createStagedDraft } = await import('../app/api/docket/stage/stage-store');
    const policy = await getPolicyDocument();
    const ref = firestoreDb.collection('template_availability_v1').doc('policy_' + policy.environment);
    const run = firestoreDb.runTransaction.bind(firestoreDb);
    const before = await counts();
    let changed = false;
    t.mock.method(firestoreDb, 'runTransaction', async (fn: Parameters<typeof run>[0]) => {
      if (!changed) {
        changed = true;
        await commitTemplateMutation('fixture@example.test', {
          action: 'set_global', expectedRevision: policy.revision, requestId: 'race-cutoff-' + path,
          reason: 'Exercise local concurrent update', global: { ...policy.global, enabled: false },
        });
      }
      return run(fn);
    });
    try {
      const result = path === 'checkout'
        ? await (await lock(checkout('racing', 'TX'))).json()
        : await createStagedDraft({ noticeSlug: 'arbitration-opt-out-procedure-request', fieldValues: { consumerResidenceState: 'TX' } });
      assert.equal(changed, true);
      assert.equal(result.code, 'TEMPLATE_UNAVAILABLE');
      assert.equal(result.reviewUrl, undefined);
      assert.equal(result.clientSecret, undefined);
      assert.deepEqual(await counts(), before);
    } finally {
      await ref.delete();
    }
  });
}

test('a failed checkout transaction leaves the same request retryable', async t => {
  const { firestoreDb } = await import('../lib/firebase-admin');
  const before = await counts();
  const body = checkout('retry', 'DC');
  const failure = t.mock.method(firestoreDb, 'runTransaction', async () => { throw new Error('simulated transaction failure'); });
  const rejected = await lock(body);
  assert.equal(rejected.status, 500);
  assert.deepEqual(await counts(), before);
  failure.mock.restore();
  const retried = await lock(body);
  assert.equal(retried.status, 200);
  const replay = await lock(body);
  assert.equal((await replay.json()).orderId, (await retried.json()).orderId);
});
