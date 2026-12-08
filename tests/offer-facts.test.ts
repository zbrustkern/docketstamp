import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALL_DOCUMENT_TEMPLATES, DOCKET_PRICING_TIERS, formatDocketPrice, getNoticeBySlug } from '../src/lib/docket/notices';
import { SEND_JOBS, getSendJobWorkspaceUrl, getSendJobRecipients } from '../src/lib/docket/send-jobs';
import { interpolateNotice } from '../src/lib/docket/renderer/interpolate';
import { resolveRecipientCompatibility } from '../src/lib/docket/chooser-routing';
import { VERIFIED_RECIPIENTS } from '../src/lib/docket/data/verified-recipients';

test('canonical tiers preserve cents, dispatch services and derived USD displays',()=>{
  assert.deepEqual(Object.values(DOCKET_PRICING_TIERS).map(t=>t.priceCents),[1295,1995,2795]);
  assert.deepEqual(Object.values(DOCKET_PRICING_TIERS).map(t=>t.lobExtraService),[undefined,'certified','certified_return_receipt']);
  for(const tier of Object.values(DOCKET_PRICING_TIERS)) {
    assert.equal(tier.formattedPrice,formatDocketPrice(tier.priceCents));
    assert.ok(tier.records.length && tier.limitations.length);
    assert.doesNotMatch(JSON.stringify(tier),/maximum legal leverage|legally recognized proof|permanent .*archiv|full PDF proof archive/i);
  }
});
test('nine unique public jobs map exactly to canonical templates and all 27 tier handoffs',()=>{
  assert.equal(SEND_JOBS.length,9);
  assert.equal(new Set(SEND_JOBS.map(j=>j.jobSlug)).size,9);
  assert.deepEqual(SEND_JOBS.map(j=>j.noticeSlug).sort(),ALL_DOCUMENT_TEMPLATES.map(n=>n.slug).sort());
  for(const job of SEND_JOBS) for(const tier of Object.values(DOCKET_PRICING_TIERS)) {
    const url=new URL(getSendJobWorkspaceUrl(job,tier.id),'https://docketstamp.com');
    assert.equal(url.pathname,`/notices/${job.noticeSlug}`);
    assert.equal(url.searchParams.get('tier'),tier.id);
    assert.equal([...url.searchParams.keys()].length,1);
  }
});
test('every fictional specimen validates and renders no unresolved body tokens',()=>{
  for(const job of SEND_JOBS) {
    const notice=getNoticeBySlug(job.noticeSlug)!;
    const parsed=notice.zodSchema.safeParse(job.sampleValues);
    assert.equal(parsed.success,true,JSON.stringify({slug:job.noticeSlug,errors:parsed.success?null:parsed.error.issues}));
    const sample=interpolateNotice({notice,userValues:job.sampleValues,docketId:'DS-2026-FICTIONAL-SAMPLE',executionDate:'December 3, 2026'});
    assert.doesNotMatch(sample.rawParagraphs.join(' '),/\{\{|\[(?:SENDER|RECIPIENT|[A-Z_ ]{5,})\]/);
    assert.equal(sample.signatureBlock.signerName,'Jordan Taylor');
  }
});
test('deposit specimen requests only the fictional unpaid $1,100 balance',()=>{
  const job=SEND_JOBS.find(j=>j.jobSlug==='security-deposit-letter')!;
  assert.equal(Number(job.sampleValues.depositAmount)-Number(job.sampleValues.amountReceivedToDate),Number(job.sampleValues.balanceRequested));
  const doc=interpolateNotice({notice:getNoticeBySlug(job.noticeSlug)!,userValues:job.sampleValues});
  assert.match(doc.rawParagraphs.join(' '),/\$1,100\.00/);
  const home=readFileSync('src/components/docket/InteractiveHomeWorkbench.tsx','utf8');
  assert.doesNotMatch(home,/security-deposit-return-demand-letter|2,450/);
});
test('all 38 directory recipients route only to compatible jobs and preserve supplied tier',()=>{
  assert.equal(VERIFIED_RECIPIENTS.length,38);
  for(const recipient of VERIFIED_RECIPIENTS) {
    const jobs=SEND_JOBS.filter(j=>getSendJobRecipients(j).some(r=>r.id===recipient.id));
    assert.ok(jobs.length,recipient.id);
    for(const job of jobs) {
      assert.ok(resolveRecipientCompatibility(recipient,job.noticeSlug).isCompatible);
      assert.equal(new URL(getSendJobWorkspaceUrl(job,'certified_return_receipt',recipient.id),'https://docketstamp.com').searchParams.get('tier'),'certified_return_receipt');
    }
  }
});
test('offers belong only to local job service schema; global layout declares stable identities',()=>{
  const layout=readFileSync('app/layout.tsx','utf8');
  assert.doesNotMatch(layout,/'Product'|"Product"|"offers"/);
  assert.match(layout,/#organization/);
  assert.match(layout,/#website/);
  for(const path of ['app/page.tsx','app/send/[jobSlug]/page.tsx','src/components/docket/CheckoutModal.tsx']) assert.match(readFileSync(path,'utf8'),/DOCKET_PRICING_TIERS/);
});

test('receipt links surface only recorded HTTPS provider evidence, with no promise of receipt',async()=>{
  const {getOrderHistoryPresentation}=await import('../lib/account/order-history');
  const base={id:'synthetic',status:'MAILED',postalProvider:'lob',lobLetterId:'ltr_synthetic',serviceLevel:'CERTIFIED_RETURN_RECEIPT'};
  assert.equal(getOrderHistoryPresentation({...base,returnReceiptUrl:'javascript:alert(1)'} as any).returnReceiptUrl,undefined);
  assert.equal(getOrderHistoryPresentation({...base,returnReceiptUrl:'https://example.com/synthetic-receipt'} as any).returnReceiptUrl,'https://example.com/synthetic-receipt');
  assert.equal(getOrderHistoryPresentation(base as any).returnReceiptUrl,undefined);
});
