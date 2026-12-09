import { createHash } from 'node:crypto';
import { eligibleIgTouch, igProperties, isIgEvent, type IgChoice } from './ig-contract';
import type { AcquisitionSnapshot } from '../acquisition';

type Point = IgChoice & { occurredAt: string; eventId: string };
export type IgProjection = {
  environment: string; classification: string; eligible: boolean; inconsistent: boolean;
  firstViewAt: string | null; firstSelectionAt: string | null; lastActivityAt: string;
  selection: Point | null; pin: Point | null;
};
export const igProjectionId = (env: string, session: string) => env + '_' + createHash('sha256').update(session).digest('hex');
const earlier = (a: string | null, b: string) => !a || Date.parse(b) < Date.parse(a) ? b : a;
const pointKey = (p: Point) => p.occurredAt + ':' + p.eventId;
const choiceKey = (p: Point) => [p.sequence,p.revision,p.kind,p.content,p.destination].join(':');
/** Commutative bounded fold. Events remain immutable; pin wins over any later click. */
export function foldIgProjection(prior: IgProjection | undefined, event: {
  environment: string; eventName: string; eventId: string; occurredAt: string; safeProperties: unknown;
}, classification: string, acquisition?: AcquisitionSnapshot): IgProjection | null {
  if (!isIgEvent(event.eventName)) return null;
  const p = igProperties(event.eventName, event.safeProperties);
  if (!p) return null;
  const eligible = p.arrival === 'eligible' && eligibleIgTouch(acquisition?.currentSession);
  const result: IgProjection = prior ? { ...prior } : {
    environment: event.environment, classification, eligible, inconsistent: false,
    firstViewAt: null, firstSelectionAt: null, lastActivityAt: event.occurredAt, selection: null, pin: null,
  };
  result.inconsistent ||= result.classification !== classification || result.eligible !== eligible;
  result.eligible ||= eligible;
  if (classification !== result.classification) result.classification = 'unresolved';
  if (Date.parse(event.occurredAt) > Date.parse(result.lastActivityAt)) result.lastActivityAt = event.occurredAt;
  if (event.eventName === 'ig_hub_viewed') result.firstViewAt = earlier(result.firstViewAt, event.occurredAt);
  if ('kind' in p) {
    const point: Point = { ...p, occurredAt: event.occurredAt, eventId: event.eventId };
    if (event.eventName === 'ig_hub_selected') {
      result.firstSelectionAt = earlier(result.firstSelectionAt, event.occurredAt);
      if (p.navigation === 'same_tab') {
        const old = result.selection;
        if (old && old.sequence === point.sequence && choiceKey(old) !== choiceKey(point)) result.inconsistent = true;
        if (!old || point.sequence > old.sequence || point.sequence === old.sequence && pointKey(point) < pointKey(old)) result.selection = point;
      }
    } else if (event.eventName === 'ig_hub_pinned') {
      const old = result.pin;
      if (old && choiceKey(old) !== choiceKey(point)) result.inconsistent = true;
      if (!old || pointKey(point) < pointKey(old)) result.pin = point;
    }
  }
  if (result.pin && result.selection && result.pin.sequence === result.selection.sequence && choiceKey(result.pin) !== choiceKey(result.selection)) result.inconsistent = true;
  return result;
}
export function resolvedIgContent(projection?: IgProjection | null): string | null {
  return projection?.eligible && !projection.inconsistent ? (projection.pin || projection.selection)?.content || 'bio_hub' : null;
}
