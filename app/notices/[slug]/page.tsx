import { OfferCoverage, OfferLocationDetails, PublicTemplateGate } from '@/src/components/docket/PublicTemplateGate';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getNoticeBySlug, DOCKET_PRICING_TIERS } from '@/lib/docket/notices';
import { DocumentWorkspace } from '@/components/docket/DocumentWorkspace';
import { publicShareMetadata, noticeShareImage } from '@/src/lib/docket/share-metadata';
import { getPublicAvailabilityForRequest } from '@/lib/public-template-availability';
import { getPubliclyEligibleSlugs } from '@/src/lib/docket/template-policy';
import { isPrivateNoticeQuery } from '@/src/lib/docket/private-notice-request';
import { getSendJobByNoticeSlug } from '@/src/lib/docket/send-jobs';
import { STATUTORY_COMPLIANCE_DISCLOSURE, UPL_COMPLIANCE_FOOTER_TEXT } from '@/src/lib/docket/guardrails';
export const dynamic = 'force-dynamic';
interface NoticePageProps { params: Promise<{slug:string}>; searchParams: Promise<Record<string,string|string[]|undefined>>; }
export async function generateMetadata({params,searchParams}:NoticePageProps):Promise<Metadata> {
  const notice=getNoticeBySlug((await params).slug);
  if(!notice) return {title:'Document template not found',robots:{index:false,follow:false}};
  const eligible=getPubliclyEligibleSlugs(await getPublicAvailabilityForRequest()).includes(notice.slug);
  const privateRequest=isPrivateNoticeQuery(await searchParams);
  return {...publicShareMetadata({title:eligible?notice.title:'Letter availability check',description:eligible?notice.seoMeta.description:'Check current availability before preparing your letter.',path:`/notices/${notice.slug}`,image:eligible?noticeShareImage(notice.slug):undefined}),...(!eligible||privateRequest?{robots:{index:false,follow:false,nocache:true,noarchive:true},referrer:'no-referrer' as const}:{})};
}
export default async function NoticePage({params}:NoticePageProps) {
  const notice=getNoticeBySlug((await params).slug);
  if(!notice) notFound();
  const initialAvailability=await getPublicAvailabilityForRequest();
  const eligible=getPubliclyEligibleSlugs(initialAvailability).includes(notice.slug);
  const job=getSendJobByNoticeSlug(notice.slug);
  return <div className="flex flex-col">
    {/* Keep prices, details and disclosures accessible below the editor. */}
    <style>{`body:has([data-testid="letter-workspace"]) .notice-preparation-facts { order: 1; } body:has([data-location-check]):not(:has([data-testid="letter-workspace"])) .notice-preparation-facts { display: none; }`}</style>
    <section aria-label="Letter preparation facts" className="notice-preparation-facts border-b border-slate-700 bg-slate-950 px-4 py-5 text-slate-200"><div className="mx-auto max-w-7xl">
      <Link href="/letters" className="text-sm text-sky-300">← Letter library</Link>
      {eligible ? <PublicTemplateGate initialAvailability={initialAvailability} noticeSlug={notice.slug}><h1 className="mt-3 font-serif text-2xl">{notice.title}</h1><p className="mt-2 text-sm">{notice.shortDescription} Review the exact letter and total before payment. Guest checkout available.</p>
        <OfferCoverage className="mt-3 max-w-3xl text-sm leading-relaxed text-sky-200" />
        <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">{Object.values(DOCKET_PRICING_TIERS).map(tier=><li key={tier.id}><Link href={`/notices/${notice.slug}?tier=${tier.id}`} className="underline underline-offset-4">{tier.name}: {tier.formattedPrice}</Link></li>)}</ul><details className="mt-3 text-sm"><summary>Required details</summary><ul className="mt-2 list-disc pl-5"><li>Sender and recipient mailing addresses, receipt email and adopted signature</li><OfferLocationDetails includesPropertyState={notice.fields.some(field => field.key === 'propertyState')} />{notice.fields.map(field=><li key={field.key}>{field.label}</li>)}</ul></details>{job&&<Link href={`/send/${job.jobSlug}`} className="mt-3 inline-block text-sm text-sky-300 underline">Read a fictional sample and compare mailing records</Link>}</PublicTemplateGate> : <><h1 className="mt-3 font-serif text-2xl">Check letter availability</h1><p className="mt-2 text-sm">Availability depends on current policy and any required location declarations. Existing valid locked orders remain available.</p></>}
      <p className="mt-4 max-w-5xl text-xs leading-relaxed text-slate-400">{STATUTORY_COMPLIANCE_DISCLOSURE}</p><p className="mt-2 text-[10px] text-slate-500">{UPL_COMPLIANCE_FOOTER_TEXT('DRAFT')}</p>
    </div></section>
    <DocumentWorkspace slug={notice.slug} initialAvailability={initialAvailability}/>
  </div>;
}
