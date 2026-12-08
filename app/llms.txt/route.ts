import { NextResponse } from 'next/server';
import { getAllNotices, DOCKET_PRICING_TIERS } from '@/src/lib/docket/notices';
import { getAllVerifiedRecipients } from '@/src/lib/docket/data/verified-recipients';
import { getPublicTemplateAvailability } from '@/lib/template-policy-store';
import { isPublicTemplateEligible } from '@/src/lib/docket/template-policy';
import { getSendJobByNoticeSlug } from '@/src/lib/docket/send-jobs';
import { publicOrigin } from '@/src/lib/docket/public-origin';
import { AGENT_CONTRACT_VERSION, STAGE_EXAMPLE } from '@/src/lib/docket/agent-contract';
export const dynamic = 'force-dynamic';
export async function GET() {
  try {
    const origin = publicOrigin();
    const availability = await getPublicTemplateAvailability();
    const eligible = new Set(availability.templates.filter(isPublicTemplateEligible).map(entry => entry.slug));
    const notices = getAllNotices().filter(n => eligible.has(n.slug));
    const text = `# DocketStamp: Document Preparation and USPS Mailing Service

DocketStamp is an automated self-help document preparation and USPS postal dispatch utility, not a law firm, and does not provide legal representation or legal advice.
Contract version: ${AGENT_CONTRACT_VERSION}. No account or API key is needed to prepare a draft.
Agents can discover, fill, preview and stage drafts, then open the review link in the same browser or share it privately with the customer. Explicit signature adoption, affirmation, frozen-letter confirmation and payment remain required before mailing.
A listed company or address does not confirm that a particular legal or contract-required channel is supported.
Gyms, health clubs, studios and fitness membership billing (NAICS 713940) are excluded; consumer electronics and connected hardware OEMs are permitted.

## Current prices and records
${Object.values(DOCKET_PRICING_TIERS).map(t => `- ${t.name}: ${t.formattedPrice} (${t.priceCents} cents), machine value ${t.id}. ${t.description} ${t.features.join(' ')}`).join('\n')}
These are draft base prices. The final quote and exact immutable letter are returned at lock; discounts can change the final cents. Do not treat a prepared draft as a mailing order or imply successful legal service.

## Prepare and resume
POST ${origin}/api/docket/stage with Content-Type: application/json. Preserve request names noticeSlug, sender, recipientId OR customRecipient, fieldValues and recommendedTier. The tier alias is accepted only if it agrees with recommendedTier. Supply explicit consumerResidenceState and tenant propertyState when required by current policy; never infer these from mailing addresses.
Successful 201 response: stageId, noticeSlug, reviewUrl, expiresAt, previewText, complianceDisclosure, previewSummary, missingRequiredFields, invalidFields, recommendedTier, pricingTiers, totalCents, previewKind: "draft", renderContext. Missing values are labeled placeholders. Preview contains provisional stamp and unadopted signature status.
GET ${origin}/api/docket/stage/{stageId} restores the draft for seven days; 404 means missing or expired. Open reviewUrl and resolve remaining fields and address decisions. Staging transfers no signature adoption, affirmation, payment credentials, lock authority or CASS evidence.
Review URLs contain opaque bearer tokens that retrieve personal data. Keep links, addresses, draft text and tokens private; never place them in logs, marketing or public examples. Responses use no-store.
Invalid JSON, fields, tier conflicts, incompatible recipients and fitness requests return 400; unavailable policy or geography returns 403; unknown template returns 404; storage or policy outage returns 503. Correct 400 inputs, recheck 403 availability, restart expired 404 drafts, and retry transient 503 failures. A failed save never returns a usable link. Repeated successful saves create separate drafts; none creates a mailing order.

Synthetic partial-draft example (${AGENT_CONTRACT_VERSION}):
\`\`\`json
${JSON.stringify(STAGE_EXAMPLE, null, 2)}
\`\`\`

## Remote MCP
POST ${origin}/api/mcp. Stateless, zero-auth JSON-RPC 2.0 Streamable HTTP. Supported versions: 2025-06-18 (preferred), 2025-03-26 (missing-header fallback), and existing 2024-11-05 JSON clients. No legacy SSE stream is offered.
Send Accept: application/json, text/event-stream and Content-Type: application/json. Initialize with protocolVersion, capabilities and clientInfo; send the negotiated MCP-Protocol-Version on subsequent requests. Unknown version offers receive the supported preference. Unsupported subsequent protocol headers return 400. Accepted notifications receive empty HTTP 202. GET streaming returns 405. Public HTTPS origins and CORS OPTIONS are supported.
Tools: list_docket_notices, search_verified_recipients, preview_docket_notice (same draft contract without storage), stage_certified_notice (durable save plus the preview contract). Tools cannot sign, pay or dispatch. Use machine option values verbatim; display labels are provided separately.

## Public jobs and field contracts
Consult ${origin}/api/docket/availability before preparation. This list omits paused, geographically restricted and review-expired jobs. Server staging and checkout always recheck current policy.
${notices.map(n => `### ${n.title}
Slug: ${n.slug}; category: ${n.category}; tier: ${n.recommendedTier}
Canonical job: ${origin}${getSendJobByNoticeSlug(n.slug) ? `/send/${getSendJobByNoticeSlug(n.slug)!.jobSlug}` : `/notices/${n.slug}`}
Workspace: ${origin}/notices/${n.slug}
${n.shortDescription}
${n.fields.map(f => `- ${f.key}: ${f.label}; ${f.inputType}${f.maxLength ? `; max ${f.maxLength}` : ''}${f.options ? `; Options: ${f.options.map(o => JSON.stringify(o.value)).join(', ')}; Display labels: ${JSON.stringify(f.options)}` : ''}`).join('\n')}`).join('\n\n')}

## Recipient address suggestions
${getAllVerifiedRecipients().map(r => `- ${r.id}: ${r.brandName}; ${r.category}; ${r.formalRecipientLine}; ${r.addressLine1}; ${r.city}, ${r.state} ${r.zip}. ${r.requiredIdentifiersHint}`).join('\n')}
`;
    return new NextResponse(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  } catch { return new NextResponse('Availability is temporarily unavailable.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } }); }
}
