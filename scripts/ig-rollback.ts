export {};
// No dotenv loading: the operator must explicitly select the trusted staging runtime.
const usage = `Usage: ENVIRONMENT=staging FIREBASE_PROJECT_ID=docketstamp-staging GOOGLE_CLOUD_PROJECT=docketstamp-staging node --import tsx scripts/ig-rollback.ts --environment staging --project docketstamp-staging --expected-revision rN [--apply]
Default: read-only dry run. --apply repeats every check and commits atomically.
Requires separately provisioned staging operator credentials. Production is disabled.`;
async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') { console.log(usage); return; }
  const values = new Map<string, string>();
  let apply = false;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === '--apply' && !apply) { apply = true; continue; }
    if (!['--environment', '--project', '--expected-revision'].includes(flag) || values.has(flag) || !args[i + 1] || args[i + 1].startsWith('--')) throw Error();
    values.set(flag, args[++i]);
  }
  const environment = values.get('--environment') || '';
  const project = values.get('--project') || '';
  const expectedRevision = values.get('--expected-revision') || '';
  // Gate BEFORE importing application code or initializing any credential provider.
  if (environment !== 'staging' || project !== 'docketstamp-staging' || process.env.ENVIRONMENT !== 'staging' ||
      process.env.FIREBASE_PROJECT_ID !== project || !/^r[1-9]\d{0,11}$/.test(expectedRevision) ||
      ['GOOGLE_CLOUD_PROJECT','GCLOUD_PROJECT','NEXT_PUBLIC_FIREBASE_PROJECT_ID'].some(k => process.env[k] && process.env[k] !== project) ||
      process.env.USE_MOCK_FIRESTORE || process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_CONFIG ||
      (process.env.NEXT_PUBLIC_APP_URL && new URL(process.env.NEXT_PUBLIC_APP_URL).hostname !== 'staging.docketstamp.com')) throw Error();
  const {initializeApp, getApps} = await import('firebase-admin/app');
  if (getApps().some(app => app.options.projectId !== project)) throw Error();
  if (!getApps().length) initializeApp({projectId: project});
  const {firestoreDb, isFirestoreMock} = await import('../lib/firebase-admin');
  if (isFirestoreMock) throw Error();
  const {rollbackPrevious} = await import('../lib/social/ig-rollback');
  console.log(JSON.stringify(await rollbackPrevious(firestoreDb, {environment, project, expectedRevision, apply})));
}
main().catch(() => { console.error('Instagram rollback refused or failed; no result confirmed. Check target, expected revision, protected history, policy and assets.'); process.exitCode = 1; });
