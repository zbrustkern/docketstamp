import { NextRequest, NextResponse } from 'next/server';
import { getAllNotices, DOCKET_PRICING_TIERS } from '@/src/lib/docket/notices';
import { searchVerifiedRecipients } from '@/src/lib/docket/data/verified-recipients';
import { createStagedDraft, previewStagedDraft, projectStageResponse } from '../docket/stage/stage-store';
import { getPublicTemplateAvailability } from '@/lib/template-policy-store';
import { isPublicTemplateEligible } from '@/src/lib/docket/template-policy';
import { getSendJobByNoticeSlug } from '@/src/lib/docket/send-jobs';
import { publicOrigin } from '@/src/lib/docket/public-origin';
import { STAGE_INPUT_SCHEMA } from '@/src/lib/docket/agent-contract';

export const dynamic = 'force-dynamic';
const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const HEADERS = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Accept, MCP-Protocol-Version', 'Access-Control-Expose-Headers': 'MCP-Protocol-Version', 'X-Robots-Tag': 'noindex, nofollow' };
const MCP_TOOLS = [
  { name: 'list_docket_notices', description: 'Current public templates, canonical job URLs, field names, machine option values and labels, and mailing prices. Recheck eligibility before staging.', inputSchema: { type: 'object', properties: { category: { type: 'string', enum: ['tenant', 'credit_debt', 'cancellation', 'consumer_rights'] } } }, annotations: { readOnlyHint: true } },
  { name: 'search_verified_recipients', description: 'Recipient directory suggestions; confirm the recipient and any required submission channel.', inputSchema: { type: 'object', properties: { query: { type: 'string' }, category: { type: 'string' } } }, annotations: { readOnlyHint: true } },
  { name: 'preview_docket_notice', description: 'Render deterministic draft text, missing fields and a draft quote without persistence. Does not adopt a signature, pay or mail.', inputSchema: STAGE_INPUT_SCHEMA, annotations: { readOnlyHint: true } },
  { name: 'stage_certified_notice', description: 'Save supported draft facts for seven days and return the same preview plus a private bearer review link. Open it in the same browser or share privately with the customer. Review, explicit signature adoption and payment remain required; staging does not mail a letter.', inputSchema: STAGE_INPUT_SCHEMA, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false } },
];
function originAllowed(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    const url = new URL(origin);
    // This is a public zero-auth endpoint. Public HTTPS clients may call it;
    // reject opaque, malformed and private origins (including DNS-rebinding targets).
    return url.origin === origin && url.protocol === 'https:' && !url.username && !url.password && url.hostname.includes('.') && !url.hostname.endsWith('.local') && !/^\d+\./.test(url.hostname) && !url.hostname.includes(':');
  } catch { return false; }
}
function error(id: unknown, code: number, message: string, status = 200) {
  return NextResponse.json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, { status, headers: HEADERS });
}
export async function OPTIONS(req: NextRequest) {
  if (!originAllowed(req)) return error(null, -32600, 'Invalid Origin.', 403);
  return new NextResponse(null, { status: 204, headers: HEADERS });
}
export async function GET(req: NextRequest) {
  if (!originAllowed(req)) return error(null, -32600, 'Invalid Origin.', 403);
  return new NextResponse(null, { status: 405, headers: { ...HEADERS, Allow: 'POST, OPTIONS' } });
}
export async function POST(req: NextRequest) {
  if (!originAllowed(req)) return error(null, -32600, 'Invalid Origin.', 403);
  let body: any;
  try { body = await req.json(); } catch { return error(null, -32700, 'Invalid JSON.', 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body) || body.jsonrpc !== '2.0' || typeof body.method !== 'string' || (body.id !== undefined && typeof body.id !== 'string' && typeof body.id !== 'number')) return error(null, -32600, 'Invalid JSON-RPC request.', 400);
  const { id, method, params } = body;
  const version = req.headers.get('mcp-protocol-version') || '2025-03-26';
  if (method !== 'initialize' && !VERSIONS.includes(version)) return error(id, -32600, 'Unsupported MCP-Protocol-Version.', 400);
  const accept = req.headers.get('accept');
  const offered = method === 'initialize' ? params?.protocolVersion : version;
  // Preserve existing 2024 clients and historical clients without an Accept header.
  if ((offered === '2025-06-18' || accept) && offered !== '2024-11-05' && (!accept?.includes('application/json') || !accept?.includes('text/event-stream'))) return error(id, -32600, 'Accept must include application/json and text/event-stream.', 406);
  if (id === undefined) {
    if (!method.startsWith('notifications/')) return error(null, -32600, 'Only notifications may omit id.', 400);
    return new NextResponse(null, { status: 202, headers: HEADERS });
  }
  const result = (value: unknown) => NextResponse.json({ jsonrpc: '2.0', id, result: value }, { headers: HEADERS });
  if (method === 'initialize') return result({ protocolVersion: VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[0], serverInfo: { name: 'docketstamp-mcp', version: '1.1.0' }, capabilities: { tools: {} }, instructions: 'Prepare and review drafts in the same browser or privately share a review link. Staging never signs, pays or mails. Draft quotes are not locked totals.' });
  if (method === 'ping') return result({});
  if (method === 'tools/list') return result({ tools: MCP_TOOLS });
  if (method !== 'tools/call') return error(id, -32601, 'Method not found.');
  if (!params || typeof params.name !== 'string' || (params.arguments !== undefined && (!params.arguments || typeof params.arguments !== 'object' || Array.isArray(params.arguments)))) return error(id, -32602, 'Invalid tool parameters.');
  const args = params.arguments || {};
  const content = (output: unknown, isError = false) => result({ ...(isError ? { isError: true } : {}), content: [{ type: 'text', text: JSON.stringify(output) }] });
  try {
    if (params.name === 'list_docket_notices') {
      const availability = await getPublicTemplateAvailability();
      const eligible = new Set(availability.templates.filter(isPublicTemplateEligible).map(e => e.slug));
      return content(getAllNotices().filter(n => eligible.has(n.slug) && (!args.category || n.category === args.category)).map(n => ({ slug: n.slug, title: n.title, shortDescription: n.shortDescription, category: n.category, documentHeaderTitle: n.documentHeaderTitle, recommendedTier: n.recommendedTier, pricingTiers: DOCKET_PRICING_TIERS, recipientMode: n.recipientMode, fields: n.fields, jobUrl: getSendJobByNoticeSlug(n.slug) ? `${publicOrigin()}/send/${getSendJobByNoticeSlug(n.slug)!.jobSlug}` : `${publicOrigin()}/notices/${n.slug}`, workspaceUrl: `${publicOrigin()}/notices/${n.slug}` })));
    }
    if (params.name === 'search_verified_recipients') {
      if ((args.query !== undefined && typeof args.query !== 'string') || (args.category !== undefined && typeof args.category !== 'string')) return error(id, -32602, 'Search inputs must be text.');
      return content(searchVerifiedRecipients(args.query, args.category));
    }
    if (params.name === 'preview_docket_notice' || params.name === 'stage_certified_notice') {
      const prepared = params.name === 'preview_docket_notice' ? await previewStagedDraft(args) : await createStagedDraft(args);
      if (!prepared.success) return content({ code: prepared.code, error: prepared.error, ...(prepared.details ? { details: prepared.details } : {}) }, true);
      return content('stageId' in prepared ? projectStageResponse(prepared) : { noticeSlug: prepared.notice.slug, ...prepared.preview });
    }
    return error(id, -32602, 'Unknown tool.');
  } catch { return content({ code: 'SERVICE_UNAVAILABLE', error: 'Service is temporarily unavailable. Please retry.' }, true); }
}
