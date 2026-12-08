import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { buildNoticePreview, draftRenderContext, normalizeDraftValues, supportedDraftFields, NoticePreview } from '@/src/lib/docket/renderer/notice-preview';
import { publicOrigin } from '@/src/lib/docket/public-origin';
import { isRecipientCompatibleWithLetter } from '@/src/lib/docket/chooser-routing';
import { MailTierId, PricingTierMetadata } from '@/src/lib/docket/types';
import { getNoticeBySlug, DOCKET_PRICING_TIERS } from '@/src/lib/docket/notices';
import { getVerifiedRecipientById } from '@/src/lib/docket/data/verified-recipients';
import { assertNonFitnessEntity, ConflictOfInterestError } from '@/src/lib/docket/guardrails';
import { firestoreDb } from '@/lib/firebase-admin';
import { recordServerBusinessEvent } from '@/lib/admin-console/measurement/store';
import { createStagedDraftUnderPolicy, checkTemplateAvailability } from '@/lib/template-policy-store';
import { PolicyNexus } from '@/src/lib/docket/template-policy';

export interface PostalAddressInput {
  name?: string;
  company?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  zip?: string;
  [key: string]: unknown;
}

export interface StageDraftRequest {
  noticeSlug: string;
  recipientId?: string;
  customRecipient?: PostalAddressInput;
  sender?: PostalAddressInput;
  fieldValues?: Record<string, any>;
  recommendedTier?: MailTierId;
  tier?: MailTierId;
}

export interface StagedDraftRecord extends Partial<NoticePreview> {
  stageId: string;
  noticeSlug: string;
  noticeTitle: string;
  recipientId?: string;
  recipient?: any;
  customRecipient?: PostalAddressInput;
  sender?: PostalAddressInput;
  fieldValues: Record<string, any>;
  policyNexus?: PolicyNexus;
  policyRevision?: number;
  templateContentDigest?: string;
  policyDecisionAt?: string;
  recommendedTier: MailTierId;
  missingRequiredFields: string[];
  previewSummary: string;
  reviewUrl: string;
  pricingTiers: Record<MailTierId, PricingTierMetadata>;
  createdAt: string;
  expiresAt: string;
}

export interface StageDraftSuccess extends NoticePreview {
  success: true;
  stageId: string;
  noticeSlug: string;
  reviewUrl: string;
  missingRequiredFields: string[];
  previewSummary: string;
  pricingTiers: Record<MailTierId, PricingTierMetadata>;
  expiresAt: string;
  draft: StagedDraftRecord;
}

export interface StageDraftFailure {
  success: false;
  status: number;
  error: string;
  code: string;
  details?: any;
}

export type StageDraftResult = StageDraftSuccess | StageDraftFailure;

// In-memory cache for ultra-fast access and fallback
const inMemoryDrafts = new Map<string, StagedDraftRecord>();

const DATA_DIR = path.join(process.cwd(), '.data');
const DRAFTS_FILE = path.join(DATA_DIR, 'staged-drafts.json');

function generateStageId(): string {
  return `DS-STAGE-${crypto.randomBytes(16).toString('hex').toUpperCase()}`;
}

function loadDraftsFromFile(): Map<string, StagedDraftRecord> {
  const map = new Map<string, StagedDraftRecord>();
  try {
    if (fs.existsSync(DRAFTS_FILE)) {
      const raw = fs.readFileSync(DRAFTS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const now = Date.now();
        for (const [key, val] of Object.entries(parsed)) {
          const record = val as StagedDraftRecord;
          // Only load unexpired records
          if (record && record.expiresAt && new Date(record.expiresAt).getTime() > now) {
            map.set(key, record);
          }
        }
      }
    }
  } catch (err) {
    console.error('[stage-store] Could not read staged drafts file, using in-memory store:', err);
  }
  return map;
}

export async function getStagedDraft(stageId: string): Promise<StagedDraftRecord | null> {
  if (!/^DS-STAGE-[A-Za-z0-9_-]{6,128}$/.test(stageId)) return null;

  const now = Date.now();

  let record = inMemoryDrafts.get(stageId);

  if (!record) {
    const snap = await firestoreDb.collection('staged_drafts_v1').doc(stageId).get();
    if (snap.exists) record = snap.data() as StagedDraftRecord;
    if (record) {
      inMemoryDrafts.set(stageId, record);
    }
  }

  // Read legacy file drafts during migration; new writes never fall back to process-local storage.
  if (!record) record = loadDraftsFromFile().get(stageId);

  if (!record) return null;

  // Check TTL (7-day expiration)
  if (!Number.isFinite(Date.parse(record.expiresAt)) || Date.parse(record.expiresAt) <= now) {
    inMemoryDrafts.delete(stageId);
    return null;
  }

  return record;
}

export async function retrieveStagedDraft(stageId: string, suppliedNexus: PolicyNexus = {}) {
  const draft = await getStagedDraft(stageId);
  if (!draft) return { ok: false as const, status: 404, code: 'NOT_FOUND', error: 'Staged draft not found or expired.' };
  const storedNexus = draft.policyNexus || {};
  const storedResidence = typeof draft.fieldValues?.consumerResidenceState === 'string'
    ? draft.fieldValues.consumerResidenceState : storedNexus.consumerResidenceState;
  const storedProperty = typeof draft.fieldValues?.propertyState === 'string' ? draft.fieldValues.propertyState : storedNexus.propertyState;
  const incomingProperty = suppliedNexus.propertyState;
  if (storedProperty && incomingProperty && storedProperty.trim().toUpperCase() !== incomingProperty.trim().toUpperCase()) {
    return { ok: false as const, status: 400, code: 'PROPERTY_STATE_CONFLICT', error: 'The property state conflicts with the staged notice. Start a new draft to change the property.' };
  }
  const nexus: PolicyNexus = {
    consumerResidenceState: suppliedNexus.consumerResidenceState || storedResidence,
    propertyState: storedProperty || incomingProperty || storedNexus.propertyState,
  };
  const canonicalSlug = getNoticeBySlug(draft.noticeSlug)?.slug || draft.noticeSlug;
  const check = await checkTemplateAvailability(canonicalSlug, nexus);
  if (!check.decision.allowed) return { ok: false as const, status: 403, code: check.decision.code, error: check.decision.message, details: { requiredFields: check.decision.requiredFields } };
  const fieldValues = { ...draft.fieldValues };
  if (nexus.consumerResidenceState) fieldValues.consumerResidenceState = nexus.consumerResidenceState;
  if (nexus.propertyState) fieldValues.propertyState = nexus.propertyState;
  // Legacy rows have no preview metadata. Derive it from their persisted creation
  // time once; reads of the same revision never invent a new stamp or signature.
  const notice = getNoticeBySlug(canonicalSlug);
  const recipientEntry = draft.recipientId ? getVerifiedRecipientById(draft.recipientId) : undefined;
  const preview = notice ? buildNoticePreview({ notice, fieldValues, sender: draft.sender, recipient: recipientEntry ? { ...recipientEntry, name: recipientEntry.formalRecipientLine } : draft.customRecipient, tier: draft.recommendedTier, renderContext: draft.renderContext || draftRenderContext(draft.createdAt || new Date(Date.parse(draft.expiresAt) - 7 * 86400000).toISOString()) }) : {};
  return { ok: true as const, draft: { ...draft, ...preview, noticeSlug: canonicalSlug, fieldValues, policyNexus: nexus } };
}


function failure(code: string, error: string, status = 400, details?: unknown): StageDraftFailure {
  return { success: false, status, code, error, ...(details ? { details } : {}) };
}
function plain(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function cleanAddress(input: unknown): PostalAddressInput | undefined {
  if (!plain(input)) return undefined;
  return Object.fromEntries(['name', 'company', 'addressLine1', 'addressLine2', 'city', 'state', 'zip'].filter(k => typeof input[k] === 'string' && input[k].trim()).map(k => [k, input[k].trim()]));
}
/** Shared preparation path: policy and validation, with no write or analytics. */
export async function previewStagedDraft(body: StageDraftRequest, renderedAt = new Date().toISOString()) {
  if (!plain(body)) return failure('INVALID_REQUEST', 'Request must be an object.');
  try { assertNonFitnessEntity({ ...body }); } catch { return failure('CONFLICT_OF_INTEREST', 'Fitness and health club notices (NAICS 713940) are not supported.'); }
  if (typeof body.noticeSlug !== 'string' || !body.noticeSlug) return failure('MISSING_NOTICE_SLUG', 'Field "noticeSlug" is required.');
  const notice = getNoticeBySlug(body.noticeSlug);
  if (!notice) return failure('NOT_FOUND', 'Notice template was not found.', 404);
  if (body.recommendedTier && body.tier && body.recommendedTier !== body.tier) return failure('CONFLICTING_TIERS', 'tier and recommendedTier must agree.');
  const recommendedTier = body.tier || body.recommendedTier || notice.recommendedTier;
  if (!Object.hasOwn(DOCKET_PRICING_TIERS, recommendedTier)) return failure('INVALID_TIER', 'Choose a supported mailing tier.');
  if (body.fieldValues !== undefined && !plain(body.fieldValues)) return failure('INVALID_FIELD_VALUES', 'fieldValues must be an object.');
  const supported = supportedDraftFields(notice);
  if (Object.entries(body.fieldValues || {}).some(([key, value]) => supported.has(key) && typeof value !== 'string')) return failure('INVALID_FIELD_VALUES', 'Draft field values must be text.');
  for (const address of [body.sender, body.customRecipient]) {
    if (address !== undefined && (!plain(address) || Object.entries(address).some(([key, value]) => ['name', 'company', 'addressLine1', 'addressLine2', 'city', 'state', 'zip'].includes(key) && (typeof value !== 'string' || value.length > 120)))) return failure('INVALID_ADDRESS', 'Address fields must be bounded text.');
  }
  if (body.recipientId && body.customRecipient) return failure('CONFLICTING_RECIPIENTS', 'Supply recipientId or customRecipient, not both.');
  const recipient = body.recipientId ? getVerifiedRecipientById(body.recipientId) : undefined;
  if (body.recipientId && (!recipient || !isRecipientCompatibleWithLetter(body.recipientId, notice.slug))) return failure('INVALID_RECIPIENT_ID', 'Select a recipient compatible with this notice.');
  const sender = cleanAddress(body.sender);
  const customRecipient = cleanAddress(body.customRecipient);
  const recipientAddress = recipient ? { ...recipient, name: recipient.formalRecipientLine } : customRecipient;
  const fieldValues = normalizeDraftValues(notice, body.fieldValues || {});
  for (const key of ['consumerResidenceState', 'propertyState']) if (fieldValues[key]) fieldValues[key] = fieldValues[key].toUpperCase();
  const policyNexus: PolicyNexus = { consumerResidenceState: fieldValues.consumerResidenceState, propertyState: fieldValues.propertyState };
  let check;
  try { check = await checkTemplateAvailability(notice.slug, policyNexus); }
  catch { return failure('AVAILABILITY_UNAVAILABLE', 'Availability is temporarily unavailable. Please retry.', 503); }
  if (!check.decision.allowed) return failure(check.decision.code, check.decision.message, 403, { requiredFields: check.decision.requiredFields });
  const preview = buildNoticePreview({ notice, fieldValues, sender, recipient: recipientAddress, tier: recommendedTier, renderContext: draftRenderContext(renderedAt) });
  if (Object.keys(preview.invalidFields).length) return failure('INVALID_FIELD_VALUES', 'Correct invalid draft fields before continuing.', 400, preview.invalidFields);
  return { success: true as const, notice, fieldValues, sender, customRecipient, recipient, recipientId: body.recipientId, policyNexus, preview };
}

export async function createStagedDraft(body: StageDraftRequest): Promise<StageDraftResult> {
  const createdAt = new Date().toISOString();
  const prepared = await previewStagedDraft(body, createdAt);
  if (!prepared.success) return prepared.code === 'AVAILABILITY_UNAVAILABLE' ? failure('STORAGE_UNAVAILABLE', 'Draft could not be saved for resume. Please retry.', 503) : prepared;
  const { notice, preview, fieldValues, sender, customRecipient, recipient, recipientId, policyNexus } = prepared;
  let origin: string;
  try { origin = publicOrigin(); } catch { return failure('PUBLIC_ORIGIN_UNAVAILABLE', 'Review links are temporarily unavailable.', 503); }
  const stageId = generateStageId();
  const expiresAt = new Date(Date.parse(createdAt) + 7 * 86400000).toISOString();
  const reviewUrl = `${origin}/notices/${notice.slug}?stage=${stageId}`;
  const record: StagedDraftRecord = { ...preview, stageId, noticeSlug: notice.slug, noticeTitle: notice.title, sender, customRecipient, recipient, recipientId, fieldValues, policyNexus, reviewUrl, createdAt, expiresAt };
  try {
    const stored = await createStagedDraftUnderPolicy(record as any, notice.slug, policyNexus);
    if (!stored.ok) return failure(stored.decision.code, stored.decision.message, 403, { requiredFields: stored.decision.requiredFields });
    record.policyRevision = stored.revision;
    record.templateContentDigest = stored.contentDigest;
    record.policyDecisionAt = createdAt;
    inMemoryDrafts.set(stageId, record);
  } catch { return failure('STORAGE_UNAVAILABLE', 'Draft could not be saved for resume. Please retry.', 503); }
  try { await recordServerBusinessEvent({ eventName: 'stage_created', idempotencyKey: `stage-created:${stageId}`, noticeId: notice.slug, classification: 'unresolved' }); } catch { /* observational only */ }
  return { success: true, ...preview, stageId, noticeSlug: notice.slug, reviewUrl, expiresAt, draft: record };
}

export function projectStageResponse(result: StageDraftSuccess) {
  const { draft: _draft, success: _success, ...response } = result;
  return response;
}
