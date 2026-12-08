import { getNoticeBySlug } from './notices';
import { VERIFIED_RECIPIENTS } from './data/verified-recipients';
import { resolveRecipientCompatibility } from './chooser-routing';
import type { MailTierId } from './types';

export type SendJob = {
  jobSlug: string; noticeSlug: string; title: string; description: string;
  sampleValues: Record<string, string>; facts: { label: string; value: string }[];
  faq: { question: string; answer: string }[];
};
const commonSample = {
  senderFullName: 'Jordan Taylor', senderAddressLine1: '410 Example Street', senderCity: 'Austin', senderState: 'TX', senderZip: '78701',
  recipientFormalName: 'Example Property Management', recipientAddressLine1: '120 Example Avenue', recipientCity: 'Austin', recipientState: 'TX', recipientZip: '78702',
  consumerResidenceState: 'TX', propertyState: 'TX',
};
const definitions: Omit<SendJob, 'faq'>[] = [
  {
    jobSlug: 'security-deposit-letter', noticeSlug: 'security-deposit-accounting-request', title: 'Mail your security deposit demand.',
    description: 'Put the deposit, the refund and the balance you request in one clear letter to your landlord.',
    facts: [{label:'Deposit paid',value:'$1,500'},{label:'Already returned',value:'− $400'},{label:'Balance requested',value:'$1,100'}],
    sampleValues: { ...commonSample, vacatedPremisesAddress:'1420 Example Lane, Apt 4B, Austin, TX 78701', moveOutDate:'2026-11-30', depositAmount:'1500', amountReceivedToDate:'400', balanceRequested:'1100', basisForRequest:'My records show a $1,500 deposit and a $400 refund. I request the remaining balance and an itemized explanation of deductions.', responseDays:'10 business days' },
  },
  {
    jobSlug:'move-out-notice', noticeSlug:'tenant-notice-of-intent-to-vacate', title:'Put your move-out date in writing.',
    description:'Send your landlord a notice with your rental unit, planned departure and forwarding address.',
    facts:[{label:'Moving from',value:'Apartment 4B'},{label:'Move-out date',value:'December 31, 2026'},{label:'Next step',value:'Confirm receipt'}],
    sampleValues:{...commonSample,leasedPremisesAddress:'1420 Example Lane, Apt 4B, Austin, TX 78701',moveOutDate:'2026-12-31',forwardingAddress:'410 Example Street, Austin, TX 78701'},
  },
  {
    jobSlug:'landlord-repair-request',noticeSlug:'tenant-repair-and-maintenance-notice',title:'Make your repair request clear.',
    description:'Describe the problem, when you first saw it and how maintenance can arrange access.',
    facts:[{label:'Issue',value:'Leak under bathroom sink'},{label:'First observed',value:'December 1, 2026'},{label:'Access',value:'Contact me to arrange a time'}],
    sampleValues:{...commonSample,leasedPremisesAddress:'1420 Example Lane, Apt 4B, Austin, TX 78701',issueCategory:'Plumbing or leak issue',dateFirstObserved:'2026-12-01',defectDescription:'Water leaks beneath the bathroom sink when the tap runs, leaving standing water inside the cabinet.',accessAuthorization:'Please contact me to arrange a time for inspection or maintenance'},
  },
  {
    jobSlug:'credit-bureau-dispute-letter',noticeSlug:'credit-report-dispute-request',title:'Mail your credit report dispute.',
    description:'Identify a reported account and explain the specific information you believe is inaccurate.',
    facts:[{label:'Reported issue',value:'Balance shown after settlement'},{label:'Account reference',value:'EXAMPLE-9912'},{label:'Your request',value:'Investigate the disputed information'}],
    sampleValues:{...commonSample,recipientFormalName:'Example Credit Bureau',bureauEntityId:'cra_exp',senderDob:'1990-01-01',ssnLast4:'0000',furnisherName:'Example Finance',partialAccountNumber:'EXAMPLE-9912',disputeReason:'Account was paid/settled in full but reflects open balance',factualExplanation:'My records show that this account was settled on October 15, 2026, but the report still shows a $480 balance.'},
  },
  {
    jobSlug:'debt-validation-letter',noticeSlug:'debt-dispute-information-request',title:'Request information about a debt.',
    description:'Put your dispute and request for information in writing to the debt collector.',
    facts:[{label:'Collector reference',value:'EXAMPLE-2048'},{label:'Alleged balance',value:'$480'},{label:'Response requested',value:'In writing by U.S. Mail'}],
    sampleValues:{...commonSample,recipientFormalName:'Example Collection Agency',collectorReferenceNumber:'EXAMPLE-2048',allegedOriginalCreditor:'Example Finance',allegedBalance:'480',initialContactDate:'2026-12-01',communicationPreference:'Please send future responses about this request in writing by U.S. Mail'},
  },
  {
    jobSlug:'contract-cancellation-letter',noticeSlug:'service-cancellation-request',title:'Mail your cancellation request.',
    description:'Prepare a written cancellation for telecom, home security, warranty or insurance services. Gym and fitness memberships are excluded.',
    facts:[{label:'Service',value:'Home security monitoring'},{label:'Account',value:'EXAMPLE-8492'},{label:'Requested end date',value:'December 31, 2026'}],
    sampleValues:{...commonSample,recipientFormalName:'Example Home Security',accountOrPolicyNumber:'EXAMPLE-8492',serviceTypeLabel:'Home Security & Monitoring Agreement',effectiveCancellationDate:'2026-12-31',servicePropertyAddress:'1420 Example Lane, Austin, TX 78701'},
  },
  {
    jobSlug:'product-refund-dispute-letter',noticeSlug:'product-complaint-refund-request',title:'Put your product refund request in writing.',
    description:'Describe a hardware or service issue, the change you experienced and the resolution you request.',
    facts:[{label:'Product',value:'Example connected speaker'},{label:'Issue',value:'Feature requires a new subscription'},{label:'Refund requested',value:'$199'}],
    sampleValues:{...commonSample,recipientFormalName:'Example Electronics Legal Department',productOrServiceName:'Example connected speaker',accountOrSerialIdentifier:'EXAMPLE-SN-100',purchaseDate:'2026-06-15',disputeTriggerCategory:'Feature became unavailable or requires an additional payment',factualSummary:'A multi-room playback feature advertised when I purchased the speaker now requires an additional monthly subscription.',requestedResolutionAmount:'199'},
  },
  {
    jobSlug:'arbitration-opt-out-letter',noticeSlug:'arbitration-opt-out-procedure-request',title:'Mail your arbitration opt-out notice.',
    description:'Use the account and agreement details you supply. Check the agreement’s deadline, address and permitted submission method before ordering.',
    facts:[{label:'Agreement',value:'Example device account terms'},{label:'Terms date supplied',value:'December 1, 2026'},{label:'Before sending',value:'Check the required channel and deadline'}],
    sampleValues:{...commonSample,recipientFormalName:'Example Electronics Legal Department',productOrPlatformName:'Example device account',accountIdentifier:'sample@example.com',termsEffectiveOrPurchaseDate:'2026-12-01'},
  },
  {
    jobSlug:'data-deletion-request-letter',noticeSlug:'personal-data-deletion-request',title:'Mail a personal data deletion request.',
    description:'Identify your device or app account and request deletion, subject to applicable coverage and exceptions.',
    facts:[{label:'Account',value:'sample@example.com'},{label:'Category',value:'Connected device or app account'},{label:'Request',value:'Delete covered personal data'}],
    sampleValues:{...commonSample,recipientFormalName:'Example Electronics Privacy Department',accountEmailOrId:'sample@example.com',deviceOrAppCategory:'Connected device or app account'},
  },
];
export const SEND_JOBS: SendJob[] = definitions.map(job => ({...job, faq:[
  {question:'Can I review the exact letter before paying?',answer:'Yes. Enter your own facts, review and adopt your signature, then confirm the frozen letter and total before payment. The example on this page is fictional and never fills your draft.'},
  {question:'What does the mailing price include?',answer:'The selected price includes document preparation, printing and postage for a one-page US Letter document. Your order page shows processing status and available postal records. Delivery timing depends on the postal provider; an estimate is not a guarantee.'},
  {question:'Does this guarantee a response or legal result?',answer:'No. DocketStamp is a self-help document preparation and postal dispatch utility, not a law firm. You supply the facts and choose the recipient. Applicable terms, deadlines, legal coverage and exceptions may affect your request.'},
]}));
export const getSendJobBySlug = (slug: string) => SEND_JOBS.find(job => job.jobSlug === slug);
export const getSendJobByNoticeSlug = (slug: string) => SEND_JOBS.find(job => job.noticeSlug === getNoticeBySlug(slug)?.slug);
export const getSendJobRecipients = (job: SendJob) => VERIFIED_RECIPIENTS.filter(recipient => resolveRecipientCompatibility(recipient,job.noticeSlug).isCompatible);
export function getSendJobWorkspaceUrl(job: SendJob, tier: MailTierId, recipientId?: string): string {
  const params = new URLSearchParams({tier});
  if (recipientId && getSendJobRecipients(job).some(recipient => recipient.id === recipientId)) params.set('recipientId',recipientId);
  return `/notices/${job.noticeSlug}?${params}`;
}
