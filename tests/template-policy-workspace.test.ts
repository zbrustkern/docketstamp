import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { InlineLocationStep, LetterAvailabilityCheck } from '../src/components/docket/LetterAvailabilityCheck';
import { GuidedFieldDrawer } from '../src/components/docket/GuidedFieldDrawer';
import { savedDraftIssue, type StageIssue } from '../src/hooks/useAgentHydration';
import { createWorkspaceTools, type WorkspaceTools } from '../src/hooks/useWebMcpTools';
import { securityDepositNotice as notice } from '../src/lib/docket/notices';
import { UPL_COMPLIANCE_FOOTER_TEXT, STATUTORY_COMPLIANCE_DISCLOSURE } from '../src/lib/docket/guardrails';
import { evaluateTemplateAvailability, GEOGRAPHIC_AVAILABILITY_MESSAGE, type PublicTemplateAvailability } from '../src/lib/docket/template-policy';
import { validateNoticeDraft, saveNoticeDraft, loadNoticeDraft } from '../src/lib/docket/draft-recovery';

const rules = [{ mode: 'blocklist' as const, states: ['AZ', 'CA', 'NC'] }];
const entry: PublicTemplateAvailability = {
  slug: notice.slug, title: notice.title, category: notice.category, contentDigest: 'a'.repeat(64),
  available: true, reasonCode: null, reason: null, requiresResidence: true,
  requiresProperty: true, residenceRules: rules, propertyRules: rules,
};
const noop = () => {};
const locations = { propertyState: 'TX', consumerResidenceState: 'DC' };
function check(values: Record<string, string>, stageIssue: StageIssue | null = null, availability = entry) {
  const html = renderToStaticMarkup(React.createElement(LetterAvailabilityCheck, {
    notice, availability, decision: evaluateTemplateAvailability(availability, values), values,
    onChange: noop, loading: false, error: null, stageIssue, retry: noop, startFresh: noop,
  }));
  assert.ok(html.includes(UPL_COMPLIANCE_FOOTER_TEXT('DRAFT')));
  assert.ok(html.includes(STATUTORY_COMPLIANCE_DISCLOSURE));
  assert.doesNotMatch(html, /private detail|<input|<textarea/);
  return html;
}

test('letter check shows accurate coverage, never renders a prefill, and explains immediate denial', () => {
  const html = check({ senderFullName: 'private detail' });
  assert.ok(html.includes(notice.documentHeaderTitle));
  assert.match(html, /47 states and Washington, D.C./);
  assert.match(html, /AZ, CA and NC/);
  assert.equal(html.match(/<select /g)?.length, 2);
  assert.match(html, /opens automatically/);
  const strict = { ...entry, residenceRules: [{ mode: 'allowlist' as const, states: ['TX'] }] };
  assert.doesNotMatch(check({}, null, strict), /47 states/);
  assert.ok(check({ consumerResidenceState: 'NC' }).includes(GEOGRAPHIC_AVAILABILITY_MESSAGE));
  assert.ok(check({ propertyState: 'CA' }).includes(GEOGRAPHIC_AVAILABILITY_MESSAGE));
});

test('saved drafts distinguish missing declarations, conflicts, expired or absent links, denials and retries', () => {
  const legacy = savedDraftIssue(403, { code: 'LOCATION_REQUIRED', details: { requiredFields: ['consumerResidenceState'] } });
  assert.doesNotMatch(check({}, legacy), /name="propertyState"/);
  assert.match(check({}, legacy), /name="consumerResidenceState"/);
  for (const [status, code, pattern] of [
    [409, 'PROPERTY_STATE_CONFLICT', /rental property state differs/],
    [409, 'RESIDENCE_STATE_CONFLICT', /state of residence differs/],
    [410, 'EXPIRED', /expired/], [404, 'NOT_FOUND', /find this draft/],
    [503, 'INTERNAL_ERROR', /Try again/], [403, 'LOCATION_UNAVAILABLE', /unavailable for the location/],
  ] as const) {
    const html = check(locations, savedDraftIssue(status, { code, error: 'private detail' }));
    assert.match(html, pattern);
    assert.match(html, /Start fresh/);
    assert.doesNotMatch(html, /<select /);
  }
});

test('one rental property selector already has the explicit declaration in the deposit drawer', () => {
  const html = renderToStaticMarkup(React.createElement(GuidedFieldDrawer, {
    notice, userValues: locations, showResidence: true, activeFieldKey: null, isSignatureAdopted: false,
    isAffirmed: false, validation: validateNoticeDraft(notice, locations),
    onChange: noop, onFieldFocus: noop, onAffirmationChange: noop, onAdoptSignature: noop,
    onNextRequiredField: noop, onReviewLetter: noop, onCompleteDrawer: noop, onResetDraft: noop,
  }));
  assert.equal(html.match(/name="propertyState"/g)?.length, 1);
  const selector = html.match(/<select [^>]*name="propertyState"[^>]*>[\s\S]*?<\/select>/)?.[0] || '';
  assert.match(selector, /<option value="TX" selected="">Texas<\/option>/);
});

test('recovery keeps the original declarations and expiry without persisting a review URL', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const sessionStorage = new Map<string, string>();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { sessionStorage: {
    getItem: (key: string) => sessionStorage.get(key) || null,
    setItem: (key: string, value: string) => sessionStorage.set(key, value),
  } } });
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'window', previous); else Reflect.deleteProperty(globalThis, 'window'); });
  const savedLink = { ...locations, expiresAt: '2026-12-31T00:00:00Z' };
  const untrusted = { ...savedLink, stageId: 'private detail', reviewUrl: 'private detail' };
  saveNoticeDraft(notice.slug, { userValues: locations, savedLink: untrusted });
  assert.deepEqual(loadNoticeDraft(notice.slug)?.savedLink, savedLink);
  assert.doesNotMatch([...sessionStorage.values()].join(''), /stageId|reviewUrl/);
});

test('WebMCP rejects stale previews and changes to protected locations, before applying personal fields', async t => {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  globalThis.fetch = async () => Response.json({ revision: 1, templates: [entry] });
  const workspace: WorkspaceTools = {
    notice, currentValues: locations, canEdit: true, canPreview: false, savedLink: locations,
    onUpdateValues: () => assert.fail(), getPreview: assert.fail, getStatus: assert.fail,
    onSelectTier: assert.fail, onRecommendTier: assert.fail, onReceiptEmailChange: assert.fail,
  };
  const tools = createWorkspaceTools(() => workspace, new AbortController().signal);
  const call = (name: string, args = {}) => tools.find(tool => tool.name === name)!.execute(args);
  const response = await call('get_docket_preview');
  assert.equal('success' in response && response.success, false);
  for (const key of ['consumerResidenceState', 'propertyState']) {
    const changed = await call('fill_docket_fields', { fields: { [key]: 'IL', senderFullName: 'private detail' } });
    assert.equal('nextAction' in changed && changed.nextAction, 'start_fresh');
  }
});

test('a legacy link accepts only the requested declaration while waiting for server approval', async t => {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  globalThis.fetch = async () => Response.json({ revision: 1, templates: [entry] });
  const edits: Record<string, string>[] = [];
  const workspace: WorkspaceTools = {
    notice, currentValues: {}, canEdit: true, canPreview: false, stageIssue: 'location',
    missingStageLocations: ['consumerResidenceState'],
    onUpdateValues(fields) { edits.push(fields); }, getPreview: assert.fail, getStatus: assert.fail,
    onSelectTier: assert.fail, onRecommendTier: assert.fail, onReceiptEmailChange: assert.fail,
  };
  const tools = createWorkspaceTools(() => workspace, new AbortController().signal);
  const fill = tools.find(tool => tool.name === 'fill_docket_fields')!;
  for (const fields of [
    { consumerResidenceState: 'CA' }, { propertyState: 'TX' },
    { consumerResidenceState: 'DC', senderFullName: 'private detail' },
  ]) {
    const result = await fill.execute({ fields });
    assert.equal('success' in result && result.success, false);
  }
  await fill.execute({ consumerResidenceState: 'dc' });
  assert.deepEqual(edits, [{ consumerResidenceState: 'DC' }]);
});

test('inline location offers explicit reuse in either direction only where both declarations qualify', () => {
  const render = (values: Record<string, string>, availability = entry) => renderToStaticMarkup(
    React.createElement(InlineLocationStep, { availability, values, onChange: noop, decision: evaluateTemplateAvailability(availability, values) }));
  assert.match(render({ propertyState: 'TX' }), /I also live in Texas/);
  assert.match(render({ consumerResidenceState: 'DC' }), /My rental is also in Washington, D.C./);
  assert.doesNotMatch(render({ senderState: 'TX', recipientState: 'TX', senderFullName: 'private detail' }), /also in|also live|private detail|value="TX" selected=""/);
  assert.doesNotMatch(render({ consumerResidenceState: 'TX' }, { ...entry, propertyRules: [{ mode: 'allowlist', states: ['WA'] }] }), /also in|47 states/);
  for (const state of ['AZ', 'CA', 'NC']) {
    const denied = render({ propertyState: state });
    assert.ok(denied.includes(GEOGRAPHIC_AVAILABILITY_MESSAGE));
    assert.doesNotMatch(denied, /also live/);
  }
});
