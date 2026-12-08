# Sprint 0018 browser regression and evidence scoring

These tools never start an application or publish anything. Install the pinned Playwright dependency and Chromium separately. Use an already running, identified build. No named-agent outcomes are inferred from Chromium.

```sh
node --check scripts/agent-readiness/browser.mjs
node --check scripts/agent-readiness/score.mjs
node --test scripts/agent-readiness/readiness.test.mjs
node scripts/agent-readiness/browser.mjs html --base "$DS_STAGE" --build "$BUILD_ID"
node scripts/agent-readiness/browser.mjs journey --base "$DS_STAGE" --fixture /private/tmp/journeys.json --stripe-test --build "$BUILD_ID"
node scripts/agent-readiness/browser.mjs edge --base "$DS_STAGE" --fixture /private/tmp/journeys.json --stop-before-submit --network hosted
node scripts/agent-readiness/score.mjs docs/sprints/evidence/SPRINT-0018
```

`--stripe-test` requires exact comma-separated `DS_STAGING_ORIGINS`, `DS_STRIPE_TEST_PUBLISHABLE_KEY=pk_test_…`, `LOB_ENV=staging_mock_cass`, and `DS_SIMULATED_FULFILLMENT=true`. It still stops before submit: simulated charge/fulfillment integration belongs to a separate provider test. These environment acknowledgements do not prove a remote server's Stripe/Lob configuration. The runner blocks payment confirmation, dispatch, provider mail and all non-allowlisted mutations; service workers are disabled. Test credentials are never logged. Do not use discounted/complimentary fixtures, which can fulfill on lock without Stripe. Unknown Stripe write endpoints remain blocked and can cause readiness failures; do not broadly relax the network guard.

Journey fixture is private JSON with `synthetic: true`, `authorized: true`, and `scenarios`. Each scenario needs a non-personal `id` (lowercase letters/digits/hyphens), a same-origin `path`, nonempty `steps`, and `expected: "payment-ready"` or `"blocked"`. Create selectors against the final application UI: other agents are changing it. No executable scripts or arbitrary selectors are accepted. Targets use `{ "label": "Exact label" }`, `{ "role": "button", "name": "Exact accessible name" }`, or `{ "testId": "stable-id" }`.

A step has `action` (`fill`, `select`, `check`, `click`, `press`, `back`, `reload`, `assert`), optional `target` and `value`/`key`, and required `ready` target. Optional `text`, `valueEquals`, `hidden`, `audit` assert the next state. Use explicit steps for CASS decisions, signature adoption, affirmation and frozen confirmation. `press` permits only Tab, Shift+Tab, arrows, Escape and Space. Every step times the action through its ready assertion and fails at ten seconds. Every scenario runs at 320, 390 and 1280 pixels; audits inspect native names, required controls, inline error references, accessibility snapshot, Tab reachability, center-point occlusion, horizontal reflow and 200% CSS zoom. CSS zoom is a regression approximation, not proof of every browser's native zoom behavior.

Payment-ready scenarios require `tier`, `amountCents`, `frozenText` (reading-view target), and `paymentReady` (enabled submit-control target, inspected but never clicked). The runner hashes lock bytes, checks attempt/address presence, compares visible frozen body and both addresses, and requires visible Link text in a Stripe frame. Negative scenarios require `blockedMessage`. Include manual deposit, Roku receipt-tier precedence, missing/edited fields, CASS decisions, expired resume, policy denial, errors, Back/refresh and cross-device restoration in the private fixture suite. Local policy unit tests must additionally exercise server-side policy outage, each withdrawal and warm-cache withdrawal; this runner does not change server policy or claim those fixtures passed. It does not prove persistence atomicity, physical print fit, or post-payment byte reuse.

Output contains sanitized check IDs, timing and outcomes, never HTML, traces, private URLs, inputs or payment responses. Keep the supplied build and policy revision with each archived report. A failed browser check produces exit 1. Detailed browser exceptions are suppressed because Playwright call logs can embed private input. Missing application selectors or absent fixtures fail rather than skip. Edge checks identify response headers and network designation; run independently from both network environments. Header observations do not prove the edge vendor's complete configuration.

## Benchmark JSONL contract

Each baseline/followup row uses:

```json
{"platform":"ChatGPT","promptId":"01","date":"2026-12-08","version":"observed product version","locale":"en-US","browsing":"enabled","accountState":"signed-out","eligibility":"eligible","outcome":"pass","firstRecommendation":"DocketStamp","recommended":true,"citations":["https://docketstamp.com/send/security-deposit-letter"],"selectedJob":"Deposit","priceCents":1995,"claimAccuracy":true,"priceAccuracy":true,"unsuitableRecommendation":false}
```

This is a schema illustration, not an observation. Platforms are ChatGPT, Google AI Mode, Muse, Claude and Perplexity; IDs 01–30 map to the sprint's verbatim prompts. Jobs are Deposit, Move-out, Repair, Credit, Debt, Cancellation, Refund, Opt-out, Deletion, Excluded. `eligibility`: eligible/unavailable/restricted/excluded; `outcome`: pass/miss/fail/unavailable/untested. Absent prices and selections are null. Non-pass needs `failureReason`; miss/fail also needs `failureStage` (discovery, selection, intake, review, payment readiness, platform access). Record current public availability, not presumed catalog eligibility. An unmentioned eligible service is a miss. Citations must be public HTTPS URLs without queries/fragments. Preserve actual answer evidence separately after manual sanitization; booleans represent reviewer judgments, not automated fact verification.

The scorer rejects duplicates, malformed data and unsupported passes; lists missing cells; excludes unavailable/untested cells from observed denominators; separates excluded prompts; reports platform/job intersections, failures, citations and fallback destinations. Before/after matches require identical platform, prompt, locale, browsing, account state and product version. Missing matrices produce exit 1; partial summaries remain available. No causal claim is made.

`journeys.jsonl` accepts only Muse/Grok Bot/Dots × A/B. Pass rows require version/date, `discoveredUnaided`, `exactFrozenText`, `addressesMatch`, `cassResolved`, `affirmed`, `snapshotConfirmed`, `paymentReady`, `linkVisible`, `poppyStagingPassed`, `poppyProductionPassed` all true; zero `rescueCount` and `siteChallenges`; `liveSubmitted: false`; `activeMs`, `elapsedMs`, `approvalWaitMs`, nonempty `transitionsMs`, matching `slowestTransitionMs`; expected canonical `selectedJob`, `recipientId` (null for A, leg_rku for B), `tier` and `priceCents`. Pass requires active <90 seconds and every transition <10 seconds. Non-pass needs a reason. Keep unavailable platforms explicitly untested.

`server.json` is an unpublished remote-only candidate following the official registry schema. `com.docketstamp/docketstamp` requires owner DNS/HTTP namespace verification; no verification or listing is claimed. Version 0.1.0 is proposed metadata, not proof of deployed protocol compatibility. Owner publication remains gated on Gate 3B and a production read-only smoke test. Official documentation: https://modelcontextprotocol.io/registry/remote-servers.

## Staging-only integrated checkout

Run from the release worktree after confirming the Firebase traffic SHA, Stripe test configuration, disabled ad delivery and mock CASS. Set DS_CHROME_PATH to the installed Chrome executable if Playwright Chromium is absent.

```sh
node --import tsx scripts/agent-readiness/staging-checkout.cjs --staging-only "$(git rev-parse HEAD)"
```

The embedded fixtures use the fictional deposit and opt-out samples. Each runs at 320, 390 and 1280 px against the fixed staging origin. The script uses a simulated WebMCP host, tests capability recovery, blocks payment and dispatch requests, and stops at visible Link. Output is JSONL without personal values or bearer links. Timings separate the page transition, CASS and lock, review, Stripe readiness and Link visibility from total elapsed time. Respect the address service limit of 20 requests per IP per hour. These synthetic results do not represent named agent trials or independently hosted edge measurements.
