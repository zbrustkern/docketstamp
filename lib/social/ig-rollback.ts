// Operator-only recovery. Never import this module from an HTTP handler.
import { isDeepStrictEqual } from 'node:util';
import type { Firestore } from 'firebase-admin/firestore';
import { allowedPaths, parseList, type Tile } from './ig-hub';
import { getPolicyDocument, policyToPublicEntry } from '../template-policy-store';
import { ALL_NOTICE_CARTRIDGES } from '../../src/lib/docket/notices';
import { getPubliclyEligibleSlugs } from '../../src/lib/docket/template-policy';

export const STAGING_PROJECT = 'docketstamp-staging';
export function assertRollbackTarget(environment: string, project: string, runtime: Record<string, string | undefined> = process.env) {
  if (environment !== 'staging' || project !== STAGING_PROJECT || runtime.ENVIRONMENT !== 'staging' ||
      runtime.FIREBASE_PROJECT_ID !== STAGING_PROJECT ||
      ['GOOGLE_CLOUD_PROJECT','GCLOUD_PROJECT','NEXT_PUBLIC_FIREBASE_PROJECT_ID'].some(k => runtime[k] && runtime[k] !== STAGING_PROJECT) ||
      runtime.FIRESTORE_EMULATOR_HOST || runtime.FIREBASE_CONFIG ||
      (runtime.NEXT_PUBLIC_APP_URL && new URL(runtime.NEXT_PUBLIC_APP_URL).hostname !== 'staging.docketstamp.com')) {
    throw new Error('rollback_target_rejected');
  }
}
const revision = (v: unknown): v is string => typeof v === 'string' && /^r[1-9]\d{0,11}$/.test(v);
type Manifest = { revision: string; tiles: Tile[] };
const manifest = (data: any): Manifest => ({ revision: data.revision, tiles: data.tiles });
function requireProtected(data: any, expected: Manifest) {
  if (!data || data.expiresAt !== null || !isDeepStrictEqual(manifest(data), expected)) throw new Error('rollback_history_rejected');
}

export async function rollbackPrevious(db: Firestore, options: {
  environment: string; project: string; expectedRevision: string; apply?: boolean;
}) {
  assertRollbackTarget(options.environment, options.project);
  if ((db as Firestore & {readonly projectId?: string}).projectId !== STAGING_PROJECT || !revision(options.expectedRevision)) throw new Error('rollback_target_rejected');
  const ref = (collection: string, id: string) => db.collection(collection).doc('staging' + (id ? '_' + id : ''));
  const head = ref('ig_hub_v1', '');
  return db.runTransaction(async tx => {
    const state = (await tx.get(head)).data();
    if (!state || state.revision !== options.expectedRevision) throw new Error('rollback_stale_revision');
    const previous = state.previous as Manifest | undefined;
    if (!previous || !revision(previous.revision) || Number(previous.revision.slice(1)) !== Number(state.revision.slice(1)) - 1 ||
        !Array.isArray(previous.tiles) || !previous.tiles.length) throw new Error('rollback_previous_unavailable');
    const current = manifest(state);
    const oldRef = ref('ig_hub_revisions_v1', previous.revision);
    const currentRef = ref('ig_hub_revisions_v1', current.revision);
    requireProtected((await tx.get(oldRef)).data(), previous);
    requireProtected((await tx.get(currentRef)).data(), current);
    // Bind the canonical policy parser/evaluator to a transactional revision read.
    const policySnap = await tx.get(db.collection('template_availability_v1').doc('policy_staging'));
    const policy = await getPolicyDocument();
    if (policy.environment !== 'staging' || (policySnap.exists ? policySnap.data()?.revision : 0) !== policy.revision)
      throw new Error('rollback_policy_changed');
    const paths = allowedPaths(getPubliclyEligibleSlugs({revision: policy.revision,
      templates: ALL_NOTICE_CARTRIDGES.map(n => policyToPublicEntry(n, policy))}));
    const tiles = parseList({tiles: previous.tiles}, paths);
    if (!isDeepStrictEqual(tiles, previous.tiles)) throw new Error('rollback_manifest_changed');
    // Retired codes are permitted ONLY as part of this exact protected snapshot.
    for (const t of tiles) {
      const reserved = (await tx.get(ref('ig_hub_codes_v1', t.utm_content))).data();
      if (!revision(reserved?.firstRevision) || Number(reserved.firstRevision.slice(1)) > Number(previous.revision.slice(1)))
        throw new Error('rollback_placement_provenance');
    }
    const keep = new Set([...tiles, ...current.tiles].map(t => t.image));
    for (const id of keep) {
      if (!/^[a-f0-9]{32}$/.test(id)) throw new Error('rollback_asset_rejected');
      const a = (await tx.get(ref('ig_hub_assets_v1', id))).data();
      if (!a || a.published !== true || a.expiresAt !== null || typeof a.payload !== 'string' ||
          !a.payload || a.payload.length > 333336) throw new Error('rollback_asset_rejected');
      const bytes = Buffer.from(a.payload, 'base64');
      if (bytes.length > 250000 || bytes.toString('base64') !== a.payload ||
          bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') throw new Error('rollback_asset_rejected');
    }
    const next = {revision: 'r' + (Number(current.revision.slice(1)) + 1), tiles};
    if (!revision(next.revision) || (await tx.get(ref('ig_hub_revisions_v1', next.revision))).exists) throw new Error('rollback_revision_conflict');
    if (options.apply === true) {
      // Previous history leaves protection; its assets remain in the new head.
      tx.update(oldRef, {expiresAt: new Date(Date.now() + 48 * 3600000)});
      tx.update(currentRef, {expiresAt: null});
      for (const id of keep) tx.update(ref('ig_hub_assets_v1', id), {expiresAt: null});
      tx.create(ref('ig_hub_revisions_v1', next.revision), {...next, expiresAt: null});
      tx.set(head, {...next, previous: current});
    }
    // Never return titles, placements, image IDs, payloads, or credentials.
    return {mode: options.apply === true ? 'applied' : 'dry-run', environment: 'staging',
      fromRevision: current.revision, restoredRevision: previous.revision, nextRevision: next.revision, tileCount: tiles.length};
  });
}
