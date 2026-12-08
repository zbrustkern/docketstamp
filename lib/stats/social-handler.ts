import { createHash, timingSafeEqual } from 'node:crypto';
import { parseRange, socialReport, type Evidence, type Range, type Reader } from './social-report';

export function reportFailure(stage: string, environment: string, started: number, error: unknown) {
  const code = (error as {code?: unknown})?.code;
  const reason = code === 9 || code === 'failed-precondition' ? 'query_precondition' :
    code === 14 || code === 'unavailable' ? 'database_unavailable' :
    error instanceof Error && error.name === 'ReadLimit' ? 'read_budget' : 'report_failed';
  console.error({ component: 'social_stats', stage, environment, reason, durationMs: Date.now() - started });
}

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
    let stage = 'auth';
    const started = Date.now();
    try {
      const reader = await config();
      const hash = reader?.keySha256;
      if (reader?.enabled !== true || !hash || !/^[a-f0-9]{64}$/.test(hash) ||
        !timingSafeEqual(Buffer.from(hash,'hex'),createHash('sha256').update(key).digest())) return unauthorized();
      const now = Date.now();
      calls = calls.filter(t => t > now - 60000);
      if (calls.length >= 20) return reply(429,{ error: 'rate_limited' });
      calls.push(now);
      const range = parseRange(new URL(request.url).searchParams);
      if (!range) return reply(400,{ error: 'invalid_date_range' });
      stage = 'funnel_read';
      const data = await read(range,environment);
      stage = 'aggregate';
      const report = socialReport(range,data,reader,environment);
      if (Object.values(report.coverage.orders.issues).some(Boolean)) {
        console.warn({ component: 'social_stats', environment, stage, reason: 'incomplete_financials',
          counts: report.coverage.orders.issues, durationMs: Date.now() - started });
      }
      return reply(200,report);
    } catch (error) {
      reportFailure(stage,environment,started,error);
      return reply(503,{ error: 'report_unavailable' });
    }
  };
}
