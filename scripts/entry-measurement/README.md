# Offline entry-page measurement

[Sprint 0020, section 2](../../docs/sprints/SPRINT-0020.md#2-measure-the-two-entry-pages) · [Section 4](../../docs/sprints/SPRINT-0020.md#4-read-the-results-and-decide) · [Chapter 0001](../../docs/chapters/CHAPTER-0001-reliable-commerce-and-customer-continuity.md)

## Pyramid Index

- L0 — Count observed entry sessions and same-job progression to verified customer payment.
- L1 — Use existing landing evidence and frozen current-session attribution; keep incomplete coverage visible.
- L2 — [Run offline](#run-offline), [input projection](#input-projection), [counting and coverage](#counting-and-coverage), [scorecard use](#scorecard-use).

## Run offline

From the worktree root, using installed dependencies:

```sh
node --import tsx scripts/entry-measurement/report.ts --fixture
node --import tsx scripts/entry-measurement/report.ts ./entry-projection.json
```

The CLI reads one local file and writes aggregate JSON to stdout. It has no database adapter, credentials, network requests, writes, or provider integration. Maximum input: 16 MiB, 80,000 events, 12,000 orders, 100,000 financial facts, 12,000 classification overrides and 31 inclusive Chicago entry dates. It rejects over-budget input instead of silently truncating it. Runtime validation errors use a fixed message without echoing input or file paths. `--fixture` clearly labels output `synthetic_fixture`; its live-mode capture is an isolated classification example, not evidence of a real sale.

To enforce the existing network-denial preload for a run, prefix the command with:

```sh
NODE_ENV=test USE_MOCK_FIRESTORE=true MOCK_FIRESTORE_MEMORY_ONLY=true ALLOW_LOCAL_MOCK_PAYMENTS=true LOB_ENV=staging_mock_cass node --require ./tests/admin-console/offline-preload.cjs --import tsx scripts/entry-measurement/report.ts --fixture
```

Focused checks:

```sh
NODE_ENV=test USE_MOCK_FIRESTORE=true MOCK_FIRESTORE_MEMORY_ONLY=true ALLOW_LOCAL_MOCK_PAYMENTS=true LOB_ENV=staging_mock_cass node --require ./tests/admin-console/offline-preload.cjs --import tsx --test --test-concurrency=1 tests/entry-measurement*.test.ts
./node_modules/.bin/tsc --noEmit --incremental false
```

The pure function is `entryReport(input)` in [entry-report.ts](../../lib/stats/entry-report.ts). [fixture.ts](fixture.ts) is a complete input example. No client instrumentation is added.

## Input projection

Use an already-authorized, private offline projection. Preparing a production export is outside this implementation. Do not supply full order documents or raw telemetry dumps. Never commit the input projection: it contains internal session/order/fact join identifiers even though the output does not. Only the aggregate result is intended for redacted evidence.

`EntryReportInputSchema` is the runtime contract. Top-level and row fields are strict. Each input has:

| Field | Required meaning |
| --- | --- |
| `schemaVersion` | `1` |
| `since`, `until` | Inclusive Chicago entry dates, `YYYY-MM-DD`, 1–31 days |
| `asOf` | Explicit UTC observation cutoff; no implicit wall clock |
| `environment` | `production`, `staging` or `local`; only production can yield customer orders |
| `coverage.measurementSince` | Observed measurement cutover timestamp or `null`; do not use code completion as a measurement start |
| `coverage.events`, `coverage.payments` | Each `{status: "complete" | "partial" | "unavailable", from: UTC-or-null, through: UTC-or-null}`; a complete payments range means reconciled provider evidence with no omitted captures or adjustments, not just successful file loading |
| `events` | `eventId`, `eventName`, `environment`, `emitter`, `occurredAt`, `receivedAt`, `classification: {primary}`, optional `sessionId`, `noticeId`, `acquisitionV2` |
| `orders` | `id`, optional `environment`, `noticeType`, `noticeId`, `serviceLevel`, `paymentFactId`, `isTest`, `isFounderTest`, `isComp`, `acquisitionV2` |
| `facts` | `factId`, `orderId`, `environment`, `effectiveAt`, `receivedAt`, `kind`, `provider`, `providerMode`, optional `providerAccountId`, `verification`, `currency`, `amountMinor`, `classification: {primary}` |
| `overrides` | Optional array of `{orderId, primary}` from existing identity classification; ambiguous duplicates are excluded |

Include only `entry_viewed`, `draft_edit_started`, `checkout_viewed` events. Include only capture, refund, dispute debit and dispute reversal facts. Unknown/invalid money remains a coverage problem, never a payment. No browser payment event is payment authority.

Project the existing schema-v2 acquisition snapshot: `schemaVersion`, `currentSession`, `firstObserved`, `persistence`, `missingReasons`, optional order `frozenAt`. Each touch follows `AcquisitionTouchSchema`; retain `touchId`, `sessionId`, `observedAt`, finite source/medium/evidence/issues, `entrySurface`, allowlisted `social.landing`, and existing click **digests**, never raw clicks. `firstObserved` may be null; it is never used to replace missing current evidence. Invalid or legacy snapshots without sufficient evidence stay unclassified. Schema parsing strips unknown acquisition fields, and the report never exports a touch. The existing `loadSocial()` projection contains only portions of acquisition and is **insufficient** for this report's session/identity join; do not treat its output as a complete input.

Bound preparation to the selected Chicago start and end plus the seven-day conversion tail, capped at `asOf`. Include all public entry events within those bounds, including entries elsewhere, so later visits cannot manufacture a two-page denominator. Include the frozen order projections for candidate captures and all their linked financial facts through `asOf`, including later refunds and any competing capture. Scope every source to the selected environment. Include authoritative classification overrides for those orders. Do not declare payments complete if adjustments, classification, order joins or provider reconciliation are missing. The JSON output repeats these temporal bounds in `requiredInputBounds`; the CLI makes no external reads to fill gaps.

## Counting and coverage

Resolve the first observed entry per session using `currentSession.social.landing`, exactly `/send/security-deposit-letter` or `/send/arbitration-opt-out-letter`. Use the touch's entry timestamp for the Chicago cohort day. Bind it to the event session and require an actual entry event; an edit or order cannot create a missing entry. `send_landing` alone cannot distinguish the jobs. Contradictory entry identities are excluded. Replay IDs and repeated logical milestones cannot inflate counts.

Real same-job `draft_edit_started` and `checkout_viewed` events count once per cohort session. Views, CTA clicks, prefill and restoration do not establish edits. Checkout is an independent observation and does not manufacture an edit. Switches to another notice are separate session counts. Canonical and historical notice aliases are mapped through the existing job/notice mapping; order `noticeType` takes precedence over the internal numeric `noticeId`.

Qualifying captures must have the frozen current-session identity, timestamp, original landing and observed channel of the entry, plus the matching notice. They occur in `[entry, entry + 7 × 24 hours)`. Events use the same outcome window. Midnight payment remains in the entry day's cohort. Old snapshots are schema-validated without applying today's browser-capture expiry. Later returns attributed to another current session are not reassigned to the first touch.

`paidSessions` counts sessions with at least one qualifying order; `orders` counts distinct qualifying orders. `capturedOrders` also retains fully refunded verified captures. Reconciliation uses the helper extracted from the existing social report without changing its policy: production, live, verified USD Stripe customer captures; exactly one capture; matching payment fact and known tier; existing test/founder/employee/comp/free exclusions and overrides; consistent provider account/mode; valid refund/dispute totals. Full refunds remove paid-order eligibility; partial refunds retain it; net disputes reduce revenue. `netRevenueMinor` is capture minus refunds and net disputes in USD cents, **not profit or contribution**. No costs, spend, postal acceptance or dispatch claims are derived.

Google/Bing organic, generic referral, direct, paid, social and unknown are separate finite buckets. Paid evidence takes precedence, ambiguous tags do not become organic, and social/paid visits stay outside organic rows. Existing attribution has no finite AI-source detail: even a ChatGPT referrer becomes generic referral. The scorecard marks AI provenance unavailable. It never infers AI-result provenance from search organic, accepts a raw referrer, or reconstructs historical referrals.

Existing denial/GPC behavior strips click evidence but can retain ordinary first-party entry observations. A restricted click-only arrival stays unknown, rather than being reclassified from its Google referrer. Ordinary entry events have no restriction flag, so an exact restricted-session count is `null`. Missing observations cannot be quantified from absent rows. No consent or capture behavior changes here.

All counts describe observed evidence. If coverage is incomplete, positive counts are lower bounds and a zero does not establish absence; rates are `null` with `incomplete_coverage`. Every rate includes numerator, denominator, value and status. Zero denominators yield `null`/`undefined`. Immature observed rates are `interim`; mature-only paid conversion uses mature sessions in both numerator and denominator. Selected-window maturity waits until the end of the last Chicago entry day plus seven elapsed days, including empty cohorts. Source declarations, measurement cutover, reconciliation gaps and issue counts remain visible independently of maturity. `latestFollowUpAt` is a maturity bound, not a scheduled reminder.

## Scorecard use

Run separate inputs for the baseline and forward window. The sprint calls for the preceding 28 complete reporting days where measurement existed, then 28 complete forward entry days starting on the first full Chicago day both pages have verified measurement. Wait seven days after the final entry day and allow provider lag. Shorter selections remain partial experiment windows even if their individual sessions have matured. Record only observed publication/indexing/cutover dates; do not backfill the deferred pre-release benchmark.

Output includes totals, both page summaries and observed day/job/channel rows. It also includes four indexing rows and six platform/job trial slots explicitly marked `not_supplied_offline`. Search visibility, provider timezone/lag, observed publication/indexing dates, baseline/start dates, follow-up owner and operator decision remain unset for the external workstream to supply. This CLI does not merge untrusted free-text evidence or create a release/status record. The operator can attach its aggregate output to the externally maintained scorecard and record the decision after evidence and maturity warrant it.

No hosted verification, browser runner change, terminology change, search-engine action, real provider query or rollout is part of these checks. See [SPRINT-0020-BLOCKERS.md](../../docs/sprints/drafts/SPRINT-0020-BLOCKERS.md) for local results and handoff limits.
