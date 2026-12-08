import { NextRequest, NextResponse } from 'next/server';
import { isPrivateNoticeQuery, PRIVATE_RESPONSE_HEADERS } from './src/lib/docket/private-notice-request';
export function middleware(request: NextRequest) {
  const response = NextResponse.next();
  const path = request.nextUrl.pathname;
  if (!path.startsWith('/notices/') || isPrivateNoticeQuery(request.nextUrl.searchParams)) {
    for (const [name,value] of Object.entries(PRIVATE_RESPONSE_HEADERS)) response.headers.set(name,value);
  }
  return response;
}
export const config = { matcher: ['/notices/:path*','/api/docket/stage/:path*','/api/docket/attempts/:path*','/api/orders/:path*','/order/:path*','/docket/:path*','/account/:path*'] };
