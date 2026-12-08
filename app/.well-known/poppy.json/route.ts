import { NextResponse } from 'next/server';
import { publicOrigin } from '@/src/lib/docket/public-origin';
export const dynamic = 'force-dynamic';
export async function GET() {
  try {
    const origin = publicOrigin();
    // App Hosting rewrites the inbound origin to the internal service. Redirecting
    // on that value loops even when a client used the configured canonical host.
    return NextResponse.json({ protocol_version: '1.0', organization: { name: 'DocketStamp', domain: new URL(origin).host }, web: {} }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Public origin configuration is unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
