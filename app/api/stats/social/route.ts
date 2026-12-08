import { firestoreDb } from '@/lib/firebase-admin';
import { serverEnvironment } from '@/lib/admin-console/commands/access';
import { reject, socialHandler } from '@/lib/stats/social-handler';
import { loadSocial } from '@/lib/stats/social-source';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const env = serverEnvironment();
// Server-only, environment-scoped digest. Re-read on every request for immediate revocation.
export const GET = socialHandler(env, async () =>
  (await firestoreDb.collection('social_readers_v1').doc(env).get()).data(), loadSocial);
export { reject as HEAD, reject as POST, reject as PUT, reject as PATCH, reject as DELETE, reject as OPTIONS };
