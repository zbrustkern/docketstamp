import { NextRequest, NextResponse } from 'next/server';
import { createStagedDraft, projectStageResponse, StageDraftRequest } from './stage-store';

export const dynamic = 'force-dynamic';

const CORS_HEADERS = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
}

export async function POST(req: NextRequest) {
  try {
    let body: StageDraftRequest;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON request body.', code: 'INVALID_JSON' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const result = await createStagedDraft(body);

    if (!result.success) {
      return NextResponse.json(
        {
          error: result.error,
          code: result.code,
          ...(result.details ? { details: result.details } : {}),
        },
        { status: result.status, headers: CORS_HEADERS }
      );
    }

    return NextResponse.json(
      projectStageResponse(result),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('Stage request failed.');
    return NextResponse.json(
      { error: 'Draft could not be saved. Please retry.', code: 'INTERNAL_ERROR' },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
