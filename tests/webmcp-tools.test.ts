import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspaceTools, registerWorkspaceTools, type WorkspaceTools } from '../src/hooks/useWebMcpTools';
import { getNoticeBySlug } from '../src/lib/docket/notices';
import { resolveInitialWorkspaceDraft } from '../src/lib/docket/draft-recovery';

const notice = getNoticeBySlug('arbitration-opt-out-procedure-request')!;
const entry = {
  slug: notice.slug, title: notice.title, category: notice.category, contentDigest: 'a'.repeat(64),
  available: true, reasonCode: null, reason: null, requiresResidence: false,
  requiresProperty: false, residenceRules: [], propertyRules: [],
};

function setup() {
  const state = { tier: 'certified', explicit: false, email: '', frozen: false };
  const workspace: WorkspaceTools = {
    notice, currentValues: {}, canEdit: true,
    onUpdateValues(fields) { this.currentValues = { ...this.currentValues, ...fields }; },
    onReceiptEmailChange(email) { state.email = email; },
    onSelectTier(tier) { state.tier = tier; state.explicit = true; },
    onRecommendTier(tier) { if (!state.explicit) state.tier = tier; },
    getPreview: () => ({ previewText: state.frozen ? 'locked' : 'draft', tier: state.tier }),
    getStatus: () => ({ nextAction: 'review_and_sign' }),
  };
  const controller = new AbortController();
  const tools = createWorkspaceTools(() => workspace, controller.signal);
  const call = (name: string, args: object = {}) => tools.find(tool => tool.name === name)!.execute(args);
  return { state, workspace, call, controller };
}

test('Roku recipient updates preserve an explicit receipt tier and the current preview', async t => {
  const previousFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = previousFetch; });
  globalThis.fetch = async () => Response.json({ revision: 1, templates: [entry] });
  const { state, workspace, call } = setup();
  await call('fill_docket_fields', { tier: 'certified_return_receipt', receiptEmail: 'test@example.com', fields: { senderFullName: 'Alex Example' } });
  await call('fill_docket_fields', { recipientId: 'leg_rku' });
  assert.equal(workspace.currentValues.recipientCity, 'San Jose');
  assert.equal(workspace.currentValues.senderFullName, 'Alex Example');
  assert.equal(state.email, 'test@example.com');
  assert.equal(state.tier, 'certified_return_receipt');
  state.frozen = true;
  assert.deepEqual(await call('get_docket_preview'), { success: true, previewText: 'locked', tier: state.tier });
  assert.equal((await call('get_docket_status') as any).nextAction, 'review_and_sign');
  const initial = resolveInitialWorkspaceDraft({ notice, searchParams: new URLSearchParams('recipientId=leg_rku&tier=certified_return_receipt') });
  assert.equal(initial.tierExplicit, true);
  assert.equal(initial.selectedTier, state.tier);
});

test('only declared fields may change and current availability is mandatory', async t => {
  const previousFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = previousFetch; });
  globalThis.fetch = async () => Response.json({ revision: 2, templates: [{ ...entry, available: false }] });
  const { workspace, call } = setup();
  for (const key of ['signatureAdoption', 'affirmed', 'payment', 'docketId', 'statuteCitation', 'dispatch']) {
    assert.deepEqual(await call('fill_docket_fields', { fields: { [key]: 'yes' } }), { success: false, code: 'INVALID_FIELD', field: key });
  }
  for (const args of [{ recipientId: 'cra_exp' }, { recipientFormalName: 'Planet Fitness' }, { tier: 'constructor' }, { senderFullName: 'Alex Example' }]) {
    assert.equal((await call('fill_docket_fields', args) as any).success, false);
  }
  assert.equal((await call('get_docket_preview') as any).success, false);
  assert.deepEqual(workspace.currentValues, {});
});

test('document registration has priority, cleanup runs once, and failed registration rolls back', () => {
  const { workspace } = setup();
  const registered = new Set<string>();
  const context = {
    registerTool({ name }: {name: string}) { registered.add(name); },
    unregisterTool(name: string) { registered.delete(name); },
  };
  const dispose = registerWorkspaceTools(() => workspace, [{ modelContext: context }, { modelContext: { registerTool: assert.fail } }]);
  assert.equal(registered.size, 3);
  dispose?.();
  assert.equal(registered.size, 0);
  registerWorkspaceTools(() => workspace, [{}, { modelContext: { ...context, registerTool(tool: {name: string}) {
    if (registered.size) throw new Error('unsupported');
    context.registerTool(tool);
  } } }]);
  assert.equal(registered.size, 0);
});

test('workspace URL prefill has the same field boundary as WebMCP', () => {
  const params = new URLSearchParams({
    'field.senderFullName': 'Alex Example', recipientAddressLine2: 'Suite 100',
    'field.statuteCitation': 'forged', docketId: 'forged', 'field.signatureAdoption': 'forged',
  });
  const draft = resolveInitialWorkspaceDraft({ notice, searchParams: params });
  assert.equal(draft.userValues.senderFullName, 'Alex Example');
  assert.equal(draft.userValues.recipientAddressLine2, 'Suite 100');
  for (const key of ['statuteCitation', 'docketId', 'signatureAdoption']) {
    assert.equal(draft.explicitKeys.has(key), false);
    assert.notEqual(draft.userValues[key], 'forged');
  }
});

test('status never advertises a stale next action during staged hydration', async t => {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  let active = setup().workspace;
  let changeValues = false;
  globalThis.fetch = async () => {
    active = { ...active, getStatus: () => ({ nextAction: 'loading_draft' }),
      currentValues: changeValues ? { ...active.currentValues, consumerResidenceState: 'TX' } : active.currentValues };
    return Response.json({ revision: 1, templates: [entry] });
  };
  const status = createWorkspaceTools(() => active, new AbortController().signal)
    .find(tool => tool.name === 'get_docket_status')!;
  assert.equal((await status.execute({}) as { nextAction: string }).nextAction, 'loading_draft');
  changeValues = true;
  assert.deepEqual(await status.execute({}), { success: false, code: 'DRAFT_CHANGED', nextAction: 'refresh_status' });
});

test('WebMCP requires an explicit residence before preview and keeps the recipient separate', async t => {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  const restricted = { ...entry, requiresResidence: true, residenceRules: [{ mode: 'blocklist', states: ['AZ', 'CA', 'NC'] }] };
  globalThis.fetch = async () => Response.json({ revision: 2, templates: [restricted] });
  const { workspace, call } = setup();
  assert.equal((await call('get_docket_preview') as any).success, false);
  const missing = await call('fill_docket_fields', { senderState: 'TX', recipientId: 'leg_rku' }) as any;
  assert.equal(missing.code, 'LOCATION_REQUIRED');
  assert.deepEqual(missing.requiredFields, ['consumerResidenceState']);
  const denied = await call('fill_docket_fields', { consumerResidenceState: 'NC', recipientId: 'leg_rku' }) as any;
  assert.equal(denied.code, 'LOCATION_UNAVAILABLE');
  assert.deepEqual(workspace.currentValues, {});
  assert.equal((await call('fill_docket_fields', { consumerResidenceState: 'TX', recipientId: 'leg_rku' }) as any).success, true);
  assert.equal(workspace.currentValues.recipientState, 'CA');
  assert.equal((await call('get_docket_preview') as any).success, true);
});
