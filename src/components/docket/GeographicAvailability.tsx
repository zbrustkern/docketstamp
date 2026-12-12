'use client';

import React from 'react';
import { useTemplateAvailability } from '@/src/hooks/useTemplateAvailability';
import {
  effectiveAllowedStates,
  GEOGRAPHIC_EXCLUSIONS,
  hasStandardGeography,
  isPublicTemplateEligible,
  type PublicAvailabilityResponse,
  type PublicTemplateAvailability,
} from '@/src/lib/docket/template-policy';

/** Only claim the full service area when every letter being described has that coverage. */
export function CoverageNotice({ templates, className }: {
  templates: PublicTemplateAvailability[];
  className?: string;
}) {
  const listed = templates.filter(isPublicTemplateEligible);
  if (!listed.length || !listed.some(item => item.requiresResidence || item.requiresProperty)) return null;
  const standard = listed.every(hasStandardGeography);
  const exclusionsApply = standard || listed.every(item => {
    const residences = effectiveAllowedStates(item.residenceRules);
    const properties = effectiveAllowedStates(item.propertyRules);
    return GEOGRAPHIC_EXCLUSIONS.every(code => !residences.includes(code)
      && (item.category !== 'tenant' || !properties.includes(code)));
  });
  const checksResidence = listed.some(item => item.requiresResidence);
  const checksProperty = listed.some(item => item.requiresProperty);
  return (
    <p className={className}>
      {standard && <strong>Available in 47 states and Washington, D.C. </strong>}
      {exclusionsApply && 'Arizona, California, and North Carolina are excluded. '}
      {!standard && 'Check your letter’s coverage before you start. '}
      {checksResidence && checksProperty
        ? 'We check where you live. For tenant letters, we also check the rental property’s state. '
        : checksResidence ? 'We check where you live. ' : 'We check the rental property’s state. '}
      The recipient’s state doesn’t affect availability.
    </p>
  );
}

/** Terms and Disclaimer share the same server seed and live refresh behavior as the library. */
export function GeographicAvailabilitySection({ initialAvailability, number }: {
  initialAvailability: PublicAvailabilityResponse | null;
  number: number;
}) {
  const { data, error, refresh } = useTemplateAvailability(initialAvailability);
  const listed = data?.templates.filter(isPublicTemplateEligible) ?? [];
  return (
    <section className="space-y-3" aria-labelledby="geographic-availability">
      <h2 id="geographic-availability" className="font-serif text-lg font-bold text-white flex items-center gap-2">
        <span className="w-5 h-5 rounded-full bg-slate-700 text-slate-200 text-xs font-mono flex items-center justify-center">{number}</span>
        Geographic availability
      </h2>
      {!data || error ? (
        <p role="status">We couldn’t check current coverage. <button type="button" className="underline" onClick={refresh}>Try again</button></p>
      ) : listed.length ? (
        <CoverageNotice templates={listed} />
      ) : <p>New letters are temporarily unavailable.</p>}
      <p>
        Current service limits apply when you start a letter or reopen a saved draft.
        When a location check is required, you declare your state of residence or the rental property’s state, or both.
        We do not infer either state from a mailing address. Availability does not establish that a letter meets legal requirements.
      </p>
    </section>
  );
}
