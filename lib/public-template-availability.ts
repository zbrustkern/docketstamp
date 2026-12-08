import { cache } from 'react';
import { getPublicTemplateAvailability } from './template-policy-store';
import type { PublicAvailabilityResponse } from '@/src/lib/docket/template-policy';
/** React cache only deduplicates within this server request, never across policy revisions. */
export const getPublicAvailabilityForRequest = cache(async (): Promise<PublicAvailabilityResponse | null> => {
  try { return await getPublicTemplateAvailability(); } catch { return null; }
});
