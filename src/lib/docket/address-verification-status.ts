import type { AddressProviderMode, VerifiedAddressRole } from './address-verification-client';

/**
 * Return honest preparation-record wording only when both mailing addresses
 * have current evidence. Staging/local modes are never presented as USPS CASS.
 */
export function addressVerificationStatusLabel(providerModes: Array<AddressProviderMode | undefined>): string {
  if (providerModes.length !== 2 || providerModes.some((mode) => !mode)) {
    return 'ADDRESS VERIFICATION NOT CONFIRMED';
  }
  if (providerModes.every((mode) => mode === 'live_cass')) return 'USPS CASS VERIFIED';
  if (providerModes.some((mode) => mode === 'staging_mock_cass')) return 'ADDRESS CHECK SIMULATED (STAGING)';
  if (providerModes.some((mode) => mode === 'local_mock')) return 'ADDRESS CHECK SIMULATED (LOCAL)';
  return 'ADDRESS VERIFICATION NOT CONFIRMED';
}

/** Inline checks describe one address. Only the two-address result belongs on the letter. */
export function addressCheckMessage(role: VerifiedAddressRole, status: 'verified' | 'suggestion' | 'error', mode?: AddressProviderMode): string {
  const name = role === 'sender' ? 'Sender' : 'Recipient';
  const simulation = mode === 'staging_mock_cass' ? 'Simulated check (staging)' : mode === 'local_mock' ? 'Simulated check (local)' : '';
  if (status === 'verified') {
    if (simulation) return `${name} address — ${simulation}. No live address check was performed.`;
    if (mode === 'live_cass') return `${name} address verified with USPS CASS.`;
    return `${name} address verification is unconfirmed. Check the address again.`;
  }
  if (status === 'suggestion') {
    const source = simulation || (mode === 'live_cass' ? 'USPS CASS address check' : 'Address check');
    return `${source} suggested a change to the ${role} address. Review it before continuing.`;
  }
  return `${simulation ? simulation + '. ' : ''}We couldn’t verify the ${role} address. Check the street, unit, city, state and ZIP code.`;
}

export function addressCheckError(role: VerifiedAddressRole, status: number, code?: string, mode?: AddressProviderMode): string {
  if (status === 429) return `Too many address checks. Try the ${role} address again later.`;
  if (status >= 500) return `Address checking is temporarily unavailable. Retry the ${role} address before checkout.`;
  if (code === 'CONFLICT_OF_INTEREST_FITNESS_EXCLUSION') return 'DocketStamp does not support fitness or health club notices.';
  return addressCheckMessage(role, 'error', mode);
}
