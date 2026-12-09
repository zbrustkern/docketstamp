import type { Evidence, Range, Reader } from './social-report';
import { parseRange } from './social-report';
import { igProperties } from '../social/ig-contract';

const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Chicago', dateStyle: 'short' });
const DAY = 86400000;
// Group once so a 31-day query does not format each timestamp 31 times.
function byDay<T>(values: Iterable<T>, at: (row:T) => string | null) {
  const groups = new Map<string,T[]>();
  for (const row of values) {
    const time = Date.parse(at(row) || '');
    if (!Number.isFinite(time)) continue;
    const key = date.format(time);
    const group = groups.get(key) || [];
    group.push(row);
    groups.set(key,group);
  }
  return groups;
}
export function igReport(range: Range, evidence: Evidence, reader: Reader, environment: string, asOf: number) {
  const cutoff = Date.parse(reader.igHubReliableSince || '');
  const outages = (reader.igHubOutages || []).filter(g => Number.isFinite(Date.parse(g.start)) && Number.isFinite(Date.parse(g.end)) && Date.parse(g.end) > Date.parse(g.start));
  const gaps: { start: string; end: string; reason: string }[] = [];
  if (!Number.isFinite(cutoff) || cutoff > range.start) gaps.push({ start: new Date(range.start).toISOString(),
    end: new Date(Math.min(range.end, Number.isFinite(cutoff) ? cutoff : range.end)).toISOString(), reason: 'pre_cutover' });
  for (const g of outages) if (Date.parse(g.start) < range.end && Date.parse(g.end) > range.start)
    gaps.push({ start: new Date(Math.max(range.start, Date.parse(g.start))).toISOString(), end: new Date(Math.min(range.end, Date.parse(g.end))).toISOString(), reason: 'recorded_outage' });
  if (evidence.igFailure) gaps.push({ start: new Date(range.start).toISOString(), end: new Date(range.end).toISOString(), reason: 'source_unavailable' });
  const rows = [];
  const issues = { inconsistent_sessions: 0, missing_selection_events: 0,
    missing_projections: evidence.igMissingProjections ?? (evidence.igJoinFailure ? null : 0),
    invalid_projections: evidence.igInvalidProjections ?? (evidence.igJoinFailure ? null : 0) };
  const events = new Map((evidence.igEvents || []).map(e => [e.eventId, e]));
  const classification = environment === 'production' ? 'customer' : 'automated_test';
  const cohorts = byDay(evidence.igCohorts || [], p => p.firstViewAt);
  const activity = byDay(events.values(), e => e.occurredAt);
  for (let d = Date.parse(range.since); d <= Date.parse(range.until); d += DAY) {
    const day = new Date(d).toISOString().slice(0,10);
    const bounds = parseRange(new URLSearchParams({ since: day, until: day }))!;
    let complete = !gaps.some(g => Date.parse(g.start) < bounds.end && Date.parse(g.end) > bounds.start);
    let views = 0, sessions = 0, noClick = 0, uncertain = !!evidence.igFailure;
    let provisional = asOf < bounds.end + DAY;
    const tiles: Record<string, number> = {}, buttons: Record<string, number> = {};
    for (const e of activity.get(day) || []) {
      if (e.environment !== environment || e.classification?.primary !== classification || e.emitter !== 'client') continue;
      const p = igProperties(e.eventName, e.safeProperties);
      if (!p) continue;
      if (e.eventName === 'ig_hub_viewed') views++;
      if (e.eventName === 'ig_hub_selected' && 'kind' in p) {
        const target = p.kind === 'tile' ? tiles : buttons;
        target[p.content] = (target[p.content] || 0) + 1;
      }
    }
    for (const p of cohorts.get(day) || []) {
      if (p.environment !== environment || p.classification !== classification || !p.firstViewAt) continue;
      sessions++;
      provisional ||= asOf < Date.parse(p.lastActivityAt) + 1800000;
      // A pin without its click recovers attribution, never fabricates an activation or no-click.
      if (p.inconsistent) { uncertain = true; issues.inconsistent_sessions++; }
      else if (!p.firstSelectionAt && p.pin && p.pin.kind !== 'hub') { uncertain = true; issues.missing_selection_events++; }
      else if (!p.firstSelectionAt) {
        const outageDuringSession = outages.some(g => Date.parse(g.start) < Date.parse(p.lastActivityAt) + 1800000 && Date.parse(g.end) > Date.parse(p.firstViewAt!));
        if (outageDuringSession) uncertain = true;
        else noClick++;
      }
    }
    if (uncertain && complete) {
      complete = false;
      gaps.push({ start: new Date(bounds.start).toISOString(), end: new Date(bounds.end).toISOString(), reason: 'incomplete_cohort' });
    }
    if (complete) { buttons.bio_hub_deposit ||= 0; buttons.bio_hub_letters ||= 0; }
    const count = (n: number) => n || complete ? n : null;
    rows.push({ day, hub_views: count(views), hub_sessions: count(sessions),
      tile_clicks: Object.keys(tiles).length || complete ? tiles : null,
      button_clicks: Object.keys(buttons).length || complete ? { bio_hub_deposit: null, bio_hub_letters: null, ...buttons } : null,
      hub_no_click: complete && !uncertain ? noClick : null, hub_no_click_provisional: provisional });
  }
  const hasPositive = rows.some(r => r.hub_views || r.hub_sessions || r.tile_clicks && Object.keys(r.tile_clicks).length || r.button_clicks && Object.values(r.button_clicks).some(Boolean));
  return { rows, coverage: { reliable_since: Number.isFinite(cutoff) ? new Date(cutoff).toISOString() : null,
    status: !gaps.length ? 'complete' : rows.some(r => r.hub_views !== null) || hasPositive ? 'partial' : 'unavailable',
    gaps, issues, as_of: new Date(asOf).toISOString() } };
}
