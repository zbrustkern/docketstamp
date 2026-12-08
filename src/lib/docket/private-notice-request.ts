/** Only non-personal navigation choices may appear on an indexable editor URL. */
const PUBLIC_QUERY_KEYS = new Set(['tier', 'recipientId', 'recipient', 'focus', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']);
export function isPrivateNoticeQuery(params: URLSearchParams | Record<string, string | string[] | undefined>): boolean {
  const keys = params instanceof URLSearchParams ? [...params.keys()] : Object.keys(params);
  return keys.some(key => !PUBLIC_QUERY_KEYS.has(key));
}
export const PRIVATE_RESPONSE_HEADERS = {
  'Cache-Control': 'private, no-store, max-age=0',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
} as const;
