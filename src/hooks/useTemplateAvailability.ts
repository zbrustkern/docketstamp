'use client';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { PublicAvailabilityResponse } from '@/src/lib/docket/template-policy';
import { fetchTemplateAvailability } from '@/src/lib/docket/availability-client';

/** No persistent client cache: each new preparation surface reads current policy. */
export function useTemplateAvailability(initialAvailability?: PublicAvailabilityResponse | null) {
  const pathname = usePathname();
  const [data, setData] = useState<PublicAvailabilityResponse | null>(initialAvailability ?? null);
  const [error, setError] = useState<string | null>(initialAvailability === null ? 'We couldn’t check letter availability. Please try again.' : null);
  const [loading, setLoading] = useState(initialAvailability === undefined);
  const [attempt, setAttempt] = useState(0);
  const refresh = useCallback(() => { setLoading(true); setAttempt(value => value + 1); }, []);
  useEffect(() => {
    const onFocus = () => setAttempt(value => value + 1);
    window.addEventListener('focus', onFocus);
    window.addEventListener('popstate', onFocus);
    window.addEventListener('docketstamp:policy-changed', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('popstate', onFocus);
      window.removeEventListener('docketstamp:policy-changed', onFocus);
    };
  }, [refresh]);
  useEffect(() => {
    const controller = new AbortController();
    setError(null);
    fetchTemplateAvailability(fetch, controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch(() => {
      if (!controller.signal.aborted) { setData(null); setError('We couldn’t check letter availability. Please try again.'); }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [attempt, pathname]);
  return { data, error, loading, refresh };
}
