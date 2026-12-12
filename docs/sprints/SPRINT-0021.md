# SPRINT-0021 — Geographic availability and nationwide credit dispute hold

**Deployed · December 12, 2026 · [Production evidence](evidence/SPRINT-0021/README.md#production-cutover--december-12-2026)**

[Chapter 0001 — Reliable commerce and customer continuity](../chapters/CHAPTER-0001-reliable-commerce-and-customer-continuity.md) · [Master specification](../DOCKETSTAMP_MASTER_BUILD_SPEC.md) · [Agentic expansion](../DOCKETSTAMP_AGENTIC_EXPANSION.md) · [Planning record](drafts/SPRINT-0021-MERGE-NOTES.md)

## Pyramid Index

- **L0** — Hold paid credit disputes nationwide and exclude AZ, CA and NC from new preparation while keeping eight letters discoverable under the proposed policy.
- **L1** — Pause credit independently. Separate public listings from eligibility. Test saved drafts and checkout. Activate geography only after the compatible build is serving traffic.
- **L2** — [Decisions](#decisions-for-review) · [Work sequence](#implementation-plan) · [Test matrix](#acceptance-matrix) · [Release and rollback](#release-and-rollback) · [Follow-up](#follow-up-release)

## Decisions for review

**Confirmed scope** — A residence or property state that conflicts with a saved link requires a fresh draft. Preserve the original draft and its expiry. Schedule terminology and broader documentation cleanup in a separate release after geographic enforcement is verified.

| Decision | Proposed outcome |
| --- | --- |
| Priority | Start after Zeke’s review, ahead of new acquisition spend. Target a staging candidate within 24–48 hours of kickoff. Keep Sprint 0020 separate. |
| Credit | Pause `credit-report-dispute-request` nationwide, including aliases. Keep `debt-dispute-information-request` subject to ordinary policy. |
| Geography | Require `consumerResidenceState` for all new letters. Also require `propertyState` for move-out, deposit and repair. Either applicable state in AZ, CA or NC stops preparation. |
| Customer access | Show eligible public examples before declaration. Explicit declarations determine access to personalized work. A mailing address, recipient, IP or inferred location cannot establish residence or property state. |
| Existing customers | Recheck saved drafts against current rules. Honor valid prior locks, including unpaid locks. Preserve frozen content and existing fulfillment obligations. |
| Ownership | Codex handles engineering, review and evidence. Zeke controls approval, human admin actions, campaigns and counsel engagement. Planning alone changes nothing live. |

These are interim service restrictions. The other 47 states and DC remain subject to existing rules and further review. Keep the [October legal research](../legal/STATE_LAUNCH_REVIEW_2026-10-20.md) as historical context. Record jurisdiction and product decisions with owner, evidence, date and next review. Do not describe coverage as legal clearance.

## Overview

The December 12 production read showed revision 0, all nine templates available and unrestricted geography. Local simulations reduced public listings to six with the property rule alone and zero with both rules. This follows the [Sprint 0018 publication rule](../acquisition/2026-12-05-docketstamp-browser-readiness.md#server-rendering-and-policy). The new rule supersedes that requirement for partial geographic coverage only. Confirm the current revision and expected slug set at kickoff.

**Two changes must happen in order.** A credit-only save can persist a complete unrestricted global policy. Updated defaults then have no effect on that document. Deploy and verify discovery support first, then apply both geographic dimensions in one reviewed global change. Never restore the old all-states policy as a recovery shortcut.

## Staging UX acceptance

Give the quick check letter context and a reassuring line explaining availability in 47 states and Washington, D.C., excluding AZ, CA and NC. Explain a geographic denial specifically. Advance automatically on valid declarations and carry the entered property state into the deposit editor.

## Implementation plan

### 0. Contain credit exposure independently

1. After authorization, record the environment, served build, revision, current review and enabled flags, effective coverage and exact public slug set. Compare staging and production independently.
2. Zeke uses **Templates & coverage** to pause only the credit template with a recorded reason. Retain existing holds and review evidence. If already paused, verify instead of resaving. Record audit reference and read back the revision, public availability, direct route, aliases and agent listings. Leave geography unchanged here.
3. Inventory pending credit orders and other potentially affected locks by status at both cutoffs. Record unavailable residence as unknown. Escalate exceptions to Zeke without altering orders, cancelling intents, refunding, re-rendering or dispatching.
4. In parallel, Zeke checks active Google and Meta campaigns, excludes the three states where applicable and withdraws credit promotions. Record channel, timestamp and verified result or access blocker. The previous Google Ads connection supported test accounts only. Keep new spend on hold pending verification. Ad location cannot screen rental property state.
5. Prepare counsel questions on NC registration and template review, current AZ certification rules, CA software and territorial scope, and federal CROA plus state credit-services rules, including marketing, fee timing and cancellation. Track sensitive credit data handling and remaining-state review separately. Require a documented decision before proposing any reopening.

### 1. Build one policy contract

- **Public listings.** A template passes its enablement and review checks and has at least one allowed residence after combining global and template rules. For tenant templates there must also be at least one allowed property state. Evaluate the two sets independently over all 51 codes. They can be different. Empty or disjoint rules within either required dimension mean no listing.
- **Personalized preparation.** Keep the shared evaluator authoritative for actual declarations. A known blocked state ends the check immediately, even when the other declaration is missing. Missing and invalid values receive field-specific prompts. Malformed or unreadable policy denies new work. Never use public listing status as authorization.
- **Persistence.** Set safe missing-document defaults for both exclusions and the credit pause. Keep new or missing template entries disabled. An existing document retains its own rules until the audited update. Require the persisted credit pause before production rollout to avoid an unintended change from a missing document. Test both storage cases and fail closed on environment mismatch.
- **Admin protection.** Show current and proposed effective coverage and the credit status. Compute the proposal from fresh rules. Convert unrestricted rules to blocklists, union exclusions into existing blocklists and subtract exclusions from allowlists. Preserve every stricter rule, pause, review requirement, source and digest. Reject ordinary saves that would restore a protected state or reopen credit, including direct admin API calls. Preserve emergency pauses. A future relaxation needs its own reviewed change.
- **Audit.** Reuse human-only `controls.manage`, confirmation, expected revision, template digest, reason, request ID and atomic audit. Reload on conflict and retry an uncertain save only with the identical request. Avoid startup writes and raw Firestore edits.

### 2. Align the customer and agent paths

- Use the same public rule on home, pricing, library, companies, account choices, Instagram links and publishing, job pages, public editors, search metadata, JSON-LD, sitemap, OpenAPI, `llms.txt` and MCP listings. Keep the Instagram directory fallback and private URLs’ indexing protections. Preserve unavailable routes with no offer, direct preparation link or indexable metadata. The availability endpoint may still describe held entries as unavailable.
- Before personal input, show a short coverage notice next to the start action and state selectors. Add matching geographic availability sections to Terms and Disclaimer. Publish the relevant wording with the effective policy, including on refreshed pages. Explain residence, rental property and the recipient distinction. Keep required disclosures on blocked and retry screens. Replace the Santa Monica homepage sample with an eligible fictional rental and verify its citation. Keep samples out of real drafts.
- Apply the same checks to direct URLs, aliases, account prefill, local recovery, WebMCP, REST and MCP preview and stage, saved-link retrieval and checkout. Publish required location fields per job for agents. Use the same property value for the check, address, preview, citation and frozen letter. State changes invalidate signature, affirmation, stale verification and checkout readiness.
- On resume, validate stored declarations against stored policy facts and incoming values before returning any draft content. A missing legacy field can be supplied explicitly. A conflict requires a fresh draft with new declarations. Preserve the old link and its original expiry, with no transfer of blocked content. Distinguish unavailable, missing, conflict, expired and retryable failures. Ignore stale responses and preserve compatible unsaved edits.
- Preserve transactional policy reads for new stages and frozen orders. Check fresh requests early enough to avoid unnecessary verification and attempt creation. Keep valid lock recovery separate. Denied new work must leave no usable link, stranded attempt, new order, payment intent or dispatch.
- Keep location screening alone out of `draft_edit_started` and Instagram first-edit attribution. Confirm a subsequent real edit still counts once. Exclude declaration values, links, letter text and customer information from analytics and evidence.

### 3. Verify the candidate

| Area | Primary files and checks |
| --- | --- |
| Policy and admin | [Evaluator](../../src/lib/docket/template-policy.ts), [store](../../lib/template-policy-store.ts), [admin route](../../app/api/admin/console/templates/route.ts), [panel](../../components/admin/TemplateGovernancePanel.tsx), availability endpoint and client |
| Discovery | [Public gate](../../src/components/docket/PublicTemplateGate.tsx), [home sample](../../src/components/docket/InteractiveHomeWorkbench.tsx), [jobs](../../app/send/[jobSlug]/page.tsx), [sitemap](../../app/sitemap.ts), [IG paths](../../lib/social/ig-hub.ts), [Terms](../../app/terms/page.tsx), [Disclaimer](../../app/disclaimer/page.tsx) |
| Preparation | [Workspace](../../src/components/docket/DocumentWorkspace.tsx), [selectors](../../src/components/docket/TemplateLocationFields.tsx), [account chooser](../../components/account/NoticePrefillChooser.tsx), [hydration](../../src/hooks/useAgentHydration.ts), [stage store](../../app/api/docket/stage/stage-store.ts), [lock](../../app/api/docket/lock-and-intent/route.ts) |
| Agents and proof | [WebMCP](../../src/hooks/useWebMcpTools.ts), [MCP](../../app/api/mcp/route.ts), [OpenAPI](../../app/.well-known/openapi.json/route.ts), [agent guidance](../../app/llms.txt/route.ts), [policy tests](../../tests/public-job-policy.test.ts), [browser runner](../../scripts/agent-readiness/browser.mjs) |

Update the governing policy sections in both specifications and [architecture](../../ARCHITECTURE.md) in this release. Preserve existing Sprint 0020 browser-runner and test edits. Replace the runner’s assumption that a required state always suppresses a page. Use independently specified expected slugs so a broken production predicate cannot validate itself.

## Acceptance matrix

| Scenario | Required evidence |
| --- | --- |
| Proposed rules only | Exactly eight matching public jobs, eight public editor URLs in the sitemap and 24 job/tier paths. Credit and all aliases withdrawn. Debt validation remains available. Verify exact sets across lists and appropriate compatible subsets in directories and IG. |
| All jurisdictions | For each tenant template, 2,304 of 2,601 residence/property pairs pass. Each active non-tenant template accepts 48 residences. Credit accepts none. Include DC and distinct allowed residence/property states. |
| Mixed locations | CA resident with TX property, TX resident with AZ property and NC resident without property all stop. DC resident with TX property and TX resident mailing Roku in CA pass. A sender address never supplies the declaration. |
| Stricter settings | Global pause, hold, required review stale or expired, empty allowlist, disjoint rules, all blocked and invalid policy each withdraw affected offers. Never force the catalog back to eight. |
| Saved state conflicts | Change residence or property state on a saved link, including between two eligible states. Require a fresh draft. Verify the original contents, link and expiry remain unchanged and that reopening the original still checks current policy. |
| Draft continuity | Test prefilled, staged and manual entry, missing legacy declarations, blocked resume, private headers, expiry, Back, refresh, delayed responses and two tabs. State-only denial produces no draft-start event. |
| Concurrent changes | Race admin changes against stage and lock. Verify stale revisions, digest conflicts, retries and audit counts. Pre-cutoff locks retain identical bytes through simulated payment and dispatch. A post-cutoff denial incurs zero side effects. |
| Administrative recovery | Rehearse absent, credit-only, already restricted and stricter policies. Reject weakening resets. Confirm the recovery build retains restrictions and serves the allowed catalog. |

Run `npm run test:template-governance`, `npm run test:agent-readiness`, `npm run test:robustness`, `npm run test:ig`, `npm run test:attribution`, `npm test`, `npx tsc --noEmit`, `npm run build` and `git diff --check`. Record baseline failures separately and resolve regressions. Prove all [six invariants](../../AGENTS.md) using the [existing acceptance matrix](SPRINT-0018.md#invariant-acceptance-matrix), including permitted hardware, required disclosures, one-page clear zones, preview/print parity, frozen snapshots and Lob key isolation.

Use [hosted staging checks](../../scripts/agent-readiness/README.md) at 320, 390 and 1280 px with synthetic fixtures, verified Stripe test mode, mock CASS and simulated fulfillment. Inspect server HTML, hydrated pages, keyboard access and policy refresh. Run deposit and Roku through frozen review to payment readiness. Stop before submission. Exercise both denial and recovery. Keep staging excluded from search.

## Release and rollback

1. **Before promotion** — Codex records the exact candidate, staging policy revisions, expected slug diff, redacted test results, browser evidence and rollback rehearsal under `docs/sprints/evidence/SPRINT-0021/` during execution. Obtain Zeke’s release decision on this evidence.
2. **Deploy before activating geography** — Confirm the compatible build serves all traffic with the credit pause intact. Remove old serving revisions from rotation. Verify discovery and disclosures with the current policy. Stop if the build, coverage or audit differs from the reviewed proposal.
3. **Activate once** — Zeke reloads production policy, confirms both global rules in one audited save and verifies the credit pause. Record the UTC cutoff and resulting revision. Verify public API rules, exact listings, sitemap, index directives, terms, agent output and signed-out pages from fresh sessions. Production checks remain read-only outside the authorized admin changes.
4. **Recover safely** — On a leak, pause affected new work via human admin and investigate. On catalog loss, retain restrictions and repair forward or use a rehearsed compatible build. Never delete policy, restore unrestricted defaults or send traffic to the old discovery code. Recheck the matrix after recovery. Preserve existing orders throughout.

## Definition of done

- [x] The staging candidate passes the matrix, all six invariants and Codex review. Record the owner and release decision for any unrelated test failure.
- [x] The release record separately identifies credit containment, compatible build, geographic activation, production readback and rollback target. Pending operations remain open.
- [x] Open orders, campaign verification and counsel review each have a named owner, status and next review date. Unverified access stays visible. No hold expires automatically.

## Follow-up release · Delivered separately

After enforcement is verified, handle terminology independently. Replace the two customer/API “cartridge” errors, move active imports to `ALL_DOCUMENT_TEMPLATES`, update comments and reconcile the Master, Agentic and architecture documents with the current registry, pricing and scoped amendments. Preserve historical documents, exported compatibility names where consumed, machine values, slugs, aliases, audit records, digests and frozen bytes. Require unchanged registry output and regression tests. This cleanup does not delay the compliance release.

## Inline editor amendment

New letters open in the editor. Before required states qualify, show an anonymous preview and the location fields only. A declared rental state is also the editable letter field. Offer an explicit same-state shortcut in either direction when both rules allow it. Never infer residence from IP, postal addresses or property alone. Keep stage conflicts, expiry and service failures separate.

## Open decisions

Production rollout approved and verified. See the [release record](evidence/SPRINT-0021/README.md) for cutoffs and recovery. Counsel and campaigns remain separate.
