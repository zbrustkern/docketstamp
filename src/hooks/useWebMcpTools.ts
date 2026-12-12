'use client';

import { useEffect, useRef } from 'react';
import type { NoticeTemplateDefinition, MailTierId } from '@/lib/docket/types';
import { fetchTemplateAvailability } from '@/src/lib/docket/availability-client';
import { evaluateTemplateAvailability, type PolicyNexus } from '@/src/lib/docket/template-policy';
import { LOCATION_PROPERTIES } from '@/lib/docket/agent-contract';
import { getVerifiedRecipientById } from '@/lib/docket/data/verified-recipients';
import { resolveRecipientCompatibility } from '@/lib/docket/chooser-routing';
import { assertNonFitnessEntity } from '@/lib/docket/guardrails';
import { DOCKET_PRICING_TIERS } from '@/lib/docket/notices';
import { supportedDraftFields } from '@/lib/docket/renderer/notice-preview';

export interface WorkspaceTools {
  notice: NoticeTemplateDefinition;
  currentValues: Record<string, string>;
  getPreview: () => object;
  getStatus: () => object;
  onUpdateValues: (fields: Record<string, string>) => void;
  onSelectTier: (tier: MailTierId) => void;
  onRecommendTier: (tier: MailTierId) => void;
  onReceiptEmailChange: (email: string) => void;
  canEdit: boolean;
  canPreview?: boolean;
  savedLink?: PolicyNexus;
  stageIssue?: string;
  missingStageLocations?: string[];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function createWorkspaceTools(current: () => WorkspaceTools, signal: AbortSignal) {
  const { notice } = current();
  const keys = supportedDraftFields(notice);
  const properties = Object.fromEntries([...keys].map(key => {
    const field = notice.fields.find(item => item.key === key);
    if (key === 'consumerResidenceState' || key === 'propertyState') return [key, LOCATION_PROPERTIES[key]];
    return [key, { type: 'string', description: field?.label || key,
      ...(field?.options?.length ? { enum: field.options.map(option => option.value) } : {}) }];
  }));
  const fieldsSchema = { type: 'object', properties, additionalProperties: false };

  async function availability(values: Record<string, string>) {
    const policy = await fetchTemplateAvailability(fetch, signal);
    const entry = policy.templates.find(item => item.slug === notice.slug);
    if (!entry || signal.aborted) throw new Error('Unavailable workspace');
    return evaluateTemplateAvailability(entry, values);
  }

  async function fill(input: unknown) {
    if (!isObject(input)) return { success: false, code: 'INVALID_INPUT' };
    const { fields = {}, recipientId, tier, receiptEmail, ...flat } = input;
    if (!isObject(fields)) return { success: false, code: 'INVALID_FIELDS' };
    const updates: Record<string, string> = {};
    for (const [key, value] of [...Object.entries(fields), ...Object.entries(flat)]) {
      if (!keys.has(key) || typeof value !== 'string' || value.length > 1000) {
        return { success: false, code: 'INVALID_FIELD', field: key };
      }
      updates[key] = Object.hasOwn(LOCATION_PROPERTIES, key) ? value.trim().toUpperCase() : value;
    }
    if (tier !== undefined && (typeof tier !== 'string' || !Object.hasOwn(DOCKET_PRICING_TIERS, tier))) {
      return { success: false, code: 'INVALID_TIER' };
    }
    if (receiptEmail !== undefined && (typeof receiptEmail !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(receiptEmail))) {
      return { success: false, code: 'INVALID_EMAIL' };
    }

    const recipientKey = recipientId ?? updates.bureauEntityId;
    const recipient = typeof recipientKey === 'string' ? getVerifiedRecipientById(recipientKey) : undefined;
    if (recipientKey !== undefined) {
      if (!recipient || !resolveRecipientCompatibility(recipient, notice.slug).isCompatible) {
        return { success: false, code: 'INCOMPATIBLE_RECIPIENT' };
      }
      Object.assign(updates, {
        recipientFormalName: recipient.formalRecipientLine || recipient.brandName,
        recipientAddressLine1: recipient.addressLine1,
        recipientAddressLine2: recipient.addressLine2 || '',
        recipientCity: recipient.city,
        recipientState: recipient.state,
        recipientZip: recipient.zip,
      });
      if (recipient.category === 'credit_bureau') updates.bureauEntityId = recipient.id;
    }
    const initial = current();
    if (!initial.canEdit) return { success: false, code: 'RETURN_TO_DETAILS' };
    for (const key of ['consumerResidenceState', 'propertyState'] as const) {
      if (initial.savedLink?.[key] && key in updates && updates[key] !== initial.savedLink[key]) {
        return { success: false, code: key === 'propertyState' ? 'PROPERTY_STATE_CONFLICT' : 'RESIDENCE_STATE_CONFLICT', nextAction: 'start_fresh' };
      }
    }
    // A legacy link can need just one explicit declaration. The other state, if
    // saved, is deliberately withheld until the server rechecks the entire pair.
    const fillingLegacy = initial.stageIssue === 'location';
    if (fillingLegacy && (!Object.keys(updates).length || tier || receiptEmail || recipientId ||
      Object.keys(updates).some(key => !initial.missingStageLocations?.includes(key)))) {
      return { success: false, code: 'LOCATION_REQUIRED', requiredFields: initial.missingStageLocations };
    }
    const merged = { ...initial.currentValues, ...updates };
    try {
      assertNonFitnessEntity(merged);
    } catch {
      return { success: false, code: 'CONFLICT_OF_INTEREST' };
    }
    const decision = await availability(merged);
    if (!decision.allowed && !(fillingLegacy && decision.code === 'LOCATION_REQUIRED')) return { ...decision, success: false };
    const latest = current();
    if (!latest.canEdit || initial.stageIssue !== latest.stageIssue || initial.currentValues !== latest.currentValues || signal.aborted) {
      return { success: false, code: 'DRAFT_CHANGED' };
    }
    if (tier) latest.onSelectTier(tier as MailTierId);
    else if (recipient?.recommendedTier) latest.onRecommendTier(recipient.recommendedTier);
    if (typeof receiptEmail === 'string') latest.onReceiptEmailChange(receiptEmail);
    const changed = Object.fromEntries(Object.entries(updates).filter(([key, value]) => latest.currentValues[key] !== value));
    if (Object.keys(changed).length) latest.onUpdateValues(changed);
    return { success: true, updatedKeys: Object.keys(changed), updatedCount: Object.keys(changed).length };
  }

  function tool(name: string, description: string, inputSchema: object, action: (input: unknown) => Promise<object>) {
    const execute = async (input: unknown) => {
      try {
        return await action(input);
      } catch {
        return { success: false, code: 'WORKSPACE_UNAVAILABLE' };
      }
    };
    return { name, description, inputSchema, execute, handler: execute, run: execute };
  }

  const empty = { type: 'object', properties: {}, additionalProperties: false };
  return [
    tool('fill_docket_fields', 'Fill draft facts, a compatible recipient, mailing tier or receipt email. Review and approve in the workspace.', {
      type: 'object', additionalProperties: false,
      properties: {
        ...properties, fields: fieldsSchema, recipientId: { type: 'string' },
        tier: { type: 'string', enum: Object.keys(DOCKET_PRICING_TIERS) },
        receiptEmail: { type: 'string', format: 'email' },
      },
    }, fill),
    tool('get_docket_preview', 'Read the current letter and mailing total in USD cents.', empty, async () => {
      const workspace = current();
      const decision = await availability(workspace.currentValues);
      if (workspace.canPreview === false || current().canPreview === false || !decision.allowed || workspace.currentValues !== current().currentValues) return { success: false, availability: decision };
      assertNonFitnessEntity(workspace.currentValues);
      return { success: true, ...current().getPreview() };
    }),
    tool('get_docket_status', 'Check eligibility, required fields, verification and next action.', empty, async () => {
      const workspace = current();
      const decision = await availability(workspace.currentValues);
      // Staged hydration can change the next action while the policy read is in flight.
      const latest = current();
      if (latest.currentValues !== workspace.currentValues || signal.aborted) {
        return { success: false, code: 'DRAFT_CHANGED', nextAction: 'refresh_status' };
      }
      if (latest.stageIssue) return { success: false, nextAction: latest.stageIssue, availability: decision, missingRequiredFields: latest.missingStageLocations };
      if (!decision.allowed) return { success: false, nextAction: decision.code, availability: decision, missingRequiredFields: decision.requiredFields };
      return { ...latest.getStatus(), availability: decision };
    }),
  ];
}

type Registration = { unregister?: () => void; dispose?: () => void };
type Context = {
  registerTool: (tool: ReturnType<typeof createWorkspaceTools>[number], options: {signal: AbortSignal}) => Registration | void;
  unregisterTool?: (name: string) => void;
};

export function registerWorkspaceTools(current: () => WorkspaceTools, hosts: unknown[]) {
  const context = hosts.map(host => (host as { modelContext?: Context }).modelContext)
    .find(candidate => typeof candidate?.registerTool === 'function');
  if (!context) return;
  const controller = new AbortController();
  const cleanup: Array<() => void> = [];
  const dispose = () => {
    controller.abort();
    for (const release of cleanup.splice(0)) {
      try { release(); } catch { /* Some implementations unregister on abort. */ }
    }
  };
  try {
    for (const definition of createWorkspaceTools(current, controller.signal)) {
      const registration = context.registerTool(definition, { signal: controller.signal });
      if (registration?.unregister) cleanup.push(() => registration.unregister?.());
      else if (registration?.dispose) cleanup.push(() => registration.dispose?.());
      else if (context.unregisterTool) cleanup.push(() => context.unregisterTool?.(definition.name));
    }
  } catch {
    dispose();
  }
  return dispose;
}

export function useWebMcpTools(options: WorkspaceTools) {
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => registerWorkspaceTools(() => latest.current, [document, navigator, window]), [options.notice]);
}
