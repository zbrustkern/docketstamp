'use client';
import React, { useId, useState } from 'react';
import { US_STATE_CODES, type PublicTemplateAvailability } from '@/src/lib/docket/template-policy';
import { STATE_STATUTES } from '@/src/lib/docket/data/state-statutes';

type Props = {
  availability: PublicTemplateAvailability;
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  light?: boolean;
};

/** These declarations control service availability; they are not mailing addresses. */
export function TemplateLocationFields({ availability, values, onChange, light = false }: Props) {
  const id = useId();
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const fields = [
    ...(availability.requiresResidence ? [{ key: 'consumerResidenceState', label: 'State where you live', help: 'Your current home may be in a different state from your mailing address.' }] : []),
    ...(availability.requiresProperty ? [{ key: 'propertyState', label: 'State where the rental property is located', help: 'We’ll use this state for the rental address in your letter.' }] : []),
  ];
  return <div className="min-w-0 space-y-4">{fields.map(field => {
    const value = values[field.key]?.trim().toUpperCase() || '';
    const invalid = !US_STATE_CODES.some(code => code === value);
    const showError = invalid && (touched[field.key] || Boolean(value));
    const fieldId = `${id}-${field.key}`;
    return <div key={field.key} className="min-w-0">
      <label htmlFor={fieldId} className="block text-sm font-semibold">{field.label} (required)</label>
      <select id={fieldId} name={field.key} data-field-key={field.key} required
        autoComplete="off" value={value}
        onChange={event => onChange(field.key, event.target.value)}
        onBlur={() => setTouched(current => ({ ...current, [field.key]: true }))}
        aria-invalid={showError}
        aria-describedby={`${fieldId}-help${showError ? ` ${fieldId}-error` : ''}`}
        className={`mt-1 min-h-11 min-w-0 w-full scroll-mt-32 rounded-lg border px-3 py-2 text-base focus:ring-2 focus:ring-sky-500 ${light ? 'border-slate-400 bg-white text-stone-900' : 'border-slate-600 bg-slate-800 text-white'}`}>
        <option value="">Choose a state</option>
        {US_STATE_CODES.map(code => <option key={code} value={code}>{code === 'DC' ? 'Washington, D.C.' : STATE_STATUTES[code]?.stateName || code}</option>)}
      </select>
      <p id={`${fieldId}-help`} className={`mt-1.5 text-xs leading-relaxed ${light ? 'text-stone-600' : 'text-slate-400'}`}>{field.help}</p>
      {showError && <p id={`${fieldId}-error`} role="alert" className={`mt-1.5 text-xs leading-relaxed ${light ? 'text-red-700' : 'text-rose-400'}`}>Choose a valid state.</p>}
    </div>;
  })}</div>;
}
