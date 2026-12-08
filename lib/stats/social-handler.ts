import { createHash, timingSafeEqual } from 'node:crypto';
import { parseRange, socialReport, type Evidence, type Range, type Reader } from './social-report';

function reply(status: number, body: object) {
  return Response.json(body, { status, headers: {
    'Cache-Control': 'private, no-store', 'Vary': 'Authorization', 'X-Robots-Tag': 'noindex',
    ...(status === 401 ? { 'WWW-Authenticate': 'Bearer' } : {}),
    ...(status === 405 ? { Allow: 'GET' } : {}),
  } });
}
export const reject = () => reply(405, { error: 'method_not_allowed' });
type Config = Reader & { keySha256?: string; enabled?: boolean };
export function socialHandler(environment: string, config: () => Promise<Config | undefined>,
  read: (range: Range, env: string) => Promise<Evidence>) {
  let calls: number[] = [];
  return async (request: Request) => {
    if (request.method !== 'GET') return reject();
    const key = /^Bearer ([A-Za-z0-9_-]{43,128})$/.exec(request.headers.get('authorization') || '')?.[1];
    const unauthorized = () => reply(401, { error: 'unauthorized' });
    if (!key) return unauthorized();
    try {
      const reader = await config();
      const hash = reader?.keySha256;
      if (!reader?.enabled || !hash || !/^[a-f0-9]{64}$/.test(hash) ||
        !timingSafeEqual(Buffer.from(hash,'hex'),createHash('sha256').update(key).digest())) return unauthorized();
      const now = Date.now();
      calls = calls.filter(t => t > now - 60000);
      if (calls.length >= 20) return reply(429,{ error: 'rate_limited' });
      calls.push(now);
      const range = parseRange(new URL(request.url).searchParams);
      if (!range) return reply(400,{ error: 'invalid_date_range' });
      const data = await read(range,environment);
      return reply(200,socialReport(range,data,reader,environment));
    } catch {
      return reply(503,{ error: 'report_unavailable' });
    }
  };
}
