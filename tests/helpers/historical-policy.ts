/** Exercise the old saved configuration without an unrestricted writer in runtime code. */
export async function seedHistoricalUnrestrictedPolicyForTests() {
  if (process.env.NODE_ENV !== 'test' || process.env.USE_MOCK_FIRESTORE !== 'true') throw new Error('TEST_FIXTURE_ONLY');
  const [{ firestoreDb }, { getPolicyDocument }, { CREDIT_HOLD_SLUG }] = await Promise.all([
    import('../../lib/firebase-admin'), import('../../lib/template-policy-store'), import('../../src/lib/docket/template-policy'),
  ]);
  const document = await getPolicyDocument();
  document.global.residence = { mode: 'all', states: [] };
  document.global.property = { mode: 'all', states: [] };
  document.templates[CREDIT_HOLD_SLUG].enabled = true;
  await firestoreDb.collection('template_availability_v1').doc('policy_' + document.environment).set(document);
  return document;
}
