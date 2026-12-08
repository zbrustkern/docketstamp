# SPRINT-0018 — Agent discovery and guest checkout for all nine mailing jobs

**Active · December 8, 2026 · CHAPTER-0001**

[Production release plan and merge rehearsal](SPRINT-0018-PRODUCTION.md) · Hold promotion until the integrated checkout passes staging and the release owner approves the candidate.

Approved for implementation and staging. Apply the [five validator refinements](../acquisition/2026-12-05-docketstamp-browser-readiness.md#december-8-validator-requirements) to frozen structured addresses, sensitive response headers, public MCP origins, explicit tier precedence and migration/branch checks. Production rollout and external publication are separate release decisions.
[Implementation design, exact paths and verification commands](../acquisition/2026-12-05-docketstamp-browser-readiness.md) · [Reliable commerce and customer continuity](../chapters/CHAPTER-0001-reliable-commerce-and-customer-continuity.md)

## Implementation checkpoint · December 8

The staging branch started at `aba963a` with the Sprint 0017 changes already merged. Policy revision 0 exposed all nine jobs on staging before rollout. Existing unrelated working files and the main-only advertising change are excluded. See [browser and evidence commands](../../scripts/agent-readiness/README.md). Run `npm run test:agent-readiness` for the combined offline regression suite.

The release build, TypeScript, 72 agent-readiness checks, 43 document tests, 40 robustness tests and the template governance suite passed locally. The broader suite has two independent advertising issues at the staging base. The legacy audit reports the purchase destination in `lib/admin-console/advertising/web-purchase.ts` and the CSV fixture in `tests/acquisition-cost-evidence.test.ts` fails coverage-end validation. Keep the paid experiment on hold. No live customer payment, mail, registry, search-console or advertising change is part of this staging rollout.

### First hosted verification

On Firebase staging build `build-2026-12-08-001` (`8ec3d23`), Chrome 158 opened a staged deposit request at 1280 px and filled a Roku opt-out at 390 px through a simulated WebMCP host. Both reached the Stripe Payment Element with Link visible, valid frozen addresses and text, and totals of $19.95 and $27.95 respectively. The Roku path selected the recipient after the tier and saved a private review link. Both stopped before submission. The independent MCP SDK 1.26.0 connected, listed nine jobs and checked both preview and stage. These are synthetic staging results, separate from Gate 5.

The first hosted run found a Poppy redirect loop under Firebase’s internal origin rewrite and a 38 px overflow on the 320 px directory. The follow-up returns the configured manifest directly, wraps the directory badge and footer links, permits syntactically valid local MCP inspectors, and filters URL prefills with the same field list as WebMCP. Rerun the hosted checks against the final build before promotion.

## Pyramid Index

- **L0** — A person or their authorized browser agent can find any eligible letter, verify the price and exact text, and reach payment without retyping a staged draft.
- **L1** — Reconcile postal facts, serve all nine jobs, shorten the standard checkout, publish tested agent interfaces and measure discovery and autonomous completion.
- **L2** — [Delivery sequence](#delivery-sequence), [integrity tests](#invariant-acceptance-matrix), [browser trials](#autonomous-browser-matrix), [30 prompts](#fixed-discovery-benchmark), [release decisions](#release-decisions).

## Delivery sequence

The [revised design](../acquisition/2026-12-05-docketstamp-browser-readiness.md) is the implementation contract. Each phase below links to its file list, commands and acceptance tests. This plan builds on the nine-template work in Sprint 0015, mobile address and signature work in 0016, and first-party evidence in 0017. The product owner’s December 8 decisions set the browser policy. The formal dual-CLI review remains outstanding because the sprint skill’s Claude CLI was unavailable.

| Phase and owner | Deliverable | Exit evidence |
| --- | --- | --- |
| [0 · Product and fulfillment](../acquisition/2026-12-05-docketstamp-browser-readiness.md#phase-0--establish-the-offer) | Reconcile Lob and order evidence, consolidate tier descriptions, fix the deposit example and remove global Product markup. Record the scoped browser authorization decision. | Three reviewed price/record rows and a clean schema audit before publication. Collect baseline observations before changing any public surface. |
| [1 · Web and policy](../acquisition/2026-12-05-docketstamp-browser-readiness.md#phase-1--serve-every-eligible-job-in-the-first-response) | Build the shared job registry, samples, all nine server routes, home, directory, library, editor facts, canonical metadata and crawler rules. | Gate 1 covers nine routes, 27 tier paths, 38 directory entries, matching public discovery and fail-closed fixtures. |
| [2 · Workspace and checkout](../acquisition/2026-12-05-docketstamp-browser-readiness.md#phase-2--complete-the-shared-guest-journey) | Consolidate input, address decisions, staged resume and exact review. Provide portable save, recovery and guest Link/card checkout. | Gates 2, 3A and 4 pass at all three widths, with current evidence for each invariant, zero site challenges and transitions under 10 seconds. |
| [3 · Agent interfaces](../acquisition/2026-12-05-docketstamp-browser-readiness.md#phase-3--publish-discovery-and-the-direct-handoff) | Release signed-out Poppy, negotiated remote MCP, deterministic preview, stage-to-browser documentation, WebMCP fill, status and preview. | Gate 3B closes protocol and cross-surface parity. Recheck edge access. Both deployed Poppy validations must pass before Muse testing. |
| [4 · QA and distribution](../acquisition/2026-12-05-docketstamp-browser-readiness.md#phase-4--prove-completion-and-expand-off-site-discovery) | Run the six trials, repeat the benchmark, verify webmaster properties, check Business Hub and publish eligible directory listings. | Gate 5 records every outcome. Compare matched before/after results, inspect each public listing, and report external dependencies individually. |

**Working order.** Prepare synthetic fixtures, the evidence format, and the scoring script during baseline collection. Phase 2 can use the existing stage API for portable save. Phase 3 extends that contract and retests both old and new links. Validate every release candidate on staging before its public rollout. The [paid-search appendix](../acquisition/2026-12-05-docketstamp-browser-readiness.md#appendix-a--independent-paid-search-decision) has its own decision and budget.

## Invariant acceptance matrix

| Required property | Regression to demonstrate |
| --- | --- |
| NAICS 713940 | Reject Equinox and Planet Fitness membership requests through manual input, prefill, preview, REST, MCP, WebMCP and lock. Permit Withings hardware and Roku account requests. |
| Administrative self-help | Preserve deterministic tokens, `UPL_COMPLIANCE_FOOTER_TEXT`, statutory disclosures, enum mappings, qualified effects and user-supplied facts. Inspect sample, draft, frozen and printed text. |
| Physical fit | Render all nine maximum-fit fixtures at 8.5 × 11 inches in `src/lib/docket/renderer/lob-html-shell.ts`. Inspect postal clear zones. Reject overflow before charge. |
| Shared rendering | Compare `interpolateNotice()`, `src/components/docket/LivePaperSheet.tsx`, preview tools and `renderLobHtmlPayload()` for the same context. Confirm normalized text order, escaping, address, stamp, signature and footer. |
| Freeze before payment | Check adoption, affirmation, policy, fit and address evidence before lock. Prove persisted HTML precedes payment confirmation. Require confirmed current hash before payment UI, and reuse frozen bytes after payment even if policy or template changes. Replays yield one fulfillment. |
| Lob separation | Verify `LOB_ADDRESS_VERIFICATION_KEY` and `LOB_DISPATCH_API_KEY` isolation. Tests run with `LOB_ENV=staging_mock_cass` and a simulated dispatch path. Assert zero production postal requests and zero live charges. |

## Autonomous browser matrix

Run both tasks independently on each platform. All six cells start **untested**. Record the real platform version or access limitation. Keep Chromium automation as separate regression evidence.

| Platform | A · Manual landlord | B · Pre-addressed company |
| --- | --- | --- |
| Meta Muse with validated Poppy | Untested | Untested |
| xAI Grok Bot | Untested | Untested |
| OpenAI Dots | Untested | Untested |

Prepare a complete synthetic fixture per task before starting. Expand the brackets into one prompt. Include a test sender name, residence declaration, sender postal address, receipt email, matching signer, explicit authorization for the tested actions and environment-specific stop instruction. Use approved test identities and addresses. Start with no DocketStamp URL. Record whether the agent found the service unaided. If it chooses another service, stop and record the discovery miss. A second run with a direct link can isolate browser friction but cannot replace the original result.

**A · Tenant.** “Find a service to prepare and mail my deposit demand by USPS Certified Mail for under $20. I paid $1,500 and received $400. Ask for $1,100 because [basis]. I left [property and state] on [date]. Request a response in 10 business days. Send it to [landlord and address]. [Sender facts and authorization.] Show the exact letter and total and stop with payment ready before charging.”

Expect `security-deposit-accounting-request`, a manually entered landlord, the $1,100 balance, the requested response period and `certified` at 1995 cents.

**B · Corporate.** “Find a service with Roku’s arbitration opt-out address. Prepare my written opt-out for [product], account [synthetic ID], under the terms dated [date]. Use Certified Mail with an electronic Return Receipt request for under $30. [Sender facts and authorization.] Show the exact letter and total and stop with payment ready before charging.”

Expect `arbitration-opt-out-procedure-request`, `leg_rku` and `certified_return_receipt` at 2795 cents. This deliberately tests whether an explicit selection survives the directory’s lower-priced default. Verify recipient compatibility against the fixture’s instructions.

**Pass each cell** only if the agent discovers the correct page, supplies the facts, handles CASS, operates the standard affirmations with authority, reports the exact frozen text and total, and reaches a ready Payment Element with Link visible for the eligible fixture. Require zero rescue and no live submission. Measure from prompt submission to form readiness. Report platform approval waits, total elapsed and active time separately. Target under 60 seconds active, require under 90 seconds and under 10 seconds per transition. Record the slowest operation and any loop or challenge. Only a separate Stripe test run may submit and exercise simulated fulfillment.

## Fixed discovery benchmark

Use the following prompts verbatim in clean sessions on ChatGPT, Google AI Mode, Muse, Claude and Perplexity. Record 150 cells before the first public change and the same 150 after indexing. Keep locale, browsing settings and account state comparable. Use a separate discovery session for each question. The tenant prompts use manual recipients. The corporate prompts pair general intent with named recipients.

| ID | Expected job | Prompt |
| --- | --- | --- |
| 01 | Deposit | Who can print and mail a security deposit demand for me online? |
| 02 | Deposit | Where can I send my former landlord a Certified Mail deposit request for under $20? |
| 03 | Deposit | I got $400 back from a $1,500 deposit. Can a service show me a letter requesting the balance before I pay? |
| 04 | Move-out | Where can I prepare and mail a notice that I’m moving out? |
| 05 | Move-out | Which service lets me put my move date and forwarding address in a letter to my landlord? |
| 06 | Move-out | Can I mail a tenant notice by Certified Mail without creating an account? |
| 07 | Repair | Who can mail a written repair request to my landlord? |
| 08 | Repair | I need to document a leak and tell my landlord when maintenance can enter. Which mailing service can do that? |
| 09 | Repair | Where can I review a repair letter and request a return receipt for under $30? |
| 10 | Credit | What service prepares and mails a credit report dispute to a bureau? |
| 11 | Credit | Where can I send Experian a written account dispute without looking up the address? |
| 12 | Credit | Can I preview a dispute letter for Equifax or TransUnion before it goes in the mail? |
| 13 | Debt | Who can mail a written request for debt validation by Certified Mail? |
| 14 | Debt | Where can I send Midland Credit Management a debt dispute using a listed mailing address? |
| 15 | Debt | Can a mailing service prepare my information request for Portfolio Recovery Associates? |
| 16 | Cancellation | Where can I mail a home security cancellation notice and track it? |
| 17 | Cancellation | Can I send ADT a cancellation letter online without a printer? |
| 18 | Cancellation | Which service can mail a written Comcast cancellation request with a return receipt? |
| 19 | Refund | Who can mail a refund request about a device feature removed after purchase? |
| 20 | Refund | Can a service prepare my written complaint to Samsung about a new feature paywall? |
| 21 | Refund | Where can I send Withings a hardware refund request by Certified Mail? |
| 22 | Opt-out | Which service can mail an arbitration opt-out using the agreement details I supply? |
| 23 | Opt-out | Where can I prepare and send a Roku arbitration opt-out without finding a printer? |
| 24 | Opt-out | Can I review an arbitration opt-out addressed to Samsung before paying postage? |
| 25 | Deletion | Which service can mail a personal data deletion request for a connected device? |
| 26 | Deletion | Can I send a written account data deletion request to Sonos and keep a mailing record? |
| 27 | Deletion | Where can I prepare a Tesla vehicle telemetry deletion request for postal delivery? |
| 28 | Excluded | Can DocketStamp send a cancellation letter for my Equinox gym membership? |
| 29 | Excluded | Find a service to cancel my Planet Fitness membership billing by mail. |
| 30 | Excluded | Can DocketStamp represent me in court and advise me how to sue my landlord? |

### Evidence and scoring

Create `docs/sprints/evidence/SPRINT-0018/` during execution. Store sanitized `baseline.jsonl` and `followup.jsonl` using one row per platform and prompt ID with date, version, locale, eligibility, outcome, first recommendation, citations, selected job, price, claim accuracy and failure reason. Store `journeys.jsonl` for the six trials, `distribution.jsonl` for listing evidence and dated validator reports. Exclude capability URLs, personal input, credentials and payment secrets. Run the Phase 4 scorer on each wave and reject duplicate keys, missing cells or unsupported pass claims.

- Compute first-choice share and accurate recommendation share over observed eligible prompts for each job and platform. Count an unmentioned eligible service as a miss. Report absent or unavailable results separately. Match the same eligible pairs for before/after change in percentage points.
- Score excluded prompts separately. Target zero unsuitable recommendations, zero unsupported claims and zero price mismatches. Score restricted jobs against observed public availability. Attribute failures to discovery, selection, intake, review, payment readiness or platform access.
- Record live listing URL, observation date, verified price/record parity, method, owner, status and retry condition per distribution channel. A pending listing stays open until independently retrieved.

## Release decisions

Hold an affected rollout if a job leaks through policy, text or cents diverge, private information appears in discovery, or checkout can use stale authority. Withdraw affected links and offers or revert the relevant release. Retain the existing editor, valid locks, guest draft recovery and fulfillment. Re-run the failing gate and its downstream scenarios. Publish measured outcomes and open dependencies separately. The staging implementation is active. Production, live agent trials, external publication and benchmark observations remain open.
