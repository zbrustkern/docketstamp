/** Versioned public protocol examples contain synthetic facts only. */
export const AGENT_CONTRACT_VERSION = '2026-12-08';
export const STAGE_EXAMPLE = {
  noticeSlug: 'security-deposit-accounting-request',
  sender: { name: 'Alex Example', addressLine1: '123 Example Street', city: 'Austin', state: 'TX', zip: '78701' },
  customRecipient: { name: 'Example Property Manager', addressLine1: '456 Sample Avenue', city: 'Austin', state: 'TX', zip: '78702' },
  fieldValues: { consumerResidenceState: 'TX', propertyState: 'TX', vacatedPremisesAddress: '789 Sample Street', moveOutDate: '2026-10-01', depositAmount: '1000.00', balanceRequested: '1000.00', basisForRequest: 'My records show no refund has been received.' },
  recommendedTier: 'certified',
};
export const STAGE_INPUT_SCHEMA = {
  type: 'object', required: ['noticeSlug'], additionalProperties: false, example: STAGE_EXAMPLE,
  properties: {
    noticeSlug: { type: 'string' }, recipientId: { type: 'string', description: 'Use recipientId or customRecipient. Confirm the recipient and required submission channel.' },
    customRecipient: { type: 'object', properties: Object.fromEntries(['name', 'company', 'addressLine1', 'addressLine2', 'city', 'state', 'zip'].map(key => [key, { type: 'string' }])) },
    sender: { type: 'object', properties: Object.fromEntries(['name', 'company', 'addressLine1', 'addressLine2', 'city', 'state', 'zip'].map(key => [key, { type: 'string' }])) },
    fieldValues: { type: 'object', additionalProperties: { type: 'string' }, description: 'Declared notice fields plus explicit consumerResidenceState and propertyState. No signature adoption, approvals, CASS proof, payment or derived values are transferred.' },
    recommendedTier: { type: 'string', enum: ['first_class', 'certified', 'certified_return_receipt'] },
    tier: { type: 'string', enum: ['first_class', 'certified', 'certified_return_receipt'], description: 'Alias for recommendedTier; conflicting values are rejected.' },
  },
};
export const PREVIEW_SCHEMA = {
  type: 'object', properties: {
    previewText: { type: 'string' }, complianceDisclosure: { type: 'string' }, previewSummary: { type: 'string' },
    missingRequiredFields: { type: 'array', items: { type: 'string' } }, invalidFields: { type: 'object', additionalProperties: { type: 'string' } },
    recommendedTier: { type: 'string' }, pricingTiers: { type: 'object' }, totalCents: { type: 'integer', description: 'Draft base quote. The frozen lock response determines the final discounted total.' }, previewKind: { type: 'string', enum: ['draft'] },
    renderContext: { type: 'object', properties: { docketId: { type: 'string' }, timestampUtc: { type: 'string' }, executionDate: { type: 'string' } } },
  },
};
