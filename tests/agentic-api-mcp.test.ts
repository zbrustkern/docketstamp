import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

import { POST as stagePost } from '../app/api/docket/stage/route';
import { GET as stageGet } from '../app/api/docket/stage/[stageId]/route';
import { POST as mcpPost } from '../app/api/mcp/route';
import { GET as llmsTxtGet } from '../app/llms.txt/route';
import { GET as openApiGet } from '../app/.well-known/openapi.json/route';

describe('Task 1: Staged Draft API (/api/docket/stage)', () => {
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
    // requestedResolutionAmount was omitted, so it must be in missingRequiredFields
    assert.ok(data.missingRequiredFields.includes('requestedResolutionAmount'));
    assert.ok(data.pricingTiers.first_class);
    assert.ok(data.pricingTiers.certified);
    assert.ok(data.pricingTiers.certified_return_receipt);
    assert.ok(new Date(data.expiresAt).getTime() > Date.now());

    createdStageId = data.stageId;
  });

  it('retrieves the staged draft by stageId via GET /api/docket/stage/[stageId]', async () => {
    assert.ok(createdStageId, 'Expected createdStageId to be set');
    const req = new NextRequest(`http://localhost:3000/api/docket/stage/${createdStageId}`);
    const res = await stageGet(req, { params: Promise.resolve({ stageId: createdStageId }) });

    assert.equal(res.status, 200);
    const draft = await res.json();
    assert.equal(draft.stageId, createdStageId);
    assert.equal(draft.noticeSlug, 'product-complaint-refund-request');
    assert.equal(draft.recipientId, 'leg_wth');
    assert.equal(draft.recipient?.brandName, 'Withings');
    assert.equal(draft.fieldValues.productOrServiceName, 'Withings Body Smart Scale');
  });

  it('returns 404 for an unknown stageId', async () => {
    const req = new NextRequest('http://localhost:3000/api/docket/stage/DS-STAGE-NONEXIST');
    const res = await stageGet(req, { params: Promise.resolve({ stageId: 'DS-STAGE-NONEXIST' }) });

    assert.equal(res.status, 404);
    const data = await res.json();
    assert.equal(data.code, 'NOT_FOUND');
  });

  it('strictly blocks fitness entities (NAICS 713940) and returns 400 CONFLICT_OF_INTEREST', async () => {
    const req = new NextRequest('http://localhost:3000/api/docket/stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        noticeSlug: 'pre-arbitration-notice-of-dispute-and-refund-request',
        customRecipient: {
          name: 'Equinox Fitness Club Legal Dept',
          addressLine1: '895 Broadway',
          city: 'New York',
          state: 'NY',
          zip: '10003',
        },
        fieldValues: {
          productOrServiceName: 'Equinox Tier X Gym Membership',
        },
      }),
    });

    const res = await stagePost(req);
    assert.equal(res.status, 400);

    const data = await res.json();
    assert.equal(data.code, 'CONFLICT_OF_INTEREST');
    assert.match(data.error, /NAICS 713940|gym|fitness/i);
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

describe('Task 2: Remote MCP Endpoint (/api/mcp)', () => {
  it('handles MCP initialize method', async () => {
    const req = new NextRequest('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {},
      }),
    });

    const res = await mcpPost(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.jsonrpc, '2.0');
    assert.equal(data.id, 1);
    assert.equal(data.result.protocolVersion, '2025-06-18');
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

  it('handles MCP tools/list method and returns 4 tools', async () => {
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

  it('executes tools/call: list_docket_notices', async () => {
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
});

describe('Task 3: Discovery Manifests (/llms.txt and /.well-known/openapi.json)', () => {
  it('returns text/plain for /llms.txt with eight available templates and verified recipients', async () => {
    const res = await llmsTxtGet();
    assert.equal(res.status, 200);
    assert.ok(res.headers.get('content-type')?.includes('text/plain'));

    const text = await res.text();
    assert.ok(text.includes('DocketStamp: Document Preparation and USPS Mailing Service'));
    assert.ok(text.includes('open the review link in the same browser'));
    assert.ok(text.includes('NAICS 713940'));
    assert.ok(text.includes('POST https://docketstamp.com/api/docket/stage'));
    assert.ok(text.includes('POST https://docketstamp.com/api/mcp'));
    assert.ok(text.includes('product-complaint-refund-request'));
    assert.ok(text.includes('arbitration-opt-out-procedure-request'));
    assert.ok(text.includes('personal-data-deletion-request'));
    assert.ok(text.includes('leg_wth'));
    assert.ok(text.includes('Withings'));
  });

  it('returns valid OpenAPI 3.0.3 spec from /.well-known/openapi.json', async () => {
    const res = await openApiGet();
    assert.equal(res.status, 200);
    assert.ok(res.headers.get('content-type')?.includes('application/json'));

    const spec = await res.json();
    assert.equal(spec.openapi, '3.0.3');
    assert.equal(spec.info.title, 'DocketStamp Document Preparation & Mailing API');
    assert.ok(spec.paths['/api/docket/stage']);
    assert.ok(spec.paths['/api/docket/stage/{stageId}']);
    assert.ok(spec.paths['/api/mcp']);

    const noticeEnum = spec.components.schemas.NoticeSlug.enum;
    assert.equal(noticeEnum.length, 8);
    assert.ok(noticeEnum.includes('product-complaint-refund-request'));
    assert.ok(noticeEnum.includes('arbitration-opt-out-procedure-request'));
    assert.ok(noticeEnum.includes('personal-data-deletion-request'));

    const recipientEnum = spec.components.schemas.VerifiedRecipientId.enum;
    assert.ok(recipientEnum.includes('leg_wth'));
    assert.ok(!recipientEnum.includes('cra_eqf'));
  });
});
