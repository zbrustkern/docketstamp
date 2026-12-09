import { createHash } from 'node:crypto';
import { eligibleIgTouch, igProperties, isIgEvent, type IgChoice } from './ig-contract';
import type { AcquisitionSnapshot } from '../acquisition';

type Point = IgChoice & { occurredAt: string; eventId: string };
export type IgProjection = {
  environment: string; classification: string; eligible: boolean; inconsistent: boolean;
  firstViewAt: string | null; firstSelectionAt: string | null; lastActivityAt: string;
  selection: Point | null; pin: Point | null;
  evidenceConflict?: boolean; pinConflict?: boolean; overflow?: boolean; sequenceEvidence?: Record<string,string>;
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
  const occurredAt = new Date(event.occurredAt).toISOString();
  const result: IgProjection = prior ? { ...prior, sequenceEvidence: { ...prior.sequenceEvidence } } : {
    environment: event.environment, classification, eligible, inconsistent: false,
    firstViewAt: null, firstSelectionAt: null, lastActivityAt: occurredAt, selection: null, pin: null,
  };
  result.evidenceConflict = !!result.evidenceConflict || result.classification !== classification || result.eligible !== eligible;
  result.pinConflict = !!result.pinConflict;
  result.overflow = !!result.overflow;
  result.sequenceEvidence ||= {};
  result.eligible ||= eligible;
  if (classification !== result.classification) result.classification = 'unresolved';
  if (Date.parse(occurredAt) > Date.parse(result.lastActivityAt)) result.lastActivityAt = occurredAt;
  if (event.eventName === 'ig_hub_viewed') result.firstViewAt = earlier(result.firstViewAt, occurredAt);
  if ('kind' in p) {
    const point: Point = { ...p, occurredAt, eventId: event.eventId };
    if (p.navigation === 'same_tab') {
      const key = 's' + p.sequence;
      const fingerprint = createHash('sha256').update(choiceKey(point)).digest('hex');
      const old = result.sequenceEvidence[key];
      result.sequenceEvidence[key] = old && old !== fingerprint ? 'conflict' : fingerprint;
      const keys = Object.keys(result.sequenceEvidence).sort((a,b) => Number(a.slice(1)) - Number(b.slice(1)));
      if (keys.length > 128) result.overflow = true;
      result.sequenceEvidence = Object.fromEntries(keys.slice(0,128).map(k => [k,result.sequenceEvidence![k]]));
    }
    if (event.eventName === 'ig_hub_selected') {
      result.firstSelectionAt = earlier(result.firstSelectionAt, occurredAt);
      if (p.navigation === 'same_tab') {
        const old = result.selection;
        if (!old || point.sequence > old.sequence || point.sequence === old.sequence && pointKey(point) < pointKey(old)) result.selection = point;
      }
    } else if (event.eventName === 'ig_hub_pinned') {
      const old = result.pin;
      if (old && choiceKey(old) !== choiceKey(point)) result.pinConflict = true;
      if (!old || pointKey(point) < pointKey(old)) result.pin = point;
    }
  }
  result.inconsistent = result.evidenceConflict || result.pinConflict || result.overflow || Object.values(result.sequenceEvidence).includes('conflict');
  return result;
}
export function resolvedIgContent(projection?: IgProjection | null): string | null {
  return projection?.eligible && !projection.inconsistent ? (projection.pin || projection.selection)?.content || 'bio_hub' : null;
}
