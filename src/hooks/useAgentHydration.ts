'use client';

/**
 * useAgentHydration Hook
 *
 * Implements Section 4.1 & 4.2 of docs/DOCKETSTAMP_AGENTIC_EXPANSION.md:
 * - Reads URL parameters using next/navigation (useSearchParams) with fallback to window.location.search
 * - Supports two hydration sources:
 *   a. Server-staged draft (?stage=DS-STAGE-XXXXXX) via GET /api/docket/stage/[stageId]
 *   b. Direct URL query params (?recipientId=..., ?tier=..., ?field.<key>=..., ?<fieldKey>=...)
 * - Combines server-staged values and direct query param overrides deterministically
 * - Computes missing required fields, first unfilled field, and signature-readiness
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  NoticeTemplateDefinition,
  MailTierId,
  PostalAddress,
  DocketAddress,
} from '@/lib/docket/types';
import { getNoticeBySlug } from '@/lib/docket/notices';
import { supportedDraftFields } from '@/lib/docket/renderer/notice-preview';
import { getVerifiedRecipientById } from '@/lib/docket/data/verified-recipients';
import { resolveHydratedStageId, sanitizeWorkflowLocation, stagePolicyKey } from '@/lib/docket/workflow-history';
import { GEOGRAPHIC_AVAILABILITY_MESSAGE } from '@/lib/docket/template-policy';
import type { StoredNoticeDraft } from '@/lib/docket/draft-recovery';
import { getGuidedFieldsInVisualOrder } from '@/components/docket/address-intake';

export interface UseAgentHydrationOptions {
  notice: NoticeTemplateDefinition;
  initialValues?: Record<string, string>;
  currentValues?: Record<string, string>;
  isSignatureAdopted?: boolean;
  userEditedKeys?: Set<string>;
}

export type StageIssue = {
  kind: 'location' | 'conflict' | 'blocked' | 'expired' | 'missing' | 'retry';
  message: string;
  requiredFields?: string[];
};

/** Never display arbitrary response bodies, capability URLs or personal fields. */
export function savedDraftIssue(status: number, data: { code?: string; error?: string; details?: { requiredFields?: unknown } }): StageIssue {
  if (status === 409) return {
    kind: 'conflict',
    message: (data.code === 'PROPERTY_STATE_CONFLICT' ? 'The rental property state' : 'The state of residence') +
      ' differs from the saved draft. Start a new draft to change it. Your original link and its expiration date stay the same.',
  };
  if (status === 410) return { kind: 'expired', message: 'This review link has expired. Start a new draft to continue.' };
  if (status === 404) return { kind: 'missing', message: 'We couldn’t find this draft. Check that you opened the full link.' };
  if (status === 403) {
    if (data.code === 'LOCATION_REQUIRED' || data.code === 'INVALID_LOCATION') {
      const fields = data.details?.requiredFields;
      return { kind: 'location', message: 'Confirm the missing location details to open your saved draft.',
        requiredFields: Array.isArray(fields) ? fields.filter(key => key === 'consumerResidenceState' || key === 'propertyState') : [] };
    }
    return { kind: 'blocked', message: data.code === 'LOCATION_UNAVAILABLE'
      ? (data.error === GEOGRAPHIC_AVAILABILITY_MESSAGE ? GEOGRAPHIC_AVAILABILITY_MESSAGE : 'This letter is unavailable for the location in this saved draft.')
      : 'This letter is currently unavailable. Your saved draft hasn’t changed.' };
  }
  return { kind: 'retry', message: 'We couldn’t check your saved draft. Try again to continue.' };
}

export interface UseAgentHydrationResult {
  isStaged: boolean;
  stagedSource: 'stage' | 'url_params' | null;
  stageId: string | null;
  hydratedValues: Record<string, string>;
  hydratedTier: MailTierId | null;
  explicitKeys: string[];
  explicitRecipientId: string | null;
  missingRequiredKeys: string[];
  firstUnfilledKey: string | null;
  shouldJumpToSignature: boolean;
  isLoadingStage: boolean;
  stageError: string | null;
  stageIssue: StageIssue | null;
  stageReady: boolean;
  savedLink?: StoredNoticeDraft['savedLink'];
  retryStageLoad: () => void;
  startFresh: () => void;
}

const VALID_TIERS: Set<MailTierId> = new Set([
  'first_class',
  'certified',
  'certified_return_receipt',
]);

function isValidTier(val: unknown): val is MailTierId {
  return typeof val === 'string' && VALID_TIERS.has(val as MailTierId);
}

function isValueFilled(val: unknown): boolean {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (trimmed.length === 0) return false;
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) return false;
  return true;
}

function extractAddressFields(
  addr: Partial<PostalAddress | DocketAddress> | Record<string, any> | undefined | null
): Record<string, string> {
  if (!addr || typeof addr !== 'object') return {};
  const a = addr as Record<string, any>;
  const res: Record<string, string> = {};

  const name = a.name || a.senderFullName || a.recipientFormalName || a.formalRecipientLine || a.company;
  if (name && typeof name === 'string') res.name = name;

  const line1 = a.addressLine1 || a.address_line1 || a.street;
  if (line1 && typeof line1 === 'string') res.addressLine1 = line1;

  const line2 = a.addressLine2 || a.address_line2;
  if (line2 && typeof line2 === 'string') res.addressLine2 = line2;

  const city = a.city || a.address_city;
  if (city && typeof city === 'string') res.city = city;

  const state = a.state || a.address_state;
  if (state && typeof state === 'string') res.state = state;

  const zip = a.zip || a.address_zip || a.postalCode;
  if (zip && typeof zip === 'string') res.zip = zip;

  return res;
}

export function useAgentHydration({
  notice,
  initialValues = {},
  currentValues = {},
  isSignatureAdopted = false,
  userEditedKeys,
}: UseAgentHydrationOptions): UseAgentHydrationResult {
  const nextSearchParams = useSearchParams();

  const [failure, setFailure] = useState<{ key: string; issue: StageIssue } | null>(null);
  const [isStageDismissed, setIsStageDismissed] = useState(false);
  const [fetchCount, setFetchCount] = useState(0);
  const [serverStageData, setServerStageData] = useState<{
    requestKey: string;
    approvedKey: string;
    savedLink: StoredNoticeDraft['savedLink'];
    fieldValues: Record<string, string>;
    tier: MailTierId | null;
  } | null>(null);
  const [retainedStageId, setRetainedStageId] = useState<string | null>(null);


  // Helper to safely get all query entries from searchParams or window fallback
  const queryMap = useMemo<Map<string, string>>(() => {
    const map = new Map<string, string>();

    // 1. Next.js searchParams (if available)
    if (nextSearchParams) {
      nextSearchParams.forEach((value, key) => {
        map.set(key, value);
      });
    }

    // 2. Safe browser fallback if searchParams was empty but window.location has query
    if (map.size === 0 && typeof window !== 'undefined' && window.location.search) {
      try {
        const raw = window.location.search.replace(/^\?/, '');
        const usp = new URLSearchParams(raw);
        usp.forEach((value, key) => {
          map.set(key, value);
        });
      } catch {
        // Safe fallback
      }
    }

    return map;
  }, [nextSearchParams]);

  // Stage ID detection (nullified if user chose to start fresh)
  const activeStageId = useMemo<string | null>(() => {
    return resolveHydratedStageId(queryMap.get('stage') || queryMap.get('stageId') || null, retainedStageId, isStageDismissed);
  }, [isStageDismissed, queryMap, retainedStageId]);

  const retryStageLoad = useCallback(() => {
    setFailure(null);
    setFetchCount((c) => c + 1);
  }, []);

  const startFresh = useCallback(() => {
    setIsStageDismissed(true);
    setRetainedStageId(null);
    setFailure(null);
    setServerStageData(null);
    sanitizeWorkflowLocation();
  }, []);

  // Direct URL query param values extraction
  const urlParamExtraction = useMemo(() => {
    const values: Record<string, string> = {};
    const explicitKeys: string[] = [];
    let explicitRecipientId: string | null = null;
    let tier: MailTierId | null = null;
    let hasDirectParams = false;

    // 1. Recipient ID lookup (?recipientId=leg_wth)
    if (isStageDismissed) return { values, tier, hasDirectParams, explicitKeys, explicitRecipientId };
    const recipientId = queryMap.get('recipientId') || queryMap.get('recipient');
    if (recipientId) {
      hasDirectParams = true;
      explicitRecipientId = recipientId;
      explicitKeys.push('recipientId');
      const rec = getVerifiedRecipientById(recipientId);
      if (rec) {
        values.recipientFormalName = rec.formalRecipientLine || rec.brandName;
        values.recipientAddressLine1 = rec.addressLine1;
        values.recipientAddressLine2 = rec.addressLine2 || '';
        values.recipientCity = rec.city;
        values.recipientState = rec.state;
        values.recipientZip = rec.zip;
        explicitKeys.push(
          'recipientFormalName',
          'recipientAddressLine1',
          'recipientCity',
          'recipientState',
          'recipientZip'
        );
        if (notice.slug.includes('credit-bureau') || rec.category === 'credit_bureau') {
          values.bureauEntityId = rec.id;
          explicitKeys.push('bureauEntityId');
        }
        if (rec.recommendedTier && isValidTier(rec.recommendedTier)) {
          tier = rec.recommendedTier;
        }
      }
    }

    // 2. Mail tier (?tier=certified_return_receipt)
    const rawTier = queryMap.get('tier') || queryMap.get('serviceLevel');
    if (rawTier && isValidTier(rawTier)) {
      tier = rawTier;
      hasDirectParams = true;
      explicitKeys.push('tier');
    }

    // 3. Field parameters (?field.<key>=<val> or direct notice field keys)
    const noticeFieldKeys = supportedDraftFields(notice);

    queryMap.forEach((val, key) => {
      if (!val) return;

      // a. Dot notation (?field.productOrServiceName=...)
      if (key.startsWith('field.')) {
        const fieldKey = key.slice(6);
        if (noticeFieldKeys.has(fieldKey)) {
          values[fieldKey] = val;
          hasDirectParams = true;
          explicitKeys.push(fieldKey);
        }
      } else if (noticeFieldKeys.has(key)) {
        // b. Direct key match (?productOrServiceName=...)
        values[key] = val;
        hasDirectParams = true;
        explicitKeys.push(key);
      }
    });

    for (const key of ['consumerResidenceState', 'propertyState']) {
      if (values[key]) values[key] = values[key].trim().toUpperCase();
    }
    return { values, tier, hasDirectParams, explicitKeys, explicitRecipientId };
  }, [queryMap, notice, isStageDismissed]);

  // Match both the initiating and approved keys. Installing the returned declarations
  // must not trigger a second request. Any other edit closes access synchronously.
  const fetchKey = activeStageId ? stagePolicyKey(activeStageId, notice.slug, currentValues) : null;
  const matchingStage = serverStageData && (serverStageData.requestKey === fetchKey || serverStageData.approvedKey === fetchKey)
    ? serverStageData : null;
  const stageIssue = failure?.key === fetchKey ? failure.issue : null;
  const stageError = stageIssue?.message ?? null;
  const stageReady = !activeStageId || matchingStage?.approvedKey === fetchKey;
  const isLoadingStage = !stageReady && !stageIssue;

  useEffect(() => {
    if (!activeStageId || !fetchKey || matchingStage) return;
    const controller = new AbortController();
    const { signal } = controller;
    setRetainedStageId(activeStageId);
    setFailure(null);
    setServerStageData(null);

    async function fetchStagedDraft(stageId: string, requestKey: string) {
      try {
        const nexus = new URLSearchParams();
        for (const key of ['consumerResidenceState', 'propertyState']) {
          if (currentValues[key]) nexus.set(key, currentValues[key]);
        }
        const res = await fetch(`/api/docket/stage/${encodeURIComponent(stageId)}${nexus.size ? `?${nexus}` : ''}`, { cache: 'no-store', signal });
        const data = await res.json();
        if (signal.aborted) return;
        if (!res.ok) {
          setFailure({ key: requestKey, issue: savedDraftIssue(res.status, data || {}) });
          return;
        }

        // Support both direct structure and wrapped draft/payload structures
        const payload = data.draft || data.payload || data.data || data;
        if (payload.stageId !== stageId || getNoticeBySlug(payload.noticeSlug)?.slug !== notice.slug) {
          setFailure({ key: requestKey, issue: { kind: 'missing', message: 'This draft does not match the letter. Open the original review link.' } });
          return;
        }
        const fieldValues: Record<string, string> = {
          ...(payload.fieldValues || {}),
        };

        // Recipient resolution
        const stageRecipientId = payload.recipientId || data.recipientId;
        if (stageRecipientId) {
          const rec = getVerifiedRecipientById(stageRecipientId);
          if (rec) {
            fieldValues.recipientFormalName = rec.formalRecipientLine || rec.brandName;
            fieldValues.recipientAddressLine1 = rec.addressLine1;
            fieldValues.recipientAddressLine2 = rec.addressLine2 || '';
            fieldValues.recipientCity = rec.city;
            fieldValues.recipientState = rec.state;
            fieldValues.recipientZip = rec.zip;
            if (notice.slug.includes('credit-bureau') || rec.category === 'credit_bureau') {
              fieldValues.bureauEntityId = rec.id;
            }
          }
        }

        // Custom recipient address
        const customRec = extractAddressFields(payload.customRecipient || data.customRecipient);
        if (customRec.name && !fieldValues.recipientFormalName) fieldValues.recipientFormalName = customRec.name;
        if (customRec.addressLine1 && !fieldValues.recipientAddressLine1) fieldValues.recipientAddressLine1 = customRec.addressLine1;
        if (customRec.addressLine2 && !fieldValues.recipientAddressLine2) fieldValues.recipientAddressLine2 = customRec.addressLine2;
        if (customRec.city && !fieldValues.recipientCity) fieldValues.recipientCity = customRec.city;
        if (customRec.state && !fieldValues.recipientState) fieldValues.recipientState = customRec.state;
        if (customRec.zip && !fieldValues.recipientZip) fieldValues.recipientZip = customRec.zip;

        // Sender address
        const sender = extractAddressFields(payload.sender || data.sender);
        if (sender.name && !fieldValues.senderFullName) fieldValues.senderFullName = sender.name;
        if (sender.addressLine1 && !fieldValues.senderAddressLine1) fieldValues.senderAddressLine1 = sender.addressLine1;
        if (sender.addressLine2 && !fieldValues.senderAddressLine2) fieldValues.senderAddressLine2 = sender.addressLine2;
        if (sender.city && !fieldValues.senderCity) fieldValues.senderCity = sender.city;
        if (sender.state && !fieldValues.senderState) fieldValues.senderState = sender.state;
        if (sender.zip && !fieldValues.senderZip) fieldValues.senderZip = sender.zip;

        // Tier resolution
        let stageTier: MailTierId | null = null;
        const rawTier = payload.recommendedTier || payload.tier || data.recommendedTier || data.tier;
        if (rawTier && isValidTier(rawTier)) {
          stageTier = rawTier;
        }

        setServerStageData({
          requestKey,
          approvedKey: stagePolicyKey(stageId, notice.slug, fieldValues),
          savedLink: { consumerResidenceState: fieldValues.consumerResidenceState, propertyState: fieldValues.propertyState, expiresAt: payload.expiresAt },
          fieldValues,
          tier: stageTier,
        });
      } catch {
        if (!signal.aborted) setFailure({ key: requestKey, issue: savedDraftIssue(503, {}) });
      }
    }

    void fetchStagedDraft(activeStageId, fetchKey);
    return () => controller.abort();
  }, [activeStageId, notice, fetchKey, fetchCount, matchingStage]);

  // Combine hydration layers:
  // Initial -> Server Stage -> Direct URL Query Params (Query params take top priority)
  const hydratedValues = useMemo<Record<string, string>>(() => {
    if (activeStageId && !matchingStage) return {};
    return { ...matchingStage?.fieldValues, ...urlParamExtraction.values };
  }, [activeStageId, matchingStage, urlParamExtraction.values]);

  const hydratedTier = useMemo<MailTierId | null>(() => {
    if (urlParamExtraction.explicitKeys.includes('tier')) return urlParamExtraction.tier;
    return matchingStage?.tier || urlParamExtraction.tier;
  }, [urlParamExtraction, matchingStage]);

  // Staged Source computation
  const stagedSource = useMemo<'stage' | 'url_params' | null>(() => {
    if (activeStageId) {
      return 'stage';
    }
    if (urlParamExtraction.hasDirectParams || Object.keys(urlParamExtraction.values).length > 0) {
      return 'url_params';
    }
    return null;
  }, [activeStageId, urlParamExtraction]);

  const isStaged = stagedSource !== null;

  // Compute Missing Required Keys, First Unfilled Key & Signature Readiness
  const { missingRequiredKeys, firstUnfilledKey, shouldJumpToSignature } = useMemo(() => {
    const effectiveValues = {
      ...initialValues,
      ...hydratedValues,
      ...currentValues,
    };

    if (userEditedKeys && userEditedKeys.size > 0) {
      userEditedKeys.forEach((key) => {
        if (currentValues[key] !== undefined) {
          effectiveValues[key] = currentValues[key];
        }
      });
    }

    const missingKeys: string[] = [];
    let firstEmpty: string | null = null;

    for (const field of getGuidedFieldsInVisualOrder(notice)) {
      const val = effectiveValues[field.key];
      if (!isValueFilled(val)) {
        missingKeys.push(field.key);
        if (!firstEmpty) {
          firstEmpty = field.key;
        }
      }
    }

    const allNoticeFieldsFilled = missingKeys.length === 0;
    const jumpToSig = allNoticeFieldsFilled && !isSignatureAdopted;

    return {
      missingRequiredKeys: missingKeys,
      firstUnfilledKey: firstEmpty,
      shouldJumpToSignature: jumpToSig,
    };
  }, [notice.fields, initialValues, hydratedValues, currentValues, isSignatureAdopted, userEditedKeys]);

  return {
    isStaged,
    stagedSource,
    stageId: activeStageId,
    hydratedValues,
    hydratedTier,
    explicitKeys: urlParamExtraction.explicitKeys,
    explicitRecipientId: urlParamExtraction.explicitRecipientId,
    missingRequiredKeys,
    firstUnfilledKey,
    shouldJumpToSignature,
    isLoadingStage,
    stageError,
    stageIssue,
    stageReady,
    savedLink: matchingStage?.savedLink,
    retryStageLoad,
    startFresh,
  };
}
