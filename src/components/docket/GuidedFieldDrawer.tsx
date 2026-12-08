'use client';

/**
 * GuidedFieldDrawer: Interactive Customer Field Drawer
 *
 * Implements Sprint S4 requirements conforming to Sections 7.4, 7.5, and 7.6 of
 * docs/DOCKETSTAMP_HOME_CONVERSION_DESIGN_SPEC.md:
 * - Customer-facing display title alongside formal document title
 * - Customer-friendly 3-stage progression indicator:
 *   1. Letter details -> 2. Review and sign -> 3. Delivery and payment
 * - Plain section labels:
 *   "Your details", "Recipient details", "Letter details", "Review and sign"
 * - Visible "Reset draft" action to clear session draft
 * - Inline field validation messages and input highlight on blur / primary action
 * - Focus and scroll to first invalid field or signature adoption control (#signature-adoption-control)
 * - Revision-tied signature invalidation banner ("Letter details changed — please review your updated letter and re-adopt your signature.")
 * - Verbatim statutory affirmation and UPL disclosures
 * - Primary action reads "Choose delivery and pay" when valid and signed
 */

import React, { useState, useEffect, useId, useRef } from 'react';
import Link from 'next/link';
import {
  MailTierId,
  NoticeTemplateDefinition,
  NoticeFieldConfig,
  VerifiedRecipientEntry,
} from '@/lib/docket/types';
import { STATE_STATUTES, getStateStatute } from '@/lib/docket/data/state-statutes';
import {
  searchVerifiedRecipients,
} from '@/lib/docket/data/verified-recipients';
import { assertNonFitnessEntity, isFitnessEntity } from '@/lib/docket/guardrails';
import { getChooserLetterBySlug, getVerifiedRecipientById, isRecipientCompatibleWithLetter } from '@/lib/docket/chooser-routing';
import { DraftValidationResult } from '@/lib/docket/draft-recovery';
import { parseCurrencyToCents } from '@/lib/docket/input-validation';
import { PostalAddressFields } from './PostalAddressFields';
import type { AddressPart, PostalCodeLookup } from './address-intake';

function formatCurrencyOnBlur(value: string): string {
  const cents = parseCurrencyToCents(value);
  if (cents === null) return value;
  const safeCents = Math.max(0, Math.round(cents));
  const dollars = Math.floor(safeCents / 100);
  const remainder = safeCents % 100;
  const formattedDollars = dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `$${formattedDollars}.${remainder.toString().padStart(2, '0')}`;
}

export interface GuidedFieldDrawerProps {
  notice: NoticeTemplateDefinition;
  userValues: Record<string, string>;
  onChange: (key: string, value: string) => void;
  activeFieldKey: string | null;
  onFieldFocus: (key: string) => void;
  isSignatureAdopted: boolean;
  isAffirmed: boolean;
  onAffirmationChange: (affirmed: boolean) => void;
  signatureInvalidatedByEdit?: boolean;
  validation: DraftValidationResult;
  onAdoptSignature: (signerName: string) => void;
  onNextRequiredField: () => void;
  onReviewLetter: () => void;
  onCompleteDrawer: () => void;
  onResetDraft: () => void;
  postalCodeLookup?: PostalCodeLookup;
  addressReview?: Partial<Record<'sender' | 'recipient', {
    status: 'idle' | 'checking' | 'verified' | 'suggestion' | 'error';
    message?: string;
    suggested?: Record<string, string>;
    evidence?: unknown;
  }>>;
  addressEvidence?: Partial<Record<'sender' | 'recipient', unknown>>;
  onVerifyAddress?: (role: 'sender' | 'recipient') => void;
  onRecommendTier?: (tier: MailTierId) => void;
  onAcceptAddressReview?: (role: 'sender' | 'recipient') => void;
}

export const GuidedFieldDrawer: React.FC<GuidedFieldDrawerProps> = ({
  notice,
  userValues,
  onChange,
  activeFieldKey,
  onFieldFocus,
  isSignatureAdopted,
  isAffirmed,
  onAffirmationChange,
  signatureInvalidatedByEdit = false,
  validation,
  onAdoptSignature,
  onNextRequiredField,
  onReviewLetter,
  onCompleteDrawer,
  onResetDraft,
  postalCodeLookup,
  addressReview,
  addressEvidence,
  onVerifyAddress,
  onAcceptAddressReview,
  onRecommendTier,
}) => {
  const id = useId();
  const [recipientSearchQuery, setRecipientSearchQuery] = useState('');
  const senderName = userValues.senderFullName || userValues.tenantFullName || '';
  // Follow current draft/hydration values until the signer deliberately edits the default.
  const [signatureOverride, setSignatureOverride] = useState<string | null>(null);
  const signatureInput = signatureOverride ?? senderName;
  const signatureMatches = Boolean(signatureInput.trim()) && signatureInput.trim() === senderName.trim();
  const [fitnessWarning, setFitnessWarning] = useState<string | null>(null);
  const [touchedFields, setTouchedFields] = useState<Set<string>>(() => new Set());
  const [showAllErrors, setShowAllErrors] = useState(false);

  const inputRefs = useRef<Record<string, HTMLElement | null>>({});
  const drawerRef = useRef<HTMLDivElement>(null);
  const focusField = (key: string) => {
    const element = inputRefs.current[key] || drawerRef.current?.querySelector<HTMLElement>(
      `input[data-field-key="${CSS.escape(key)}"], select[data-field-key="${CSS.escape(key)}"], textarea[data-field-key="${CSS.escape(key)}"]`
    );
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const displayTitle = getChooserLetterBySlug(notice.slug)?.displayTitle || notice.title;

  // Determine current progression stage
  const currentStage = !validation.isValid
    ? 1
    : !isSignatureAdopted
    ? 2
    : 3;

  // Paper tags, keyboard navigation and error recovery all focus actual controls.
  useEffect(() => {
    if (activeFieldKey) {
      setTouchedFields(current => new Set(current).add(activeFieldKey));
      focusField(activeFieldKey);
    }
  }, [activeFieldKey]);

  const isRoleAddressReady = (role: 'sender' | 'recipient') => {
    const keys = [role === 'sender' ? 'senderFullName' : 'recipientFormalName', `${role}AddressLine1`, `${role}City`, `${role}State`, `${role}Zip`];
    return keys.every((k) => (userValues[k] ?? '').trim().length > 0 && !validation.fieldErrors[k]);
  };

  const renderInlineAddressCheck = (role: 'sender' | 'recipient') => {
    if (!onVerifyAddress) return null;
    const isReady = isRoleAddressReady(role);
    const review = addressReview?.[role];
    const evidence = addressEvidence?.[role];
    const hasEvidence = Boolean(evidence);

    const isChecking = review?.status === 'checking';
    const isVerified = hasEvidence && review?.status === 'verified';
    const statusId = `${id}-${role}-cass-status`;
    const addressLines = (values: Record<string, string>) => [
      values[role === 'sender' ? 'senderFullName' : 'recipientFormalName'],
      values[`${role}AddressLine1`], values[`${role}AddressLine2`],
      [values[`${role}City`], values[`${role}State`], values[`${role}Zip`]].filter(Boolean).join(' '),
    ].filter(Boolean).join('\n');
    const buttonLabel = isChecking
      ? 'Checking USPS…'
      : isVerified
      ? 'Recheck address'
      : `Verify ${role} address`;

    return (
      <div aria-busy={isChecking} className="mt-3 p-3 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-400">
            USPS CASS Address Check
          </span>
          <button
            type="button"
            onClick={() => onVerifyAddress(role)}
            disabled={isChecking || !isReady}
            aria-describedby={statusId}
            className={`px-2.5 py-1 rounded text-[11px] font-mono font-semibold transition flex items-center gap-1 ${
              isVerified
                ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/80'
                : isChecking
                ? 'bg-sky-950 text-sky-400 border border-sky-800 opacity-80 cursor-wait'
                : isReady
                ? 'bg-sky-900/60 hover:bg-sky-800 text-sky-200 border border-sky-700/60 cursor-pointer'
                : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed opacity-60'
            }`}
          >
            {buttonLabel}
          </button>
        </div>

        <p id={statusId} role={review?.status === 'error' ? 'alert' : 'status'} aria-live={review?.status === 'error' ? 'assertive' : 'polite'}
          className={`text-xs leading-relaxed ${review?.status === 'error' ? 'text-rose-400' : 'text-slate-300'}`}>
          {review?.message || (isChecking ? 'Checking address…' : isVerified ? 'Address verified.' : isReady ? 'Verify this mailing address before continuing.' : 'Complete the name, street, city, state and ZIP to verify this address.')}
        </p>
        {review?.status === 'suggestion' && review.suggested && (
          <div className="space-y-3 border-t border-slate-800 pt-3">
            <p className="text-xs text-amber-300">Review the {role} address change, including the unit or suite.</p>
            <dl className="space-y-2 text-xs">
              <div><dt className="font-semibold text-slate-300">Entered address</dt><dd className="whitespace-pre-line break-words text-slate-400">{addressLines(userValues)}</dd></div>
              <div><dt className="font-semibold text-slate-300">Suggested address</dt><dd className="whitespace-pre-line break-words text-white">{addressLines({ ...userValues, ...review.suggested })}</dd></div>
            </dl>
            <div className="flex flex-wrap gap-2">
              {onAcceptAddressReview && <button type="button" onClick={() => onAcceptAddressReview(role)}
                className="rounded bg-amber-700 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-600">
                Accept suggested {role} address
              </button>}
              <button type="button" onClick={() => { onFieldFocus(`${role}AddressLine1`); focusField(`${role}AddressLine1`); }}
                className="rounded border border-slate-600 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800">
                Edit {role} address
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const markTouched = (key: string) => {
    setTouchedFields((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  const addressErrorFor = (key: string) =>
    showAllErrors || touchedFields.has(key) ? validation.fieldErrors[key] : undefined;

  // Handle smart recipient selection for corporate / bureau notices
  const handleSelectVerifiedRecipient = (recipient: VerifiedRecipientEntry) => {
    if (!isRecipientCompatibleWithLetter(recipient.id, notice.slug)) return;
    try {
      assertNonFitnessEntity(recipient.brandName);
      setFitnessWarning(null);
    } catch {
      setFitnessWarning(
        'DocketStamp does not prepare or mail gym, health club, or fitness studio cancellation letters (NAICS 713940).'
      );
      return;
    }

    onChange('recipientFormalName', recipient.formalRecipientLine || recipient.brandName);
    onChange('recipientAddressLine1', recipient.addressLine1);
    onChange('recipientAddressLine2', recipient.address?.address_line2 || '');
    onChange('recipientCity', recipient.city);
    onChange('recipientState', recipient.state);
    onChange('recipientZip', recipient.zip);
    if (notice.recipientMode === 'verified_credit_bureau') {
      onChange('bureauEntityId', recipient.id);
    }
    onRecommendTier?.(recipient.recommendedTier);
  };

  // Handle state change for statutory security deposit
  const handleStateChange = (stateCode: string) => {
    onChange('propertyState', stateCode);
    if (!notice.usesStateStatuteLookup) {
      // Preserve the property location without showing or storing a derived legal deadline.
      onChange('statuteCitation', '');
      onChange('statuteDeadline', '');
      return;
    }
    const statute = getStateStatute(stateCode);
    if (statute) {
      onChange('statuteCitation', statute.statuteCitation);
      onChange('statuteDeadline', statute.returnDeadlineLabel);
    }
  };

  const handlePrimaryActionClick = () => {
    if (!validation.isValid) {
      setShowAllErrors(true);
      onNextRequiredField();
      if (validation.firstInvalidFieldKey) focusField(validation.firstInvalidFieldKey);
    } else if (!isSignatureAdopted) {
      onNextRequiredField();
    } else {
      onCompleteDrawer();
    }
  };

  // Tenant property location is separate from sender and recipient mail routes.
  const isTenantNotice = notice.category === 'tenant';
  const propertyAddressField = isTenantNotice
    ? notice.fields.find((field) =>
        ['leasedPremisesAddress', 'vacatedPremisesAddress'].includes(field.key)
      )
    : undefined;
  const propertyStateField = isTenantNotice
    ? notice.fields.find((field) => field.key === 'propertyState')
    : undefined;

  // Group fields into sections
  const recipientFields = notice.fields.filter((f) => f.stepGroup === 'recipient');
  const detailFields = notice.fields.filter(
    (f) =>
      (f.stepGroup === 'instrument_details' || !['recipient', 'sender'].includes(f.stepGroup)) &&
      f.key !== propertyAddressField?.key &&
      f.key !== propertyStateField?.key
  );
  const senderFields = notice.fields.filter((f) => f.stepGroup === 'sender');

  const filteredRecipients = notice.recipientMode.startsWith('verified')
    ? searchVerifiedRecipients(recipientSearchQuery).filter((recipient) => isRecipientCompatibleWithLetter(recipient.id, notice.slug))
    : [];

  return (
    <div
      className="min-w-0 [&_button]:min-h-11 [&_button]:focus-visible:outline [&_button]:focus-visible:outline-2 [&_button]:focus-visible:outline-offset-2 [&_button]:focus-visible:outline-sky-400 [&_a]:focus-visible:outline [&_a]:focus-visible:outline-2 [&_a]:focus-visible:outline-sky-400 bg-slate-900 border-l border-slate-800 text-white flex flex-col h-full w-full max-w-full md:max-w-[460px] shadow-2xl relative"
      ref={drawerRef}
      data-testid="guided-field-drawer"
    >
      {/* Drawer Header */}
      <div className="p-4 sm:p-5 border-b border-slate-800 bg-slate-950/90 relative z-20 backdrop-blur-md">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[11px] font-mono uppercase tracking-wider text-sky-400 font-bold">
            Letter Preparation
          </span>
          <button
            type="button"
            onClick={() => {
              setSignatureOverride(null);
              setTouchedFields(new Set());
              setShowAllErrors(false);
              setRecipientSearchQuery('');
              setFitnessWarning(null);
              onResetDraft();
            }}
            className="text-[11px] text-slate-400 hover:text-rose-400 transition underline font-mono"
            title="Clear all saved draft details"
          >
            Reset draft
          </button>
        </div>

        <h2 className="text-base sm:text-lg font-bold text-slate-100 leading-snug">
          {displayTitle}
        </h2>
        {displayTitle !== notice.title && (
          <p className="text-xs text-slate-400 mt-0.5 font-mono truncate">
            {notice.title}
          </p>
        )}
        <p className="text-xs text-slate-400 mt-1 leading-relaxed line-clamp-2">
          {notice.shortDescription}
        </p>

        {/* 3-Stage Progression Indicator */}
        <nav aria-label="Letter preparation stages" className="mt-3 pt-3 border-t border-slate-800">
          <ol className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
            <li
              aria-current={currentStage === 1 ? 'step' : undefined}
              className={`flex items-center gap-1.5 ${
                currentStage === 1
                  ? 'text-sky-400 font-bold'
                  : currentStage > 1
                  ? 'text-emerald-400 font-medium'
                  : 'text-slate-500'
              }`}
            >
              <span
                className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold ${
                  currentStage === 1
                    ? 'bg-sky-500/20 text-sky-400 border border-sky-500/40'
                    : currentStage > 1
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-slate-800 text-slate-500'
                }`}
              >
                {currentStage > 1 ? '✓' : '1'}
              </span>
              <span>1. Letter details</span>
            </li>
            <li
              aria-current={currentStage === 2 ? 'step' : undefined}
              className={`flex items-center gap-1.5 ${
                currentStage === 2
                  ? 'text-sky-400 font-bold'
                  : currentStage > 2
                  ? 'text-emerald-400 font-medium'
                  : 'text-slate-500'
              }`}
            >
              <span
                className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold ${
                  currentStage === 2
                    ? 'bg-sky-500/20 text-sky-400 border border-sky-500/40'
                    : currentStage > 2
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-slate-800 text-slate-500'
                }`}
              >
                {currentStage > 2 ? '✓' : '2'}
              </span>
              <span>2. Review & sign</span>
            </li>
            <li
              aria-current={currentStage === 3 ? 'step' : undefined}
              className={`flex items-center gap-1.5 ${
                currentStage === 3
                  ? 'text-emerald-400 font-bold'
                  : 'text-slate-500'
              }`}
            >
              <span
                className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold ${
                  currentStage === 3
                    ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                    : 'bg-slate-800 text-slate-500'
                }`}
              >
                3
              </span>
              <span>3. Delivery</span>
            </li>
          </ol>
        </nav>
      </div>

      {/* Drawer Scrollable Body */}
      <div className="min-h-0 flex-1 overflow-y-auto scroll-pt-4 scroll-pb-32 p-4 sm:p-6 space-y-8 pb-32">
        {isTenantNotice && propertyAddressField && (
          <section className="space-y-4" data-testid="rental-property-section">
            <div className="border-b border-slate-800 pb-2">
              <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300 flex items-center">
                <span className="w-5 h-5 rounded-full bg-slate-800 text-sky-400 inline-flex items-center justify-center mr-2 text-[10px]">1</span>
                Rental property address
              </h3>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
                Enter the rental location for this notice. It is separate from your sender mailing address and the recipient&apos;s delivery destination.
              </p>
            </div>
            <PostalAddressFields
              role="rentalProperty"
              values={userValues}
              propertyAddressKey={propertyAddressField.key}
              primaryField={propertyAddressField}
              stateField={propertyStateField}
              activeFieldKey={activeFieldKey}
              onFieldFocus={onFieldFocus}
              onFieldBlur={markTouched}
              errorFor={addressErrorFor}
              postalCodeLookup={postalCodeLookup}
              onChange={onChange}
              onPartChange={(part: AddressPart, key, value) => {
                if (part === 'state') handleStateChange(value);
                else onChange(key, value);
              }}
            />
            {propertyStateField && userValues[propertyStateField.key] && (
              <div className="bg-slate-950/60 border border-slate-700 p-2.5 rounded text-[11px] text-slate-300 space-y-1">
                <div>
                  This is the rental property location. It is separate from your residence and mailing addresses.
                </div>
                {notice.usesStateStatuteLookup ? (
                  <>
                    <div className="font-mono"><strong>STATUTE:</strong> {getStateStatute(userValues[propertyStateField.key])?.statuteCitation}</div>
                    <div className="font-mono"><strong>DEADLINE:</strong> {getStateStatute(userValues[propertyStateField.key])?.returnDeadlineLabel}</div>
                    <div className="text-[10px] text-slate-400">{getStateStatute(userValues[propertyStateField.key])?.statutoryNuance}</div>
                  </>
                ) : (
                  <div className="text-[10px] text-slate-400">
                    The form uses this only to identify the property location; it does not calculate legal eligibility or a deadline.
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* SECTION 1: SENDER (Your details) */}
        <div className="space-y-4">
          <div className="border-b border-slate-800 pb-2 flex flex-wrap gap-2 items-center justify-between">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300 flex items-center">
              <span className="w-5 h-5 rounded-full bg-slate-800 text-sky-400 inline-flex items-center justify-center mr-2 text-[10px]">
                {isTenantNotice ? '2' : '1'}
              </span>
              Your details
            </h3>
            <span className="text-[10px] text-slate-400 font-mono">Sender & Return Address</span>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-400">
            This is the sender&apos;s mailing and USPS return address. It may differ from the rental property and from a forwarding address.
          </p>

          {senderFields.map((field) => (
            <FieldInputRow
              key={field.key}
              field={field}
              value={userValues[field.key] || ''}
              isActive={activeFieldKey === field.key}
              error={
                showAllErrors || touchedFields.has(field.key)
                  ? validation.fieldErrors[field.key]
                  : undefined
              }
              onChange={(val) => {
                onChange(field.key, val);
              }}
              onFocus={() => onFieldFocus(field.key)}
              onBlur={() => markTouched(field.key)}
              inputRef={(el) => (inputRefs.current[field.key] = el)}
            />
          ))}

          <PostalAddressFields
            role="senderMailing"
            values={userValues}
            activeFieldKey={activeFieldKey}
            onFieldFocus={onFieldFocus}
            onFieldBlur={markTouched}
            errorFor={addressErrorFor}
            postalCodeLookup={postalCodeLookup}
            onChange={onChange}
          />
          {renderInlineAddressCheck('sender')}
        </div>

        {/* SECTION 2: RECIPIENT (Recipient details) */}
        <div className="space-y-4">
          <div className="border-b border-slate-800 pb-2 flex flex-wrap gap-2 items-center justify-between">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300 flex items-center">
              <span className="w-5 h-5 rounded-full bg-slate-800 text-sky-400 inline-flex items-center justify-center mr-2 text-[10px]">
                {isTenantNotice ? '3' : '2'}
              </span>
              Recipient details
            </h3>
            <span className="text-[10px] text-slate-400 font-mono">Destination Address</span>
          </div>

          {/* Institutional Recipient Selector for verified notices */}
          {notice.recipientMode.startsWith('verified') && notice.recipientMode !== 'verified_credit_bureau' && (
            <div className="bg-slate-950/60 p-3.5 rounded border border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-sky-400 font-bold">
                  Company directory
                </span>
              </div>
              <div id={`${id}-recipient-directory`} className="space-y-2">
                <label htmlFor={`${id}-recipient-search`} className="block text-xs text-slate-300">Search company directory (optional)</label>
                <input
                  id={`${id}-recipient-search`}
                  name="recipientSearch"
                  autoComplete="off"
                  type="search"
                  placeholder="Search verified corporate recipient (e.g. Equifax, ADT, Xfinity)..."
                  value={recipientSearchQuery}
                  onChange={(e) => setRecipientSearchQuery(e.target.value)}
                  className="min-w-0 min-h-11 w-full bg-slate-900 border border-slate-700 rounded px-3 py-2 text-base text-white focus:outline-none focus:ring-2 focus:ring-sky-500 placeholder-slate-500"
                />
                <div className="space-y-1.5">
                  {filteredRecipients.map((rec) => (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => handleSelectVerifiedRecipient(rec)}
                      aria-pressed={userValues.recipientFormalName === rec.formalRecipientLine && userValues.recipientAddressLine1 === rec.addressLine1 && userValues.recipientZip === rec.zip}
                      className={`min-w-0 w-full text-left p-2 rounded text-xs transition border flex flex-wrap gap-2 justify-between items-center ${
                        userValues.recipientFormalName === rec.formalRecipientLine && userValues.recipientAddressLine1 === rec.addressLine1 && userValues.recipientZip === rec.zip
                          ? 'bg-sky-950/80 border-sky-600 text-white'
                          : 'bg-slate-900/80 border-slate-800 hover:bg-slate-800 text-slate-300'
                      }`}
                    >
                      <div>
                        <div className="font-bold text-slate-100">{rec.brandName}</div>
                        <div className="text-[10px] text-slate-400 break-words">
                          {rec.formalRecipientLine} &bull; {rec.city}, {rec.state}
                        </div>
                      </div>
                      <span className="text-[9px] bg-slate-800 px-1.5 py-0.5 rounded text-sky-400 font-mono">
                        VERIFIED
                      </span>
                    </button>
                  ))}
                </div>
                <p role="status" className="text-xs text-slate-400">{filteredRecipients.length} matching recipients. You can also enter the destination below.</p>
              </div>
            </div>
          )}

          {/* Fitness Warning Banner */}
          {fitnessWarning && (
            <div role="alert" className="bg-rose-950/80 border border-rose-600 p-3 rounded text-xs text-rose-200">
              {fitnessWarning}
            </div>
          )}

          {/* Recipient Notice Fields */}
          {recipientFields.map((field) => (
            <FieldInputRow
              key={field.key}
              field={field}
              value={field.key === 'bureauEntityId' ? getVerifiedRecipientById(userValues[field.key])?.id || userValues[field.key] || '' : userValues[field.key] || ''}
              isActive={activeFieldKey === field.key}
              error={
                showAllErrors || touchedFields.has(field.key)
                  ? validation.fieldErrors[field.key]
                  : undefined
              }
              onChange={(val) => {
                if (field.key === 'bureauEntityId') {
                  const recipient = getVerifiedRecipientById(val);
                  if (recipient) handleSelectVerifiedRecipient(recipient);
                  else {
                    onChange(field.key, val);
                    for (const key of ['recipientFormalName', 'recipientAddressLine1', 'recipientAddressLine2', 'recipientCity', 'recipientState', 'recipientZip']) onChange(key, '');
                  }
                  return;
                }
                if (isFitnessEntity(val)) {
                  setFitnessWarning(
                    'DocketStamp does not prepare or mail gym, health club, or fitness studio cancellation letters (NAICS 713940).'
                  );
                } else {
                  setFitnessWarning(null);
                }
                onChange(field.key, val);
              }}
              onFocus={() => onFieldFocus(field.key)}
              onBlur={() => markTouched(field.key)}
              inputRef={(el) => (inputRefs.current[field.key] = el)}
            />
          ))}

          {notice.recipientMode === 'verified_credit_bureau' && userValues.recipientFormalName && (
            <p className="text-xs text-slate-300" role="status">Mailing recipient: {userValues.recipientFormalName}</p>
          )}
          {/* Keep the destination visible for both directory and manual entries. */}
          <div className="space-y-3 pt-1">
            <p className="text-[11px] leading-relaxed text-slate-400">
              Use the recipient&apos;s mailing destination. It may differ from both the rental property and your sender return address.
            </p>
            <PostalAddressFields
              role="recipientDestination"
              values={userValues}
              activeFieldKey={activeFieldKey}
              onFieldFocus={onFieldFocus}
              onFieldBlur={markTouched}
              errorFor={addressErrorFor}
              postalCodeLookup={postalCodeLookup}
              onChange={onChange}
            />
          </div>
          {renderInlineAddressCheck('recipient')}
        </div>

        {/* SECTION 3: LETTER DETAILS */}
        <div className="space-y-4">
          <div className="border-b border-slate-800 pb-2 flex flex-wrap gap-2 items-center justify-between">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300 flex items-center">
              <span className="w-5 h-5 rounded-full bg-slate-800 text-sky-400 inline-flex items-center justify-center mr-2 text-[10px]">
                {isTenantNotice ? '4' : '3'}
              </span>
              Letter details
            </h3>
            <span className="text-[10px] text-slate-400 font-mono">Template Terms</span>
          </div>

          {detailFields.map((field) => {
            if (field.inputType === 'state_select' && notice.usesStateStatuteLookup) {
              const fieldError =
                showAllErrors || touchedFields.has(field.key)
                  ? validation.fieldErrors[field.key]
                  : undefined;

              return (
                <div
                  key={field.key}
                  data-field-key={field.key}
                  className="space-y-1.5 p-3 rounded-md bg-slate-950/40 border border-slate-800/70"
                >
                  <div className="flex flex-wrap gap-2 justify-between items-center">
                    <label htmlFor={`${id}-${field.key}`} className="text-xs font-bold text-slate-200">
                      {field.label} (required)
                    </label>
                    <span className="text-[10px] font-mono bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded">
                      [ {field.docusignTagLabel} ]
                    </span>
                  </div>
                  <select
                    id={`${id}-${field.key}`}
                    name={field.key}
                    required
                    autoComplete="off"
                    aria-invalid={Boolean(fieldError)}
                    aria-describedby={fieldError ? `${id}-${field.key}-error` : undefined}
                    data-field-key={field.key}
                    value={userValues[field.key] || ''}
                    onChange={(e) => handleStateChange(e.target.value)}
                    onFocus={() => onFieldFocus(field.key)}
                    onBlur={() => markTouched(field.key)}
                    ref={(el) => { inputRefs.current[field.key] = el; }}
                    className={`min-h-11 min-w-0 scroll-mt-32 w-full bg-slate-800 border rounded px-3 py-2 text-base text-white focus:outline-none focus:ring-2 focus:ring-sky-500 ${
                      fieldError ? 'border-rose-500 ring-1 ring-rose-500/50' : 'border-slate-700'
                    }`}
                  >
                    <option value="">-- Select Property State --</option>
                    {Object.values(STATE_STATUTES).map((st) => (
                      <option key={st.stateCode} value={st.stateCode}>
                        {notice.usesStateStatuteLookup ? `${st.stateName} (${st.returnDeadlineLabel})` : st.stateName}
                      </option>
                    ))}
                  </select>
                  {fieldError && (
                    <p id={`${id}-${field.key}-error`} role="alert" className="text-[11px] text-rose-400 font-sans mt-1">
                      {fieldError}
                    </p>
                  )}
                  {userValues[field.key] && notice.usesStateStatuteLookup && (
                    <div className="bg-sky-950/50 border border-sky-800 p-2.5 rounded text-[11px] text-sky-300 space-y-1 font-mono">
                      <div>
                        <strong>CITATION:</strong> {getStateStatute(userValues[field.key])?.statuteCitation}
                      </div>
                      <div>
                        <strong>DEADLINE:</strong> {getStateStatute(userValues[field.key])?.returnDeadlineLabel}
                      </div>
                      <div className="text-[10px] text-slate-400 font-sans">
                        {getStateStatute(userValues[field.key])?.statutoryNuance}
                      </div>
                    </div>
                  )}
                </div>
              );
            }

            return (
              <FieldInputRow
                key={field.key}
                field={field}
                value={userValues[field.key] || ''}
                isActive={activeFieldKey === field.key}
                error={
                  showAllErrors || touchedFields.has(field.key)
                    ? validation.fieldErrors[field.key]
                    : undefined
                }
                onChange={(val) => onChange(field.key, val)}
                onFocus={() => onFieldFocus(field.key)}
                onBlur={() => markTouched(field.key)}
                inputRef={(el) => (inputRefs.current[field.key] = el)}
              />
            );
          })}
        </div>

        {/* SECTION 4: REVIEW AND SIGN (#signature-adoption-control) */}
        <div id="signature-adoption-control" className="space-y-4 pt-2">
          <div className="border-b border-slate-800 pb-2 flex flex-wrap gap-2 items-center justify-between">
            <h3 className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300 flex items-center">
              <span className="w-5 h-5 rounded-full bg-slate-800 text-sky-400 inline-flex items-center justify-center mr-2 text-[10px]">
                {isTenantNotice ? '5' : '4'}
              </span>
              Review and sign
            </h3>
            <span className="text-[10px] text-slate-400 font-mono">Legal Execution</span>
          </div>

          {/* Signature Invalidation Alert Banner */}
          {signatureInvalidatedByEdit && (
            <div role="status" className="bg-amber-950/80 border border-amber-600/80 text-amber-200 px-3.5 py-2.5 rounded text-xs flex items-start gap-2">
              <span className="text-amber-400 font-bold">!</span>
              <span>
                Letter details changed — please review your updated letter and re-adopt your signature.
              </span>
            </div>
          )}

          <div className="bg-slate-950/80 border border-slate-800 p-4 rounded-md space-y-3">
            <label htmlFor={`${id}-signature`} className="text-xs font-semibold text-slate-200 block">
              Type Full Legal Name to Adopt Electronic Signature (required)
            </label>
            <input
              type="text"
              id={`${id}-signature`}
              name="signerName"
              required
              maxLength={notice.fields.find(field => field.key === 'senderFullName')?.maxLength || 100}
              autoComplete="section-sender name"
              aria-invalid={Boolean((showAllErrors || touchedFields.has('signature')) && !signatureMatches)}
              aria-describedby={`${id}-signature-help${(showAllErrors || touchedFields.has('signature')) && !signatureMatches ? ` ${id}-signature-error` : ''}`}
              onBlur={() => markTouched('signature')}
              data-testid="signature-input"
              data-field-key="signature"
              placeholder="e.g., Alex M. Rivera"
              value={signatureInput}
              onChange={(e) => {
                setSignatureOverride(e.target.value);
                if (isSignatureAdopted) onAffirmationChange(false);
              }}
              onFocus={() => onFieldFocus('signature')}
              ref={(el) => { inputRefs.current['signature'] = el; }}
              className="min-w-0 min-h-11 w-full bg-slate-900 border border-slate-700 rounded px-3 py-2.5 text-base text-white focus:outline-none focus:ring-2 focus:ring-sky-500 font-mono placeholder-slate-600"
            />

            <p id={`${id}-signature-help`} className="text-xs text-slate-400">Use the same full legal name as your sender details. Adopting your signature requires the affirmation below.</p>
            {(showAllErrors || touchedFields.has('signature')) && !signatureMatches && <p id={`${id}-signature-error`} role="alert" className="text-xs text-rose-400">Enter a signature matching your sender full legal name.</p>}

            {/* Self-Representation & Irreversibility Affirmation Checkbox with Clickwrap */}
            <div className="p-3 rounded-lg bg-slate-950/90 border border-amber-500/25 mb-3">
              <div className="flex items-center justify-between gap-2 mb-2 pb-1.5 border-b border-slate-800/80">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-400">
                  Self-Representation &amp; Irreversible Dispatch Affirmation
                </span>
                <span className="text-[9px] font-mono uppercase tracking-wider text-slate-500">
                  Required
                </span>
              </div>
              <label htmlFor={`${id}-affirmation`} className="flex min-h-11 items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  id={`${id}-affirmation`}
                  name="affirmation"
                  required
                  aria-describedby={`${id}-affirmation-terms`}
                  checked={isAffirmed}
                  onChange={(e) => onAffirmationChange(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-700 bg-slate-800 text-sky-600 focus:ring-sky-500 focus:ring-offset-slate-900 cursor-pointer shrink-0"
                />
                <span className="text-[11px] text-slate-300 leading-relaxed">
                  I affirm that I am the self-represented individual executing this notice on my own behalf, I understand DocketStamp is an automated self-help document preparation and USPS dispatch utility (not a law firm and does not provide legal advice), and I acknowledge that physical USPS mail dispatches are irreversible once submitted to the postal stream.
                </span>
              </label>
              <p id={`${id}-affirmation-terms`} className="mt-2 pt-2 border-t border-slate-900 text-[10px] text-slate-400 leading-relaxed">
                By checking this box and adopting your signature, you agree to our{' '}
                <Link href="/terms" target="_blank" className="text-sky-400 hover:text-sky-300 underline underline-offset-2">
                  Terms of Service
                </Link>
                ,{' '}
                <Link href="/privacy" target="_blank" className="text-sky-400 hover:text-sky-300 underline underline-offset-2">
                  Privacy Policy
                </Link>
                , and{' '}
                <Link href="/return-policy" target="_blank" className="text-sky-400 hover:text-sky-300 underline underline-offset-2">
                  Dispatch &amp; Return Policy
                </Link>
                .
              </p>
            </div>

            <div className="p-3 bg-slate-900 rounded border border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 max-w-full">
                <div className="text-[10px] uppercase font-mono text-slate-500">
                  Electronic Signature Line
                </div>
                <div className="break-words text-base font-mono font-bold text-sky-400">
                  {signatureInput.trim() ? `/s/ ${signatureInput.trim()}` : '/s/ [Type Name Above]'}
                </div>
              </div>
              {isSignatureAdopted ? (
                <span className="px-3 py-1.5 rounded text-xs font-mono font-bold uppercase tracking-wider bg-emerald-950/90 text-emerald-300 border border-emerald-700/70">
                  Signature Adopted ✓
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (!validation.isValid) {
                      setShowAllErrors(true);
                      onNextRequiredField();
                      return;
                    }
                    if (signatureMatches && isAffirmed) {
                      onAdoptSignature(signatureInput.trim());
                    }
                  }}
                  disabled={!signatureMatches || !isAffirmed}
                  aria-describedby={`${id}-signature-help`}
                  className={`px-3 py-2 rounded text-xs font-bold uppercase tracking-wider transition ${
                    signatureMatches && isAffirmed
                      ? 'bg-sky-600 hover:bg-sky-500 text-white cursor-pointer'
                      : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  Adopt & Sign Letter
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Drawer Sticky Bottom CTA */}
      <div className="p-4 border-t border-slate-800 bg-slate-950/95 sticky bottom-0 z-20 backdrop-blur-md pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={isSignatureAdopted ? onReviewLetter : onNextRequiredField}
            className="flex-1 bg-slate-800 hover:bg-slate-700 text-slate-200 py-3 rounded text-xs font-bold uppercase tracking-wider transition border border-slate-700"
          >
            {!validation.isValid
              ? 'Next detail →'
              : !isSignatureAdopted
              ? 'Review and sign →'
              : 'Review letter →'}
          </button>
          <button
            type="button"
            onClick={handlePrimaryActionClick}
            className={`flex-1 py-3 rounded text-xs font-bold uppercase tracking-wider transition shadow-lg ${
              !validation.isValid
                ? 'bg-amber-600 hover:bg-amber-500 text-white'
                : !isSignatureAdopted
                ? 'bg-sky-600 hover:bg-sky-500 text-white'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
            }`}
          >
            {!validation.isValid
              ? 'Complete required details'
              : !isSignatureAdopted
              ? 'Review and sign'
              : 'Choose delivery and pay →'}
          </button>
        </div>
      </div>
    </div>
  );
};

interface FieldInputRowProps {
  field: NoticeFieldConfig;
  value: string;
  isActive: boolean;
  error?: string;
  onChange: (val: string) => void;
  onFocus: () => void;
  onBlur: () => void;
  inputRef: (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null) => void;
}

const FieldInputRow: React.FC<FieldInputRowProps> = ({
  field,
  value,
  isActive,
  error,
  onChange,
  onFocus,
  onBlur,
  inputRef,
}) => {
  const id = useId();
  const controlProps = {
    id,
    name: field.key,
    required: true,
    'aria-invalid': Boolean(error),
    'aria-describedby': [field.helperText && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ') || undefined,
    autoComplete: field.key === 'senderFullName' ? 'section-sender name' : field.key === 'recipientFormalName' ? 'section-recipient organization' : field.key === 'senderDob' ? 'section-sender bday' : 'off',
  };
  const isFilled = value.trim().length > 0 && !value.startsWith('[');

  return (
    <div
      data-field-key={field.key}
      className={`p-3 rounded-lg border transition-all overflow-hidden min-w-0 space-y-1.5 ${
        isActive
          ? 'bg-slate-800/90 ring-1 ring-sky-500 border border-sky-500/50'
          : error
          ? 'bg-rose-950/30 border border-rose-800/80 ring-1 ring-rose-500/40'
          : 'bg-slate-950/40 border border-slate-800/70 hover:border-slate-700'
      }`}
    >
      <div className="flex flex-wrap justify-between items-center gap-2">
        <label htmlFor={id} className="text-xs font-semibold text-slate-200">
          {field.label} (required)
        </label>
        <span
          className={`text-[9.5px] font-mono px-1.5 py-0.5 rounded uppercase ${
            isFilled && !error
              ? 'bg-emerald-950 text-emerald-400 border border-emerald-800'
              : error
              ? 'bg-rose-950 text-rose-300 border border-rose-700'
              : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
          }`}
        >
          {isFilled && !error ? 'COMPLETED' : `[ ${field.docusignTagLabel} ]`}
        </span>
      </div>

      {field.helperText && (
        <p id={`${id}-help`} className="text-[11px] text-slate-400 font-sans leading-tight">
          {field.key === 'forwardingAddress'
            ? field.helperText + ' This may differ from your sender mailing / return address.'
            : field.helperText}
        </p>
      )}

      {field.inputType === 'select' || field.inputType === 'state_select' ? (
        <select
          {...controlProps}
          data-field-key={field.key}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={onFocus}
          onBlur={onBlur}
          ref={inputRef}
          className={`min-h-11 min-w-0 scroll-mt-32 w-full bg-slate-800 border rounded px-3 py-2 text-base text-white focus:outline-none focus:ring-2 focus:ring-sky-500 ${
            error ? 'border-rose-500 ring-1 ring-rose-500/50' : 'border-slate-700'
          }`}
        >
          <option value="">-- Select Option --</option>
          {(field.inputType === 'state_select' ? Object.values(STATE_STATUTES).map(state => ({ value: state.stateCode, label: state.stateName })) : field.options)?.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      ) : field.inputType === 'textarea_short' ? (
        <textarea
          {...controlProps}
          data-field-key={field.key}
          rows={3}
          maxLength={field.maxLength || 220}
          placeholder={field.placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={onFocus}
          onBlur={onBlur}
          ref={inputRef}
          className={`min-h-11 min-w-0 scroll-mt-32 w-full bg-slate-800 border rounded px-3 py-2 text-base text-white focus:outline-none focus:ring-2 focus:ring-sky-500 placeholder-slate-500 leading-normal ${
            error ? 'border-rose-500 ring-1 ring-rose-500/50' : 'border-slate-700'
          }`}
        />
      ) : (
        <input
          {...controlProps}
          data-field-key={field.key}
          type={field.inputType === 'date' ? 'date' : 'text'}
          inputMode={field.inputType === 'currency' ? 'decimal' : undefined}
          maxLength={field.maxLength}
          placeholder={field.placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={onFocus}
          onBlur={() => {
            if (field.inputType === 'currency' && value.trim().length > 0) {
              const formatted = formatCurrencyOnBlur(value);
              if (formatted !== value) {
                onChange(formatted);
              }
            }
            onBlur();
          }}
          ref={inputRef}
          className={`min-h-11 min-w-0 scroll-mt-32 w-full bg-slate-800 border rounded px-3 py-2 text-base text-white focus:outline-none focus:ring-2 focus:ring-sky-500 placeholder-slate-500 ${
            field.inputType === 'date' ? 'block w-full min-w-0 max-w-full min-h-[42px] appearance-none box-border ' : ''
          }${
            error ? 'border-rose-500 ring-1 ring-rose-500/50' : 'border-slate-700'
          }`}
        />
      )}

      {error && (
        <p id={`${id}-error`} role="alert" className="text-[11px] text-rose-400 font-sans mt-1">
          {error}
        </p>
      )}
    </div>
  );
};
