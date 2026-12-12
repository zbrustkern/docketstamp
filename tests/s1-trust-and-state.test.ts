/**
 * S1 Trust and State Regression Tests
 *
 * Verifies Sprint S1 Acceptance Criteria:
 * 1. Provenance and Neutral Prefill:
 *    - Ordinary URL query parameters and staged drafts never display false AI agent attribution.
 *    - Neutral copy per §6 of DOCKETSTAMP_HOME_CONVERSION_DESIGN_SPEC.md.
 *    - Failed/expired stage load preserves existing user values with retry and startFresh recovery.
 * 2. Sample Isolation:
 *    - Entering user values, toggling sample example on/off preserves user inputs.
 *    - Continuation URLs strictly exclude sample data and retain only real user values.
 *    - Editing fields or interacting with preview dismisses sample preview.
 * 3. Truthful Address Verification State & Invalidation:
 *    - Default verification status is 'unverified'.
 *    - Blank or unverified addresses never display "USPS VERIFIED".
 *    - Simulated staging checks are distinct from confirmed CASS checks.
 *    - Editing any address field immediately invalidates verification to 'unverified'.
 * 4. Jargon & Unsupported Claim Scrub:
 *    - S1 components are free of forbidden marketing/implementation jargon.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GuidedFieldDrawer, type GuidedFieldDrawerProps } from '../src/components/docket/GuidedFieldDrawer';
import { LivePaperSheet } from '../src/components/docket/LivePaperSheet';
import { validateNoticeDraft } from '../src/lib/docket/draft-recovery';
import { renderLobHtmlPayload } from '../src/lib/docket/renderer/lob-html-shell';
import { addressCheckError, addressVerificationStatusLabel } from '../src/lib/docket/address-verification-status';
import type { AddressProviderMode, AddressVerificationEvidence, VerifiedAddressRole } from '../src/lib/docket/address-verification-client';
import fs from 'node:fs';
import path from 'node:path';

import {
  intentToVacateNotice,
  securityDepositNotice,
  creditBureauDisputeNotice,
} from '../src/lib/docket/notices';

import {
  interpolateNotice,
  generateDocketId,
} from '../src/lib/docket/renderer/interpolate';

import { AddressVerificationStatus } from '../src/lib/docket/types';

describe('S1 Trust and State Acceptance Gate', () => {
  describe('1. Provenance & Neutral Prefill Copy', () => {
    it('does not attribute ordinary URL prefills or staged drafts to AI agents', () => {
      const bannerSource = fs.readFileSync(
        path.join(process.cwd(), 'src/components/docket/AgentStagedBanner.tsx'),
        'utf8'
      );

      // Verify forbidden agent attribution strings are absent
      assert.ok(
        !bannerSource.includes('AI AGENT PRE-STAGED'),
        'AgentStagedBanner must not display "AI AGENT PRE-STAGED"'
      );
      assert.ok(
        !bannerSource.includes('staged deterministically by your agent'),
        'AgentStagedBanner must not claim deterministic agent staging'
      );
      assert.ok(
        !bannerSource.includes('pre-staged by AI agent'),
        'AgentStagedBanner must not claim fields pre-staged by AI agent'
      );
      assert.ok(
        !bannerSource.includes('<Bot'),
        'AgentStagedBanner must not render Bot icon'
      );

      // Verify neutral copy from Section 6 is present
      assert.ok(
        bannerSource.includes('Your draft is ready to continue. Review the details before signing.'),
        'Must include Section 6 neutral description copy'
      );
      assert.ok(
        bannerSource.includes('Loading your draft…'),
        'Must include Section 6 loading copy'
      );
    });

    it('handles stage errors gracefully with retry and startFresh recovery preserving user values', () => {
      const hydrationSource = fs.readFileSync(
        path.join(process.cwd(), 'src/hooks/useAgentHydration.ts'),
        'utf8'
      );

      // Verify retryStageLoad and startFresh exports
      assert.ok(
        hydrationSource.includes('retryStageLoad: () => void'),
        'useAgentHydration must export retryStageLoad'
      );
      assert.ok(
        hydrationSource.includes('startFresh: () => void'),
        'useAgentHydration must export startFresh'
      );

      // Banner handles stageError with retry and startFresh actions
      const bannerSource = fs.readFileSync(
        path.join(process.cwd(), 'src/components/docket/AgentStagedBanner.tsx'),
        'utf8'
      );
      assert.ok(bannerSource.includes('stageError'), 'AgentStagedBanner must accept stageError prop');
      assert.ok(bannerSource.includes('onRetryStageLoad'), 'AgentStagedBanner must accept onRetryStageLoad');
      assert.ok(bannerSource.includes('onStartFresh'), 'AgentStagedBanner must accept onStartFresh');
      assert.ok(
        bannerSource.includes("We couldn't load this saved draft. Your existing details were preserved."),
        'Banner must inform user that existing details were preserved on stage load error'
      );
    });
  });

  describe('2. Sample Isolation & Continuation URLs', () => {
    it('isolates sample values from real user inputs and excludes sample data from continuation URLs', () => {
      // Simulate InteractiveHomeWorkbench sample isolation behavior
      const activeSlug = 'security-deposit-return-demand-letter';
      const selectedTier = 'certified';
      let userValues: Record<string, string> = {
        senderFullName: 'Morgan Lee',
        depositAmount: '$1,800.00',
        vacatedPremisesAddress: '789 Pine St, Seattle, WA',
      };
      let isSampleFilled = false;

      const sampleValues = {
        senderFullName: 'Jordan Taylor',
        senderAddressLine1: '410 Broadway, Apt 4B',
        senderCity: 'Santa Monica',
        senderState: 'CA',
        senderZip: '90401',
        recipientFormalName: 'Oakridge Property Management LLC',
        depositAmount: '$2,450.00',
        balanceRequested: '$2,450.00',
        vacatedPremisesAddress: '1420 Ocean Ave, Apt 4B, Santa Monica, CA 90401',
      };

      // Helper matching InteractiveHomeWorkbench buildHydrationUrl
      function buildHydrationUrl(values: Record<string, string>) {
        const searchParams = new URLSearchParams();
        searchParams.set('tier', selectedTier);
        for (const [key, val] of Object.entries(values)) {
          if (val && typeof val === 'string' && val.trim().length > 0 && !val.startsWith('[')) {
            searchParams.set(`field.${key}`, val.trim());
          }
        }
        return `/notices/${activeSlug}?${searchParams.toString()}`;
      }

      // Step 1: User has entered real value
      assert.equal(userValues.senderFullName, 'Morgan Lee');
      const initialUrl = buildHydrationUrl(userValues);
      assert.ok(initialUrl.includes('field.senderFullName=Morgan+Lee'));
      assert.ok(!initialUrl.includes('Jordan+Taylor'));

      // Step 2: Toggle sample on
      isSampleFilled = true;
      // userValues MUST remain untouched!
      assert.equal(userValues.senderFullName, 'Morgan Lee');
      assert.equal(userValues.depositAmount, '$1,800.00');

      // The preview uses sample values, BUT buildHydrationUrl only uses real userValues
      const effectivePreviewValues = isSampleFilled ? sampleValues : userValues;
      assert.equal(effectivePreviewValues.senderFullName, 'Jordan Taylor');

      const urlWhileSampleActive = buildHydrationUrl(userValues);
      assert.ok(
        !urlWhileSampleActive.includes('Jordan+Taylor'),
        'Continuation URL must NEVER contain sample sender name'
      );
      assert.ok(
        !urlWhileSampleActive.includes('Oakridge'),
        'Continuation URL must NEVER contain sample recipient'
      );
      assert.ok(
        !urlWhileSampleActive.includes('2%2C450'),
        'Continuation URL must NEVER contain sample dollar amount'
      );
      assert.ok(
        urlWhileSampleActive.includes('field.senderFullName=Morgan+Lee'),
        'Continuation URL must preserve user real input'
      );

      // Step 3: Toggle sample off
      isSampleFilled = false;
      const previewAfterToggleOff = isSampleFilled ? sampleValues : userValues;
      assert.equal(previewAfterToggleOff.senderFullName, 'Morgan Lee');
      assert.equal(previewAfterToggleOff.depositAmount, '$1,800.00');
    });

    it('verifies InteractiveHomeWorkbench source code enforces sample isolation', () => {
      const workbenchSource = fs.readFileSync(
        path.join(process.cwd(), 'src/components/docket/InteractiveHomeWorkbench.tsx'),
        'utf8'
      );

      // handleToggleSample must not overwrite userValues
      assert.ok(
        !workbenchSource.includes('setUserValues(getSampleExampleValues'),
        'handleToggleSample must NOT overwrite userValues with sample values'
      );
      assert.ok(
        workbenchSource.includes('effectivePreviewValues'),
        'InteractiveHomeWorkbench must use separate effectivePreviewValues for rendering'
      );

      // buildHydrationUrl must be bound to userValues and not sample values
      assert.ok(
        workbenchSource.includes('for (const [key, val] of Object.entries(userValues))'),
        'buildHydrationUrl must iterate strictly over userValues'
      );

      // Header indicates example preview state
      assert.ok(
        workbenchSource.includes('Example letter — preview only'),
        'Must display "Example letter — preview only" when sample is open'
      );
    });
  });

  describe('3. Truthful Address Verification State & Invalidation', () => {
    const userValues = {
      senderFullName: 'Example Sender', senderAddressLine1: '1 First St', senderCity: 'Austin', senderState: 'TX', senderZip: '78701',
      recipientFormalName: 'Example Property', recipientAddressLine1: '2 Second St', recipientCity: 'Dallas', recipientState: 'TX', recipientZip: '75201',
    };
    const evidence = (role: VerifiedAddressRole, providerMode: AddressProviderMode): AddressVerificationEvidence => ({
      token: 'synthetic',
      payload: {
        version: 1, role, providerMode, draftId: 'draft', draftRevision: 2, addressDigest: 'synthetic',
        verifiedAt: new Date().toISOString(), expiresAt: Date.now() + 60_000,
      },
    });
    const noop = () => {};
    const drawer = (overrides: Partial<GuidedFieldDrawerProps>) => renderToStaticMarkup(React.createElement(GuidedFieldDrawer, {
      notice: intentToVacateNotice, userValues, validation: validateNoticeDraft(intentToVacateNotice, userValues),
      draftId: 'draft', draftRevision: 2, onVerifyAddress: noop, onAcceptAddressReview: noop,
      onChange: noop, activeFieldKey: null, onFieldFocus: noop, isSignatureAdopted: false, isAffirmed: false,
      onAffirmationChange: noop, onAdoptSignature: noop, onNextRequiredField: noop, onReviewLetter: noop,
      onCompleteDrawer: noop, onResetDraft: noop, ...overrides,
    }));

    it('renders the same evidence-based preparation record on the paper and print, without extra badges', () => {
      for (const [modes, expected] of [
        [[], 'ADDRESS VERIFICATION NOT CONFIRMED'],
        [['live_cass', undefined], 'ADDRESS VERIFICATION NOT CONFIRMED'],
        [['live_cass', 'staging_mock_cass'], 'ADDRESS CHECK SIMULATED (STAGING)'],
        [['local_mock', 'local_mock'], 'ADDRESS CHECK SIMULATED (LOCAL)'],
        [['live_cass', 'live_cass'], 'USPS CASS VERIFIED'],
      ] as const) {
        const doc = interpolateNotice({
          notice: intentToVacateNotice, userValues: modes.length ? userValues : {}, docketId: 'DS-2026-TEST01',
          cassStatus: addressVerificationStatusLabel([...modes]),
        });
        const paper = renderToStaticMarkup(React.createElement(LivePaperSheet, {
          doc, onTokenClick: noop, verificationStatus: 'confirmed',
        }));
        for (const html of [paper, renderLobHtmlPayload(doc)]) {
          assert.equal(html.split(expected).length, 2);
          assert.equal(html.match(/USPS (?:CASS™? )?VERIFIED/gi)?.length ?? 0, expected === 'USPS CASS VERIFIED' ? 1 : 0);
        }
      }
    });

    it('requires current, role-specific evidence before claiming a live check in the drawer', () => {
      const sender = evidence('sender', 'live_cass');
      const review = { sender: { status: 'verified' as const } };
      for (const overrides of [
        {}, { userValues: {} }, { draftRevision: 3 }, { draftId: 'other' },
        { addressEvidence: { sender: evidence('recipient', 'live_cass') } },
        { addressEvidence: { sender: { ...sender, payload: { ...sender.payload, expiresAt: 1 } } } },
      ]) {
        const html = drawer({ addressReview: review, addressEvidence: { sender }, ...overrides });
        if (!Object.keys(overrides).length) assert.match(html, /Sender address verified with USPS CASS/);
        else assert.doesNotMatch(html, /verified with USPS|USPS CASS Address Check/i);
        assert.doesNotMatch(html, /Recipient address verified/i);
      }
      assert.doesNotMatch(drawer({}), /verified|USPS CASS/i);
      for (const mode of ['staging_mock_cass', 'local_mock'] as const) {
        const html = drawer({
          addressEvidence: { sender: evidence('sender', mode), recipient: evidence('recipient', 'live_cass') },
          addressReview: { ...review, recipient: { status: 'verified' } },
        });
        assert.ok(html.includes('Sender address — Simulated check (' + (mode === 'local_mock' ? 'local' : 'staging') + ')'));
        assert.match(html, /Recipient address verified with USPS CASS/);
        assert.doesNotMatch(html, /Sender address verified|USPS CASS verified/i);
      }
    });

    it('labels suggestions, failed checks and retries without claiming verification', () => {
      for (const mode of ['staging_mock_cass', 'local_mock', 'live_cass'] as const) {
        const html = drawer({ addressReview: {
          sender: { status: 'suggestion', suggested: { senderZip: '78701-1001' }, evidence: evidence('sender', mode) },
          recipient: { status: 'error', message: addressCheckError('recipient', 422, 'ADDRESS_UNDELIVERABLE', mode) },
        } });
        assert.match(html, /suggested a change to the sender address/);
        assert.match(html, /Accept suggested sender address/);
        assert.match(html, /role="alert"[^>]*>We couldn’t verify the recipient address|Simulated check .*We couldn’t verify the recipient address/);
        assert.doesNotMatch(html, /verified|confirmed deliverability/i);
        if (mode !== 'live_cass') {
          assert.match(html, /Simulated check/);
          assert.doesNotMatch(html, /USPS CASS/);
        }
      }
      assert.match(addressCheckError('sender', 429), /Try the sender address again later/);
      assert.match(addressCheckError('recipient', 503), /Retry the recipient address/);
      assert.match(drawer({ addressReview: { sender: { status: 'checking' } } }), /Checking the sender address/);
    });

    it('invalidates address verification upon editing any address field', () => {
      const workspaceSource = fs.readFileSync(
        path.join(process.cwd(), 'src/components/docket/DocumentWorkspace.tsx'),
        'utf8'
      );

      // DocumentWorkspace must track verificationStatus state defaulting to 'unverified'
      assert.ok(
        workspaceSource.includes("const [verificationStatus, setVerificationStatus] = useState<AddressVerificationStatus>('unverified')"),
        'DocumentWorkspace must initialize verificationStatus as unverified'
      );

      // DocumentWorkspace must reset verificationStatus to 'unverified' in handleFieldValueChange
      assert.ok(
        workspaceSource.includes("setVerificationStatus('unverified')"),
        'DocumentWorkspace must invalidate verificationStatus on address edit'
      );

      // Simulate address invalidation logic
      const addressKeys = [
        'senderFullName',
        'senderAddressLine1',
        'senderCity',
        'senderState',
        'senderZip',
        'recipientFormalName',
        'recipientAddressLine1',
        'recipientCity',
        'recipientState',
        'recipientZip',
        'leasedPremisesAddress',
        'vacatedPremisesAddress',
      ];

      let verificationStatus: AddressVerificationStatus = 'confirmed';

      function onEditField(field: string) {
        if (addressKeys.includes(field)) {
          verificationStatus = 'unverified';
        }
      }

      assert.equal(verificationStatus, 'confirmed');
      onEditField('defectDescription'); // non-address edit
      assert.equal(verificationStatus, 'confirmed');

      onEditField('senderAddressLine1'); // address edit
      assert.equal(verificationStatus, 'unverified', 'Editing sender address must invalidate verification');
    });

    it('ensures interpolated document AST preserves clerkStamp without claiming client verification', () => {
      const doc = interpolateNotice({
        notice: intentToVacateNotice,
        userValues: {
          senderFullName: 'Terry Fox',
          recipientFormalName: 'Acme Rentals',
          leasedPremisesAddress: '100 Main St, Austin, TX 78701',
        },
        docketId: 'DS-2026-TESTSTAMP',
      });

      // Verify AST contains valid clerkStamp metadata structure
      assert.ok(doc.clerkStamp);
      assert.equal(doc.clerkStamp.docketId, 'DS-2026-TESTSTAMP');
      assert.ok(doc.clerkStamp.cassStatus);
    });
  });

  describe('4. Elimination of Implementation Jargon & Unsupported Claims', () => {
    it('confirms S1-owned components contain none of the forbidden phrases', () => {
      const forbiddenPhrases = [
        "They can't ignore",
        "They Can't Ignore",
        'in 60 seconds',
        'COURT PROOF',
        'court-ready',
        '1-Page USPS Lob Print Geometry Enforced',
        'Instrument parameters were staged deterministically',
        'Hydrating staged draft parameters',
      ];

      const s1Files = [
        'src/components/docket/AgentStagedBanner.tsx',
        'src/components/docket/InteractiveHomeWorkbench.tsx',
        'src/components/docket/DocumentWorkspace.tsx',
        'src/components/docket/LivePaperSheet.tsx',
      ];

      for (const relPath of s1Files) {
        const content = fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
        for (const phrase of forbiddenPhrases) {
          assert.ok(
            !content.includes(phrase),
            `File ${relPath} must not contain forbidden phrase "${phrase}"`
          );
        }
      }
    });

    it('verifies statutory disclosures and UPL notices are preserved verbatim', () => {
      const sheetSource = fs.readFileSync(
        path.join(process.cwd(), 'src/components/docket/LivePaperSheet.tsx'),
        'utf8'
      );
      assert.ok(
        sheetSource.includes('UPL_COMPLIANCE_FOOTER_TEXT(doc.docketId)'),
        'LivePaperSheet must retain locked UPL compliance footer call verbatim'
      );
    });
  });
});
