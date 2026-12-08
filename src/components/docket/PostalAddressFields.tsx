'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { STATE_STATUTES } from '@/lib/docket/data/state-statutes';
import type { NoticeFieldConfig } from '@/lib/docket/types';
import type {
  AddressPart,
  AddressRole,
  PostalCodeLookup,
  PostalCodeSuggestionState,
} from './address-intake';
import {
  EMPTY_POSTAL_CODE_SUGGESTION,
  applyPostalCodeSuggestion,
  failPostalCodeLookup,
  finishPostalCodeLookup,
  getAddressFieldKey,
  getAddressFieldValues,
  normalizeUsZip,
  startPostalCodeLookup,
} from './address-intake';

interface PostalAddressFieldsProps {
  role: AddressRole;
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  errorFor?: (key: string) => string | undefined;
  onFieldBlur?: (key: string) => void;
  onPartChange?: (part: AddressPart, key: string, value: string) => void;
  onFieldFocus?: (key: string) => void;
  primaryField?: NoticeFieldConfig;
  stateField?: NoticeFieldConfig;
  activeFieldKey?: string | null;
  propertyAddressKey?: string;
  postalCodeLookup?: PostalCodeLookup;
}

const ROLE_COPY: Record<AddressRole, { noun: string; stateLabel: string }> = {
  rentalProperty: { noun: 'rental property', stateLabel: 'Rental property state' },
  senderMailing: { noun: 'sender mailing', stateLabel: 'Sender mailing state' },
  recipientDestination: { noun: 'recipient destination', stateLabel: 'Recipient destination state' },
};

export const PostalAddressFields: React.FC<PostalAddressFieldsProps> = ({
  role,
  values,
  onChange,
  errorFor,
  onFieldBlur,
  onPartChange,
  onFieldFocus,
  primaryField,
  stateField,
  activeFieldKey,
  propertyAddressKey,
  postalCodeLookup,
}) => {
  const id = useId();
  const address = getAddressFieldValues(values, role, propertyAddressKey);
  const roleCopy = ROLE_COPY[role];
  const [suggestionState, setSuggestionState] = useState<PostalCodeSuggestionState>(
    EMPTY_POSTAL_CODE_SUGGESTION
  );
  const editRevisionRef = useRef(0);
  const requestIdRef = useRef(0);
  const currentAddressRef = useRef(address);
  currentAddressRef.current = address;
  const inputRefs = useRef<Partial<Record<AddressPart, HTMLInputElement | HTMLSelectElement>>>({});

  useEffect(() => {
    const activePart = (['line1', 'line2', 'city', 'state', 'zip'] as AddressPart[]).find(
      (part) => activeFieldKey === getAddressFieldKey(role, part, propertyAddressKey)
    );
    const activeInput = activePart ? inputRefs.current[activePart] : null;
    if (activeInput) {
      activeInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
      activeInput.focus();
    }
  }, [activeFieldKey, propertyAddressKey, role]);

  useEffect(() => {
    const zip = normalizeUsZip(address.zip);
    if (!zip) {
      setSuggestionState(EMPTY_POSTAL_CODE_SUGGESTION);
      return;
    }

    if (!postalCodeLookup) {
      setSuggestionState({
        requestId: ++requestIdRef.current,
        zip,
        editRevision: editRevisionRef.current,
        status: 'unavailable',
        suggestion: null,
      });
      return;
    }

    let cancelled = false;
    const requestAddress = JSON.stringify(address);
    const requestId = ++requestIdRef.current;
    const editRevision = editRevisionRef.current;
    setSuggestionState(startPostalCodeLookup(requestId, zip, editRevision));

    Promise.resolve().then(() => postalCodeLookup(zip)).then(
      (locations) => {
        if (cancelled || requestId !== requestIdRef.current || JSON.stringify(currentAddressRef.current) !== requestAddress) return;
        const currentZip = normalizeUsZip(currentAddressRef.current.zip) || '';
        setSuggestionState((current) =>
          finishPostalCodeLookup(current, {
            requestId,
            zip,
            editRevision,
            currentZip,
            currentEditRevision: editRevisionRef.current,
            locations,
          })
        );
      },
      () => {
        if (cancelled || requestId !== requestIdRef.current || JSON.stringify(currentAddressRef.current) !== requestAddress) return;
        const currentZip = normalizeUsZip(currentAddressRef.current.zip) || '';
        setSuggestionState((current) =>
          failPostalCodeLookup(current, {
            requestId,
            zip,
            currentZip,
            editRevision,
            currentEditRevision: editRevisionRef.current,
          })
        );
      }
    );

    return () => {
      // Invalidate late responses when ZIP, role, or lookup adapter changes.
      cancelled = true;
      requestIdRef.current += 1;
    };
  }, [address.zip, role, propertyAddressKey, postalCodeLookup]);

  const commitPart = (part: AddressPart, value: string) => {
    editRevisionRef.current += 1;
    setSuggestionState(EMPTY_POSTAL_CODE_SUGGESTION);
    const key = getAddressFieldKey(role, part, propertyAddressKey);
    if (onPartChange) onPartChange(part, key, value);
    else onChange(key, value);
  };

  const handleUseSuggestion = () => {
    const suggestion = applyPostalCodeSuggestion({
      state: suggestionState,
      currentZip: normalizeUsZip(address.zip) || '',
      currentEditRevision: editRevisionRef.current,
      currentCity: address.city,
      currentState: address.state,
    });
    if (!suggestion) return;
    commitPart('city', suggestion.city);
    commitPart('state', suggestion.state.toUpperCase());
  };

  const autocompleteSection = role === 'senderMailing' ? 'sender' : role === 'recipientDestination' ? 'recipient' : 'property';
  const parts: { part: AddressPart; label: string; autocomplete: string; maxLength: number }[] = [
    { part: 'line1', label: primaryField?.label || `${roleCopy.noun} street address`, autocomplete: 'address-line1', maxLength: primaryField?.maxLength || 100 },
    { part: 'line2', label: `${roleCopy.noun} unit, apartment, or suite`, autocomplete: 'address-line2', maxLength: 60 },
    { part: 'city', label: `${roleCopy.noun} city`, autocomplete: 'address-level2', maxLength: 100 },
    { part: 'state', label: stateField?.label || roleCopy.stateLabel, autocomplete: 'address-level1', maxLength: 2 },
    { part: 'zip', label: `${roleCopy.noun} ZIP code`, autocomplete: 'postal-code', maxLength: 10 },
  ];

  return (
    <fieldset className="min-w-0 space-y-3" data-testid={`${role}-address-fields`}>
      <legend className="sr-only">{roleCopy.noun} address</legend>
      {parts.map(({ part, label, autocomplete, maxLength }) => {
        const key = getAddressFieldKey(role, part, propertyAddressKey);
        const fieldId = `${id}-${part}`;
        const error = errorFor?.(key);
        const help = part === 'line1' ? primaryField?.helperText : undefined;
        const required = part !== 'line2';
        const tag = part === 'line1' ? primaryField?.docusignTagLabel : part === 'state' ? stateField?.docusignTagLabel : undefined;
        const controlProps = {
          id: fieldId,
          name: key,
          'data-field-key': key,
          'aria-label': part === 'state' ? roleCopy.stateLabel : label,
          'aria-invalid': Boolean(error),
          'aria-describedby': [help && `${fieldId}-help`, error && `${fieldId}-error`].filter(Boolean).join(' ') || undefined,
          required,
          value: address[part],
          autoComplete: `section-${autocompleteSection} ${autocomplete}`,
          onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => commitPart(part, event.target.value),
          onFocus: () => onFieldFocus?.(key),
          onBlur: () => onFieldBlur?.(key),
          className: `block min-h-11 min-w-0 w-full scroll-mt-32 rounded border bg-slate-800 px-3 py-2 text-base text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 ${error ? 'border-rose-500' : activeFieldKey === key ? 'border-sky-500' : 'border-slate-700'}`,
        };
        return (
          <div key={part} className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={fieldId} className="text-xs font-medium text-slate-300">
                {label} <span className="text-slate-400">({required ? 'required' : 'optional'})</span>
              </label>
              {tag && <span className="text-[9.5px] font-mono text-amber-300">[ {tag} ]</span>}
            </div>
            {help && <p id={`${fieldId}-help`} className="text-xs text-slate-400">{help}</p>}
            {part === 'state' ? (
              <select {...controlProps} ref={(element) => { inputRefs.current[part] = element || undefined; }}>
                <option value="">Choose a state</option>
                {Object.values(STATE_STATUTES).map((state) => (
                  <option key={state.stateCode} value={state.stateCode}>{state.stateName}</option>
                ))}
              </select>
            ) : (
              <input {...controlProps} type="text" maxLength={maxLength}
                ref={(element) => { inputRefs.current[part] = element || undefined; }}
                inputMode={part === 'zip' ? 'numeric' : undefined}
                placeholder={part === 'line1' ? 'Street address or P.O. Box' : part === 'zip' ? '12345 or 12345-6789' : undefined}
              />
            )}
            {error && <p id={`${fieldId}-error`} className="text-xs text-rose-400" role="alert">{error}</p>}
          </div>
        );
      })}

      {suggestionState.status === 'unavailable' && (
        <p className="text-[11px] text-slate-400" role="status">
          Enter city and state manually. ZIP-only suggestions are not configured.
        </p>
      )}
      {suggestionState.status === 'loading' && (
        <p className="text-[11px] text-slate-400" role="status">Checking ZIP suggestion…</p>
      )}
      {suggestionState.status === 'unknown' && (
        <p className="text-[11px] text-slate-400" role="status">
          No single city and state suggestion is available for this ZIP. Enter them manually.
        </p>
      )}
      {suggestionState.status === 'ambiguous' && (
        <p className="text-[11px] text-slate-400" role="status">
          This ZIP may map to multiple cities. Enter the city and state shown on this address manually.
        </p>
      )}
      {suggestionState.status === 'error' && (
        <p className="text-[11px] text-slate-400" role="status">
          ZIP suggestions are unavailable right now. Enter city and state manually.
        </p>
      )}
      {suggestionState.status === 'suggestion' && suggestionState.suggestion && (
        address.city.trim() || address.state.trim() ? (
          <p className="text-[11px] text-slate-400" role="status">
            Existing city/state values are preserved. Edit them manually if needed.
          </p>
        ) : (
          <div className="flex flex-col items-start gap-3 rounded border border-sky-800 bg-sky-950/50 p-2.5">
            <div>
              <p className="text-[11px] text-sky-200" role="status">
                Postal city/state suggestion: {suggestionState.suggestion.city}, {suggestionState.suggestion.state}
              </p>
              <p className="mt-1 text-[10px] leading-snug text-slate-400">
                Postal location only. Confirm it matches this address. A ZIP does not establish residence or legal jurisdiction. Data by{' '}
                <a href="https://www.geonames.org/" target="_blank" rel="noreferrer" className="underline">
                  GeoNames (CC BY 4.0)
                </a>.
              </p>
              {role === 'rentalProperty' && (
                <p className="mt-1 text-[10px] leading-snug text-slate-400">
                  Using this suggestion also fills the property-address state. It does not determine which law applies; verify the address before continuing.
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={handleUseSuggestion}
              className="min-h-11 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 bg-sky-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-600"
            >
              {role === 'rentalProperty' ? 'Use for this property' : 'Use for this address'}
            </button>
          </div>
        )
      )}
    </fieldset>
  );
};
