// Pure validation runs before the operator CLI initializes the Admin SDK.
export function assertRollbackTarget(environment: string, project: string, runtime: Record<string, string | undefined> = process.env) {
  const production = environment === 'production';
  const expected = production ? 'docketstamp' : 'docketstamp-staging';
  const origin = production ? 'https://docketstamp.com' : 'https://staging.docketstamp.com';
  if ((!production && environment !== 'staging') || project !== expected ||
      runtime.ENVIRONMENT !== environment || runtime.FIREBASE_PROJECT_ID !== expected ||
      (production && runtime.NODE_ENV !== 'production') ||
      ['GOOGLE_CLOUD_PROJECT','GCLOUD_PROJECT','NEXT_PUBLIC_FIREBASE_PROJECT_ID'].some(k => runtime[k] && runtime[k] !== expected) ||
      (runtime.NEXT_PUBLIC_ENVIRONMENT && runtime.NEXT_PUBLIC_ENVIRONMENT !== environment) ||
      runtime.FIRESTORE_EMULATOR_HOST || runtime.FIREBASE_CONFIG ||
      (runtime.NEXT_PUBLIC_APP_URL && new URL(runtime.NEXT_PUBLIC_APP_URL).origin !== origin)) {
    throw new Error('rollback_target_rejected');
  }
}
