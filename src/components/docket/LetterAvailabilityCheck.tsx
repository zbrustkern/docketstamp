'use client';

import React from 'react';
import { FileText, Mail, MapPin } from 'lucide-react';
import type { StageIssue } from '@/hooks/useAgentHydration';
import type { NoticeTemplateDefinition } from '@/lib/docket/types';
import { getSendJobByNoticeSlug } from '@/lib/docket/send-jobs';
import { STATUTORY_COMPLIANCE_DISCLOSURE, UPL_COMPLIANCE_FOOTER_TEXT } from '@/lib/docket/guardrails';
import { hasStandardGeography, isPublicTemplateEligible, type AvailabilityDecision, type PublicTemplateAvailability } from '@/lib/docket/template-policy';
import { TemplateLocationFields } from './TemplateLocationFields';

type Props = {
  notice: NoticeTemplateDefinition;
  availability?: PublicTemplateAvailability;
  decision: AvailabilityDecision | null;
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  loading: boolean;
  error: string | null;
  stageIssue: StageIssue | null;
  retry: () => void;
  startFresh: () => void;
  restore?: () => void;
};

/** A blank illustration, never a partially interpolated customer letter. */
function LetterIllustration({ title }: { title: string }) {
  return <div aria-hidden="true" className="hidden md:block md:px-6">
    <div className="-rotate-3 border border-stone-200 bg-white px-7 py-10 shadow-sheet lg:px-10">
      <div className="flex items-start justify-between">
        <Mail size={28} className="text-sky-700" />
        <div className="border-2 border-sky-800 px-3 py-1 text-center font-mono text-[11px] font-bold uppercase tracking-widest text-sky-800">DocketStamp<br />Draft</div>
      </div>
      <p className="mt-9 border-b-2 border-slate-800 pb-3 font-serif text-sm font-bold leading-relaxed">{title}</p>
      {[0, 1].map(index => <div key={index} className="mt-6 space-y-2">
        <div className="flex gap-2"><span className="w-1/3 border-l-2 border-amber-600 bg-amber-100" /><span className="h-2 flex-1 bg-slate-200" /></div>
        <div className="h-2 bg-slate-200" /><div className="h-2 w-2/3 bg-slate-200" />
      </div>)}
      <div className="mt-10 w-1/2 border-b border-slate-400 py-2 text-xs text-slate-500">Signature</div>
    </div>
  </div>;
}

export function LetterAvailabilityCheck({ notice, availability, decision, values, onChange, loading, error, stageIssue, retry, startFresh, restore }: Props) {
  const listed = availability && isPublicTemplateEligible(availability);
  const job = listed ? getSendJobByNoticeSlug(notice.slug) : undefined;
  const required = stageIssue?.requiredFields?.length ? stageIssue.requiredFields : null;
  const selectors = listed && (!stageIssue || stageIssue.kind === 'location') ? {
    ...availability,
    requiresResidence: required ? required.includes('consumerResidenceState') : availability.requiresResidence || !!decision?.requiredFields.includes('consumerResidenceState'),
    requiresProperty: required ? required.includes('propertyState') : availability.requiresProperty || !!decision?.requiredFields.includes('propertyState'),
  } : null;
  const denied = decision?.code === 'LOCATION_UNAVAILABLE';
  return <div data-location-check className="min-h-screen bg-[#f6f4ef] text-slate-900">
    <header className="border-b border-stone-300">
      <nav className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-4 sm:px-8 sm:py-6">
        <a href="/" className="font-mono text-sm font-bold tracking-widest">DOCKETSTAMP<span className="text-sky-700">™</span></a>
        <a href="/letters" className="text-sm underline underline-offset-4">Letter library</a>
      </nav>
    </header>
    <main className="mx-auto grid max-w-5xl items-center gap-8 px-4 py-6 sm:px-8 sm:py-12 md:grid-cols-[1.2fr_1fr] lg:gap-20 lg:py-16">
      <section className="min-w-0">
        <div aria-hidden="true" className="float-right ml-4 mt-1 w-14 rotate-6 space-y-1.5 border border-stone-200 bg-white px-2 py-3 shadow-md md:hidden">
          <Mail size={14} className="ml-auto text-sky-800" />
          <div className="h-1 bg-slate-300" />
          <div className="h-1 w-4/5 bg-slate-200" />
          <div className="h-1 w-1/2 border-l border-amber-700 bg-amber-100" />
        </div>
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.15em] text-sky-800">
          <FileText aria-hidden="true" size={17} /> Your letter
        </div>
        <h1 className="mt-2 text-balance font-serif text-2xl font-bold leading-tight sm:text-3xl lg:text-4xl">{notice.title}</h1>
        {listed && <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">{job?.description || notice.shortDescription}</p>}
        <div className="mt-5 rounded-xl border border-stone-200 bg-white p-4 shadow-sm sm:mt-7 sm:p-6">
          {loading ? <p role="status">Checking availability…</p> : error ? <>
            <p role="alert">{error}</p>
            <button type="button" onClick={retry} className="mt-4 min-h-11 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white">Try again</button>
          </> : selectors && (selectors.requiresResidence || selectors.requiresProperty) ? <>
            <h2 className="flex items-center gap-2 text-lg font-semibold"><MapPin size={19} className="shrink-0 text-sky-700" aria-hidden="true" />Quick availability check</h2>
            <p className="mb-5 mt-2 text-sm leading-relaxed text-slate-600">
              {hasStandardGeography(selectors) ? 'Available in 47 states and Washington, D.C., excluding AZ, CA and NC.' : 'Availability varies by location.'}
              {' '}The recipient’s address doesn’t affect this check.
            </p>
            {stageIssue && <p role="status" className="mb-4 text-sm font-semibold">{stageIssue.message}</p>}
            <TemplateLocationFields availability={selectors} values={values} onChange={onChange} light />
            {denied ? <p role="alert" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm font-medium text-amber-950">{decision.message}</p>
              : <p role="status" className="mt-4 border-t border-stone-200 pt-4 text-sm text-sky-900">If available, your letter opens automatically.</p>}
          </> : <>
            <h2 className="text-lg font-semibold">{stageIssue ? 'About your saved draft' : 'This letter is currently unavailable'}</h2>
            <p role="alert" className="mt-2 text-sm leading-relaxed">{stageIssue?.message || decision?.message || 'Choose another letter from the library.'}</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {(!stageIssue || stageIssue.kind === 'retry' || stageIssue.kind === 'blocked') && <button type="button" onClick={retry} className="min-h-11 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white">Try again</button>}
              {restore && <button type="button" onClick={restore} className="min-h-11 text-sm font-semibold underline">Keep original location</button>}
              {listed && stageIssue && <button type="button" onClick={startFresh} className="min-h-11 rounded-lg border border-slate-400 px-4 text-sm font-semibold">Start fresh</button>}
            </div>
          </>}
        </div>
        {job && <p className="mt-5 text-sm leading-relaxed text-slate-600">
          Review before you pay. No account required.{' '}
          <a href={`/send/${job.jobSlug}#sample`} className="text-sky-800 underline underline-offset-4">Read a fictional sample</a>
        </p>}
      </section>
      <LetterIllustration title={notice.documentHeaderTitle} />
    </main>
    <footer className="mx-auto max-w-5xl space-y-3 border-t border-stone-300 px-4 py-6 text-xs leading-relaxed text-slate-600 sm:px-8">
      <p>{STATUTORY_COMPLIANCE_DISCLOSURE}</p>
      <p className="text-[11px]">{UPL_COMPLIANCE_FOOTER_TEXT('DRAFT')}</p>
      <nav className="flex flex-wrap gap-5 underline underline-offset-4"><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="/disclaimer">Disclaimer</a></nav>
    </footer>
  </div>;
}

export function InlineLocationStep({ availability, decision, values, onChange }: {
  availability: PublicTemplateAvailability;
  decision: AvailabilityDecision;
} & Pick<Props, 'values' | 'onChange'>) {
  return <section data-location-check aria-label="Your location" className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
    <p className="mb-4 text-sm leading-relaxed text-slate-300">
      {hasStandardGeography(availability) ? 'Available in 47 states and Washington, D.C., excluding AZ, CA and NC.' : 'Availability varies by location.'}
    </p>
    {decision.code === 'LOCATION_UNAVAILABLE' && <p role="alert" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm font-medium text-amber-950">{decision.message}</p>}
    <TemplateLocationFields availability={availability} values={values} onChange={onChange} inline />
    <p className="mt-5 border-t border-slate-700 pt-4 text-xs leading-relaxed text-slate-400">
      The recipient’s address doesn’t affect availability.
    </p>
  </section>;
}
