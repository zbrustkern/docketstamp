'use client';

/**
 * DocumentWorkspace: DocuSign-Style Interactive Document Preparation Workspace
 *
 * Implements Section 3 of docs/DOCKETSTAMP_MASTER_BUILD_SPEC.md, Section 4 of DOCKETSTAMP_AGENTIC_EXPANSION.md,
 * and Sprint S4 of docs/DOCKETSTAMP_HOME_REDESIGN_SPRINTS.md:
 * - 3-stage customer progression: 1. Letter details -> 2. Review and sign -> 3. Delivery and payment
 * - Real validation, honest progress counts, and first-invalid-field focus
 * - Session-scoped draft recovery with strict URL prefill precedence
 * - User-edit protection: late hydration never overwrites user edits
 * - Revision-tied signature invalidation and address re-verification invalidation
 * - Preview token clicks focus drawer inputs and open mobile drawer
 * - Verbatim statutory affirmations and UPL disclosures
 */

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { captureCurrentAcquisition } from '@/lib/acquisition-client';
import { useSearchParams } from 'next/navigation';
import {
  NoticeTemplateDefinition,
  MailTierId,
  AddressVerificationStatus,
} from '@/lib/docket/types';
import { DOCKET_PRICING_TIERS, getNoticeBySlug } from '@/lib/docket/notices';
import { interpolateNotice, generateDocketId } from '@/lib/docket/renderer/interpolate';
import { assessPhysicalFit } from '@/lib/docket/renderer/physical-fit';
import { LivePaperSheet } from './LivePaperSheet';
import { GuidedFieldDrawer } from './GuidedFieldDrawer';
import { lookupPostalCodeLocally } from './postal-code-lookup-client';
import { StickyExecutionBar } from './StickyExecutionBar';
import { SaveDraftLink } from './SaveDraftLink';
import { interpolatedNoticeToText } from '@/lib/docket/renderer/notice-preview';
import { CheckoutModal, type LockedPreview } from './CheckoutModal';
import { AgentStagedBanner } from './AgentStagedBanner';
import { savedDraftIssue, useAgentHydration } from '@/hooks/useAgentHydration';
import { useWebMcpTools } from '@/hooks/useWebMcpTools';
import {
  validateNoticeDraft,
  saveNoticeDraft,
  clearNoticeDraft,
  resolveInitialWorkspaceDraft,
  getOrCreateDraftIdentity,
  loadNoticeDraft,
  createDraftId,
  type StoredNoticeDraft,
} from '@/lib/docket/draft-recovery';
import { trackFunnelEvent } from '@/lib/telemetry';
import { EntrySource } from '@/lib/types';
import { useTemplateAvailability } from '@/src/hooks/useTemplateAvailability';
import { evaluateTemplateAvailability, isPublicTemplateEligible, type PublicAvailabilityResponse } from '@/src/lib/docket/template-policy';
import { InlineLocationStep, LetterAvailabilityCheck } from './LetterAvailabilityCheck';
import { drainIgObservations, emitBusinessEvent } from '@/lib/admin-console/measurement/client';
import { useAuth } from '@/context/AuthContext';
import { resolveHistoryNavigation, writeWorkflowHistory, workflowStepFromHistoryState, type WorkspaceWorkflowStep } from '@/lib/docket/workflow-history';
import { isAddressEvidenceCurrent, isCurrentAddressVerificationResponse, type AddressVerificationEvidence, type VerifiedAddressRole } from '@/lib/docket/address-verification-client';
import { addressCheckError, addressVerificationStatusLabel } from '@/lib/docket/address-verification-status';

export interface DocumentWorkspaceProps {
  notice?: NoticeTemplateDefinition;
  slug?: string;
  initialValues?: Record<string, string>;
  initialAvailability?: PublicAvailabilityResponse | null;
}

export const DocumentWorkspace: React.FC<DocumentWorkspaceProps> = ({
  notice: propNotice,
  slug,
  initialAvailability,
  initialValues = {},
}) => {
  // Personal query inputs, session recovery and docket identifiers belong only
  // to this tab. The server page supplies the public facts and requirements.
  const [mounted, setMounted] = useState(false);
  const { user, loading } = useAuth();
  const params = useSearchParams();
  const incomingLink = params?.get('stage') || params?.get('stageId');
  // A new link or account must mount a separate draft. Keep the same instance when
  // history sanitization removes the bearer from the address bar.
  const link = useRef(incomingLink);
  if (incomingLink) link.current = incomingLink;
  useEffect(() => {
    // The inner workspace removes query parameters from history. The layout
    // tracker may still be suspended when the workspace hydrates first.
    try { drainIgObservations(); captureCurrentAcquisition(); } catch { /* Measurement cannot block editing. */ }
    setMounted(true);
  }, []);
  const notice = propNotice || (slug ? getNoticeBySlug(slug) : undefined);

  if (!notice) {
    return (
      <div className="min-h-screen bg-[#0F172A] text-white flex items-center justify-center p-6">
        <div className="text-center max-w-md">
          <h1 className="text-2xl font-bold mb-2">Letter template not found</h1>
          <p className="text-slate-400">We couldn’t load the letter you requested.</p>
        </div>
      </div>
    );
  }

  if (!mounted || (loading && !user)) return null;
  const accountContext = user?.uid || null;
  return <DocumentWorkspaceInner key={JSON.stringify([notice.slug, accountContext, link.current])}
    notice={notice} accountContext={accountContext} initialValues={initialValues} initialAvailability={initialAvailability} />;
};

const DocumentWorkspaceInner: React.FC<{
  notice: NoticeTemplateDefinition;
  accountContext: string | null;
  initialValues?: Record<string, string>;
  initialAvailability?: PublicAvailabilityResponse | null;
}> = ({ notice, accountContext, initialValues = {}, initialAvailability }) => {
  const searchParams = useSearchParams();
  const availabilityState = useTemplateAvailability(initialAvailability);
  const openingLink = !!(searchParams?.get('stage') || searchParams?.get('stageId'));

  // 1. Resolve initial draft values with strict URL prefill precedence
  const [initialResolved] = useState(() => resolveInitialWorkspaceDraft({ notice, initialValues, searchParams, accountContext }));
  const [savedLink, setSavedLink] = useState<StoredNoticeDraft['savedLink']>(() =>
    openingLink ? undefined : loadNoticeDraft(notice.slug, accountContext)?.savedLink);

  const [docketId, setDocketId] = useState(() => initialResolved.userValues.docketId || generateDocketId());
  const [userValues, setUserValues] = useState<Record<string, string>>(() => {
    const values = { ...initialResolved.userValues };
    for (const key of ['consumerResidenceState', 'propertyState']) {
      if (typeof values[key] === 'string') values[key] = values[key].trim().toUpperCase();
    }
    return { ...values, docketId };
  });
  const [activeFieldKey, setActiveFieldKey] = useState<string | null>(null);
  const [isSignatureAdopted, setIsSignatureAdopted] = useState(false);
  const [isAffirmed, setIsAffirmed] = useState(false);
  const [signatureInvalidatedByEdit, setSignatureInvalidatedByEdit] = useState(false);
  const [selectedTier, setSelectedTier] = useState<MailTierId>(initialResolved.selectedTier);
  const tierExplicit = useRef(initialResolved.tierExplicit);
  const [receiptEmail, setReceiptEmail] = useState('');
  const [lockedPreview, setLockedPreview] = useState<LockedPreview | null>(null);
  const [verificationStatus, setVerificationStatus] = useState<AddressVerificationStatus>('unverified');
  const [workflowStep, setWorkflowStep] = useState<WorkspaceWorkflowStep>('details');
  const [draftIdentity, setDraftIdentity] = useState(() =>
    openingLink ? { draftId: createDraftId(), draftRevision: 0 } : getOrCreateDraftIdentity(notice.slug, accountContext));
  const [addressEvidence, setAddressEvidence] = useState<Partial<Record<VerifiedAddressRole, AddressVerificationEvidence>>>({});
  const [addressReview, setAddressReview] = useState<Partial<Record<VerifiedAddressRole, { status: 'idle' | 'checking' | 'verified' | 'suggestion' | 'error'; message?: string; suggested?: Record<string, string>; evidence?: AddressVerificationEvidence; standardizedEvidence?: AddressVerificationEvidence }>>>({});
  const verificationRequestIdsRef = useRef<Record<string, number>>({});
  const historyReadinessRef = useRef({ checkoutReady: false, paymentReady: false });
  const [mobileView, setMobileView] = useState<'document' | 'drawer'>('drawer');
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const hasAutoAdvancedRef = useRef(false);
  const documentPreviewRef = useRef<HTMLElement | null>(null);

  // Track keys edited by user to ensure hydration NEVER overwrites user edits
  const editProgressRef = useRef({ started: '', halfway: '' });
  const userEditedKeysRef = useRef<Set<string>>(new Set());
  const draftRevisionRef = useRef<number>(draftIdentity.draftRevision);
  const [draftRevision, setDraftRevision] = useState(draftRevisionRef.current);

  const transitionWorkflowStep = (step: WorkspaceWorkflowStep, replace = false) => {
    if (!replace && step === workflowStep) return;
    setWorkflowStep(step);
    writeWorkflowHistory(step, replace);
  };

  useEffect(() => {
    const requested = searchParams?.get('workflow');
    const safeInitial = requested === 'review' ? 'review' : 'details';
    setWorkflowStep(safeInitial);
    if (safeInitial === 'review') setMobileView('document');
    writeWorkflowHistory(safeInitial, true);
    const onPopState = (event: PopStateEvent) => {
      const requested = workflowStepFromHistoryState(event.state) || (new URL(window.location.href).searchParams.get('workflow') === 'review' ? 'review' : 'details');
      const step = resolveHistoryNavigation(requested, historyReadinessRef.current);
      setWorkflowStep(step);
      setMobileView(step === 'review' ? 'document' : 'drawer');
      if (step === 'payment' || step === 'delivery') setIsCheckoutOpen(true);
      else setIsCheckoutOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const mailingAddress = (role: VerifiedAddressRole, values: Record<string, string> = userValues) => role === 'sender'
    ? { name: values.senderFullName || '', addressLine1: values.senderAddressLine1 || '', addressLine2: values.senderAddressLine2 || '', city: values.senderCity || '', state: values.senderState || '', zip: values.senderZip || '' }
    : { name: values.recipientFormalName || '', addressLine1: values.recipientAddressLine1 || '', addressLine2: values.recipientAddressLine2 || '', city: values.recipientCity || '', state: values.recipientState || '', zip: values.recipientZip || '' };

  const verifyMailingAddress = async (
    role: VerifiedAddressRole,
    overrideValues?: Record<string, string>,
    overrideRevision?: number
  ) => {
    const requestId = (verificationRequestIdsRef.current[role] || 0) + 1;
    verificationRequestIdsRef.current[role] = requestId;
    const activeValues = overrideValues || userValues;
    const revision = overrideRevision ?? draftRevisionRef.current;
    const address = mailingAddress(role, activeValues);
    setAddressReview((current) => ({ ...current, [role]: { status: 'checking' } }));
    try {
      const response = await fetch('/api/docket/verify-address', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address, role, draftId: draftIdentity.draftId, draftRevision: revision }),
      });
      const result = await response.json();
      if (!isCurrentAddressVerificationResponse({ requestId, currentRequestId: verificationRequestIdsRef.current[role], responseRevision: revision, currentRevision: draftRevisionRef.current })) return;
      if (!response.ok || !result.valid || !result.evidence) {
        const message = addressCheckError(role, response.status, result.code, result.providerMode);
        setAddressReview((current) => ({ ...current, [role]: { status: 'error', message } }));
        return;
      }
      const normalized = result.standardizedAddress;
      const suggested = {
        [role === 'sender' ? 'senderAddressLine1' : 'recipientAddressLine1']: normalized.primary_line || address.addressLine1,
        [role === 'sender' ? 'senderAddressLine2' : 'recipientAddressLine2']: normalized.secondary_line || '',
        [role === 'sender' ? 'senderCity' : 'recipientCity']: normalized.city || address.city,
        [role === 'sender' ? 'senderState' : 'recipientState']: normalized.state || address.state,
        [role === 'sender' ? 'senderZip' : 'recipientZip']: normalized.zip_code_plus_4 ? `${normalized.zip_code}-${normalized.zip_code_plus_4}` : normalized.zip_code || address.zip,
      };
      const alreadyVerified = addressReview[role]?.status === 'verified';
      const changed = Object.entries(suggested).some(([key, value]) => (activeValues[key] || '').trim().toUpperCase() !== value.trim().toUpperCase());
      if (!changed || alreadyVerified) {
        setAddressEvidence((current) => ({ ...current, [role]: result.evidence }));
        setVerificationStatus(result.evidence.payload?.providerMode === 'live_cass' ? 'confirmed' : 'simulated');
        setAddressReview((current) => ({
          ...current,
          [role]: {
            status: 'verified',
            suggested,
            evidence: result.evidence,
          },
        }));
      } else {
        setAddressReview((current) => ({
          ...current,
          [role]: {
            status: 'suggestion',
            suggested,
            evidence: result.evidence,
            standardizedEvidence: result.standardizedEvidence,
          },
        }));
      }
    } catch {
      if (isCurrentAddressVerificationResponse({ requestId, currentRequestId: verificationRequestIdsRef.current[role], responseRevision: revision, currentRevision: draftRevisionRef.current })) {
        setAddressReview((current) => ({ ...current, [role]: { status: 'error', message: addressCheckError(role, 500) } }));
      }
    }
  };

  const acceptAddressReview = (role: VerifiedAddressRole) => {
    const review = addressReview[role];
    if (!review?.evidence || !review.suggested) return;
    if (review.status === 'suggestion') {
      const mergedValues = { ...userValues, ...review.suggested };
      for (const key of Object.keys(review.suggested)) {
        userEditedKeysRef.current.add(key);
      }
      draftRevisionRef.current += 1;
      const nextRev = draftRevisionRef.current;
      historyReadinessRef.current.paymentReady = false;
      setDraftRevision(nextRev);
      setUserValues(mergedValues);
      setIsSignatureAdopted(false);
      setIsAffirmed(false);
      if (isSignatureAdopted) setSignatureInvalidatedByEdit(true);
      const nextEvidence = review.standardizedEvidence;
      const otherRole: VerifiedAddressRole = role === 'sender' ? 'recipient' : 'sender';
      const otherWasVerified = addressReview[otherRole]?.status === 'verified';
      if (nextEvidence && nextEvidence.payload?.draftRevision === nextRev) {
        setAddressEvidence((current) => ({ ...current, [role]: nextEvidence }));
        setVerificationStatus(nextEvidence.payload?.providerMode === 'live_cass' ? 'confirmed' : 'simulated');
        setAddressReview((current) => ({
          ...current,
          [role]: {
            status: 'verified',
            suggested: review.suggested,
            evidence: nextEvidence,
          },
        }));
        if (otherWasVerified) {
          void verifyMailingAddress(otherRole, mergedValues, nextRev);
        }
      } else {
        setAddressEvidence({});
        setAddressReview((current) => ({
          ...current,
          [role]: { status: 'checking' },
        }));
        void verifyMailingAddress(role, mergedValues, nextRev);
      }
      return;
    }
    setAddressEvidence((current) => ({ ...current, [role]: review.evidence }));
    setVerificationStatus(review.evidence.payload.providerMode === 'live_cass' ? 'confirmed' : 'simulated');
    setAddressReview((current) => ({ ...current, [role]: { ...review, status: 'verified' } }));
  };

  // URL ?focus= parameter detection
  useEffect(() => {
    const focusParam = searchParams?.get('focus');
    if (focusParam) {
      setActiveFieldKey(focusParam);
      setMobileView('drawer');
    }
  }, [searchParams]);

  // Hook 1: Agent Hydration (URL parameters + Server-staged draft)
  const hydration = useAgentHydration({
    notice,
    initialValues,
    currentValues: userValues,
    isSignatureAdopted,
    userEditedKeys: userEditedKeysRef.current,
  });

  // Keep only declarations and expiry in tab recovery. The bearer stays in memory.
  useEffect(() => {
    if (!savedLink && hydration.stageReady && hydration.savedLink) setSavedLink(hydration.savedLink);
  }, [hydration.stageReady, hydration.savedLink, savedLink]);

  const availability = availabilityState.data?.templates.find(entry => entry.slug === notice.slug);
  const availabilityDecision = availability ? evaluateTemplateAvailability(availability, userValues) : null;
  const conflict = savedLink && (['consumerResidenceState', 'propertyState'] as const)
    .find(key => savedLink[key] && savedLink[key] !== userValues[key]);
  const stageIssue = savedLink && !(Date.parse(savedLink.expiresAt) > Date.now()) ? savedDraftIssue(410, {})
    : conflict ? savedDraftIssue(409, { code: conflict === 'propertyState' ? 'PROPERTY_STATE_CONFLICT' : 'RESIDENCE_STATE_CONFLICT' })
    : hydration.stageIssue;
  const applyingLink = !!hydration.savedLink && !savedLink;
  const editorReady = !!availabilityDecision?.allowed && !availabilityState.loading && !availabilityState.error &&
    hydration.stageReady && !applyingLink && !stageIssue;
  const wasChecking = useRef(!editorReady);
  const drawerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (editorReady && wasChecking.current && mobileView === 'drawer') {
      drawerRef.current?.focus({ preventScroll: true });
      drawerRef.current?.scrollIntoView({ block: 'start' });
    } else if (!editorReady && !wasChecking.current) {
      document.querySelector('[data-location-check]')?.scrollIntoView({ block: 'start' });
    }
    wasChecking.current = !editorReady;
  }, [editorReady, mobileView]);

  // Safe entrySource computation (§11)
  const entrySource: EntrySource = useMemo(() => {
    const srcParam = searchParams?.get('source');
    if (srcParam === 'home_chooser') return 'home_chooser';
    if (srcParam === 'companies_directory') return 'companies_directory';

    if (typeof document !== 'undefined') {
      const ref = (document.referrer || '').toLowerCase();
      if (ref.includes('/companies')) return 'companies_directory';
      if (ref.endsWith('/') || ref.includes('docketstamp.com/?') || ref.includes('localhost:3000/?')) {
        return 'home_chooser';
      }
    }

    if (hydration.isStaged) {
      return 'staged_draft';
    }

    const hasPrefill =
      Boolean(searchParams?.get('recipientId')) ||
      Array.from(searchParams?.keys() || []).some((k) => k.startsWith('field.'));
    if (hasPrefill) {
      return 'recipient_prefill';
    }

    return 'direct_notice';
  }, [searchParams, hydration.isStaged]);

  // Funnel Event: editor_start on workspace mount
  useEffect(() => {
    emitBusinessEvent({
      eventName: 'workspace_viewed',
      noticeId: notice.slug,
      tier: selectedTier,
      entrySurface: entrySource,
      logicalKey: `workspace:${notice.slug}`,
    });
    trackFunnelEvent({
      eventName: 'editor_start',
      step: 3,
      noticeSlug: notice.slug,
      recipientId: initialResolved.selectedRecipientId || undefined,
      tier: selectedTier,
      entrySource,
      experienceVersion: 'home_v2',
    });
  }, [notice.slug, initialResolved.selectedRecipientId, selectedTier, entrySource]);

  // Synchronize hydrated values when ready without overwriting subsequent user edits
  useEffect(() => {
    if (Object.keys(hydration.hydratedValues).length > 0) {
      const hasNewValues = Object.entries(hydration.hydratedValues).some(([key, value]) =>
        !userEditedKeysRef.current.has(key) &&
        (!userValues[key] || userValues[key].startsWith('[') || hydration.explicitKeys?.includes(key)) &&
        userValues[key] !== value
      );
      if (hasNewValues) {
        draftRevisionRef.current += 1;
        historyReadinessRef.current.paymentReady = false;
        setDraftRevision(draftRevisionRef.current);
        setIsSignatureAdopted(false);
        setIsAffirmed(false);
        setAddressEvidence({});
        setAddressReview({});
      }
      setUserValues((prev) => {
        const next = { ...prev };
        let changed = false;
        for (const [k, v] of Object.entries(hydration.hydratedValues)) {
          if (userEditedKeysRef.current.has(k)) continue;
          if (!next[k] || next[k].startsWith('[') || hydration.explicitKeys?.includes(k)) {
            if (next[k] !== v) { next[k] = v; changed = true; }
          }
        }
        return changed ? next : prev;
      });
    }
  }, [hydration.hydratedValues, hydration.explicitKeys]);

  // Synchronize hydrated tier if provided by query param, stage, or verified recipient
  useEffect(() => {
    if (userEditedKeysRef.current.has('tier')) return;
    const stagedTier = hydration.stagedSource === 'stage' && !hydration.isLoadingStage && !hydration.stageError;
    if (hydration.hydratedTier && (stagedTier || hydration.explicitKeys.includes('tier') || !tierExplicit.current)) {
      if (stagedTier || hydration.explicitKeys.includes('tier')) tierExplicit.current = true;
      if (hydration.hydratedTier !== selectedTier) {
        draftRevisionRef.current += 1; historyReadinessRef.current.paymentReady = false; setDraftRevision(draftRevisionRef.current);
        setIsSignatureAdopted(false); setIsAffirmed(false); setAddressEvidence({}); setAddressReview({});
      }
      setSelectedTier(hydration.hydratedTier);
    }
  }, [hydration.hydratedTier, hydration.explicitKeys, hydration.stagedSource, hydration.isLoadingStage, hydration.stageError]);

  // Deterministic real validation
  const validation = useMemo(() => {
    return validateNoticeDraft(notice, userValues);
  }, [notice, userValues]);

  useEffect(() => {
    const progress = editProgressRef.current;
    if (progress.started !== notice.slug || progress.halfway === notice.slug || validation.totalCount === 0
      || validation.completedCount * 2 < validation.totalCount) return;
    progress.halfway = notice.slug;
    emitBusinessEvent({ eventName: 'draft_half_complete', noticeId: notice.slug, logicalKey: 'halfway:' + notice.slug });
  }, [notice.slug, draftRevision, validation.completedCount, validation.totalCount]);

  useEffect(() => {
    if (!editorReady || !validation.isValid) return;
    emitBusinessEvent({
      eventName: 'details_ready',
      noticeId: notice.slug,
      tier: selectedTier,
      entrySurface: entrySource,
      draftRevision: draftRevisionRef.current,
      logicalKey: `details:${notice.slug}:r${draftRevisionRef.current}`,
    });
  }, [editorReady, validation.isValid, userValues, notice.slug, selectedTier, entrySource]);

  // Session-scoped draft persistence (tab-scoped, no permanent sensitive data in localStorage)
  useEffect(() => {
    if (!editorReady) return;
    saveNoticeDraft(notice.slug, {
      savedLink,
      userValues,
      selectedRecipientId: userValues.bureauEntityId || hydration.explicitRecipientId,
      selectedTier,
      tierExplicit: tierExplicit.current,
      docketId,
      draftId: draftIdentity.draftId,
      draftRevision,
    }, accountContext);
  }, [notice.slug, userValues, selectedTier, docketId, hydration.explicitRecipientId, draftIdentity.draftId, draftRevision, accountContext, editorReady, savedLink]);

  // Move once when a complete entry or prefilling action becomes ready.
  useEffect(() => {
    if (!editorReady || isSignatureAdopted || hasAutoAdvancedRef.current) return;
    if (validation.isValid) {
      hasAutoAdvancedRef.current = true;
      setActiveFieldKey('signature');
    } else if (hydration.isStaged && !userEditedKeysRef.current.size && validation.firstInvalidFieldKey) {
      setActiveFieldKey(validation.firstInvalidFieldKey);
    }
  }, [editorReady, hydration.isStaged, validation.isValid, validation.firstInvalidFieldKey, isSignatureAdopted]);

  // Real-time pure deterministic interpolation
  const interpolatedDoc = useMemo(() => {
    // The public canvas never interpolates a partial, restored or blocked draft.
    if (!editorReady) return interpolateNotice({
      notice, userValues: {}, docketId: 'DRAFT', serviceLevel: selectedTier,
      cassStatus: addressVerificationStatusLabel([]),
    });
    const currentProviderModes = (['sender', 'recipient'] as const).map((role) => {
      const evidence = addressEvidence[role];
      return isAddressEvidenceCurrent({ evidence, draftId: draftIdentity.draftId, draftRevision })
        ? evidence?.payload.providerMode
        : undefined;
    });
    return interpolateNotice({
      notice,
      userValues,
      docketId,
      serviceLevel: selectedTier,
      cassStatus: addressVerificationStatusLabel(currentProviderModes),
    });
  }, [editorReady, notice, userValues, docketId, selectedTier, addressEvidence, draftIdentity.draftId, draftRevision]);
  const physicalFit = useMemo(() => assessPhysicalFit(interpolatedDoc), [interpolatedDoc]);
  historyReadinessRef.current = {
    checkoutReady: editorReady && validation.isValid && physicalFit.fits && isSignatureAdopted && isAddressEvidenceCurrent({ evidence: addressEvidence.sender, draftId: draftIdentity.draftId, draftRevision: draftRevisionRef.current }) && isAddressEvidenceCurrent({ evidence: addressEvidence.recipient, draftId: draftIdentity.draftId, draftRevision: draftRevisionRef.current }),
    paymentReady: editorReady && historyReadinessRef.current.paymentReady,
  };

  const recordFirstEdit = (changes: Record<string, string>) => {
    if (editProgressRef.current.started !== notice.slug && Object.entries(changes).some(([key, value]) =>
      key !== 'consumerResidenceState' && key !== 'propertyState' && userValues[key] !== value)) {
      editProgressRef.current.started = notice.slug;
      emitBusinessEvent({ eventName: 'draft_edit_started', noticeId: notice.slug, logicalKey: 'first-edit:' + notice.slug });
    }
  };

  const handleFieldValueChange = (key: string, value: string) => {
    recordFirstEdit({ [key]: value });
    draftRevisionRef.current += 1;
    historyReadinessRef.current.paymentReady = false;
    setDraftRevision(draftRevisionRef.current);
    userEditedKeysRef.current.add(key);
    setUserValues((prev) => ({
      ...prev,
      [key]: value,
    }));

    // Invalidate signature on any content edit
    if (isSignatureAdopted) {
      setIsSignatureAdopted(false);
      setSignatureInvalidatedByEdit(true);
    }
    setIsAffirmed(false);

    // Evidence is bound to this complete draft revision, so any material edit makes it stale.
    setVerificationStatus('unverified');
    setAddressEvidence({});
    setAddressReview({});

    if (key === 'consumerResidenceState' || key === 'propertyState') {
      historyReadinessRef.current.checkoutReady = false;
      setLockedPreview(null);
      setIsCheckoutOpen(false);
      setActiveFieldKey(null);
      setMobileView('drawer');
      transitionWorkflowStep('details');
    }
  };

  const handleTierChange = (tier: MailTierId) => {
    tierExplicit.current = true;
    userEditedKeysRef.current.add('tier');
    historyReadinessRef.current.paymentReady = false;
    setSelectedTier(tier);
  };

  const recommendTier = (tier: MailTierId) => {
    if (!tierExplicit.current && !hydration.stageId) setSelectedTier(tier);
  };

  useWebMcpTools({
    notice,
    currentValues: userValues,
    canEdit: !isCheckoutOpen && !applyingLink && !availabilityState.error && !availabilityState.loading &&
      ((hydration.stageReady && !stageIssue) || stageIssue?.kind === 'location'),
    missingStageLocations: stageIssue?.requiredFields,
    canPreview: editorReady,
    savedLink: hydration.savedLink || savedLink,
    stageIssue: stageIssue?.kind || (hydration.isLoadingStage || applyingLink ? 'loading' : undefined),
    getPreview: () => lockedPreview ? { previewKind: 'frozen', ...lockedPreview } : {
      previewKind: 'draft',
      previewText: interpolatedNoticeToText(interpolatedDoc, { signatureAdopted: isSignatureAdopted }),
      tier: selectedTier,
      totalCents: DOCKET_PRICING_TIERS[selectedTier].priceCents,
    },
    getStatus: () => {
      const cassStatus = Object.fromEntries((['sender', 'recipient'] as const).map(role => {
        const evidence = addressEvidence[role];
        const verified = evidence?.payload.role === role && isAddressEvidenceCurrent({ evidence, draftId: draftIdentity.draftId, draftRevision });
        const status = addressReview[role]?.status;
        if (status === 'checking' || status === 'suggestion' || status === 'error') return [role, status];
        if (verified) return [role, evidence.payload.providerMode === 'live_cass' ? 'verified' : 'simulated'];
        return [role, status === 'verified' ? 'expired' : status || 'unverified'];
      }));
      const missingRequiredFields = validation.missingOrInvalidFields.filter(key => !userValues[key]?.trim());
      const invalidFields = Object.fromEntries(Object.entries(validation.fieldErrors).filter(([key]) => !missingRequiredFields.includes(key)));
      let nextAction = 'confirm_document';
      if (hydration.isLoadingStage || hydration.stageError) nextAction = hydration.stageError ? 'retry_draft' : 'loading_draft';
      else if (!validation.isValid) nextAction = 'complete_fields';
      else if (!physicalFit.fits) nextAction = 'shorten_letter';
      else if (!isSignatureAdopted || !isAffirmed) nextAction = 'review_and_sign';
      else if (!receiptEmail) nextAction = 'enter_receipt_email';
      else if (!lockedPreview) nextAction = Object.values(cassStatus).includes('suggestion') ? 'review_address' : 'verify_and_lock';
      else if (workflowStep === 'payment') nextAction = 'payment';
      return { missingRequiredFields, invalidFields, cassStatus, nextAction, tier: selectedTier };
    },
    onUpdateValues: fields => {
      recordFirstEdit(fields);
      setLockedPreview(null);
      historyReadinessRef.current.checkoutReady = false;
      draftRevisionRef.current += 1;
      historyReadinessRef.current.paymentReady = false;
      setDraftRevision(draftRevisionRef.current);
      for (const key of Object.keys(fields)) userEditedKeysRef.current.add(key);
      if (isSignatureAdopted) setSignatureInvalidatedByEdit(true);
      setIsSignatureAdopted(false);
      setIsAffirmed(false);
      setAddressEvidence({});
      setAddressReview({});
      setVerificationStatus('unverified');
      setUserValues(previous => ({ ...previous, ...fields }));
      setMobileView('drawer');
      hasAutoAdvancedRef.current = false;
    },
    onSelectTier: handleTierChange,
    onRecommendTier: recommendTier,
    onReceiptEmailChange: setReceiptEmail,
  });

  const focusLocation = () => {
    setMobileView('drawer');
    requestAnimationFrame(() => {
      const fields = Array.from(drawerRef.current?.querySelectorAll<HTMLSelectElement>('[data-location-check] select') ?? []);
      (fields.find(field => !field.value) ?? fields[0])?.focus();
    });
  };

  const handleNextRequiredField = () => {
    if (!editorReady) return focusLocation();
    if (!validation.isValid) {
      if (validation.firstInvalidFieldKey) {
        setActiveFieldKey(validation.firstInvalidFieldKey);
        setMobileView('drawer');
      }
    } else if (!isSignatureAdopted) {
      setActiveFieldKey('signature');
      setMobileView('drawer');
      const sigEl = document.getElementById('signature-adoption-control');
      if (sigEl) {
        sigEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      const sigInput = document.querySelector('[data-testid="signature-input"]') as HTMLInputElement;
      if (sigInput) {
        sigInput.focus();
      }
    } else {
      transitionWorkflowStep('delivery');
      setIsCheckoutOpen(true);
    }
  };

  // A completed signature is not consent to start checkout. The explicit review
  // action must reveal the final letter first, especially on mobile where the
  // paper sheet is otherwise hidden by the input drawer.
  const handleReviewLetter = () => {
    transitionWorkflowStep('review');
    setMobileView('document');
    requestAnimationFrame(() => {
      documentPreviewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const handleAdoptSignature = (signerName: string) => {
    emitBusinessEvent({
      eventName: 'signature_adopted',
      noticeId: notice.slug,
      tier: selectedTier,
      entrySurface: entrySource,
      draftRevision: draftRevisionRef.current,
      logicalKey: `signature:${notice.slug}:r${draftRevisionRef.current}`,
    });
    if ((userValues.senderFullName || '') !== signerName) {
      draftRevisionRef.current += 1;
      setDraftRevision(draftRevisionRef.current);
      setAddressEvidence({});
      setAddressReview({});
    }
    const nextValues = (userValues.senderFullName || '') === signerName
      ? userValues
      : { ...userValues, senderFullName: signerName };
    const nextValidation = validateNoticeDraft(notice, nextValues);
    setIsSignatureAdopted(true);
    setIsAffirmed(true);
    setSignatureInvalidatedByEdit(false);
    setUserValues((prev) => ({ ...prev, senderFullName: signerName }));

    if (nextValidation.isValid) {
      transitionWorkflowStep('delivery');
      setIsCheckoutOpen(true);
    } else if (nextValidation.firstInvalidFieldKey) {
      setMobileView('drawer');
      setActiveFieldKey(nextValidation.firstInvalidFieldKey);
    }
  };

  const handleAffirmationChange = (affirmed: boolean) => {
    setIsAffirmed(affirmed);
    if (!affirmed) {
      setIsSignatureAdopted(false);
    }
  };

  // Funnel Event: editor_complete when all required fields are valid and signature is adopted
  useEffect(() => {
    if (validation.isValid && isSignatureAdopted) {
      trackFunnelEvent({
        eventName: 'editor_complete',
        step: 4,
        noticeSlug: notice.slug,
        draftRevision: draftRevisionRef.current,
        tier: selectedTier,
        entrySource,
        experienceVersion: 'home_v2',
      });
    }
  }, [validation.isValid, isSignatureAdopted, notice.slug, selectedTier, entrySource]);

  const handleTokenClick = (fieldKey: string) => {
    if (!editorReady) return focusLocation();
    let targetKey = fieldKey;
    if (fieldKey === 'senderFullAddress') {
      targetKey = 'senderAddressLine1';
    } else if (fieldKey === 'recipientFullAddress') {
      targetKey = 'recipientAddressLine1';
    }
    setActiveFieldKey(targetKey);
    setMobileView('drawer');
  };

  const handleJumpToNextAction = () => {
    if (validation.isValid && !isSignatureAdopted) {
      setActiveFieldKey('signature');
      setMobileView('drawer');
    } else if (validation.firstInvalidFieldKey) {
      setActiveFieldKey(validation.firstInvalidFieldKey);
      setMobileView('drawer');
    } else {
      handleNextRequiredField();
    }
  };

  const handleResetDraft = () => {
    clearNoticeDraft(notice.slug, accountContext);
    const freshIdentity = getOrCreateDraftIdentity(notice.slug, accountContext);
    setDraftIdentity(freshIdentity);
    draftRevisionRef.current = freshIdentity.draftRevision;
    setDraftRevision(freshIdentity.draftRevision);
    userEditedKeysRef.current.clear();
    setIsSignatureAdopted(false);
    setIsAffirmed(false);
    setSignatureInvalidatedByEdit(false);
    setVerificationStatus('unverified');
    const freshDocketId = generateDocketId();
    setUserValues({ docketId: freshDocketId });
    setSavedLink(undefined);
    setDocketId(freshDocketId);
    setSelectedTier(notice.recommendedTier);
    tierExplicit.current = false;
    verificationRequestIdsRef.current.sender = (verificationRequestIdsRef.current.sender || 0) + 1;
    verificationRequestIdsRef.current.recipient = (verificationRequestIdsRef.current.recipient || 0) + 1;
    historyReadinessRef.current = { checkoutReady: false, paymentReady: false };
    setIsCheckoutOpen(false);
    setMobileView('drawer');
    transitionWorkflowStep('details', true);
    hasAutoAdvancedRef.current = false;
    setReceiptEmail('');
    setLockedPreview(null);
    setAddressEvidence({});
    setAddressReview({});
    hydration.startFresh();
    setActiveFieldKey(null);
  };

  const locationStep = !editorReady && availability && isPublicTemplateEligible(availability) &&
    !availabilityState.loading && !availabilityState.error && hydration.stageReady && !applyingLink && !stageIssue &&
    availabilityDecision && ['LOCATION_REQUIRED', 'LOCATION_UNAVAILABLE', 'INVALID_LOCATION'].includes(availabilityDecision.code)
    ? <InlineLocationStep availability={availability} decision={availabilityDecision}
        values={userValues} onChange={handleFieldValueChange} />
    : null;
  if (!editorReady && !locationStep) {
    return <LetterAvailabilityCheck
      notice={notice} availability={availability} decision={availabilityDecision}
      values={userValues} onChange={handleFieldValueChange}
      loading={availabilityState.loading || applyingLink || (hydration.isLoadingStage && !stageIssue)}
      error={availabilityState.error} stageIssue={stageIssue}
      retry={() => { availabilityState.refresh(); if (hydration.stageError) hydration.retryStageLoad(); }}
      restore={conflict && stageIssue?.kind === 'conflict'
        ? () => handleFieldValueChange(conflict, savedLink![conflict]!) : undefined}
      startFresh={handleResetDraft}
    />;
  }

  return (
    <div data-testid="letter-workspace" className="min-h-screen bg-[#0F172A] text-slate-100 flex flex-col font-sans selection:bg-sky-500 selection:text-white">
      {/* Sticky Execution Bar */}
      <StickyExecutionBar
        choosingLocation={!!locationStep}
        completedFieldsCount={editorReady ? validation.completedCount : 0}
        totalFieldsCount={validation.totalCount}
        isSignatureAdopted={editorReady && isSignatureAdopted}
        isValid={editorReady && validation.isValid}
        onNextRequiredField={handleNextRequiredField}
        onProceedToCheckout={() => { transitionWorkflowStep('delivery'); setIsCheckoutOpen(true); }}
        mobileView={mobileView}
        onToggleMobileView={() =>
          setMobileView((prev) => (prev === 'document' ? 'drawer' : 'document'))
        }
        docketId={editorReady ? docketId : 'DRAFT'}
      />

      {editorReady && <SaveDraftLink notice={notice} values={userValues} tier={selectedTier} />}

      {/* Main Workspace Area */}
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden relative">
        {/* Left/Center Canvas: Elevated 8.5x11 Live Paper Sheet */}
        <main
          data-testid="letter-canvas" ref={documentPreviewRef}
          className={`flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10 flex justify-center items-start bg-[#0F172A] ${
            mobileView === 'drawer' ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="w-full max-w-[850px] transition-all duration-200">
            {/* Pre-Staged Agent Banner */}
            {editorReady && hydration.isStaged && (
              <div className="mb-4">
                <AgentStagedBanner
                  isStaged={hydration.isStaged}
                  stageId={hydration.stageId}
                  stagedSource={hydration.stagedSource}
                  preStagedFieldCount={validation.completedCount}
                  remainingActionCount={validation.missingOrInvalidFields.length + (isSignatureAdopted ? 0 : 1)}
                  isReadyForSignature={validation.isValid && !isSignatureAdopted}
                  isLoadingStage={hydration.isLoadingStage}
                  stageError={hydration.stageError}
                  onJumpToNextAction={handleJumpToNextAction}
                  onRetryStageLoad={hydration.retryStageLoad}
                  onStartFresh={handleResetDraft}
                />
              </div>
            )}

            {/* Desktop Helper Banner */}
            <div className="mb-4 flex items-center justify-between text-xs font-mono text-slate-400 bg-slate-900/80 px-4 py-2.5 rounded border border-slate-800">
              <span className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" />
                {editorReady ? 'Select an amber field to edit it.' : 'Letter preview · Choose your location to fill in the letter.'}
              </span>
              <span className="hidden lg:inline text-slate-500">
                8.5 × 11 notice preview
              </span>
            </div>

            {/* Live Paper Sheet Preview */}
            <LivePaperSheet
              doc={interpolatedDoc}
              onTokenClick={handleTokenClick}
              activeFieldKey={activeFieldKey}
              isSignatureAdopted={editorReady && isSignatureAdopted}
              selectedTier={selectedTier}
              verificationStatus={editorReady ? verificationStatus : 'unverified'}
            />
          </div>
        </main>

        {/* Right Sidebar: Guided Field Drawer */}
        <aside ref={drawerRef} tabIndex={-1} aria-label="Letter details"
          className={`scroll-mt-16 w-full md:w-[460px] md:min-w-[420px] h-[calc(100vh-57px)] md:sticky md:top-[57px] flex-shrink-0 ${
            mobileView === 'document' ? 'hidden md:flex' : 'flex'
          }`}
        >
          <GuidedFieldDrawer
            locationStep={locationStep}
            onRecommendTier={recommendTier}
            notice={notice}
            userValues={editorReady ? userValues : {}}
            onChange={handleFieldValueChange}
            activeFieldKey={activeFieldKey}
            onFieldFocus={(key) => setActiveFieldKey(key)}
            isSignatureAdopted={editorReady && isSignatureAdopted}
            isAffirmed={isAffirmed}
            onAffirmationChange={handleAffirmationChange}
            signatureInvalidatedByEdit={signatureInvalidatedByEdit}
            validation={validation}
            onAdoptSignature={handleAdoptSignature}
            onNextRequiredField={handleNextRequiredField}
            onReviewLetter={handleReviewLetter}
            onCompleteDrawer={() => { transitionWorkflowStep('delivery'); setIsCheckoutOpen(true); }}
            onResetDraft={handleResetDraft}
            showResidence={availability?.requiresResidence}
            postalCodeLookup={lookupPostalCodeLocally}
            addressReview={addressReview}
            addressEvidence={addressEvidence}
            draftId={draftIdentity.draftId}
            draftRevision={draftRevision}
            onVerifyAddress={verifyMailingAddress}
            onAcceptAddressReview={acceptAddressReview}
          />
        </aside>
      </div>

      {/* Checkout Modal */}
      {editorReady && <CheckoutModal
        isOpen={isCheckoutOpen}
        receiptEmail={receiptEmail}
        onReceiptEmailChange={setReceiptEmail}
        onLockedPreviewChange={setLockedPreview}
        onClose={() => { setIsCheckoutOpen(false); transitionWorkflowStep('review'); }}
        onWorkflowStepChange={(step) => { if (step === 'payment') historyReadinessRef.current.paymentReady = true; transitionWorkflowStep(step); }}
        workflowStep={workflowStep}
        draftId={draftIdentity.draftId}
        addressVerificationEvidence={addressEvidence}
        onAvailabilityRefresh={availabilityState.refresh}
        doc={interpolatedDoc}
        selectedTier={selectedTier}
        onSelectTier={handleTierChange}
        userValues={userValues}
        isSignatureAdopted={editorReady && isSignatureAdopted}
        isAffirmed={isAffirmed}
        entrySource={entrySource}
        draftRevision={draftRevision}
        onUpdateAddressEvidence={(updated) => setAddressEvidence((prev) => ({ ...prev, ...updated }))}
        onApplyFieldValues={(updates) => {
          for (const key of Object.keys(updates)) userEditedKeysRef.current.add(key);
          const nextRev = draftRevisionRef.current + 1;
          draftRevisionRef.current = nextRev;
          setDraftRevision(nextRev);
          setUserValues((prev) => ({ ...prev, ...updates }));
          return nextRev;
        }}
        onFocusField={(fieldKey) => {
          setIsCheckoutOpen(false);
          transitionWorkflowStep('details');
          setActiveFieldKey(fieldKey);
          setMobileView('drawer');
        }}
      />}
    </div>
  );
};
