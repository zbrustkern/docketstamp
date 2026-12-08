import { z } from 'zod';

// Keep the browser tracker independent of templates, recipient data and sample letters.
// A registry parity test checks every public job and canonical notice.
export const jobs: Record<string, string> = {
  'security-deposit-letter': 'security-deposit-accounting-request',
  'move-out-notice': 'tenant-notice-of-intent-to-vacate',
  'landlord-repair-request': 'tenant-repair-and-maintenance-notice',
  'credit-bureau-dispute-letter': 'credit-report-dispute-request',
  'debt-validation-letter': 'debt-dispute-information-request',
  'contract-cancellation-letter': 'service-cancellation-request',
  'product-refund-dispute-letter': 'product-complaint-refund-request',
  'arbitration-opt-out-letter': 'arbitration-opt-out-procedure-request',
  'data-deletion-request-letter': 'personal-data-deletion-request',
};
const aliases = new Map<string,string>();
for (const [canonical, names] of [
  ['tenant-notice-of-intent-to-vacate', ['intent-to-vacate', 'tenant-vacate-notice', 'lease-termination-non-renewal-notice']],
  ['security-deposit-accounting-request', ['security-deposit-return-demand-letter', 'security-deposit-return', 'security-deposit-demand']],
  ['tenant-repair-and-maintenance-notice', ['tenant-repair', 'tenant-repair-request', 'repair-maintenance-demand', 'notice-of-intent-to-withhold-or-repair-and-deduct']],
  ['credit-report-dispute-request', ['fcra-credit-bureau-written-dispute-letter', 'credit-bureau-dispute', 'fcra-credit-dispute', 'credit-bureau-dispute-letter-fcra-611']],
  ['debt-dispute-information-request', ['fdcpa-30-day-debt-validation-letter', 'debt-validation', 'debt-validation-request', 'fdcpa-debt-validation', 'debt-validation-demand-letter-fdcpa-809']],
  ['service-cancellation-request', ['written-contract-and-policy-cancellation-letter', 'service-policy-cancellation', 'service-cancellation', 'contract-membership-cancellation-notice']],
  ['product-complaint-refund-request', ['pre-arbitration-notice-of-dispute-and-refund-request', 'pre-arbitration-dispute', 'pre-arbitration-notice', 'feature-paywall-refund', 'smart-device-degraded-functionality-refund-demand']],
  ['arbitration-opt-out-procedure-request', ['30-day-mandatory-arbitration-opt-out-notice', 'arbitration-opt-out', 'class-action-opt-out', '30-day-arbitration-opt-out', 'arbitration-opt-out-notice-30-day']],
  ['personal-data-deletion-request', ['statutory-health-and-biometric-data-deletion-demand', 'biometric-privacy-deletion', 'health-data-erasure', 'statutory-data-deletion', 'ccpa-gdpr-data-deletion-opt-out-request']],
] as const) for (const name of names) aliases.set(name, canonical);
const slugs = new Set(Object.values(jobs));
export function templateFor(path: string) {
  const [_, kind, slug] = path.split('/');
  if (kind === 'send' && Object.hasOwn(jobs, slug)) return jobs[slug];
  return kind === 'notices' ? (slugs.has(slug) ? slug : aliases.get(slug) ?? null) : null;
}
export const publicPath = (path: string) => ['/', '/letters', '/companies'].includes(path) ||
  (/^\/(send|notices)\/[a-z0-9-]+$/.test(path) && !!templateFor(path));
export const template = (value: unknown) => typeof value === 'string' && slugs.has(value) ? value : null;

// Publishing codes only. Never retain arbitrary URLs, click IDs or free-form query data.
const code = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/)
  .refine(s => !/\d(?:[_-]*\d){6}|^(?:https?|www|pi|ch|sess|ord|order|cs|re|cus|evt|tok|ds)[_-]|[a-f0-9]{24}/.test(s));
const landing = z.string().max(100).refine(publicPath);
const source = z.enum(['instagram','facebook','meta']);
const medium = z.enum(['organic_social','paid_social','paid','cpc','ppc','social','social_paid','meta_ads','paid_meta']);
export const SocialSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('tagged'), landing, source, medium, campaign: code.nullable(), content: code.nullable() }),
  z.object({ state: z.literal('no_utm'), landing }),
  z.object({ state: z.literal('other'), landing }),
]);
export type Social = z.infer<typeof SocialSchema>;

export function socialTouch(path: string | undefined, params: URLSearchParams): Social | undefined {
  if (!path || !publicPath(path)) return;
  if (![...params.keys()].some(k => /^utm_/i.test(k) || ['gclid','gbraid','wbraid'].includes(k))) {
    return { state: 'no_utm', landing: path };
  }
  const get = (key: string) => params.getAll(key).length > 1 ? undefined : params.get(key);
  const result = SocialSchema.safeParse({ state: 'tagged', landing: path,
    source: get('utm_source'), medium: get('utm_medium'),
    campaign: get('utm_campaign'), content: get('utm_content') });
  return result.success ? result.data : { state: 'other', landing: path };
}
