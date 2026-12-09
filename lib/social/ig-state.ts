'use client';
import { igEnabled } from './ig-enabled';
import { IgChoiceSchema, IgViewSchema, eligibleIgTouch, type IgChoice } from './ig-contract';
import type { AcquisitionTouch } from '../acquisition';

export const IG_KEY = 'docketstamp_ig_v1';
export type IgObservation = { eventId: string; occurredAt: string; sessionId: string; eventName: string; safeProperties: Record<string, string | number | boolean | null> };
export type IgState = {
  entryQueued?: boolean; sessionId: string; arrival: 'eligible' | 'bare' | 'other'; sequence: number; lastAt: number; startedAt: number;
  displayId: string; revision: string; queue: IgObservation[]; selection?: IgChoice; pin?: IgChoice;
  transition?: IgChoice & { at: number }; accepted: IgChoice[];
};
export function igClientAllowed() {
  const env = process.env.NEXT_PUBLIC_ENVIRONMENT || (process.env.NODE_ENV === 'production' ? 'production' : 'local');
  try { return igEnabled(env) && !(navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl &&
    localStorage.getItem('docketstamp_marketing_consent_v1') !== 'denied' && localStorage.getItem('docketstamp_google_measurement_denied_v1') !== '1'; }
  catch { return false; }
}
export function clearIgState() { try { sessionStorage.removeItem(IG_KEY); } catch {} }
export function readIgState(sessionId?: string): IgState | null {
  try {
    if (!igClientAllowed()) { clearIgState(); return null; }
    const s = JSON.parse(sessionStorage.getItem(IG_KEY) || 'null');
    if (!s) return null;
    if (sessionId && s.sessionId !== sessionId || !Number.isFinite(s.lastAt) || (!sessionId && Date.now() - s.lastAt >= 1800000) || s.lastAt > Date.now() + 60000) {
      clearIgState(); return null;
    }
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(s.sessionId) || !Number.isFinite(s.startedAt) ||
      !IgViewSchema.safeParse({ displayId: s.displayId, revision: s.revision, sequence: 0, arrival: s.arrival }).success ||
      !Number.isSafeInteger(s.sequence) || s.sequence < 0 || s.sequence > 1000000 || !Array.isArray(s.queue) || s.queue.length > 100 || !Array.isArray(s.accepted) || s.accepted.length > 100) return null;
    if (s.selection && !IgChoiceSchema.safeParse(s.selection).success || s.pin && !IgChoiceSchema.safeParse(s.pin).success) return null;
    s.lastAt = Date.now();
    saveIgState(s);
    return s;
  } catch { return null; }
}
export function saveIgState(state: IgState) { try { sessionStorage.setItem(IG_KEY, JSON.stringify(state)); return true; } catch { return false; } }
function cleanIgCampaign(q: URLSearchParams, content: string) {
  return [...q].length === 4 && q.get('utm_source') === 'instagram' && q.get('utm_medium') === 'organic_social' &&
    q.get('utm_campaign') === 'docketstamp_launch' && q.get('utm_content') === content;
}
/** Only the shared bio link and bare hub depend on hub observation. Keep other campaigns independent. */
export function isIgHubLanding(path: string, search: string): boolean {
  return path === '/ig' && (!search || cleanIgCampaign(new URLSearchParams(search), 'bio_hub'));
}
export function igInitialTouch(state: IgState): AcquisitionTouch | null {
  if (state.arrival !== 'eligible') return null;
  return { touchId: 'touch_' + state.sessionId, sessionId: state.sessionId, observedAt: new Date(state.startedAt).toISOString(),
    source: 'instagram', medium: 'social', entrySurface: 'public_information', evidence: 'campaign_parameters', issues: [], clicks: [],
    social: { state: 'tagged', landing: '/ig', source: 'instagram', medium: 'organic_social', campaign: 'docketstamp_launch', content: 'bio_hub' } };
}
/** Only explicit, exact one-use transitions can refine acquisition. Saved matches cover replay/history, never new arrivals. */
export function applyIgNavigation(current: AcquisitionTouch | null, sessionId: string, path: string, search: string,
  replay: boolean): { current: AcquisitionTouch | null; continuous: boolean } {
  const state = readIgState(sessionId);
  if (!state || state.arrival !== 'eligible' || !eligibleIgTouch(current)) return { current, continuous: false };
  const q = new URLSearchParams(search);
  const clean = (content: string) => cleanIgCampaign(q, content);
  const transition = state.transition;
  // Strip the timestamp before strict choice validation.
  const choice = transition ? (({ at, ...rest }) => IgChoiceSchema.safeParse(rest))(transition) : null;
  const match = choice?.success && transition && Date.now() - transition.at >= 0 && Date.now() - transition.at < 60000 &&
    transition.destination === path && clean(transition.content);
  let continuous = false;
  if (match) {
    state.accepted = [...state.accepted, choice.data].slice(-100);
    if (!state.pin) state.selection = choice.data;
    delete state.transition;
    continuous = true;
  } else if (replay && (path === '/ig' && clean('bio_hub') || state.accepted.some(c => c.destination === path && clean(c.content)))) continuous = true;
  if (continuous) {
    const selected = state.pin || state.selection;
    if (selected && current?.social?.state === 'tagged') current = { ...current, social: { ...current.social, content: selected.content } };
    state.lastAt = Date.now(); saveIgState(state);
  }
  return { current, continuous };
}
export function pinIgAcquisition(current: AcquisitionTouch | null): void {
  if (!current || !eligibleIgTouch(current)) return;
  const state = readIgState(current.sessionId);
  if (!state || state.pin) return;
  state.pin = state.selection || { displayId: state.displayId, revision: state.revision, sequence: 0, arrival: state.arrival,
    kind: 'hub', navigation: 'same_tab', content: 'bio_hub', destination: '/ig' };
  state.queue.push({ eventId: 'evt_' + crypto.randomUUID(), occurredAt: new Date().toISOString(), sessionId: state.sessionId,
    eventName: 'ig_hub_pinned', safeProperties: state.pin });
  state.queue = state.queue.slice(-100); state.lastAt = Date.now(); saveIgState(state);
}
