/** Client-safe deterministic draft projection. No payment, adoption or CASS authority. */
import { interpolateNotice } from './interpolate';
import { assessPhysicalFit } from './physical-fit';
import { DOCKET_PRICING_TIERS } from '../notices';
import { UPL_COMPLIANCE_FOOTER_TEXT } from '../guardrails';
import { SERVER_DERIVED_NOTICE_KEYS } from '../derived-fields';
import { STATE_STATUTES } from '../data/state-statutes';
import { isValidIsoDate, parseCurrencyToCents } from '../input-validation';
import type { DocketAddress, InterpolatedDocument, MailTierId, NoticeTemplateDefinition, PostalAddress } from '../types';

export interface DraftRenderContext { docketId: string; timestampUtc: string; executionDate: string }
export function draftRenderContext(iso: string): DraftRenderContext {
  return { docketId: 'DRAFT-NOT-LOCKED', timestampUtc: iso.replace('T', ' ').slice(0, 19) + ' UTC', executionDate: new Date(iso).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }) };
}
const addressFields = ['senderAddressLine1', 'senderAddressLine2', 'senderCity', 'senderState', 'senderZip', 'recipientAddressLine1', 'recipientAddressLine2', 'recipientCity', 'recipientState', 'recipientZip', 'rentalPropertyAddressLine2', 'rentalPropertyCity', 'rentalPropertyZip', 'propertyState', 'consumerResidenceState'];
export function supportedDraftFields(notice: NoticeTemplateDefinition): Set<string> {
  return new Set([...notice.fields.map(f => f.key), ...Object.keys(notice.zodSchema.shape), ...addressFields].filter(key => !SERVER_DERIVED_NOTICE_KEYS.has(key)));
}
export function normalizeDraftValues(notice: NoticeTemplateDefinition, values: Record<string, unknown>): Record<string, string> {
  const supported = supportedDraftFields(notice);
  return Object.fromEntries(Object.entries(values).filter(([key, value]) => supported.has(key) && typeof value === 'string').map(([key, value]) => [key, (value as string).trim()]));
}
function addressText(a: DocketAddress): string {
  return [a.name, a.company, a.address_line1, a.address_line2, [a.address_city, a.address_state, a.address_zip].filter(Boolean).join(' ')].filter(Boolean).join('\n');
}
export function interpolatedNoticeToText(doc: InterpolatedDocument, options: { signatureAdopted?: boolean } = {}): string {
  return [
    'DRAFT — NOT LOCKED OR MAILED', 'FROM:\n' + addressText(doc.senderAddress), 'TO:\n' + addressText(doc.recipientAddress),
    doc.clerkStamp.registryTitle, `DOCKET ID: ${doc.docketId}`, `PREPARED UTC: ${doc.clerkStamp.timestampUtc}`,
    `MAILING SERVICE: ${DOCKET_PRICING_TIERS[doc.clerkStamp.serviceLevel].name}`, `ADDRESS STATUS: ${doc.clerkStamp.cassStatus}`,
    doc.headerTitle, doc.reLine, ...doc.rawParagraphs, 'Sincerely,',
    options.signatureAdopted ? doc.signatureBlock.formalSignature : `[SIGNATURE NOT ADOPTED: ${doc.signatureBlock.signerName}]`,
    doc.signatureBlock.executionDate, doc.enclosuresLine, UPL_COMPLIANCE_FOOTER_TEXT(doc.docketId),
  ].filter(Boolean).join('\n\n');
}
export interface NoticePreviewInput {
  notice: NoticeTemplateDefinition;
  fieldValues: Record<string, string>;
  sender?: Partial<PostalAddress | DocketAddress>;
  recipient?: Partial<PostalAddress | DocketAddress>;
  tier?: MailTierId;
  renderContext: DraftRenderContext;
  signatureAdopted?: boolean;
  requiredLocationFields?: string[];
}
export function buildNoticePreview(input: NoticePreviewInput) {
  const { notice, sender = {}, recipient = {}, renderContext } = input;
  const values = normalizeDraftValues(notice, input.fieldValues);
  if (!values.senderFullName && sender.name) values.senderFullName = sender.name;
  if (!values.recipientFormalName && recipient.name) values.recipientFormalName = recipient.name;
  const missing = new Set<string>();
  const invalidFields: Record<string, string> = {};
  const shape = notice.zodSchema.shape;
  for (const [key, schema] of Object.entries(shape)) {
    const value = values[key];
    if (!value && !(schema as any).safeParse(undefined).success && !(schema as any).safeParse('').success) missing.add(key);
    else if (value) {
      const parsed = (schema as any).safeParse(value);
      if (!parsed.success) invalidFields[key] = parsed.error.issues[0]?.message || 'Invalid field.';
    }
  }
  for (const f of notice.fields) {
    const value = values[f.key];
    if (!value) continue;
    if (f.maxLength && value.length > f.maxLength) invalidFields[f.key] = `Use at most ${f.maxLength} characters.`;
    if (f.inputType === 'date' && !isValidIsoDate(value)) invalidFields[f.key] = 'Enter a real date in YYYY-MM-DD format.';
    if (f.inputType === 'currency' && parseCurrencyToCents(value) === null) invalidFields[f.key] = 'Enter a non-negative amount with up to two decimal places.';
    if (f.options && !f.options.some(o => o.value === value)) invalidFields[f.key] = 'Choose a listed option value.';
  }
  for (const key of ['consumerResidenceState', 'propertyState', 'senderState', 'recipientState']) {
    if (values[key] && !STATE_STATUTES[values[key].toUpperCase()]) invalidFields[key] = 'Choose a supported U.S. state.';
  }
  for (const key of input.requiredLocationFields || []) if (!values[key]) missing.add(key);
  if (notice.usesStateStatuteLookup && !values.propertyState) missing.add('propertyState');
  for (const key of addressFields) {
    const value = values[key];
    if (value && value.length > (/State$/.test(key) ? 2 : /Zip$/.test(key) ? 10 : 120)) invalidFields[key] = 'Address component is too long.';
    if (value && /Zip$/.test(key) && !/^\d{5}(-\d{4})?$/.test(value)) invalidFields[key] = 'Enter a five-digit ZIP or ZIP+4.';
  }
  const deposit = values.depositAmount ? parseCurrencyToCents(values.depositAmount) : null;
  const returned = values.amountReceivedToDate ? parseCurrencyToCents(values.amountReceivedToDate) : null;
  const requested = values.balanceRequested ? parseCurrencyToCents(values.balanceRequested) : null;
  if (deposit !== null && returned !== null && returned > deposit) invalidFields.amountReceivedToDate = 'Returned amount exceeds the deposit.';
  if (deposit !== null && returned !== null && requested !== null && requested > deposit - returned) invalidFields.balanceRequested = 'Requested balance exceeds the outstanding deposit.';
  const tier = input.tier || notice.recommendedTier;
  const doc = interpolateNotice({ notice, userValues: values, senderAddress: sender, recipientAddress: recipient, serviceLevel: tier, docketId: renderContext.docketId, executionDate: renderContext.executionDate });
  doc.clerkStamp.timestampUtc = renderContext.timestampUtc;
  for (const [prefix, address] of [['sender', doc.senderAddress], ['recipient', doc.recipientAddress]] as const) {
    for (const [key, value] of Object.entries({ name: address.name, addressLine1: address.address_line1, city: address.address_city, state: address.address_state, zip: address.address_zip })) {
      const path = `${prefix}.${key}`;
      if (!value || value.startsWith('[')) missing.add(path);
      else if (key === 'state' && !STATE_STATUTES[value.toUpperCase()]) invalidFields[path] = 'Choose a supported U.S. state.';
      else if (key === 'zip' && !/^\d{5}(-\d{4})?$/.test(value)) invalidFields[path] = 'Enter a five-digit ZIP or ZIP+4.';
    }
  }
  const fit = assessPhysicalFit(doc);
  // Placeholders can be much longer than the eventual answer. Only measure a complete draft body.
  if (!fit.fits && (fit.failure === 'address_length' || missing.size === 0)) invalidFields.document = 'Shorten the fields to fit the single-page letter.';
  return { previewText: interpolatedNoticeToText(doc, { signatureAdopted: input.signatureAdopted }), complianceDisclosure: UPL_COMPLIANCE_FOOTER_TEXT(doc.docketId), missingRequiredFields: [...missing], invalidFields, recommendedTier: tier, pricingTiers: DOCKET_PRICING_TIERS, totalCents: DOCKET_PRICING_TIERS[tier].priceCents, previewKind: 'draft' as const, previewSummary: notice.shortDescription, renderContext };
}
export type NoticePreview = ReturnType<typeof buildNoticePreview>;
