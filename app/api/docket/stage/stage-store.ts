import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { buildNoticePreview, draftRenderContext, normalizeDraftValues, supportedDraftFields, NoticePreview } from '@/src/lib/docket/renderer/notice-preview';
import { publicOrigin } from '@/src/lib/docket/public-origin';
import { isRecipientCompatibleWithLetter } from '@/src/lib/docket/chooser-routing';
import { MailTierId, PricingTierMetadata } from '@/src/lib/docket/types';
import { getNoticeBySlug, DOCKET_PRICING_TIERS } from '@/src/lib/docket/notices';
import { getVerifiedRecipientById } from '@/src/lib/docket/data/verified-recipients';
import { assertNonFitnessEntity } from '@/src/lib/docket/guardrails';
import { firestoreDb } from '@/lib/firebase-admin';
import { recordServerBusinessEvent } from '@/lib/admin-console/measurement/store';
import { createStagedDraftUnderPolicy, checkTemplateAvailability } from '@/lib/template-policy-store';
import { PolicyNexus, US_STATE_CODES } from '@/src/lib/docket/template-policy';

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

const DATA_DIR = path.join(process.cwd(), '.data');
const DRAFTS_FILE = path.join(DATA_DIR, 'staged-drafts.json');

function generateStageId(): string {
  return `DS-STAGE-${crypto.randomBytes(16).toString('hex').toUpperCase()}`;
}

async function readSavedDraft(stageId: string): Promise<StagedDraftRecord | undefined> {
  if (!/^DS-STAGE-[A-Za-z0-9_-]{6,128}$/.test(stageId)) return;
  const snap = await firestoreDb.collection('staged_drafts_v1').doc(stageId).get();
  if (snap.exists) return snap.data() as StagedDraftRecord;
  // Local migration only. Never fall back on a failed durable read.
  if (fs.existsSync(DRAFTS_FILE)) return JSON.parse(fs.readFileSync(DRAFTS_FILE, 'utf-8'))?.[stageId];
}

export async function retrieveStagedDraft(stageId: string, suppliedNexus: PolicyNexus = {}) {
  const draft = await readSavedDraft(stageId);
  if (!draft || draft.stageId !== stageId || !Number.isFinite(Date.parse(draft.expiresAt))) {
    return { ok: false as const, status: 404, code: 'NOT_FOUND', error: 'We couldn’t find this saved draft.' };
  }
  if (Date.parse(draft.expiresAt) <= Date.now()) {
    return { ok: false as const, status: 410, code: 'EXPIRED', error: 'This review link has expired. Start a new draft.' };
  }

  // Reconcile each declaration independently. Incoming values can fill legacy
  // gaps, but cannot replace either saved fact or repair an inconsistent link.
  const nexus: PolicyNexus = {};
  for (const key of ['consumerResidenceState', 'propertyState'] as const) {
    const saved = [draft.fieldValues?.[key], draft.policyNexus?.[key]]
      .map(value => typeof value === 'string' ? value.trim().toUpperCase() : value)
      .filter(value => value != null && value !== '');
    const incoming = suppliedNexus[key]?.trim().toUpperCase();
    if (saved.some(value => !US_STATE_CODES.includes(value) || value !== saved[0] || (incoming && value !== incoming))) {
      return {
        ok: false as const, status: 409,
        code: key === 'propertyState' ? 'PROPERTY_STATE_CONFLICT' : 'RESIDENCE_STATE_CONFLICT',
        error: 'These locations don’t match the saved draft. Start a new draft to change them. Your original link is unchanged.',
      };
    }
    if (saved.length || incoming) nexus[key] = saved[0] || incoming;
  }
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

/** Compatibility helper. Never expose an unchecked stored row. */
export async function getStagedDraft(stageId: string): Promise<StagedDraftRecord | null> {
  const result = await retrieveStagedDraft(stageId);
  return result.ok ? result.draft : null;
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
  } catch { return failure('STORAGE_UNAVAILABLE', 'Draft could not be saved for resume. Please retry.', 503); }
  try { await recordServerBusinessEvent({ eventName: 'stage_created', idempotencyKey: `stage-created:${stageId}`, noticeId: notice.slug, classification: 'unresolved' }); } catch { /* observational only */ }
  return { success: true, ...preview, stageId, noticeSlug: notice.slug, reviewUrl, expiresAt, draft: record };
}

export function projectStageResponse(result: StageDraftSuccess) {
  const { draft: _draft, success: _success, ...response } = result;
  return response;
}
