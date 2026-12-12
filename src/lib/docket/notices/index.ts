/**
 * Master document template registry and postal service metadata
 *
 * Exports standardized document templates and three USPS mailing service options.
 */

import { NoticeTemplateDefinition, MailTierId, PricingTierMetadata } from '../types';
import { intentToVacateNotice } from './01-intent-to-vacate';
import { securityDepositNotice } from './02-security-deposit-return';
import { tenantRepairNotice } from './03-tenant-repair-request';
import { creditBureauDisputeNotice } from './04-credit-bureau-dispute';
import { debtValidationNotice } from './05-debt-validation-request';
import { serviceCancellationNotice } from './06-service-policy-cancellation';
import { preArbitrationDisputeNotice } from './07-pre-arbitration-dispute';
import { arbitrationOptOutNotice } from './08-arbitration-opt-out';
import { biometricPrivacyDeletionNotice } from './09-biometric-privacy-deletion';

export {
  intentToVacateNotice,
  securityDepositNotice,
  tenantRepairNotice,
  creditBureauDisputeNotice,
  debtValidationNotice,
  serviceCancellationNotice,
  preArbitrationDisputeNotice,
  arbitrationOptOutNotice,
  biometricPrivacyDeletionNotice,
};

export const ALL_DOCUMENT_TEMPLATES: NoticeTemplateDefinition[] = [
  intentToVacateNotice,
  securityDepositNotice,
  tenantRepairNotice,
  creditBureauDisputeNotice,
  debtValidationNotice,
  serviceCancellationNotice,
  preArbitrationDisputeNotice,
  arbitrationOptOutNotice,
  biometricPrivacyDeletionNotice,
];

// Backward-compatibility alias
export const ALL_NOTICE_CARTRIDGES = ALL_DOCUMENT_TEMPLATES;

export const NOTICE_REGISTRY: Record<string, NoticeTemplateDefinition> = {
  [intentToVacateNotice.slug]: intentToVacateNotice,
  [securityDepositNotice.slug]: securityDepositNotice,
  [tenantRepairNotice.slug]: tenantRepairNotice,
  [creditBureauDisputeNotice.slug]: creditBureauDisputeNotice,
  [debtValidationNotice.slug]: debtValidationNotice,
  [serviceCancellationNotice.slug]: serviceCancellationNotice,
  [preArbitrationDisputeNotice.slug]: preArbitrationDisputeNotice,
  [arbitrationOptOutNotice.slug]: arbitrationOptOutNotice,
  [biometricPrivacyDeletionNotice.slug]: biometricPrivacyDeletionNotice,
};

// Also populate aliases into NOTICE_REGISTRY for seamless lookup across both canonical slugs and aliases
for (const notice of ALL_DOCUMENT_TEMPLATES) {
  if (notice.aliases) {
    for (const alias of notice.aliases) {
      if (!NOTICE_REGISTRY[alias]) {
        NOTICE_REGISTRY[alias] = notice;
      }
    }
  }
}

// Internal lookup maps supporting canonical slugs, IDs, and aliases
const NOTICES_BY_SLUG = new Map<string, NoticeTemplateDefinition>();
const NOTICES_BY_ID = new Map<string, NoticeTemplateDefinition>();

for (const notice of ALL_DOCUMENT_TEMPLATES) {
  NOTICES_BY_SLUG.set(notice.slug, notice);
  NOTICES_BY_ID.set(notice.id, notice);

  if (notice.aliases) {
    for (const alias of notice.aliases) {
      NOTICES_BY_SLUG.set(alias, notice);
      NOTICES_BY_ID.set(alias, notice);
    }
  }
}

/**
 * Returns every compiled template. Apply current policy before listing or preparing letters.
 */
export function getAllNotices(): NoticeTemplateDefinition[] {
  return ALL_DOCUMENT_TEMPLATES;
}

export const getAllDocumentTemplates = getAllNotices;

/**
 * Resolves a document template by canonical slug or alias.
 */
export function getNoticeBySlug(slug: string): NoticeTemplateDefinition | undefined {
  if (!slug) return undefined;
  return NOTICES_BY_SLUG.get(slug.trim());
}

export const getDocumentTemplateBySlug = getNoticeBySlug;

/**
 * Resolves a document template by internal ID or alias.
 */
export function getNoticeById(id: string): NoticeTemplateDefinition | undefined {
  if (!id) return undefined;
  return NOTICES_BY_ID.get(id.trim());
}

export const getDocumentTemplateById = getNoticeById;

/**
 * Returns document templates belonging to a specific category.
 */
export function getNoticesByCategory(
  category: NoticeTemplateDefinition['category']
): NoticeTemplateDefinition[] {
  return ALL_DOCUMENT_TEMPLATES.filter((n) => n.category === category);
}

export const getDocumentTemplatesByCategory = getNoticesByCategory;

/**
 * USPS mailing service options and pricing.
 */
export function formatDocketPrice(priceCents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(priceCents / 100);
}
const tier = (value: Omit<PricingTierMetadata, 'formattedPrice'>): PricingTierMetadata => ({
  ...value, formattedPrice: formatDocketPrice(value.priceCents),
});
export const DOCKET_PRICING_TIERS: Record<MailTierId, PricingTierMetadata> = {
  first_class: tier({
    id: 'first_class', name: 'USPS First-Class Mail', priceCents: 1295,
    description: 'Preparation, printing and USPS First-Class postage for your one-page letter.',
    features: ['One-page letter preparation and printing', 'USPS First-Class postage', 'Order and processing status'],
    records: ['Order details and provider processing events when available'],
    limitations: ['No Certified Mail tracking or Return Receipt request.', 'Delivery dates and a recipient response are not guaranteed.'],
  }),
  certified: tier({
    id: 'certified', name: 'USPS Certified Mail®', priceCents: 1995, lobExtraService: 'certified',
    description: 'Preparation, printing and USPS Certified Mail with a tracking number when supplied by the provider.',
    features: ['One-page letter preparation and printing', 'USPS Certified Mail postage', 'Tracking and postal events when supplied'],
    records: ['Tracking number and mailing, delivery or attempted-delivery events when supplied on your order page'],
    limitations: ['No electronic Return Receipt request.', 'Tracking does not guarantee delivery, a signature or a response.'],
  }),
  certified_return_receipt: tier({
    id: 'certified_return_receipt', name: 'Certified Mail® + electronic Return Receipt request', priceCents: 2795, lobExtraService: 'certified_return_receipt',
    description: 'Certified Mail with an electronic Return Receipt request. A receipt or signature is not guaranteed.',
    features: ['One-page letter preparation and printing', 'USPS Certified Mail postage and available tracking', 'Electronic Return Receipt requested'],
    records: ['Certified Mail records when supplied', 'Return Receipt information or link on the order page if the provider supplies it'],
    limitations: ['If no receipt is supplied, the order shows only available postal records.', 'No guaranteed recipient signature, delivery, response or legal outcome.'],
  }),
};
