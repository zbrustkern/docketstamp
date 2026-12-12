import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALL_DOCUMENT_TEMPLATES } from '../src/lib/docket/notices';
import { SEND_JOBS } from '../src/lib/docket/send-jobs';
import { getPubliclyEligibleSlugs, isPublicTemplateEligible, type PublicTemplateAvailability } from '../src/lib/docket/template-policy';
import { getAvailableLibraryLetters } from '../src/lib/docket/letter-library';
import { isPrivateNoticeQuery, PRIVATE_RESPONSE_HEADERS } from '../src/lib/docket/private-notice-request';
import robots from '../app/robots';
const entries = ():PublicTemplateAvailability[] => ALL_DOCUMENT_TEMPLATES.map(n=>({slug:n.slug,title:n.title,category:n.category,contentDigest:'a'.repeat(64),available:true,reasonCode:null,reason:null,requiresResidence:false,requiresProperty:false,residenceRules:[{mode:'all',states:[]}],propertyRules:[]}));

test('all enabled gives nine jobs, each withdrawal removes same public offer and library entry',()=>{
  const all=entries();
  assert.equal(getPubliclyEligibleSlugs({revision:1,templates:all}).length,9);
  for(const entry of all) {
    const templates=all.map(e=>e.slug===entry.slug?{...e,available:false,reasonCode:'TEMPLATE_DISABLED'}:e);
    const data={revision:2,templates};
    assert.equal(getPubliclyEligibleSlugs(data).length,8);
    assert.ok(!getPubliclyEligibleSlugs(data).includes(entry.slug));
    assert.ok(!getAvailableLibraryLetters(data).some(l=>l.slug===entry.slug));
    assert.equal(SEND_JOBS.filter(j=>getPubliclyEligibleSlugs(data).includes(j.noticeSlug)).length,8);
  }
});
test('partial geography remains discoverable while empty coverage, expired review and read errors fail closed',()=>{
  const entry=entries()[0];
  assert.equal(isPublicTemplateEligible({...entry,residenceRules:[{mode:'allowlist',states:['CA']}]}),true);
  assert.equal(isPublicTemplateEligible({...entry,propertyRules:[{mode:'blocklist',states:['TX']}]}),true);
  assert.equal(isPublicTemplateEligible({...entry,residenceRules:[{mode:'allowlist',states:[]}]}),false);
  assert.equal(isPublicTemplateEligible({...entry,available:false,reasonCode:'REVIEW_EXPIRED'}),false);
  assert.deepEqual(getPubliclyEligibleSlugs(null),[]);
  assert.deepEqual(getPubliclyEligibleSlugs(undefined),[]);
});
test('private query variants in any position include arbitrary direct notice fields',()=>{
  for(const query of ['stage=secret','tier=certified&stageId=secret','field.senderFullName=Example','tier=certified&field.senderFullName=Example','senderAddressLine1=Example','recipientCity=Austin','factualExplanation=Example','accountEmailOrId=sample@example.com']) assert.equal(isPrivateNoticeQuery(new URLSearchParams(query)),true,query);
  assert.equal(isPrivateNoticeQuery(new URLSearchParams('tier=certified&recipientId=leg_rku')),false);
  assert.match(PRIVATE_RESPONSE_HEADERS['Cache-Control'],/private, no-store/);
  assert.equal(PRIVATE_RESPONSE_HEADERS['Referrer-Policy'],'no-referrer');
  assert.equal(PRIVATE_RESPONSE_HEADERS['X-Robots-Tag'],'noindex, nofollow, noarchive');
});
test('every crawler group shares complete private-path and query exclusions',()=>{
  const result=robots();
  const rules=Array.isArray(result.rules)?result.rules:[result.rules];
  if(rules.length===1 && rules[0].disallow==='/') return;
  assert.equal(rules.length,15);
  for(const rule of rules) {
    assert.deepEqual(rule.disallow,rules[0].disallow);
    for(const privatePath of ['/order','/account','/measurement','/api/docket/stage','/api/docket/attempts','/*&stage=','/*?field.']) assert.ok(rule.disallow?.includes(privatePath));
  }
});
test('public page server boundaries seed current availability and do not statically generate editors',()=>{
  for(const path of ['app/page.tsx','app/letters/page.tsx','app/companies/page.tsx','app/notices/[slug]/page.tsx','app/send/[jobSlug]/page.tsx']) {
    const source=readFileSync(path,'utf8');
    assert.match(source,/force-dynamic/);
    assert.match(source,/getPublicAvailabilityForRequest/);
  }
  assert.doesNotMatch(readFileSync('app/notices/[slug]/page.tsx','utf8'),/generateStaticParams/);
  assert.match(readFileSync('app/sitemap.ts','utf8'),/getPubliclyEligibleSlugs/);
  assert.match(readFileSync('src/hooks/useTemplateAvailability.ts','utf8'),/controller.signal.aborted/);
});
