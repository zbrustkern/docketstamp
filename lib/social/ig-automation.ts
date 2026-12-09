import { isIgEvent } from './ig-contract';

// A proxy can replace the user agent before ingestion. Send only a negative
// signal on hub telemetry. It cannot establish a visitor or authorize any action.
export const igAutomationHeader = 'x-ds-ig-automation';
export function automatedAgent(userAgent: string) {
  return /bot|crawler|spider|googlebot|bingbot|yandex|baidu|slurp|duckduckgo|semrush|ahrefs|lighthouse|headless|facebookexternalhit|whatsapp|twitterbot|pingdom|uptimerobot/i.test(userAgent);
}
export function isHubTelemetry(eventName: string, acquisition: unknown) {
  const snapshot = acquisition as {currentSession?: {social?: {landing?: string}}} | undefined;
  return isIgEvent(eventName) || snapshot?.currentSession?.social?.landing === '/ig';
}
