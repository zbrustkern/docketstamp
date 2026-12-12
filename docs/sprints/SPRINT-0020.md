# SPRINT-0020 — First-party search discovery and paid mailing measurement

**Measurement shipped · [Initial scorecard](evidence/SPRINT-0020/README.md) · Observation open**

[Chapter 0001 — Reliable commerce and customer continuity](../chapters/CHAPTER-0001-reliable-commerce-and-customer-continuity.md) · [Master specification](../DOCKETSTAMP_MASTER_BUILD_SPEC.md) · [Agentic expansion](../DOCKETSTAMP_AGENTIC_EXPANSION.md)

## Pyramid Index

- **L0** — Determine whether people who discover the security-deposit or arbitration opt-out page start a letter and pay for a mailing.
- **L1** — Verify both pages with Google and Bing, measure visits through verified payment, and exercise the two guest journeys on staging.
- **L2** — [Webmaster work](#1-verify-search-visibility), [measurement contract](#2-measure-the-two-entry-pages), [staging trials](#3-prove-the-guest-journeys-on-staging), [decision and acceptance](#4-read-the-results-and-decide).

## Scope and use cases

A renter searches for a way to mail a deposit request. A device owner follows an assistant’s link to prepare a Roku arbitration opt-out. An operator should be able to see whether each page was indexed, attracted visits, led to real edits and generated paid orders, and how much of that chain the available evidence covers.

This sprint narrows the distribution work in [Sprint 0018](SPRINT-0018.md#delivery-sequence). Keep public job pages, robots, sitemap, OpenAPI, llms.txt, signed-out Poppy and the existing draft interface. Defer Official MCP Registry publication and its signing credentials, Smithery, PulseMCP and Business Hub. A named client or partner asking to connect would justify reviewing registry distribution, write-volume controls and private-link handling. Observed ChatGPT referrals or a materially inaccurate business profile would justify reviewing Business Hub separately. The paid-search pilot and advertising destination exception belong to their own workstream.

### 1. Verify search visibility

1. Record the served production revision, policy eligibility and a read-only public baseline for `/send/security-deposit-letter` and `/send/arbitration-opt-out-letter`. Check HTTP status, indexability, self-canonical, inclusion in the production sitemap, crawler access, first-response copy, current prices, fictional specimen and self-help disclosure. Check the public directory, llms.txt, OpenAPI and Poppy for consistent facts. A policy-paused template should follow the existing withdrawal rules.
2. Using the owner’s existing Google Search Console and Bing Webmaster Tools properties, check the canonical host, current sitemap submission and last processing result. Submit `https://docketstamp.com/sitemap.xml` if missing or stale. Inspect both URLs on both services. Record four rows with date, index state, last crawl and reported canonical where offered, and the precise reason for any exclusion. Request indexing for an eligible missing or corrected URL through the supported console. If ownership needs verification, use the provider’s narrowest available method under the owner’s account. Track a missing grant or DNS action explicitly and proceed with the other service.
3. Capture a dated, aggregate baseline per engine and page. Record available impressions, clicks, query themes and AI citations with their reporting dates and coverage. Keep suppressed or unavailable figures explicitly labeled. Keep search-console queries at page level. A search provider’s table cannot establish which query led to an individual order.
4. Review the existing [browser runner](../../scripts/agent-readiness/browser.mjs) and [tests](../../scripts/agent-readiness/readiness.test.mjs) separately. Verify a cold stylesheet load at 320, 390 and 1280 px and a genuine overflow failure. The pending change swallows the load timeout, so a green unit suite alone cannot establish that the original race is fixed. Review the archived December 8 discovery checks in the Sprint 0018 staging and production evidence and the local `.poppy/last-results.json` if present. The three skips concern two optional version-list checks and extension names. Confirm applicability against each served manifest, retain dated redacted evidence per host and reuse existing tooling. A discovery-only validator result covers discovery only.

### 2. Measure the two entry pages

Use the existing first-party events, acquisition snapshots and verified financial facts. Start by tracing one fixture end to end. Start with `entry_viewed.acquisitionV2.currentSession.social.landing`. The [landing classifier](../../lib/stats/social-touch.ts) already preserves an allowlisted entry path for ordinary untagged traffic and other supported arrivals. Verify it survives serialization and ingestion on the served build. The top-level `send_landing` surface alone cannot distinguish jobs. Google and Bing organic are identifiable, while many other referrers collapse into `referral`. The first edit carries a notice slug, which can differ from the original landing job. Resolve the entry once, including visitors who leave before editing.

| Metric | Counting rule |
| --- | --- |
| Observed entry sessions | One qualifying current session at its first public entry on either exact job page. Group by Chicago entry day, original job and observed channel. Keep visits entering elsewhere outside the two-page denominator. |
| Started drafts | Count distinct cohort sessions with a real `draft_edit_started` for the entry job. Keep a switch to the other letter visible separately. A view, CTA click, restored draft or prefill alone provides insufficient evidence of an edit. |
| Checkout | Count distinct cohort sessions with a matching `checkout_viewed`. Use the entry → edit → checkout counts to locate friction. |
| Paid conversion | Count distinct cohort sessions with a qualifying same-job paid order, and show distinct orders separately. Use the frozen current-session attribution and reconciled live customer capture. Reuse existing classifications, refunds and exclusions. Track postal acceptance or dispatch separately if reported. |
| Coverage | Label Google organic, Bing organic, evidenced AI referral, other referral, direct and unknown where distinguishable. Keep paid and social traffic outside organic and AI totals. Restricted measurement, missing entry, ambiguous payment and unclassified referrer contribute to coverage notes. |

Map existing landing evidence to the two jobs at report time. Add a compatible entry field only if a reproducible loss survives the trace. If source attribution needs instrumentation, add an optional finite AI-source detail to the existing referral contract prospectively. Derive these only at eligible public entry from the known pathname and exact recognized host or supported tag. Respect existing paid/tag precedence, consent and GPC. Preserve direct, ambiguous and historical values. A Google or Bing organic visit alone cannot establish AI-result provenance. Keep raw search terms, URLs, referrers, document data, private review links and credentials out of event payloads and exports. Carry the minimal fields through validation, event projection and the existing freeze path. Bound report reads to the selected interval. Older records without sufficient evidence remain unclassified.

**Implementation map.** Start with [acquisition classification](../../lib/acquisition.ts), [browser capture](../../lib/acquisition-client.ts), [entry tracking](../../components/AttributionTracker.tsx) and [workspace edits](../../src/components/docket/DocumentWorkspace.tsx). Trace [event transport](../../lib/admin-console/measurement/client.ts), [contracts](../../lib/admin-console/contracts/index.ts), [order freeze](../../app/api/docket/lock-and-intent/route.ts) and [reporting](../../lib/admin-console/reporting/compute.ts). Use the [existing paid-order rules](../../lib/stats/social-report.ts) for reconciliation. A bounded operator report or export is sufficient. Add a dashboard or dependency only under separate scope.

**Acceptance fixture.** Two eligible entry sessions, one per job. The deposit visitor edits and pays once. The arbitration visitor leaves. Expect two entries, one edited session, one paid session and one order. Replay entry, first edit and payment delivery and expect identical totals. Exercise a page switch, an unknown referrer, a paid click, a denied measurement path, a cross-midnight payment and a historical snapshot. A staging/test payment contributes zero customer orders. Prove positive money classification in isolated fixtures. Run `npm run test:attribution`, `npm run test:experiment`, `npm run test:ig` for shared attribution changes and `npm run test:agent-readiness` for discovery and checkout.

### 3. Prove the guest journeys on staging

Use the [six Sprint 0018 cells](SPRINT-0018.md#autonomous-browser-matrix), two scenarios each for Muse, Grok Bot and Dots. Codex owns execution and scoring. These products are test subjects. Provide a direct **staging** URL because staging is intentionally excluded from indexing. Score navigation and checkout from that link. Assess public discovery separately through read-only production observations.

| Fictional task | Expected frozen review |
| --- | --- |
| Deposit request to a manually entered landlord | $1,500 paid less $400 returned gives $1,100 requested. Certified Mail totals $19.95. |
| Roku arbitration opt-out | Recipient `leg_rku` and the explicitly selected Certified Mail with Return Receipt tier at $27.95. |

Verify staging host/build, test Stripe, mock CASS, simulated dispatch and a paid-tier fixture before entering synthetic facts. Use the [existing runner safeguards](../../scripts/agent-readiness/README.md). Verify exact text, recipient, cents, explicit signature/affirmation, frozen snapshot and ready Payment Element. Stop before submission. Record platform/version, scenario, timing, manual rescues and result. Carry forward Sprint 0018’s timing and eligible Link checks. Mark unavailable platforms untested with the access reason. Record scripted Chromium results separately. Production verification ends at the public pages.

### 4. Read the results and decide

Use the preceding 28 complete reporting days as the baseline where the pages and measurement existed. Mark publication dates, indexing dates, available days and instrumentation changes. Start the forward window on the first full Chicago day both pages have verified measurement. Read 28 complete entry days. Give each session seven days from entry to convert and wait for the last cohort to mature. Attribute each outcome to its entry cohort and label the seven-day window. Record provider timezones and data lag separately. The December 8 production record marks the pre-release benchmark deferred. Use only observed dates. Partial windows are interim. Do not reconstruct historical referrals or equate engine clicks with observed sessions.

Deliver one aggregate scorecard with the four indexing rows, page/query visibility, observed sessions, edited sessions, paid sessions, verified order counts, coverage and six trial dispositions. Show counts beside each conversion rate. A zero denominator yields an undefined rate. Save redacted results under `docs/sprints/evidence/SPRINT-0020/` during execution. The delivery checkpoint covers the verified setup and first available read. The dated follow-up closes the experiment.

- An eligible page excluded from search gets a targeted indexing diagnosis and reinspection.
- Repeated qualified entries with little progression warrant examining the observed drop-off on that page. A repeatable staging failure gets a scoped fix and rerun.
- Verified paid orders with reliable source coverage justify another first-party page experiment. Sparse traffic or incomplete attribution warrants a longer observation window or a narrower claim. Record the decision and its evidence.

## Release, dependencies and definition of done

Engineering changes follow normal staging verification and production release authorization. If measurement regresses, revert the optional capture/report change while preserving existing snapshots and checkout. Maintain all six project invariants, including the fitness exclusion, deterministic disclosures, single-page postal geometry, shared interpolation, freeze-before-pay and Lob key separation.

- [x] Both webmaster properties have dated submission and URL inspection evidence, or a named access dependency with an owner and retry date. A pending crawl is recorded as pending.
- [x] The browser fix and validator skips have individual dispositions. All six staging cells show observed outcomes or explicit access blockers. Simulated tests are identifiable.
- [x] The fixture reconciles entry, edit and eligible paid counts without duplicates or disclosure of private inputs. Any unavailable historical or provider dimension is labeled.
- [ ] The operator records the baseline, start date, follow-up date and owner. Close the experiment with a dated scorecard and decision after the window matures. Carry unresolved external checks as open.
