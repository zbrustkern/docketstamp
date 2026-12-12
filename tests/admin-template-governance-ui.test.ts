import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const panel = readFileSync('components/admin/TemplateGovernancePanel.tsx', 'utf8');
const navigation = readFileSync('app/admin/page.tsx', 'utf8');

describe('template governance admin UI contract', () => {
  it('uses the frozen admin API and carries optimistic revision, digest, reason and idempotency on writes', () => {
    assert.match(panel, /fetch\("\/api\/admin\/console\/templates", \{ cache: "no-store" \}\)/);
    assert.match(panel, /const base = \{ expectedRevision: data\.policy\.revision, reason, requestId \}/);
    assert.match(panel, /action: "set_global", \.\.\.base, global: settings/);
    assert.match(panel, /action: "set_template", ...base, slug: selected\.slug, expectedContentDigest: selected\.contentDigest/);
    assert.match(panel, /const requestId = crypto\.randomUUID\(\)/);
    assert.match(panel, /response\.status === 409/);
    assert.match(panel, /Retry exact save/);
  });

  it('exposes review separately from enabled state and renders source and compiled content read-only', () => {
    assert.match(panel, /Enable this letter/);
    assert.match(panel, /Approval never enables a paused template/);
    assert.match(panel, /Explicitly update review record/);
    assert.match(panel, /Read-only compiled letter and fields/);
    assert.match(panel, /Mandatory UPL compliance footer/);
    assert.match(panel, /Source kind/);
    assert.match(panel, /Reproduction status/);
    assert.match(panel, /safeHttpUrl\(source\.url\)/);
    assert.match(panel, /reviewCurrent/);
    assert.match(panel, /Default settings are active/);
  });

  it('makes policy dimensions and grandfathered-lock cutoff visible', () => {
    assert.match(panel, /Where the sender lives/);
    assert.match(panel, /Where the rental is located/);
    assert.match(panel, /never inferred from IP or recipient address/);
    assert.match(panel, /Existing locks can still proceed through payment and dispatch/);
    assert.match(panel, /Site-wide settings/);
  });

  it('keeps state-code text editable until blur and validates every entered state', () => {
    assert.match(panel, /setRawStates\(event.target.value\); onChange.*states: parseStates\(event.target.value\)/);
    assert.match(panel, /if \(!invalidStates.length\) setRawStates\(rule.states.join/);
    assert.match(panel, /invalidStateTokens\(rawStates\)/);
    assert.match(panel, /invalidStateTokens\(draft.settings\[key\].states.join/);
    assert.match(panel, /if \(mode === "all"\).*setRawStates\(""\).*onChange\(\{ mode, states: \[\] \}\)/);
    assert.match(panel, /rule.mode !== "all" &&/);
    assert.match(panel, /fieldset key=\{editorResetEpoch\}/);
    assert.match(panel, /setEditorResetEpoch\(epoch => epoch \+ 1\)/);
    assert.match(panel, /setDraft\(null\)/);
    assert.match(panel, /if \(restored.length\) errors.push/);
  });

  it('preserves exact retry for uncertain outcomes and blocks edits on stale policy', () => {
    assert.match(panel, /response.status >= 400 && response.status < 500\) \{\s*setPending\(null\)/);
    assert.match(panel, /response.status === 409 .*response.status === 401 .*response.status === 403\) \{\s*setPending\(null\);\s*const fresh = await reload/);
    assert.match(panel, /if \(!response.ok \|\| !result.success\) throw new Error/);
    assert.match(panel, /let next = pending/);
    assert.match(panel, /const canWrite = data.canManage && !loadError && !loading && !saving/);
    assert.match(panel, /const disabled = !canWrite \|\| !!pending/);
    assert.match(panel, /disabled=\{!canWrite \|\| !changes.length \|\| !!errors.length \|\| reason.length < 8\}/);
  });

  it('confirms the target, changed values and reason before posting', () => {
    assert.match(panel, /Save changes for .*target[\s\S]*revision .*revision[\s\S]*\.\.\.changes.*Reason/);
    assert.match(panel, /if \(!window.confirm[\s\S]*next.confirmation[\s\S]*setPending\(next\)[\s\S]*method: "POST"/);
    assert.match(panel, /saved.enabled !== next.enabled/);
    assert.match(panel, /describeGeoRule\(saved\[key\]\)/);
    assert.match(panel, /describeGeoRule\(next\[key\]\)/);
    assert.match(panel, /if \(!isGlobal && active.recordReview\) body.review/);
  });

  it('prepares geographic exclusions from a fresh read and displays effective coverage and credit status', () => {
    assert.match(panel, /const fresh = await reload\(\)/);
    assert.match(panel, /const global = fresh.policy.global/);
    assert.match(panel, /residence: withGeographicExclusions\(global\.residence\)/);
    assert.match(panel, /property: withGeographicExclusions\(global\.property\)/);
    assert.match(panel, /Coverage by letter/);
    assert.match(panel, /coverageSummary\(entry, data\.policy\.global\)/);
    assert.match(panel, /coverageSummary\(entry, proposed\)/);
    assert.match(panel, /Credit report disputes ·/);
    assert.match(panel, /Uncheck to pause all new letters/);
    assert.match(panel, /GEOGRAPHIC_AVAILABILITY_MESSAGE/);
  });

  it('is reachable in desktop tabs, mobile navigation, and the protected dashboard content', () => {
    assert.match(navigation, /id: "templates", label: "Templates & Coverage"/);
    assert.match(navigation, /id: "templates", label: "Templates & Coverage", short: "Templates"/);
    assert.match(navigation, /activeTab === "templates" && <TemplateGovernancePanel leaveGuard=\{templateLeaveGuard\} \/>/);
    assert.match(navigation, /aria-label=\{label\}/);
  });
});
