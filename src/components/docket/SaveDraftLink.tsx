'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { MailTierId, NoticeTemplateDefinition } from '@/lib/docket/types';
import { normalizeDraftValues } from '@/lib/docket/renderer/notice-preview';

type SaveDraftLinkProps = {
  notice: NoticeTemplateDefinition;
  values: Record<string, string>;
  tier: MailTierId;
};

export function SaveDraftLink({ notice, values, tier }: SaveDraftLinkProps) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [manualLink, setManualLink] = useState('');
  const request = useRef<AbortController | null>(null);
  const savedLink = useRef('');

  useEffect(() => {
    savedLink.current = '';
    setMessage('');
    setManualLink('');
    setPending(false);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [notice, values, tier]);

  async function save() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setManualLink('');
    setMessage('');
    try {
      if (!savedLink.current) {
        const normalized = normalizeDraftValues(notice, values);
        const fieldValues = Object.fromEntries(Object.entries(normalized).filter(([, value]) => value));
        const response = await fetch('/api/docket/stage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          signal: controller.signal,
          body: JSON.stringify({
            noticeSlug: notice.slug,
            fieldValues,
            recipientId: fieldValues.bureauEntityId || undefined,
            recommendedTier: tier,
          }),
        });
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok || !result.reviewUrl) {
          setMessage(response.status === 400 ? 'Check the entered fields before saving. You can leave missing details blank.' :
            'Unable to save this draft. Your entries are still here. Try again.');
          return;
        }
        const url = new URL(result.reviewUrl);
        if (url.pathname !== '/notices/' + notice.slug || !/^DS-STAGE-[A-F0-9]{32}$/.test(url.searchParams.get('stage') || '')) {
          throw new Error('Invalid review link');
        }
        // Keep the link on the origin where this draft was saved, including staging.
        savedLink.current = window.location.origin + url.pathname + '?stage=' + url.searchParams.get('stage');
      }
      try {
        await navigator.clipboard.writeText(savedLink.current);
        if (!controller.signal.aborted) setMessage('Private review link copied. Anyone with it can open this draft for seven days.');
      } catch {
        if (controller.signal.aborted) return;
        setManualLink(savedLink.current);
        setMessage('Copy the private link below. Anyone with it can open this draft for seven days.');
      }
    } catch {
      if (!controller.signal.aborted) setMessage('Unable to save this draft. Please try again.');
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPending(false);
      }
    }
  }

  return (
    <div className="border-b border-slate-800 bg-slate-900 px-4 py-2 text-sm text-slate-200">
      <button type="button" disabled={pending} onClick={save}
        className="min-h-9 font-semibold text-sky-300 underline underline-offset-4 hover:text-sky-100 disabled:opacity-60">
        {pending ? 'Saving…' : 'Save draft & copy review link'}
      </button>
      <span className="ml-3 text-xs text-slate-300" role="status">{message}</span>
      {manualLink && <label className="block">Private review link
        <input readOnly value={manualLink} onFocus={event => event.target.select()}
          className="block w-full rounded border border-slate-500 bg-slate-950 p-2" />
      </label>}
    </div>
  );
}
