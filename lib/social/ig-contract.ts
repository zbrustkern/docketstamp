import { z } from 'zod';
import { isPublicPlacement, jobs, reservedPlacements } from '../stats/social-touch';
import type { AcquisitionTouch } from '../acquisition';

export const IG_EVENTS = ['ig_hub_viewed', 'ig_hub_selected', 'ig_hub_pinned'] as const;
export const isIgEvent = (name: string) => (IG_EVENTS as readonly string[]).includes(name);
export const igDestination = (path: string) => path === '/letters' || Object.hasOwn(jobs, path.replace(/^\/send\//, '')) && path.startsWith('/send/');
const common = {
  displayId: z.string().regex(/^display_[a-zA-Z0-9_-]{1,80}$/),
  revision: z.string().regex(/^r(?:0|[1-9][0-9]{0,9})$/),
  sequence: z.number().int().min(0).max(1000000),
  arrival: z.enum(['eligible', 'bare', 'other']),
};
export const IgViewSchema = z.object({ ...common, sequence: z.literal(0) }).strict();
export const IgChoiceSchema = z.object({ ...common,
  kind: z.enum(['tile', 'button', 'hub']),
  navigation: z.enum(['same_tab', 'new_tab']),
  content: z.string().refine(isPublicPlacement),
  destination: z.string().max(100),
}).strict().refine(p => p.kind === 'hub'
  ? p.content === 'bio_hub' && p.destination === '/ig' && p.sequence === 0
  : p.sequence > 0 && igDestination(p.destination) && (p.kind === 'button'
    ? p.content === 'bio_hub_letters' && p.destination === '/letters' || p.content === 'bio_hub_deposit' && p.destination === '/send/security-deposit-letter'
    : !reservedPlacements.includes(p.content)));
export type IgChoice = z.infer<typeof IgChoiceSchema>;
export type IgView = z.infer<typeof IgViewSchema>;
export function igProperties(name: string, value: unknown) {
  const parsed = name === 'ig_hub_viewed' ? IgViewSchema.safeParse(value) : IgChoiceSchema.safeParse(value);
  if (!parsed.success || name === 'ig_hub_selected' && 'kind' in parsed.data && parsed.data.kind === 'hub') return null;
  if (name === 'ig_hub_pinned' && ('navigation' in parsed.data && parsed.data.navigation !== 'same_tab' || parsed.data.arrival !== 'eligible')) return null;
  return parsed.data;
}
export function eligibleIgTouch(t?: AcquisitionTouch | null): boolean {
  const s = t?.social;
  return !!t && t.source === 'instagram' && t.medium === 'social' && t.evidence === 'campaign_parameters' && !t.issues.length && !t.clicks.length && s?.state === 'tagged' && !s.conflict &&
    s.landing === '/ig' && s.source === 'instagram' && s.medium === 'organic_social' && s.campaign === 'docketstamp_launch' &&
    !!s.content && isPublicPlacement(s.content);
}
