import { NextRequest, NextResponse } from 'next/server';
import { publicOrigin } from '@/src/lib/docket/public-origin';
export const dynamic = 'force-dynamic';
export async function GET(req?: NextRequest) {
  try {
    const origin = publicOrigin();
    if (req && new URL(req.url).origin !== origin) return NextResponse.redirect(`${origin}/.well-known/poppy.json`, { status: 308, headers: { 'Cache-Control': 'no-store' } });
    return NextResponse.json({ protocol_version: '1.0', organization: { name: 'DocketStamp', domain: new URL(origin).host }, web: {} }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Public origin configuration is unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
