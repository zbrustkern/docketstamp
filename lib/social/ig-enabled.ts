export function igEnabled(env: string) {
  return env === 'local' || (env === 'staging' || env === 'production') && process.env.IG_HUB_DISABLED !== 'true';
}
