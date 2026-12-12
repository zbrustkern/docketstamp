import { seedHistoricalUnrestrictedPolicyForTests } from './helpers/historical-policy';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CREDIT_HOLD_SLUG, GEOGRAPHIC_AVAILABILITY_MESSAGE, US_STATE_CODES,
  evaluateTemplateAvailability, effectiveAllowedStates, getPubliclyEligibleSlugs,
  hasStandardGeography, isPublicTemplateEligible, withGeographicExclusions,
  type GeoRule, type PublicTemplateAvailability,
} from '../src/lib/docket/template-policy';

const expectedSlugs = [
  'tenant-notice-of-intent-to-vacate', 'security-deposit-accounting-request',
  'tenant-repair-and-maintenance-notice', 'debt-dispute-information-request',
  'service-cancellation-request', 'product-complaint-refund-request',
  'arbitration-opt-out-procedure-request', 'personal-data-deletion-request',
].sort();
const standard: GeoRule = { mode: 'blocklist', states: ['AZ', 'CA', 'NC'] };
const all: GeoRule = { mode: 'all', states: [] };
const fixture = (): PublicTemplateAvailability => ({
  slug: 'fixture', title: 'Fixture', category: 'tenant', contentDigest: 'a'.repeat(64),
  available: true, reason: null, reasonCode: null, requiresResidence: true, requiresProperty: true,
  residenceRules: [standard, all], propertyRules: [standard, all],
});

test('blocked declarations win immediately; prompts remain field-specific; mailing states confer no eligibility', () => {
  const entry = fixture();
  for (const nexus of [{ consumerResidenceState: 'CA', propertyState: 'TX' }, { consumerResidenceState: 'TX', propertyState: 'AZ' },
    { consumerResidenceState: 'NC' }, { propertyState: 'CA' }, { consumerResidenceState: 'bad', propertyState: 'AZ' }]) {
    const result = evaluateTemplateAvailability(entry, nexus);
    assert.equal(result.code, 'LOCATION_UNAVAILABLE');
    assert.equal(result.message, GEOGRAPHIC_AVAILABILITY_MESSAGE);
    assert.deepEqual(result.requiredFields, []);
  }
  assert.deepEqual(evaluateTemplateAvailability(entry, {}).requiredFields, ['consumerResidenceState', 'propertyState']);
  assert.deepEqual(evaluateTemplateAvailability(entry, { consumerResidenceState: 'DC' }).requiredFields, ['propertyState']);
  assert.deepEqual(evaluateTemplateAvailability(entry, { consumerResidenceState: 'ZZ', propertyState: 'TX' }).requiredFields, ['consumerResidenceState']);
  assert.equal(evaluateTemplateAvailability(entry, { consumerResidenceState: ' dc ', propertyState: 'TX' }).allowed, true);
  const hardware = { ...entry, category: 'cancellation', requiresProperty: false, propertyRules: [] };
  assert.equal(evaluateTemplateAvailability(hardware, { consumerResidenceState: 'TX', recipientState: 'CA', senderState: 'NC' } as any).allowed, true);
  assert.equal(evaluateTemplateAvailability(hardware, { senderState: 'TX', recipientState: 'TX' } as any).code, 'LOCATION_REQUIRED');
});

test('discovery checks independent nonempty sets; standard geography means exactly 48 matching codes', () => {
  const entry = fixture();
  assert.equal(isPublicTemplateEligible(entry), true);
  assert.equal(hasStandardGeography(entry), true);
  assert.equal(hasStandardGeography({ ...entry, residenceRules: [{ mode: 'blocklist', states: ['AZ', 'CA', 'NY'] }] }), false);
  assert.equal(hasStandardGeography({ ...entry, propertyRules: [{ mode: 'allowlist', states: ['TX'] }] }), false);
  const distinct = { ...entry, residenceRules: [{ mode: 'allowlist' as const, states: ['DC'] }], propertyRules: [{ mode: 'allowlist' as const, states: ['TX'] }] };
  assert.equal(isPublicTemplateEligible(distinct), true);
  assert.equal(evaluateTemplateAvailability(distinct, { consumerResidenceState: 'DC', propertyState: 'TX' }).allowed, true);
  for (const rules of [[{ mode: 'allowlist', states: [] }], [{ mode: 'blocklist', states: [...US_STATE_CODES] }],
    [{ mode: 'allowlist', states: ['TX'] }, { mode: 'allowlist', states: ['DC'] }]] as GeoRule[][]) {
    for (const dimension of ['residenceRules', 'propertyRules']) {
      const empty = { ...entry, [dimension]: rules };
      assert.equal(isPublicTemplateEligible(empty), false);
      assert.equal(evaluateTemplateAvailability(empty, {}).code, 'LOCATION_UNAVAILABLE');
    }
  }
  for (const invalid of [null, [{ mode: 'other', states: [] }], [{ mode: 'all', states: ['CA'] }], [{ mode: 'blocklist', states: ['ZZ'] }], [{ mode: 'blocklist', states: ['AZ', 'AZ'] }]]) {
    const poisoned = { ...entry, residenceRules: invalid } as any;
    assert.equal(isPublicTemplateEligible(poisoned), false);
    assert.equal(evaluateTemplateAvailability(poisoned, {}).code, 'TEMPLATE_POLICY_UNAVAILABLE');
  }
});

test('geographic proposal preserves stricter rules and never mutates the source', () => {
  for (const original of [all, standard, { mode: 'blocklist', states: ['TX'] }, { mode: 'allowlist', states: ['CA', 'TX', 'DC'] }, { mode: 'allowlist', states: [] }] as GeoRule[]) {
    const before = structuredClone(original);
    const proposed = withGeographicExclusions(original);
    assert.deepEqual(original, before);
    assert.deepEqual(effectiveAllowedStates([proposed]), effectiveAllowedStates([original, standard]));
  }
});

test('missing policies in all environments have eight exact listings and the complete jurisdiction matrix', async () => {
  Object.assign(process.env, { NODE_ENV: 'test', USE_MOCK_FIRESTORE: 'true', MOCK_FIRESTORE_MEMORY_ONLY: 'true', ENVIRONMENT: 'local' });
  const [{ firestoreDb }, policy, { ALL_DOCUMENT_TEMPLATES }] = await Promise.all([
    import('../lib/firebase-admin'), import('../lib/template-policy-store'), import('../src/lib/docket/notices'),
  ]);
  try {
    for (const environment of ['local', 'staging', 'production']) {
      Object.assign(process.env, { ENVIRONMENT: environment, NODE_ENV: environment === 'production' ? 'production' : 'test' });
      const ref = firestoreDb.collection('template_availability_v1').doc(`policy_${environment}`);
      await ref.delete();
      const document = await policy.getPolicyDocument();
      assert.equal(document.environment, environment);
      const entries = ALL_DOCUMENT_TEMPLATES.map(notice => policy.policyToPublicEntry(notice, document));
      assert.deepEqual(getPubliclyEligibleSlugs({ revision: 0, templates: entries }).sort(), expectedSlugs);
      assert.equal((await ref.get()).exists, false, 'defaults do not write on startup');
      for (const entry of entries) {
        assert.equal(hasStandardGeography(entry), true);
        assert.equal(entry.requiresResidence, true);
        let allowed = 0;
        for (const residence of US_STATE_CODES) {
          for (const property of entry.category === 'tenant' ? US_STATE_CODES : [undefined]) {
            const result = evaluateTemplateAvailability(entry, { consumerResidenceState: residence, propertyState: property });
            const expected = entry.slug !== CREDIT_HOLD_SLUG && !['AZ', 'CA', 'NC'].includes(residence) && (!property || !['AZ', 'CA', 'NC'].includes(property));
            assert.equal(result.allowed, expected, `${entry.slug}: ${residence}/${property}`);
            if (result.allowed) allowed++;
          }
        }
        assert.equal(allowed, entry.slug === CREDIT_HOLD_SLUG ? 0 : entry.category === 'tenant' ? 2304 : 48);
      }
      assert.equal(policy.evaluatePolicy(document, 'fcra-credit-bureau-written-dispute-letter', { consumerResidenceState: 'TX' }).allowed, false);
      await ref.set({ ...document, environment: environment === 'staging' ? 'production' : 'staging' });
      await assert.rejects(policy.getPolicyDocument(), /POLICY_ENVIRONMENT_MISMATCH/);
      await ref.delete();
    }
  } finally { Object.assign(process.env, { NODE_ENV: 'test', ENVIRONMENT: 'local' }); }
});

test('saved historical rules survive; credit-only save, atomic geography activation, guards and emergency pause', async () => {
  Object.assign(process.env, { NODE_ENV: 'test', USE_MOCK_FIRESTORE: 'true', MOCK_FIRESTORE_MEMORY_ONLY: 'true', ENVIRONMENT: 'staging' });
  const [{ firestoreDb }, policy, { getNoticeBySlug }] = await Promise.all([
    import('../lib/firebase-admin'), import('../lib/template-policy-store'), import('../src/lib/docket/notices'),
  ]);
  const ref = firestoreDb.collection('template_availability_v1').doc('policy_staging');
  const initial = await seedHistoricalUnrestrictedPolicyForTests();
  const credit = initial.templates[CREDIT_HOLD_SLUG];
  const { review, ...settings } = credit;
  const runId = Date.now();
  const creditMutation = {
    action: 'set_template' as const, requestId: `credit-pause-${runId}`, expectedRevision: 0,
    reason: 'Contain credit independently.', slug: CREDIT_HOLD_SLUG,
    expectedContentDigest: policy.getNoticeContentDigest(getNoticeBySlug(CREDIT_HOLD_SLUG)!), settings: { ...settings, enabled: false },
  };
  await policy.commitTemplateMutation('owner', creditMutation);
  const creditOnly = await policy.getPolicyDocument();
  assert.deepEqual(creditOnly.global, initial.global);
  assert.equal(policy.evaluatePolicy(creditOnly, 'service-cancellation-request', { consumerResidenceState: 'CA' }).allowed, true);
  const mutation = {
    action: 'set_global' as const, requestId: `geo-activate-${runId}`, expectedRevision: 1, reason: 'Activate both geographic dimensions.',
    global: { ...creditOnly.global, residence: withGeographicExclusions(creditOnly.global.residence), property: withGeographicExclusions(creditOnly.global.property) },
  };
  const saved = await policy.commitTemplateMutation('owner', mutation);
  assert.equal(saved.revision, 2);
  assert.equal((await policy.commitTemplateMutation('owner', mutation)).duplicate, true);
  const activated = await policy.getPolicyDocument();
  assert.deepEqual(activated.templates, creditOnly.templates, 'sources, digest, reviews and pauses preserved');
  const auditBefore = (await firestoreDb.collection('template_policy_audit_v1').get()).size;
  for (const dimension of ['residence', 'property']) {
    await assert.rejects(policy.commitTemplateMutation('owner', { ...mutation, requestId: `weaken-${dimension}-${runId}`, expectedRevision: 2, global: { ...activated.global, enabled: false, [dimension]: all } }), /PROTECTED_GEOGRAPHY/);
  }
  await assert.rejects(policy.commitTemplateMutation('owner', { ...creditMutation, requestId: `reopen-credit-${runId}`, expectedRevision: 2, settings }), /PROTECTED_CREDIT_HOLD/);
  assert.equal((await firestoreDb.collection('template_policy_audit_v1').get()).size, auditBefore);
  assert.equal((await policy.getPolicyDocument()).revision, 2);
  await policy.commitTemplateMutation('owner', { ...mutation, requestId: `emergency-pause-${runId}`, expectedRevision: 2, global: { ...activated.global, enabled: false } });
  assert.deepEqual(getPubliclyEligibleSlugs(await policy.getPublicTemplateAvailability()), []);
  assert.equal((await policy.getPolicyDocument()).templates[CREDIT_HOLD_SLUG].enabled, false);
  await ref.delete();
});

test('template rules cannot restore protected states; global and review changes cannot reopen credit indirectly', async () => {
  Object.assign(process.env, { NODE_ENV: 'test', USE_MOCK_FIRESTORE: 'true', ENVIRONMENT: 'staging' });
  const [{ firestoreDb }, policy, { getNoticeBySlug }] = await Promise.all([
    import('../lib/firebase-admin'), import('../lib/template-policy-store'), import('../src/lib/docket/notices'),
  ]);
  const ref = firestoreDb.collection('template_availability_v1').doc('policy_staging');
  const historical = await seedHistoricalUnrestrictedPolicyForTests();
  const slug = 'tenant-notice-of-intent-to-vacate';
  const template = historical.templates[slug];
  template.residence = structuredClone(standard);
  template.property = structuredClone(standard);
  await ref.set(historical);
  for (const dimension of ['residence', 'property']) {
    const { review, ...settings } = template;
    await assert.rejects(policy.commitTemplateMutation('owner', {
      action: 'set_template', requestId: `template-weaken-${dimension}`, expectedRevision: 0,
      reason: 'Attempt template geography reset.', slug, expectedContentDigest: policy.getNoticeContentDigest(getNoticeBySlug(slug)!),
      settings: { ...settings, [dimension]: all },
    }), /PROTECTED_GEOGRAPHY/);
  }
  const credit = historical.templates[CREDIT_HOLD_SLUG];
  for (const hold of ['global', 'review', 'geography']) {
    const held = structuredClone(historical);
    if (hold === 'global') held.global.enabled = false;
    if (hold === 'review') held.global.requireCurrentReview = true;
    if (hold === 'geography') held.global.residence = { mode: 'allowlist', states: [] };
    await ref.set(held);
    await assert.rejects(policy.commitTemplateMutation('owner', {
      action: 'set_global', requestId: `indirect-credit-${hold}`, expectedRevision: 0,
      reason: 'Attempt indirect credit reopening.',
      global: { ...historical.global, residence: hold === 'geography' ? { mode: 'allowlist', states: ['TX'] } : historical.global.residence },
    }), /PROTECTED_CREDIT_HOLD/);
  }
  const heldReview = structuredClone(historical);
  heldReview.templates[CREDIT_HOLD_SLUG].review.status = 'hold';
  await ref.set(heldReview);
  const { review, ...settings } = credit;
  await assert.rejects(policy.commitTemplateMutation('owner', {
    action: 'set_template', requestId: 'credit-review-clear', expectedRevision: 0,
    reason: 'Attempt credit review hold removal.', slug: CREDIT_HOLD_SLUG,
    expectedContentDigest: policy.getNoticeContentDigest(getNoticeBySlug(CREDIT_HOLD_SLUG)!), settings,
    review: { status: 'unreviewed', reviewer: '', reviewBy: null, evidenceUrl: '', notes: '' },
  }), /PROTECTED_CREDIT_HOLD/);
  assert.equal((await policy.getPolicyDocument()).revision, 0);
  await ref.delete();
});
