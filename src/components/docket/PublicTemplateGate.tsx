'use client';
import Link from 'next/link';
import { STATUTORY_COMPLIANCE_DISCLOSURE, UPL_COMPLIANCE_FOOTER_TEXT } from '@/src/lib/docket/guardrails';
import React, { createContext, useContext, type ReactNode } from 'react';
import { CoverageNotice } from './GeographicAvailability';
import { useTemplateAvailability } from '@/src/hooks/useTemplateAvailability';
import { getPubliclyEligibleSlugs, type PublicAvailabilityResponse, type PublicTemplateAvailability } from '@/src/lib/docket/template-policy';

const OfferContext = createContext<PublicTemplateAvailability[]>([]);

/** Keep the disclosure synchronized with the surrounding offer, including on policy refresh. */
export function OfferCoverage({ className }: { className: string }) {
  return <CoverageNotice templates={useContext(OfferContext)} className={className} />;
}

/** Some letters already include the rental state among their form fields. */
export function OfferLocationDetails({ includesPropertyState }: { includesPropertyState: boolean }) {
  const [entry] = useContext(OfferContext);
  return <>
    {entry?.requiresResidence && <li>State where you live</li>}
    {entry?.requiresProperty && !includesPropertyState && <li>State where the rental property is located</li>}
  </>;
}

/** Server-seeded facts remain visible without JavaScript, and withdraw on a live policy denial. */
export function PublicTemplateGate({ initialAvailability, noticeSlug, children }: {
  initialAvailability: PublicAvailabilityResponse | null;
  noticeSlug?: string;
  children: ReactNode;
}) {
  const availability = useTemplateAvailability(initialAvailability);
  const slugs = getPubliclyEligibleSlugs(availability.data);
  const allowed = !availability.error && (noticeSlug ? slugs.includes(noticeSlug) : slugs.length > 0);
  if (!allowed) return <section className="mx-auto max-w-3xl px-5 py-10 text-slate-400" aria-live="polite"><h2 className="font-serif text-xl">Mailing availability has changed</h2><p className="mt-3">{availability.error || 'This offer is not currently available. Check the letter library for current choices.'}</p><button type="button" onClick={availability.refresh} className="mt-4 rounded border border-slate-500 px-4 py-2">Check availability again</button><Link href="/letters" className="ml-4 underline">Letter library</Link><p className="mt-6 text-xs">{STATUTORY_COMPLIANCE_DISCLOSURE}</p><p className="mt-3 text-[10px]">{UPL_COMPLIANCE_FOOTER_TEXT('UNAVAILABLE')}</p></section>;
  const offers = availability.data?.templates.filter(entry => !noticeSlug || entry.slug === noticeSlug) ?? [];
  return <OfferContext.Provider value={offers}>{children}</OfferContext.Provider>;
}
