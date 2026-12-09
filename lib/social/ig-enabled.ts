// Production requires a separate, explicit release decision.
export function igEnabled(env: string) {
  return env === 'local' || env === 'staging' && process.env.IG_HUB_DISABLED !== 'true';
}
