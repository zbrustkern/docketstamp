/** Configured public origin only: never trust Host or forwarded headers for bearer links. */
export function publicOrigin(): string {
  const url = new URL(process.env.NEXT_PUBLIC_APP_URL || 'https://docketstamp.com');
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || (!url.hostname.includes('.') || /\.(localhost|local|internal)$/.test(url.hostname)) || /^0\.|^127\.|^10\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\./.test(url.hostname) || url.hostname.includes(':')) {
    throw new Error('A public HTTPS NEXT_PUBLIC_APP_URL origin is required.');
  }
  return url.origin;
}
