# Sprint 0020 — Local measurement handoff

December 12, 2026. Local engineering only; this is not a hosted verification, rollout, experiment-completion or ledger record.

[Sprint 0020](../SPRINT-0020.md) · [Chapter 0001](../../chapters/CHAPTER-0001-reliable-commerce-and-customer-continuity.md) · [Master specification](../../DOCKETSTAMP_MASTER_BUILD_SPEC.md) · [Agentic expansion](../../DOCKETSTAMP_AGENTIC_EXPANSION.md)

## Pyramid Index

- L0 — Offline measurement implementation and acceptance fixture are available for the two entry pages.
- L1 — Preserve original entry cohorts, match same-job outcomes, reuse verified live-money rules and expose missing coverage.
- L2 — [Trace and implementation](#trace-and-implementation), [files and usage](#files-and-usage), [offline results](#offline-results), [limitations and handoff dependencies](#limitations-and-handoff-dependencies).

## Trace and implementation

Read AGENTS.md, both canonical specifications, Chapter 0001 and Sprint 0020 before implementation. Traced the existing public landing → acquisition capture → business-event serialization → ingestion → workspace edit → frozen order → reporting paths. No client or acquisition-contract change was needed.

- `lib/stats/social-touch.ts` already keeps the exact allowlisted job path in `social.landing`, including ordinary untagged arrivals. Its job map resolves the current deposit and arbitration notice slugs and historical aliases.
- `lib/acquisition-client.ts` keeps the current touch across compatible navigation. `AttributionTracker` emits one logical session entry. `compactEventForTransport()` retains the acquisition snapshot when it fits its existing byte budget.
- `/api/telemetry` validates and sanitizes acquisition against the session; `acceptBusinessEvent()` stores it and deduplicates delivery. The added offline trace exercises actual capture, transport JSON, route ingestion, duplicate delivery, mock persistence and the freeze sanitizer. The fixture's correlation ID matches the normal client's stable correlation behavior.
- `DocumentWorkspace.recordFirstEdit()` emits `draft_edit_started` for a genuine changed content field, excluding residence/property declarations; prefill/restore are not counted by the report. Events carry the notice slug.
- `/api/docket/lock-and-intent` sanitizes acquisition against the clean session and persists it with `frozenAt`, canonical `noticeType` and the immutable document. The report joins frozen current attribution; it never renders or edits a snapshot. Existing attribution-suite lock tests additionally pass.
- The existing social report groups separate event/payment days, which does not implement this sprint's original-entry cohort. The new pure report groups Chicago entry day/job/channel, then applies a seven-elapsed-day outcome window. The shared paid-order helper is an extraction of the existing social report's reconciliation rules, preserving its policy and tests.

All six invariants remain outside the changed execution paths: fitness blocking, deterministic self-help/disclosures, page geometry/clear zones, shared interpolation, freeze-before-pay integrity and Lob key separation. The sprint and chapter documents, their Pyramid Indexes and links remain unchanged. No edits were made to browser-runner or terminology paths.

## Files and usage

| File | Change |
| --- | --- |
| `lib/stats/entry-report.ts` | New bounded, runtime-validated pure cohort computation and aggregate scorecard structure |
| `lib/stats/paid-order.ts` | Extracted reusable live customer capture/refund/dispute classification |
| `lib/stats/social-report.ts` | Calls the shared helper; existing report behavior retained |
| `scripts/entry-measurement/report.ts` | New read-only local JSON CLI; aggregate stdout; 16 MiB cap and fixed private error output |
| `scripts/entry-measurement/fixture.ts` | Isolated synthetic acceptance input with a positive live-mode classification example |
| `scripts/entry-measurement/README.md` | Offline commands, projection fields/bounds, privacy guidance, counting rules and scorecard handoff |
| `tests/entry-measurement.test.ts` | Cohort, money, maturity, retry, coverage, privacy and bounded CLI cases |
| `tests/entry-measurement-trace.test.ts` | Mock-only capture/transport/ingestion trace and actual denied-consent/GPC capture cases |
| `docs/sprints/drafts/SPRINT-0020-BLOCKERS.md` | This local results and limitations handoff |

Run from the worktree root:

```sh
node --import tsx scripts/entry-measurement/report.ts --fixture
node --import tsx scripts/entry-measurement/report.ts ./entry-projection.json
```

The CLI writes no report file itself. `--fixture` emits `evidenceKind: synthetic_fixture`; a supplied projection emits `operator_supplied_offline_projection`. Suggested aggregate filenames for the owner's evidence workflow are `entry-baseline-scorecard.json`, `entry-forward-interim-scorecard.json` and `entry-forward-mature-scorecard.json`. These real-data files were not generated here. Raw projections contain private internal join IDs and must not be committed or treated as aggregate evidence. See the [usage contract](../../../scripts/entry-measurement/README.md).

## Offline results

The acceptance fixture returns **2 entries, 1 edited session, 1 checkout session, 1 paid session and 1 distinct eligible order**, with 1,995 synthetic USD cents net of adjustments. The deposit payment crosses Chicago midnight but stays in its original entry-day cohort. The arbitration visitor leaves without editing. Replaying entry, edit, checkout and payment delivery leaves the aggregate unchanged; logical milestone retries also cannot inflate it. The one-day fixture remains an interim experiment read even though its individual sessions are mature.

Additional cases cover page switches and historical aliases, missing and contradictory entries, unknown/generic referrals, paid/social precedence, actual denied consent and GPC, current-vs-first-touch matching, separate paid-session/order counts, seven-day exclusive boundaries, immature cohorts, DST, source/cutover/reconciliation gaps, zero denominators, invalid and ambiguous money, refunds/disputes, classification overrides and test/mock/staging exclusions. CLI checks exercise both input modes, malformed input, directory input, byte limits and non-disclosing errors. No real sale is asserted.

| Verification | Result |
| --- | --- |
| Offline `tests/entry-measurement*.test.ts` | 21 passed; 0 failed; 0 skipped |
| `npm run test:attribution` | 36 passed; 0 failed; 0 skipped |
| `npm run test:experiment` | 19 passed; 0 failed; 0 skipped |
| `npm run test:ig` | 45 passed; 0 failed; 0 skipped |
| `npm run test:agent-readiness` | 84 passed; 0 failed; 0 skipped; unit/mock execution only |
| `./node_modules/.bin/tsc --noEmit --incremental false` | Passed |

All test suites used the existing network-denial preload and in-memory Firestore configuration. The CLI tests also ran under that preload. No browser session, external query, credential access, new dependency, Git operation, deployment, social/ad action, production data modification or ledger update was performed. No hosted/evidence files were generated by this work.

## Limitations and handoff dependencies

No remaining local implementation blocker was found. The following limits are explicit in the output or usage contract:

1. **AI provenance is unavailable.** Existing referral fields collapse AI and other generic hosts. Google/Bing organic does not prove an AI-result origin. No prospective AI capture was added, and no historical source is inferred. Any later AI instrumentation needs its own narrowly reviewed contract change.
2. **Restricted measurement is not separately countable.** Existing ordinary entry events do not carry a consent/GPC restriction flag. The report returns `null` for a restricted-session count and preserves current capture behavior; it cannot quantify visitors who left no evidence. Denied/GPC click-only arrivals remain unknown, with no raw click retention.
3. **Projection completeness is an operator assertion.** This implementation makes no production reads. A complete input needs bounded events, frozen attribution, authoritative classification and all linked financial adjustments through `asOf`, backed by provider reconciliation. The existing `loadSocial()` projection lacks the full touch identity needed here. Missing entry, ambiguous capture and reconciliation gaps cannot be filled by editing or payment observations. Incomplete rates are undefined; observed counts remain lower bounds.
4. **Money is not profit or dispatch.** The report reuses existing refund eligibility and dispute accounting, including exclusion of fully refunded captures from paid orders. It does not compute supplier/processor cost, spend, contribution, postal acceptance or dispatch. Empty free-authority data cannot become customer orders; zero-value/free flows have no eligible capture.
5. **Experiment timing remains external.** Observed publication/indexing dates, verified measurement start, the preceding 28-day baseline where available, first full Chicago forward day, provider lag/timezones, follow-up owner and decision are not inferred. Partial selections or immature 28-day windows remain interim. Maturity alone does not establish full coverage or commercial success.
6. **Hosted verification belongs to the owner.** Served-build serialization/ingestion/freeze parity, webmaster actions and four indexing outcomes, visibility/query reporting, six platform trials, browser-runner review/evidence, deployment and status/ledger records were expressly excluded. Output reserves clearly unfilled indexing/trial slots for that workstream. The local trace is not served-build evidence, and the passing agent-readiness suite is not a hosted browser or cold-stylesheet check.

The owner can attach redacted aggregate output under the sprint evidence directory and supply external evidence and the dated decision separately. This handoff does not mark the full sprint complete or authorize a rollout.
