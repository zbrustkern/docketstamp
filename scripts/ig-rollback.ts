import { assertRollbackTarget } from '../lib/social/ig-target';
// No dotenv loading: the operator must explicitly select the trusted runtime.
const usage = `Usage: ENVIRONMENT=staging FIREBASE_PROJECT_ID=docketstamp-staging GOOGLE_CLOUD_PROJECT=docketstamp-staging node --import tsx scripts/ig-rollback.ts --environment staging --project docketstamp-staging --expected-revision rN [--apply]
Default: read-only dry run. --apply repeats every check and commits atomically.
For production use NODE_ENV=production ENVIRONMENT=production FIREBASE_PROJECT_ID=docketstamp GOOGLE_CLOUD_PROJECT=docketstamp and --environment production --project docketstamp.`;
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
  assertRollbackTarget(environment,project);
  if (process.env.USE_MOCK_FIRESTORE || !/^r[1-9]\d{0,11}$/.test(expectedRevision)) throw Error();
  const {initializeApp, getApps} = await import('firebase-admin/app');
  if (getApps().some(app => app.options.projectId !== project)) throw Error();
  if (!getApps().length) initializeApp({projectId: project});
  const {firestoreDb, isFirestoreMock} = await import('../lib/firebase-admin');
  if (isFirestoreMock) throw Error();
  const {rollbackPrevious} = await import('../lib/social/ig-rollback');
  console.log(JSON.stringify(await rollbackPrevious(firestoreDb, {environment, project, expectedRevision, apply})));
}
main().catch(() => { console.error('Instagram rollback refused or failed; no result confirmed. Check target, expected revision, protected history, policy and assets.'); process.exitCode = 1; });
