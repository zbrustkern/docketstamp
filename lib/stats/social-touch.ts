import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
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
export const publicPath = (path: string) => ['/', '/letters', '/companies', '/ig'].includes(path) ||
  (/^\/(send|notices)\/[a-z0-9-]+$/.test(path) && !!templateFor(path));
export const template = (value: unknown) => typeof value === 'string' && slugs.has(value) ? value : null;

// Never persist arbitrary labels. A digest lets an operator approve a new publishing
// code later without storing the unreviewed string or returning it to Muse.
const vocabulary = new Set(('bio link profile links deposit security landlord tenant rent rental renter move out repair notice ' +
  'letter debt credit dispute cancellation refund privacy data arbitration opt request demand post reel carousel story ' +
  'stories feed video static image launch home letters companies facebook instagram fb ig organic paid social meta ad ads ' +
  'test pinned page button cta comment group caption highlight highlights docketstamp hook ugc short creator broad retargeting ' +
  'jan january feb february mar march apr april may jun june jul july aug august sep sept september oct october nov november dec december').split(' '));
const dateToken = /(^|[_-])(20\d{2})(-?)(\d\d)\3(\d\d)(?=$|[_-])/g;
function tokens(label: string, placement = false) {
  if (!/^[a-z][a-z0-9_-]{0,47}$/.test(label) || /^(https?|www|pi|ch|sess|ord|order|cs|cus|evt|tok)[_-]|[a-f0-9]{24}/.test(label)) return null;
  let dates = 0;
  const rest = label.replace(dateToken, (raw, prefix, y, _sep, m, d) => {
    const iso = [y,m,d].join('-');
    if (!Number.isFinite(Date.parse(iso)) || new Date(iso).toISOString().slice(0,10) !== iso) return raw;
    dates++;
    return prefix + 'date';
  });
  const parts = rest.split(/[_-]/);
  if (dates > 1 || /\d(?:[_-]*\d){6}/.test(rest) || parts.some(p => !p || /^\d{5,}$/.test(p))) return null;
  if (['ds','re'].includes(parts[0])) {
    parts.shift();
    if (!parts.length || !(placement ? placementWords.includes(parts[0]) : vocabulary.has(parts[0]))) return null;
  }
  return parts;
}
export const placementWords = [...vocabulary, 'deadline', 'certified', 'mail', 'lease', 'warranty', 'checklist', 'guide', 'tips'];
export const reservedPlacements = ['bio_hub', 'bio_hub_deposit', 'bio_hub_letters'];
/** Public publishing codes only: no arbitrary labels, digests or private identifiers. */
export function isPublicPlacement(value: string): boolean {
  if (reservedPlacements.includes(value)) return true;
  const parts = tokens(value, true);
  return !!parts && parts.every(p => placementWords.includes(p) || p === 'date' || /^(?:v|cta)?\d{1,4}$/.test(p));
}
const placementLabel = (value: string | null) => value && isPublicPlacement(value) ? value : label(value);
const digest = (s: string) => bytesToHex(sha256(s));
function label(value: string | null) {
  if (!value) return null;
  if (/^hash_[a-f0-9]{64}$/.test(value) || value === 'other') return value;
  const parts = tokens(value);
  if (!parts) return 'other';
  return parts.every(p => vocabulary.has(p) || p === 'date' || /^(?:v|cta)?\d{1,4}$/.test(p))
    ? value : 'hash_' + digest(value);
}
export function publicLabel(value: string | null, approved: string[] = []) {
  if (!value?.startsWith('hash_')) return value;
  return approved.find(s => typeof s === 'string' && tokens(s) && label(s) === value) ?? 'other';
}
const code = z.string().max(69).nullable().transform(label);
const landing = z.string().max(100).refine(publicPath);
const source = z.enum(['instagram','facebook','meta','unknown']);
const paid = ['paid_social','paid','cpc','ppc','social_paid','meta_ads','paid_meta'] as const;
export const isPaidSocial = (m?: string) => paid.some(v => v === m);
const medium = z.enum(['organic_social','social','unknown',...paid]);
export const SocialSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('tagged'), landing, source, medium, campaign: code, content: z.string().max(69).nullable().transform(placementLabel),
    conflict: z.literal(true).optional() }),
  z.object({ state: z.literal('no_utm'), landing }),
  z.object({ state: z.literal('other'), landing }),
]);
export type Social = z.infer<typeof SocialSchema>;
export function socialSource(raw?: string | null) {
  const s = raw?.trim().toLowerCase();
  if (s === 'ig' || s === 'instagram') return 'instagram';
  if (s === 'fb' || s === 'facebook') return 'facebook';
  if (s === 'meta') return 'meta';
}
export function socialTouch(path: string | undefined, params: URLSearchParams): Social | undefined {
  if (!path || !publicPath(path)) return;
  if (![...params.keys()].some(k => /^utm_/i.test(k) || ['gclid','gbraid','wbraid'].includes(k))) {
    return { state: 'no_utm', landing: path };
  }
  const sources = params.getAll('utm_source').map(socialSource);
  if (!sources.some(Boolean)) return { state: 'other', landing: path };
  let conflict = new Set(sources).size > 1;
  const get = (key: string) => {
    const values = new Set(params.getAll(key).map(v => v.trim().toLowerCase() || null));
    if (values.size > 1) { conflict = true; return 'other'; }
    return [...values][0] ?? null;
  };
  const m = medium.safeParse(get('utm_medium'));
  const campaign = label(get('utm_campaign')), content = placementLabel(get('utm_content'));
  return { state: 'tagged', landing: path, source: new Set(sources).size === 1 ? sources[0]! : 'unknown',
    medium: m.success ? m.data : 'unknown', campaign, content, ...(conflict ? { conflict: true as const } : {}) };
}
