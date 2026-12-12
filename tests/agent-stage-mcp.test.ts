/**
 * DocketStamp Agentic Staging, Remote MCP Server & Discovery Manifests Verification Suite
 *
 * Verifies:
 * 1. POST /api/docket/stage & GET /api/docket/stage/[stageId]
 *    - Valid staging returning DS-STAGE-XXXXXX, reviewUrl, missingRequiredFields
 *    - Strict NAICS 713940 fitness blocker returning 400 CONFLICT_OF_INTEREST
 *    - Staged draft retrieval and 404 for non-existent drafts
 * 2. POST /api/mcp Remote Model Context Protocol Server
 *    - JSON-RPC 2.0 initialize handshake (protocol version 2024-11-05)
 *    - ping and tools/list (all 3 tools: list_docket_notices, search_verified_recipients, stage_certified_notice)
 *    - tools/call execution for all 3 tools, including guardrail rejection
 * 3. GET /llms.txt
 *    - Returns 200 text/plain
 *    - Contains eight public notice slugs and compatible recipient names / IDs
 *    - Core invariant: "Agents stage, humans sign and pay"
 * 4. GET /.well-known/openapi.json
 *    - Returns 200 application/json
 *    - Valid OpenAPI 3.0.3 spec with /api/docket/stage, /api/docket/stage/{stageId}, /api/mcp
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

import { POST as stagePost } from '../app/api/docket/stage/route';
import { GET as stageGet } from '../app/api/docket/stage/[stageId]/route';
import { POST as mcpPost } from '../app/api/mcp/route';
import { GET as llmsTxtGet } from '../app/llms.txt/route';
import { GET as openApiGet } from '../app/.well-known/openapi.json/route';
import { ALL_NOTICE_CARTRIDGES } from '../src/lib/docket/notices';
import { getAllVerifiedRecipients } from '../src/lib/docket/data/verified-recipients';

describe('1. Staged Draft API (/api/docket/stage & /api/docket/stage/[stageId])', () => {
  let createdStageId = '';

  it('successfully stages a notice with partial fields and verified recipient (Withings leg_wth)', async () => {
    const req = new NextRequest('http://localhost:3000/api/docket/stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        noticeSlug: 'pre-arbitration-notice-of-dispute-and-refund-request',
        recipientId: 'leg_wth',
        sender: {
          name: 'Jane Doe',
          addressLine1: '123 Market St',
          city: 'San Francisco',
          state: 'CA',
          zip: '94105',
        },
        fieldValues: {
          consumerResidenceState: 'DC',
          productOrServiceName: 'Withings Body Smart Scale',
          accountOrSerialIdentifier: 'SN-00998877',
          purchaseDate: '2025-06-15',
          disputeTriggerCategory: 'Feature became unavailable or requires an additional payment',
          factualSummary: 'Vascular age and pulse wave velocity measurements were disabled behind Withings+ subscription.',
        },
        recommendedTier: 'certified_return_receipt',
      }),
    });

    const res = await stagePost(req);
    assert.equal(res.status, 201);

    const data = await res.json();
    assert.match(data.stageId, /^DS-STAGE-[A-F0-9]{32}$/);
    assert.equal(data.noticeSlug, 'product-complaint-refund-request');
    assert.equal(
      data.reviewUrl,
      `https://docketstamp.com/notices/product-complaint-refund-request?stage=${data.stageId}`
    );
    assert.ok(Array.isArray(data.missingRequiredFields));
    // requestedResolutionAmount was omitted, so it must be flagged in missingRequiredFields
    assert.ok(data.missingRequiredFields.includes('requestedResolutionAmount'));
    assert.ok(data.pricingTiers.first_class);
    assert.ok(data.pricingTiers.certified);
    assert.ok(data.pricingTiers.certified_return_receipt);
    assert.ok(new Date(data.expiresAt).getTime() > Date.now());

    createdStageId = data.stageId;
  });

  it('retrieves the staged draft by stageId via GET /api/docket/stage/[stageId]', async () => {
    assert.ok(createdStageId, 'Expected createdStageId to be set from previous test');
    const req = new NextRequest(`http://localhost:3000/api/docket/stage/${createdStageId}`);
    const res = await stageGet(req, { params: Promise.resolve({ stageId: createdStageId }) });

    assert.equal(res.status, 200);
    const draft = await res.json();
    assert.equal(draft.stageId, createdStageId);
    assert.equal(draft.noticeSlug, 'product-complaint-refund-request');
    assert.equal(draft.recipientId, 'leg_wth');
    assert.equal(draft.recipient?.brandName, 'Withings');
    assert.equal(draft.fieldValues.productOrServiceName, 'Withings Body Smart Scale');
    assert.equal(draft.recommendedTier, 'certified_return_receipt');
    assert.ok(draft.reviewUrl.includes(createdStageId));
  });

  it('stages a notice with custom recipient address', async () => {
    const req = new NextRequest('http://localhost:3000/api/docket/stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        noticeSlug: 'security-deposit-return-demand-letter',
        customRecipient: {
          name: 'Landlord Management Partners LLC',
          addressLine1: '456 Commercial Way, Suite 300',
          city: 'Austin',
          state: 'TX',
          zip: '78701',
        },
        sender: {
          name: 'Michael Tenant',
          addressLine1: '789 New St, Apt 2B',
          city: 'Austin',
          state: 'TX',
          zip: '78702',
        },
        fieldValues: {
          consumerResidenceState: 'DC',
          vacatedPremisesAddress: '123 Elm St, Apt 4A, Austin, TX 78701',
          moveOutDate: '2026-09-30',
          depositAmount: '$2,000.00',
          balanceRequested: '$2,000.00',
          basisForRequest: 'My records show I paid this deposit and have received no refund.',
          propertyState: 'TX',
        },
        recommendedTier: 'certified',
      }),
    });

    const res = await stagePost(req);
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.match(data.stageId, /^DS-STAGE-[A-F0-9]{32}$/);
    assert.equal(data.noticeSlug, 'security-deposit-accounting-request');
  });

  it('returns 404 for an unknown stageId', async () => {
    const req = new NextRequest('http://localhost:3000/api/docket/stage/DS-STAGE-NONEXIST');
    const res = await stageGet(req, { params: Promise.resolve({ stageId: 'DS-STAGE-NONEXIST' }) });

    assert.equal(res.status, 404);
    const data = await res.json();
    assert.equal(data.code, 'NOT_FOUND');
  });

  it('strictly blocks fitness entities (NAICS 713940) and returns 400 CONFLICT_OF_INTEREST', async () => {
    // Equinox custom recipient
    const reqEquinox = new NextRequest('http://localhost:3000/api/docket/stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        noticeSlug: 'written-contract-and-policy-cancellation-letter',
        customRecipient: {
          name: 'Equinox Fitness Club Legal Dept',
          addressLine1: '895 Broadway',
          city: 'New York',
          state: 'NY',
          zip: '10003',
        },
        fieldValues: {
          serviceTypeLabel: 'Equinox Gym Membership',
          accountOrPolicyNumber: 'EQ-883921',
        },
      }),
    });

    const resEquinox = await stagePost(reqEquinox);
    assert.equal(resEquinox.status, 400);
    const dataEquinox = await resEquinox.json();
    assert.equal(dataEquinox.code, 'CONFLICT_OF_INTEREST');
    assert.match(dataEquinox.error, /NAICS 713940|gym|fitness/i);

    // Planet Fitness in field values
    const reqPlanetFitness = new NextRequest('http://localhost:3000/api/docket/stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        noticeSlug: 'pre-arbitration-notice-of-dispute-and-refund-request',
        fieldValues: {
          productOrServiceName: 'Planet Fitness Black Card Gym Membership',
        },
      }),
    });

    const resPlanetFitness = await stagePost(reqPlanetFitness);
    assert.equal(resPlanetFitness.status, 400);
    const dataPlanet = await resPlanetFitness.json();
    assert.equal(dataPlanet.code, 'CONFLICT_OF_INTEREST');
  });

  it('returns 404 when notice cartridge slug is not found', async () => {
    const req = new NextRequest('http://localhost:3000/api/docket/stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        noticeSlug: 'invalid-notice-slug-does-not-exist',
      }),
    });

    const res = await stagePost(req);
    assert.equal(res.status, 404);
    const data = await res.json();
    assert.equal(data.code, 'NOT_FOUND');
  });

  it('returns 400 when recipientId is invalid', async () => {
    const req = new NextRequest('http://localhost:3000/api/docket/stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        noticeSlug: 'pre-arbitration-notice-of-dispute-and-refund-request',
        recipientId: 'leg_invalid_id_999',
      }),
    });

    const res = await stagePost(req);
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.code, 'INVALID_RECIPIENT_ID');
  });
});

describe('2. Remote MCP Endpoint (/api/mcp)', () => {
  it('handles MCP initialize method and returns protocolVersion 2024-11-05', async () => {
    const req = new NextRequest('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'claude-ai', version: '1.0.0' },
        },
      }),
    });

    const res = await mcpPost(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.jsonrpc, '2.0');
    assert.equal(data.id, 1);
    assert.equal(data.result.protocolVersion, '2024-11-05');
    assert.equal(data.result.serverInfo.name, 'docketstamp-mcp');
    assert.ok(data.result.capabilities.tools);
  });

  it('handles MCP ping method', async () => {
    const req = new NextRequest('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'ping',
      }),
    });

    const res = await mcpPost(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.id, 2);
    assert.deepEqual(data.result, {});
  });

  it('handles MCP tools/list method and returns exactly 4 tools', async () => {
    const req = new NextRequest('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/list',
      }),
    });

    const res = await mcpPost(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.id, 3);
    assert.equal(data.result.tools.length, 4);

    const toolNames = data.result.tools.map((t: any) => t.name);
    assert.ok(toolNames.includes('list_docket_notices'));
    assert.ok(toolNames.includes('search_verified_recipients'));
    assert.ok(toolNames.includes('stage_certified_notice'));
  });

  it('executes tools/call: list_docket_notices returning eight available templates', async () => {
    const req = new NextRequest('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'list_docket_notices',
          arguments: {},
        },
      }),
    });

    const res = await mcpPost(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.id, 4);
    assert.ok(data.result.content[0].text);

    const notices = JSON.parse(data.result.content[0].text);
    assert.equal(notices.length, 8);
    const slugs = notices.map((n: any) => n.slug);
    assert.ok(slugs.includes('tenant-notice-of-intent-to-vacate'));
    assert.ok(slugs.includes('security-deposit-accounting-request'));
    assert.ok(slugs.includes('tenant-repair-and-maintenance-notice'));
    assert.ok(!slugs.includes('credit-report-dispute-request'));
    assert.ok(slugs.includes('debt-dispute-information-request'));
    assert.ok(slugs.includes('service-cancellation-request'));
    assert.ok(slugs.includes('product-complaint-refund-request'));
    assert.ok(slugs.includes('arbitration-opt-out-procedure-request'));
    assert.ok(slugs.includes('personal-data-deletion-request'));
  });

  it('executes tools/call: search_verified_recipients for Withings and credit bureaus', async () => {
    const req = new NextRequest('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'search_verified_recipients',
          arguments: { query: 'Withings' },
        },
      }),
    });

    const res = await mcpPost(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    const recipients = JSON.parse(data.result.content[0].text);
    assert.ok(recipients.length >= 1);
    assert.equal(recipients[0].id, 'leg_wth');
    assert.equal(recipients[0].brandName, 'Withings');
  });

  it('executes tools/call: stage_certified_notice to stage draft', async () => {
    const req = new NextRequest('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: {
          name: 'stage_certified_notice',
          arguments: {
            noticeSlug: '30-day-mandatory-arbitration-opt-out-notice',
            recipientId: 'leg_rku',
            sender: {
              name: 'John Citizen',
              addressLine1: '456 Pine Ave',
              city: 'Seattle',
              state: 'WA',
              zip: '98101',
            },
            fieldValues: {
              consumerResidenceState: 'DC',
              productOrPlatformName: 'Roku Streaming Stick 4K',
              accountIdentifier: 'john.citizen@example.com',
            },
            recommendedTier: 'certified',
          },
        },
      }),
    });

    const res = await mcpPost(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(!data.result.isError);

    const staged = JSON.parse(data.result.content[0].text);
    assert.match(staged.stageId, /^DS-STAGE-[A-F0-9]{32}$/);
    assert.ok(staged.reviewUrl.includes('stage=' + staged.stageId));
    assert.ok(Array.isArray(staged.missingRequiredFields));
  });

  it('returns isError: true when stage_certified_notice triggers fitness guardrail', async () => {
    const req = new NextRequest('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: {
          name: 'stage_certified_notice',
          arguments: {
            noticeSlug: 'pre-arbitration-notice-of-dispute-and-refund-request',
            fieldValues: {
              productOrServiceName: 'Planet Fitness Black Card Gym Membership',
            },
          },
        },
      }),
    });

    const res = await mcpPost(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.result.isError, true);
    const errObj = JSON.parse(data.result.content[0].text);
    assert.equal(errObj.code, 'CONFLICT_OF_INTEREST');
  });

  it('returns JSON-RPC error -32601 for unsupported method', async () => {
    const req = new NextRequest('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 8,
        method: 'unknown_method_xyz',
      }),
    });

    const res = await mcpPost(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.error.code, -32601);
  });
});

describe('3. Discovery Manifests (/llms.txt and /.well-known/openapi.json)', () => {
  it('returns text/plain for /llms.txt with eight available templates and compatible recipients', async () => {
    const res = await llmsTxtGet();
    assert.equal(res.status, 200);
    assert.ok(res.headers.get('content-type')?.includes('text/plain'));

    const text = await res.text();
    // Core architectural invariants
    assert.ok(text.includes('DocketStamp: Document Preparation and USPS Mailing Service'));
    assert.ok(text.includes('A listed company or address does not confirm that a particular legal or contract-required channel is supported.'));
    assert.ok(!text.includes('Autonomous Agentic Postal Notice & Physical USPS Dispatch System'));
    assert.ok(text.includes('open the review link in the same browser'));
    assert.ok(text.includes('NAICS 713940'));
    assert.ok(text.includes('POST https://docketstamp.com/api/docket/stage'));
    assert.ok(text.includes('POST https://docketstamp.com/api/mcp'));

    // Held offers are absent from guidance and examples.
    for (const cartridge of ALL_NOTICE_CARTRIDGES) {
      assert.equal(
        text.includes(cartridge.slug), cartridge.slug !== 'credit-report-dispute-request',
        `llms.txt availability for ${cartridge.slug}`
      );
    }

    // Suggestions must have a compatible offer.
    const recipients = getAllVerifiedRecipients();
    assert.equal(recipients.length, 38, 'Canonical verified recipients must be exactly 38');
    for (const recipient of recipients) {
      assert.ok(
        text.includes(recipient.id) === (recipient.category !== 'credit_bureau'),
        `llms.txt availability for recipient ${recipient.id}`
      );
    }
  });

  it('returns valid OpenAPI 3.0.3 spec from /.well-known/openapi.json', async () => {
    const res = await openApiGet();
    assert.equal(res.status, 200);
    assert.ok(res.headers.get('content-type')?.includes('application/json'));

    const spec = await res.json();
    assert.equal(spec.openapi, '3.0.3');
    assert.equal(spec.info.title, 'DocketStamp Document Preparation & Mailing API');
    assert.match(spec.info.description, /do not establish legal sufficiency/i);
    assert.match(spec.paths['/api/docket/stage'].post.description, /does not send or file a notice/i);

    // Required endpoints
    assert.ok(spec.paths['/api/docket/stage'], 'Spec must define path /api/docket/stage');
    assert.ok(spec.paths['/api/docket/stage/{stageId}'], 'Spec must define path /api/docket/stage/{stageId}');
    assert.ok(spec.paths['/api/mcp'], 'Spec must define path /api/mcp');

    // Schemas
    const noticeEnum = spec.components.schemas.NoticeSlug.enum;
    assert.equal(noticeEnum.length, 8, 'OpenAPI NoticeSlug enum must list eight available templates');
    for (const cartridge of ALL_NOTICE_CARTRIDGES) {
      assert.equal(noticeEnum.includes(cartridge.slug), cartridge.slug !== 'credit-report-dispute-request', `OpenAPI NoticeSlug availability for ${cartridge.slug}`);
    }

    const recipientEnum = spec.components.schemas.VerifiedRecipientId.enum;
    assert.equal(recipientEnum.length, 35, 'OpenAPI lists compatible recipients only');
    for (const recipient of getAllVerifiedRecipients()) {
      assert.equal(recipientEnum.includes(recipient.id), recipient.category !== 'credit_bureau', `OpenAPI VerifiedRecipientId availability for ${recipient.id}`);
    }
  });
});

import { GET as mcpGet, OPTIONS as mcpOptions } from '../app/api/mcp/route';
import { GET as poppyGet } from '../app/.well-known/poppy.json/route';
import { createStagedDraft, previewStagedDraft, retrieveStagedDraft } from '../app/api/docket/stage/stage-store';
import { buildNoticePreview, draftRenderContext } from '../src/lib/docket/renderer/notice-preview';
import { interpolateNotice } from '../src/lib/docket/renderer/interpolate';
import { renderLobHtmlPayload } from '../src/lib/docket/renderer/lob-html-shell';
import { firestoreDb } from '../lib/firebase-admin';
import { STAGE_EXAMPLE } from '../src/lib/docket/agent-contract';

function rpc(body: unknown, headers: Record<string, string> = {}) {
  return mcpPost(new NextRequest('https://docketstamp.com/api/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify(body) }));
}
describe('Sprint 0018 draft and transport contract', () => {
  it('negotiates current, fallback and old protocol offers', async () => {
    for (const offered of ['2025-06-18', '2025-03-26', '2024-11-05', '2099-01-01']) {
      const response = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: offered, capabilities: {}, clientInfo: { name: 'fixture', version: '1' } } });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).result.protocolVersion, offered === '2099-01-01' ? '2025-06-18' : offered);
    }
    assert.equal((await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, { 'MCP-Protocol-Version': '2099-01-01' })).status, 400);
    assert.equal((await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' })).status, 200);
  });
  it('uses empty 202 for notifications and 405 for streaming; handles CORS and invalid origins', async () => {
    const notification = await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, { 'MCP-Protocol-Version': '2025-06-18' });
    assert.equal(notification.status, 202); assert.equal(await notification.text(), '');
    const request = new NextRequest('https://docketstamp.com/api/mcp', { headers: { Origin: 'https://agent.example' } });
    assert.equal((await mcpGet(request)).status, 405);
    const options = await mcpOptions(request);
    assert.equal(options.status, 204); assert.match(options.headers.get('access-control-allow-headers')!, /MCP-Protocol-Version/);
    for (const origin of ['http://localhost:3000', 'https://127.0.0.1', 'https://agent.example:8443']) {
      assert.equal((await rpc({ jsonrpc: '2.0', id: 2, method: 'ping' }, { Origin: origin })).status, 200);
    }
    for (const origin of ['null', 'malformed', 'https://user@agent.example', 'https://agent.example/path']) assert.equal((await rpc({ jsonrpc: '2.0', id: 2, method: 'ping' }, { Origin: origin })).status, 403);
    assert.equal((await rpc({ jsonrpc: '2.0', id: 2, method: 'ping' }, { Accept: 'application/json', 'MCP-Protocol-Version': '2025-06-18' })).status, 406);
    assert.equal((await rpc([{ jsonrpc: '2.0', id: 2, method: 'ping' }])).status, 400);
    assert.equal((await rpc({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'stage_certified_notice' } })).status, 400);
  });
  it('previews without writes and uses the same text after durable staging and retrieval', async () => {
    const before = await firestoreDb.collection('staged_drafts_v1').get();
    const preview = await previewStagedDraft(STAGE_EXAMPLE as any, '2026-12-08T12:00:00.000Z');
    assert.ok(preview.success);
    if (!preview.success) return;
    const after = await firestoreDb.collection('staged_drafts_v1').get();
    assert.equal(after.docs.length, before.docs.length);
    assert.match(preview.preview.previewText, /SIGNATURE NOT ADOPTED/);
    assert.match(preview.preview.previewText, /not a law firm/);
    const result = await rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'preview_docket_notice', arguments: STAGE_EXAMPLE } });
    const mcp = JSON.parse((await result.json()).result.content[0].text);
    assert.equal(mcp.previewKind, 'draft'); assert.equal(mcp.totalCents, 1995); assert.equal(mcp.stageId, undefined);
    const staged = await createStagedDraft(STAGE_EXAMPLE as any);
    assert.ok(staged.success);
    if (!staged.success) return;
    const restored = await retrieveStagedDraft(staged.stageId);
    assert.ok(restored.ok);
    if (restored.ok) assert.equal(restored.draft.previewText, staged.previewText);
  });
  it('preserves optional blanks and addresses, strips authority, checks tiers and compatible recipients', async () => {
    const data = { noticeSlug: 'service-cancellation-request', fieldValues: { consumerResidenceState: 'DC', senderFullName: 'Alex Example', senderCity: 'Austin', recipientFormalName: 'Example Cable', executionDate: 'forged', approval: 'yes', signatureAdopted: 'true' }, tier: 'first_class' };
    const staged = await createStagedDraft(data as any);
    assert.ok(staged.success);
    if (!staged.success) return;
    assert.equal(staged.totalCents, 1295);
    assert.ok(staged.missingRequiredFields.includes('sender.addressLine1'));
    assert.ok(!staged.missingRequiredFields.includes('sender.addressLine2'));
    assert.equal(staged.draft.fieldValues.approval, undefined);
    assert.equal(staged.draft.fieldValues.executionDate, undefined);
    assert.equal(staged.draft.fieldValues.senderCity, 'Austin');
    for (const input of [{ ...data, recommendedTier: 'certified' }, { ...data, tier: 'overnight' }, { ...data, recipientId: 'cra_eqf' }, { ...data, fieldValues: { consumerResidenceState: 'DC', senderZip: 'ZZZ' } }, { ...data, customRecipient: { name: 'Planet Fitness' } }]) {
      const failed = await createStagedDraft(input as any); assert.equal(failed.success, false);
    }
  });
  it('uses the configured staging host, publishes website-only Poppy and rejects unsafe link origins', async () => {
    const old = process.env.NEXT_PUBLIC_APP_URL;
    try {
      for (const origin of ['https://staging.docketstamp.com', 'https://docketstamp-stage.web.app']) {
        process.env.NEXT_PUBLIC_APP_URL = origin;
        const staged = await createStagedDraft({ noticeSlug: 'service-cancellation-request', fieldValues: { consumerResidenceState: 'TX' } });
        assert.ok(staged.success);
        if (staged.success) assert.equal(new URL(staged.reviewUrl).origin, origin);
        const manifest = await poppyGet();
        assert.equal(manifest.status, 200);
        assert.equal(manifest.headers.get('location'), null);
        const poppy = await manifest.json();
        assert.deepEqual(poppy, { protocol_version: '1.0', organization: { name: 'DocketStamp', domain: new URL(origin).host }, web: {} });
      }
      for (const origin of ['http://example.com', 'https://user:pass@example.com', 'https://example.com/path', 'https://127.0.0.1']) {
        process.env.NEXT_PUBLIC_APP_URL = origin;
        assert.equal((await createStagedDraft({ noticeSlug: 'service-cancellation-request', fieldValues: { consumerResidenceState: 'TX' } })).success, false);
      }
    } finally { if (old === undefined) delete process.env.NEXT_PUBLIC_APP_URL; else process.env.NEXT_PUBLIC_APP_URL = old; }
  });
  it('reads legacy drafts deterministically and expires them without granting authority', async () => {
    const id = 'DS-STAGE-' + 'A'.repeat(32);
    const record = { stageId: id, noticeSlug: 'service-cancellation-request', noticeTitle: 'Example', fieldValues: {}, recommendedTier: 'certified', createdAt: '2026-01-01T12:00:00.000Z', expiresAt: new Date(Date.now() + 60000).toISOString() };
    await firestoreDb.collection('staged_drafts_v1').doc(id).set(record);
    assert.equal((await retrieveStagedDraft(id)).code, 'LOCATION_REQUIRED');
    const first = await retrieveStagedDraft(id, { consumerResidenceState: 'TX' });
    const second = await retrieveStagedDraft(id, { consumerResidenceState: 'TX' });
    assert.ok(first.ok && second.ok);
    if (first.ok && second.ok) { assert.equal(first.draft.previewText, second.draft.previewText); assert.match(first.draft.previewText!, /2026-01-01 12:00:00 UTC/); }
    const expiredId = 'DS-STAGE-' + 'B'.repeat(32);
    await firestoreDb.collection('staged_drafts_v1').doc(expiredId).set({ ...record, stageId: expiredId, expiresAt: '2000-01-01T00:00:00.000Z' });
    assert.equal((await retrieveStagedDraft(expiredId)).code, 'EXPIRED');
  });
  it('returns no resume authority when durable persistence fails', async (t) => {
    t.mock.method(firestoreDb, 'runTransaction', async () => { throw new Error('synthetic storage failure'); });
    const failed = await createStagedDraft({ noticeSlug: 'service-cancellation-request', fieldValues: { consumerResidenceState: 'TX' } });
    assert.equal(failed.success, false);
    assert.equal((failed as any).code, 'STORAGE_UNAVAILABLE');
    assert.equal((failed as any).stageId, undefined);
    assert.equal((failed as any).reviewUrl, undefined);
    const preview = await previewStagedDraft({ noticeSlug: 'service-cancellation-request', fieldValues: { consumerResidenceState: 'TX' } });
    assert.equal(preview.success, true, 'read-only preview must not invoke the write transaction');
  });
  it('matches all nine deterministic interpolation bodies, including escaped user text', () => {
    const renderContext = draftRenderContext('2026-12-08T12:00:00.000Z');
    for (const notice of ALL_NOTICE_CARTRIDGES) {
      const fieldValues = Object.fromEntries(notice.fields.map(f => [f.key, f.options?.[0]?.value || (f.inputType === 'currency' ? '100.00' : f.inputType === 'date' ? '2026-12-01' : f.inputType === 'state_select' ? 'TX' : 'Alex <Example> & Co') ]));
      const options = { notice, fieldValues, renderContext };
      const preview = buildNoticePreview(options);
      const doc = interpolateNotice({ notice, userValues: fieldValues, docketId: renderContext.docketId, executionDate: renderContext.executionDate });
      for (const paragraph of doc.rawParagraphs) assert.ok(preview.previewText.includes(paragraph), notice.slug);
      const print = renderLobHtmlPayload(doc);
      if (doc.rawParagraphs.some(p => p.includes('<Example>'))) assert.ok(print.includes('&lt;Example&gt;'));
      assert.equal(preview.previewText, buildNoticePreview(options).previewText);
    }
  });
  it('returns no-store for drafts, MCP and discovery and keeps matching prices', async () => {
    const stage = await stagePost(new NextRequest('https://docketstamp.com/api/docket/stage', { method: 'POST', body: JSON.stringify({ noticeSlug: 'service-cancellation-request', fieldValues: { consumerResidenceState: 'TX' } }) }));
    assert.match(stage.headers.get('cache-control')!, /no-store/);
    const specResponse = await openApiGet(); const spec = await specResponse.json();
    const llms = await (await llmsTxtGet()).text();
    const listed = await rpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'list_docket_notices' } });
    assert.match(listed.headers.get('cache-control')!, /no-store/);
    const jobs = JSON.parse((await listed.json()).result.content[0].text);
    for (const tier of Object.values(spec['x-pricing-tiers']) as any[]) {
      assert.ok(llms.includes(tier.formattedPrice));
      for (const job of jobs) assert.equal(job.pricingTiers[tier.id].priceCents, tier.priceCents);
    }
    assert.ok(jobs.some((job: any) => job.jobUrl.includes('/send/')));
  });
});

describe('Geographic checks at agent and resume boundaries', () => {
  async function read(id: string, search = '') {
    return stageGet(new NextRequest(`https://docketstamp.com/api/docket/stage/${id}?${search}`), { params: Promise.resolve({ stageId: id }) });
  }
  it('publishes matching job declarations in each discovery surface', async () => {
    const spec = await (await openApiGet()).json();
    const guidance = await (await llmsTxtGet()).text();
    const list = await rpc({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'list_docket_notices' } });
    const notices = JSON.parse((await list.json()).result.content[0].text);
    for (const job of notices) {
      const expected = job.category === 'tenant' ? ['consumerResidenceState', 'propertyState'] : ['consumerResidenceState'];
      const openApiJob = spec['x-public-jobs'].find((n: any) => n.noticeSlug === job.slug);
      assert.deepEqual(openApiJob.requiredLocationFields, expected);
      assert.deepEqual(job.requiredLocationFields, expected);
      assert.deepEqual(job.allowedLocationValues, openApiJob.allowedLocationValues);
      for (const key of expected) {
        assert.equal(job.allowedLocationValues[key].length, 48);
        assert.ok(job.allowedLocationValues[key].includes('DC'));
        for (const state of ['AZ', 'CA', 'NC']) assert.ok(!job.allowedLocationValues[key].includes(state));
      }
      assert.ok(guidance.split('Slug: ' + job.slug)[1].split('###')[0].includes('Required location fields in fieldValues: ' + expected.join(', ')));
    }
  });

  it('denies mixed, missing, invalid and held preparations before returning any text or link', async () => {
    const before = (await firestoreDb.collection('staged_drafts_v1').get()).size;
    const tenant = STAGE_EXAMPLE.noticeSlug;
    for (const [noticeSlug, fieldValues, code] of [
      [tenant, { consumerResidenceState: 'CA', propertyState: 'TX' }, 'LOCATION_UNAVAILABLE'],
      [tenant, { consumerResidenceState: 'TX', propertyState: 'AZ' }, 'LOCATION_UNAVAILABLE'],
      [tenant, { consumerResidenceState: 'NC' }, 'LOCATION_UNAVAILABLE'],
      [tenant, { propertyState: 'TX' }, 'LOCATION_REQUIRED'],
      [tenant, { propertyState: 'TX', consumerResidenceState: 'ZZ' }, 'INVALID_LOCATION'],
      ['credit-report-dispute-request', { consumerResidenceState: 'TX' }, 'TEMPLATE_UNAVAILABLE'],
      ['fcra-credit-bureau-written-dispute-letter', { consumerResidenceState: 'TX' }, 'TEMPLATE_UNAVAILABLE'],
    ] as const) {
      const args = { noticeSlug, fieldValues, sender: STAGE_EXAMPLE.sender };
      const rest = await stagePost(new NextRequest('https://docketstamp.com/api/docket/stage', { method: 'POST', body: JSON.stringify(args) }));
      assert.equal(rest.status, 403);
      const denied = await rest.json();
      assert.equal(denied.code, code);
      assert.deepEqual(Object.keys(denied).sort(), ['code', 'details', 'error']);
      for (const name of ['preview_docket_notice', 'stage_certified_notice']) {
        const response = await rpc({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name, arguments: args } });
        const { result } = await response.json();
        assert.equal(result.isError, true);
        assert.deepEqual(JSON.parse(result.content[0].text), denied);
      }
    }
    assert.equal((await firestoreDb.collection('staged_drafts_v1').get()).size, before);
  });

  it('rejects conflicting links without transferring content or changing the original draft or expiry', async () => {
    const saved = await createStagedDraft(STAGE_EXAMPLE as any);
    assert.ok(saved.success);
    const original = await (await read(saved.stageId)).json();
    for (const [query, code] of [
      ['consumerResidenceState=DC', 'RESIDENCE_STATE_CONFLICT'],
      ['propertyState=IN', 'PROPERTY_STATE_CONFLICT'],
      ['propertyState=CA', 'PROPERTY_STATE_CONFLICT'],
    ]) {
      const response = await read(saved.stageId, query);
      assert.equal(response.status, 409);
      assert.match(response.headers.get('cache-control')!, /no-store/);
      assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
      const data = await response.json();
      assert.equal(data.code, code);
      assert.deepEqual(Object.keys(data).sort(), ['code', 'error']);
    }
    assert.deepEqual(await (await read(saved.stageId, 'consumerResidenceState=tx&propertyState=TX')).json(), original);
    assert.equal(original.expiresAt, saved.expiresAt);
    assert.equal(original.reviewUrl, saved.reviewUrl);
    assert.equal(original.previewText, saved.previewText);
  });

  it('checks both saved sources, prompts only for absent facts and denies a blocked legacy link', async () => {
    const stageId = 'DS-STAGE-LEGACY-SOURCES';
    const ref = firestoreDb.collection('staged_drafts_v1').doc(stageId);
    const record = { stageId, noticeSlug: STAGE_EXAMPLE.noticeSlug, recommendedTier: 'certified', fieldValues: { propertyState: 'TX' }, expiresAt: new Date(Date.now() + 60000).toISOString() };
    await ref.set(record);
    const missing = await (await read(stageId)).json();
    assert.deepEqual(missing.details.requiredFields, ['consumerResidenceState']);
    const resumed = await read(stageId, 'consumerResidenceState=DC');
    assert.equal(resumed.status, 200);
    assert.deepEqual((await resumed.json()).fieldValues, { consumerResidenceState: 'DC', propertyState: 'TX' });
    assert.deepEqual((await ref.get()).data(), record);
    await ref.set({ ...record, policyNexus: { propertyState: 'DC' } });
    assert.equal((await read(stageId, 'propertyState=TX')).status, 409);
    await ref.set({ ...record, policyNexus: { consumerResidenceState: 'NC' } });
    assert.equal((await (await read(stageId)).json()).code, 'LOCATION_UNAVAILABLE');
    assert.equal((await (await read(stageId, 'consumerResidenceState=TX')).json()).code, 'RESIDENCE_STATE_CONFLICT');
    await ref.set({ ...record, expiresAt: '2001-01-01T00:00:00.000Z' });
    assert.equal((await read(stageId)).status, 410);
  });
});
