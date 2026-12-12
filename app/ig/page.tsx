import { notFound } from 'next/navigation';
import { ArrowRight, ArrowUpRight, Mail, LayoutGrid } from 'lucide-react';
import { serverEnvironment } from '@/lib/admin-console/commands/access';
import { getPublicAvailabilityForRequest } from '@/lib/public-template-availability';
import { getPubliclyEligibleSlugs } from '@/src/lib/docket/template-policy';
import { STATUTORY_COMPLIANCE_DISCLOSURE, UPL_COMPLIANCE_FOOTER_TEXT } from '@/src/lib/docket/guardrails';
import { publicShareMetadata, HOME_SHARE_TITLE, HOME_SHARE_DESCRIPTION } from '@/src/lib/docket/share-metadata';
import { allowedPaths, buttons, readHub } from '@/lib/social/ig-hub';
import { igEnabled } from '@/lib/social/ig-enabled';
import IgCapture from './IgCapture';
import { CoverageNotice } from '@/src/components/docket/GeographicAvailability';

export const dynamic = 'force-dynamic';
export const metadata = {
  ...publicShareMetadata({path:'/ig',title:HOME_SHARE_TITLE,description:HOME_SHARE_DESCRIPTION}),
  robots:{index:false,follow:false},referrer:'no-referrer' as const,
};

function tagged(path:string,code:string) {
  return path+'?'+new URLSearchParams({utm_source:'instagram',utm_medium:'organic_social',
    utm_campaign:'docketstamp_launch',utm_content:code});
}
const links = [['/#faq','FAQ'],['/privacy','Privacy'],['/terms','Terms'],['/disclaimer','Disclaimer'],['/return-policy','Returns']];
export default async function InstagramHub() {
  const env=serverEnvironment();
  if (!igEnabled(env)) notFound();
  const [hub,policy]=await Promise.all([
    readHub(env).catch(()=>({revision:'r0',tiles:[]})), getPublicAvailabilityForRequest(),
  ]);
  const paths=allowedPaths(getPubliclyEligibleSlugs(policy));
  const tiles=hub.tiles.filter(t=>paths.has(t.destination));
  return <>
    <IgCapture />
    <main data-ig-revision={hub.revision} className="min-h-screen bg-white text-slate-900 [overflow-wrap:anywhere] [&_a:focus-visible]:outline [&_a:focus-visible]:outline-4 [&_a:focus-visible]:outline-offset-4 [&_a:focus-visible]:outline-sky-500">
      <header className="bg-slate-900 text-white">
        <div className="mx-auto max-w-lg px-[20px] pt-7 pb-7">
          <div className="flex flex-wrap items-center gap-2 font-mono text-sm font-bold tracking-widest">
            <span className="rounded-lg bg-sky-600 px-2 py-1.5 tracking-normal">DS</span>
            <span>DOCKETSTAMP<span className="text-sky-400">™</span></span>
          </div>
          <h1 className="mt-6 font-serif text-[clamp(1.55rem,7.4vw,2.25rem)] font-bold leading-tight tracking-tight">
            Make it formal.<br />We’ll print and mail it.
          </h1>
          <nav aria-label="Start a letter" className="mt-6 grid gap-3">
            {[...buttons].filter(([,path])=>paths.has(path)).map(([code,path])=>{
              const deposit=code==='bio_hub_deposit';
              const Icon=deposit?Mail:LayoutGrid;
              return <a key={code} data-ig-kind="button" data-ig-content={code} href={tagged(path,code)}
                className={'flex min-w-0 min-h-14 items-center gap-[12px] rounded-xl px-[16px] py-3 font-semibold [&_svg]:shrink-0 '+(deposit?'bg-[#D97706] text-slate-950 hover:bg-amber-400':'bg-white text-slate-900 hover:bg-sky-50')}>
                <Icon size={20} aria-hidden />{deposit?'Get your deposit back':'See all letters'}<ArrowRight className="ml-auto shrink-0" size={20} aria-hidden />
              </a>;
            })}
          </nav>
          <CoverageNotice templates={policy?.templates ?? []} className="mt-4 text-sm leading-relaxed text-slate-300" />
        </div>
      </header>
      {tiles.length>0 && <section className="mx-auto max-w-lg px-5 pt-7" aria-labelledby="posts">
        <h2 id="posts" className="font-serif text-xl font-bold">From our latest posts</h2>
        <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(min(100%,max(8rem,45%)),1fr))] gap-x-4 gap-y-6">
          {tiles.map((t,i)=><a key={t.utm_content} data-ig-kind="tile" data-ig-content={t.utm_content}
            href={tagged(t.destination,t.utm_content)} className="group min-w-0 rounded-lg">
            <img src={'/ig/images/'+t.image} alt="" width="600" height="600" loading={i<2?'eager':'lazy'}
              className="aspect-square w-full rounded-xl border border-slate-200 bg-slate-100 object-cover" />
            <span className="mt-2 flex gap-1 text-sm font-semibold leading-snug [overflow-wrap:anywhere] group-hover:underline">
              {t.title}<ArrowUpRight className="ml-auto shrink-0 text-sky-700" size={16} aria-hidden />
            </span>
          </a>)}
        </div>
      </section>}
      <footer className="mx-auto mt-8 max-w-lg border-t border-slate-200 px-5 pb-10 pt-5 text-xs leading-relaxed text-slate-600">
        <p className="text-sm font-semibold text-slate-900">Self-help mailing utility, not a law firm.</p>
        <nav aria-label="Help and policies" className="flex flex-wrap gap-x-4 text-sky-800 underline underline-offset-4">
          {links.map(([path,title])=><a key={path} href={path} className="py-3">{title}</a>)}
        </nav>
        <p>{STATUTORY_COMPLIANCE_DISCLOSURE}</p>
        <p className="mt-3">{UPL_COMPLIANCE_FOOTER_TEXT('DS-2026-DEMO')}</p>
      </footer>
    </main>
  </>;
}
