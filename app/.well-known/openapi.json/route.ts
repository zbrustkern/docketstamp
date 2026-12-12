import { AGENT_CONTRACT_VERSION, publicAgentCatalog, LOCATION_PROPERTIES, STAGE_INPUT_SCHEMA, PREVIEW_SCHEMA } from '@/src/lib/docket/agent-contract';
import { publicOrigin } from '@/src/lib/docket/public-origin';
import { getSendJobByNoticeSlug } from '@/src/lib/docket/send-jobs';
import { DOCKET_PRICING_TIERS } from '@/src/lib/docket/notices';
import { NextResponse } from 'next/server';
import { getAllNotices } from '@/src/lib/docket/notices';
import { getAllVerifiedRecipients } from '@/src/lib/docket/data/verified-recipients';
import { getPublicTemplateAvailability } from '@/lib/template-policy-store';

export const dynamic = 'force-dynamic';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
}

export async function GET() {
  let availability;
  try { availability = await getPublicTemplateAvailability(); } catch { return NextResponse.json({ error: 'Availability is temporarily unavailable.', code: 'AVAILABILITY_UNAVAILABLE' }, { status: 503, headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' } }); }
  const { jobs, stageExample, recipientAvailable } = publicAgentCatalog(availability);
  const notices = getAllNotices().filter((notice) => jobs.has(notice.slug));
  const recipients = getAllVerifiedRecipients().filter(recipientAvailable);

  const noticeSlugs = notices.map((n) => n.slug);
  const recipientIds = recipients.map((r) => r.id);

  let origin: string;
  try { origin = publicOrigin(); } catch { return NextResponse.json({ error: 'Public origin unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } }); }
  const spec = {
    openapi: '3.0.3',
    info: {
      title: 'DocketStamp Document Preparation & Mailing API',
      version: AGENT_CONTRACT_VERSION,
      description:
        'API and MCP interface for staging document-preparation requests based on user-provided facts and returning human review links. Templates do not establish legal sufficiency or contract-specific compliance. A human reviews and signs any draft before choosing whether to place a USPS mailing order.',
      contact: {
        name: 'DocketStamp Platform Team',
        url: 'https://docketstamp.com',
      },
    },
    'x-pricing-tiers': DOCKET_PRICING_TIERS,
    'x-public-jobs': notices.map(n => ({ noticeSlug: n.slug, ...jobs.get(n.slug), jobUrl: `${origin}${getSendJobByNoticeSlug(n.slug) ? `/send/${getSendJobByNoticeSlug(n.slug)!.jobSlug}` : `/notices/${n.slug}`}`, fields: n.fields })),
    servers: [{ url: origin, description: 'Configured public environment' }],
    paths: {
      '/api/docket/stage': {
        post: {
          summary: 'Stage a document-preparation request',
          description:
            'Consult x-public-jobs for requiredLocationFields and allowedLocationValues. Ask the customer for those declarations before collecting other personal details. Allows an agent to pre-populate request fields and return a review URL for a human. Directory matches are suggestions; the user must confirm the recipient and any required submission channel. Staging does not send or file a notice. Open the private review URL in the same browser or share privately with the customer. The durable save returns provisional draft text and base cents, never a locked total or signature/payment/CASS authority. Correct 400 inputs; recheck 403 availability; retry 503 storage or policy outages. Failed saves return no usable link.',
          operationId: 'stageNoticeDraft',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                example: stageExample,
                schema: {
                  $ref: '#/components/schemas/StageDraftRequest',
                },
              },
            },
          },
          responses: {
            '403': { description: 'Current policy or geography blocks preparation' },
            '503': { description: 'Storage or policy unavailable; retry, no usable link returned' },
            '201': {
              description: 'Draft staged successfully with 7-day TTL and 1-tap review URL',
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/StageDraftResponse',
                  },
                },
              },
            },
            '400': {
              description:
                'Conflict of interest (prohibited fitness entity NAICS 713940) or invalid input parameters',
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/ErrorResponse',
                  },
                },
              },
            },
            '404': {
              description: 'Notice cartridge not found',
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/ErrorResponse',
                  },
                },
              },
            },
          },
        },
      },
      '/api/docket/availability': {
        get: { summary: 'Read current public template availability', operationId: 'getTemplateAvailability', responses: { '200': { description: 'Availability and required explicit locations' }, '503': { description: 'Policy unavailable; request fails closed' } } },
      },
      '/api/docket/stage/{stageId}': {
        get: {
          summary: 'Retrieve a staged notice draft by ID',
          description:
            'Retrieves private bearer-token draft data within seven days. Responses are no-store. Do not log or publicly share links or contents. Supply missing declarations only when requested. Never replace saved declarations. A conflict requires a new draft and leaves the original link and expiry intact.',
          operationId: 'getStagedDraft',
          parameters: [
            ...Object.entries(LOCATION_PROPERTIES).map(([name, schema]) => ({ name, in: 'query', schema })),
            {
              name: 'stageId',
              in: 'path',
              required: true,
              description: 'Unique staging identifier (format: DS-STAGE-XXXXXX)',
              schema: {
                type: 'string',
                example: 'DS-STAGE-84A19F',
              },
            },
          ],
          responses: {
            '403': { description: 'Unavailable or missing location declarations. Check details.requiredFields.' },
            '409': { description: 'Saved locations conflict. Start a new draft.' },
            '410': { description: 'Review link expired. Start a new draft.' },
            '503': { description: 'Storage or policy temporarily unavailable. Retry.' },
            '200': {
              description: 'Staged draft record retrieved successfully',
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/StagedDraftRecord',
                  },
                },
              },
            },
            '404': {
              description: 'Draft not found',
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/ErrorResponse',
                  },
                },
              },
            },
          },
        },
      },
      '/api/mcp': {
        get: { responses: { '405': { description: 'Streaming unsupported' } } },
        options: { responses: { '204': { description: 'CORS preflight' } } },
        post: {
          summary: 'Stateless JSON-RPC 2.0 Model Context Protocol (MCP) Streamable HTTP endpoint',
          description:
            'Stateless zero-auth MCP 2025-06-18, 2025-03-26 missing-header fallback, and existing 2024-11-05 JSON clients. Send Accept: application/json, text/event-stream and negotiated MCP-Protocol-Version. Tools: list_docket_notices, search_verified_recipients, preview_docket_notice (no persistence), stage_certified_notice. Notifications return empty 202; unsupported GET streaming returns 405. Unsupported version headers return 400. Public HTTPS Origin validation and CORS preflight are supported.',
          operationId: 'mcpJsonRpc',
          parameters: [{ in: 'header', name: 'MCP-Protocol-Version', schema: { type: 'string', enum: ['2025-06-18', '2025-03-26', '2024-11-05'] } }, { in: 'header', name: 'Accept', schema: { type: 'string', example: 'application/json, text/event-stream' } }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  $ref: '#/components/schemas/JsonRpcRequest',
                },
              },
            },
          },
          responses: {
            '202': { description: 'Accepted notification; empty body' },
            '403': { description: 'Invalid Origin' },
            '406': { description: 'Required Accept pair missing' },
            '200': {
              description: 'JSON-RPC 2.0 response object; tool failures use result.isError',
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/JsonRpcResponse',
                  },
                },
              },
            },
            '400': {
              description: 'Invalid JSON-RPC request',
              content: {
                'application/json': {
                  schema: {
                    $ref: '#/components/schemas/JsonRpcResponse',
                  },
                },
              },
            },
          },
        },
      },
    },
    components: {
      schemas: {
        NoticeSlug: {
          type: 'string',
          enum: noticeSlugs,
          description: 'Canonical slug identifying an active document-preparation template.',
        },
        VerifiedRecipientId: {
          type: 'string',
          enum: recipientIds,
          description: 'Identifier for an institutional recipient directory suggestion.',
        },
        MailTier: {
          type: 'string',
          enum: ['first_class', 'certified', 'certified_return_receipt'],
          description: 'USPS mailing service selected if a later order is placed.',
        },
        PostalAddress: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Full legal individual name' },
            company: { type: 'string', description: 'Company or entity name' },
            addressLine1: { type: 'string', description: 'Street address or P.O. Box' },
            addressLine2: { type: 'string', description: 'Suite, unit, floor, or department' },
            city: { type: 'string', description: 'City' },
            state: { type: 'string', description: 'Two-letter US state code' },
            zip: { type: 'string', description: '5-digit or 9-digit US ZIP code' },
          },
          required: ['addressLine1', 'city', 'state', 'zip'],
        },
        DraftPreview: PREVIEW_SCHEMA,
        StageDraftRequest: STAGE_INPUT_SCHEMA,
        StageDraftResponse: {
          type: 'object',
          properties: {
            ...PREVIEW_SCHEMA.properties,
            stageId: {
              type: 'string',
              example: 'DS-STAGE-84A19F',
            },
            noticeSlug: {
              type: 'string',
            },
            reviewUrl: {
              type: 'string',
              format: 'uri',
            },
            missingRequiredFields: {
              type: 'array',
              items: { type: 'string' },
              example: ['senderFullName', 'requestedResolutionAmount'],
            },
            previewSummary: {
              type: 'string',
            },
            pricingTiers: {
              type: 'object',
              additionalProperties: true,
            },
            expiresAt: {
              type: 'string',
              format: 'date-time',
            },
          },
          required: ['stageId', 'noticeSlug', 'reviewUrl', 'missingRequiredFields', 'expiresAt'],
        },
        StagedDraftRecord: {
          type: 'object',
          properties: {
            ...PREVIEW_SCHEMA.properties,
            stageId: { type: 'string' },
            noticeSlug: { type: 'string' },
            noticeTitle: { type: 'string' },
            recipientId: { type: 'string' },
            recipient: { type: 'object' },
            customRecipient: { $ref: '#/components/schemas/PostalAddress' },
            sender: { $ref: '#/components/schemas/PostalAddress' },
            fieldValues: { type: 'object' },
            recommendedTier: { $ref: '#/components/schemas/MailTier' },
            missingRequiredFields: { type: 'array', items: { type: 'string' } },
            previewSummary: { type: 'string' },
            reviewUrl: { type: 'string' },
            pricingTiers: { type: 'object' },
            createdAt: { type: 'string', format: 'date-time' },
            expiresAt: { type: 'string', format: 'date-time' },
          },
          required: ['stageId', 'noticeSlug', 'fieldValues', 'reviewUrl', 'createdAt', 'expiresAt'],
        },
        ErrorResponse: {
          type: 'object',
          properties: {
            error: { type: 'string' },
            code: { type: 'string', example: 'CONFLICT_OF_INTEREST' },
            details: { type: 'object' },
          },
          required: ['error', 'code'],
        },
        JsonRpcRequest: {
          type: 'object',
          properties: {
            jsonrpc: { type: 'string', example: '2.0' },
            id: {
              oneOf: [{ type: 'string' }, { type: 'number' }],
              nullable: true,
              example: 1,
            },
            method: {
              type: 'string',
              example: 'tools/call',
            },
            params: {
              type: 'object',
            },
          },
          required: ['jsonrpc', 'method'],
        },
        JsonRpcResponse: {
          type: 'object',
          properties: {
            jsonrpc: { type: 'string', example: '2.0' },
            id: {
              oneOf: [{ type: 'string' }, { type: 'number' }],
              nullable: true,
            },
            result: { type: 'object' },
            error: {
              type: 'object',
              properties: {
                code: { type: 'integer' },
                message: { type: 'string' },
                data: { type: 'object' },
              },
            },
          },
          required: ['jsonrpc'],
        },
      },
    },
  };

  return NextResponse.json(spec, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}
