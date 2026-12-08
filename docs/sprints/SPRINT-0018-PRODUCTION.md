# Sprint 0018 production release plan

**December 8, 2026 · Hold production until the integrated candidate passes.** The release unit is the reviewed commit containing both production and Sprint 0018. Pushing to `main` starts production deployment. No production change is authorized by this plan.

[Staged scope and prompts](SPRINT-0018.md) · [Design and acceptance gates](../acquisition/2026-12-05-docketstamp-browser-readiness.md) · [Master specification](../DOCKETSTAMP_MASTER_BUILD_SPEC.md) · [Agent policy](../DOCKETSTAMP_AGENTIC_EXPANSION.md)

## What was verified

| Environment | Remote branch and commit | Firebase App Hosting at review |
| --- | --- | --- |
| Production | `main` · `729b273e9e4142807f22b434c4f4e9e8668ea36d` | `docketstamp` · `build-2026-11-19-002` · 100% |
| Staging | `staging` · `233240969cfbbc432569bfeff47b5677762b63b2` | `docketstamp-staging` · `build-2026-12-08-002` · 100% |

Both projects use the `docketstamp` backend in `us-central1`. Production currently allows all nine templates, has zero sitemap entries under `/send/`, and returns 404 for the deposit landing page and Poppy manifest. The pre-release benchmark window is still open. Recheck branch tips, actual traffic, live policy and rollback build immediately before promotion.

A temporary three-way rehearsal used merge base `aba963a`, the two tips above and the existing dependency installation. The only shared path was `app/api/docket/lock-and-intent/route.ts`. It had one conflict in the final paid response. With the resolution below, application type checking, readiness (72/72), robustness (40/40), experiment (19/19) and the standalone consent test passed. **Replacement was 140/141 and attribution was 34/35.** The credential scan passed on staging. Its legacy audit still flags the existing advertising destination. No release commit was created during rehearsal.

The earlier evidence in `docs/sprints/evidence/SPRINT-0018/staging-2332409.json` is preserved with the candidate as a sanitized historical report. It covers the old staging commit only. Its Chrome runs used a simulated WebMCP host. The 11,036 ms and 9,670 ms totals start before draft setup and include a fixed 3,500 ms wait. They cannot establish a Stripe transition time. The first home check recorded no failure cause. A 612 ms retry does not diagnose cold start.

### Integrated staging candidate

The production and staging tips above were merged in an isolated worktree. The paid response now combines the conditional consent cookie with private headers and frozen review. Tests cover omitted and forged body consent, denial, withdrawal, GPC, missing signing keys, session reuse and replay. The time-dependent CSV test uses a scoped clock. The updated browser runner emits redacted step diagnostics. A dedicated [staging-only checkout runner](../../scripts/agent-readiness/README.md#staging-only-integrated-checkout) exercises both jobs at three widths. WebMCP status now rechecks the current draft after an asynchronous policy read.

Local runs passed 141 replacement, 76 readiness, 40 robustness, 35 attribution and 19 experiment tests. The aggregate test command stopped at the existing legacy destination audit. All subsequent suites were run separately. Staging disables ad delivery. Keep production on hold until the action is verified and the audit disposition recorded. The pre-release discovery baseline, independent network checks, production smoke and external publication remain separate from this staging checkpoint.

## 1. Integrate and prove checkout behavior — engineering

Start an isolated candidate from the refreshed staging tip. Keep unrelated local files out of the release. If either tip has changed, review the new diff before using the rehearsal findings.

```sh
git fetch origin main staging
git rev-list --left-right --count origin/main...origin/staging
git merge-base origin/main origin/staging
git worktree add -b release/sprint-0018 ../DocketStamp-release-0018 origin/staging
cd ../DocketStamp-release-0018
git merge --no-ff --no-commit origin/main
git diff --name-only --diff-filter=U
```

Resolve the paid success branch with `const response = privateJson({ … })`, retain every existing response field, then apply the original conditional `response.cookies.set(GOOGLE_CONVERSION_CONSENT_COOKIE, newCookieToken, consentCookieOptions())` and return that same response. Keep the server-side `ensureConsentSessionBinding`, `isMeasurementPermitted`, GPC check, click removal and 30-day attribution from main. Preserve the frozen HTML digest, both persisted addresses, `frozenReviewHash`, tier, final cents and attempt binding. Keep `persistedFrozenReview()` for replays and the scoped recovery endpoint. Review early returns separately. Avoid creating a second consent session or rewriting historical orders on replay.

| Required check | Acceptance |
| --- | --- |
| Consent regression in `tests/s5-delivery-and-payment.test.ts:57` | The old assertion expects false for unknown consent. Main returns true under its current opt-out rules. Compare otherwise identical requests with body consent omitted, true and false. All must produce the same server decision and retain unknown evidence absent a recorded choice. With denied, withdrawn or GPC evidence, assert false and no retained click IDs regardless of body. Preserve separate restrictions on actual conversion delivery. |
| Joint response contract in `tests/frozen-review.test.ts` and `tests/google-web-purchase.test.ts` | Fresh paid lock with a new signed binding returns the correct cookie and private/no-store, no-referrer and noindex headers together. Reusing a binding does not rotate it. Test missing binding secret, replay after a lost response, discounted and free locks, mismatched addresses, wrong capability and stale revision. No duplicate intent, unauthorized read or synthetic conversion. Confirm no new advertising destination or policy change. |
| Time-dependent fixture in `tests/acquisition-cost-evidence.test.ts` | Freeze both `new Date()` and `Date.now()` inside the CSV test on November 10, 2026 during the campaign day, then restore the clock. Keep partial, complete, future and next-midnight rejection assertions. Leave `lib/admin-console/reporting/spend-csv.ts` validation intact. |
| Legacy audit in `lib/admin-console/advertising/web-purchase.ts` | Verify the full conversion action against existing owner-approved evidence. If verified, scope a single exception in `docs/legacy-compatibility.json` to that file, exact action context and count, with owner and retirement condition. Otherwise escalate the unresolved destination for explicit disposition. Never disable the scanner or silently change tracking. No campaign or budget work. |

Review the merged diff against both parents. Confirm every change from production’s 14-file commit survives, especially consent, privacy copy, acquisition, eligibility and the receipt script. Stage the resolved route and intentional test changes by path. Commit the merge and any reviewed follow-ups before freezing the candidate.

```sh
git diff --check
git diff --cached --check
git diff --name-only --diff-filter=U
npm ci
npx tsc --noEmit -p tsconfig.app-check.json
npm run test:agent-readiness
npm run test:robustness
npm run test:experiment
npm run test:replacement
npm run test:attribution
npm run audit:credentials
npm run audit:legacy
npm test
npm run build
```

Run local suites in isolated mock storage with test Stripe and `LOB_ENV=staging_mock_cass`. Keep test-only flags out of the release build. Run the full suite even when focused tests pass. Require clean checks and a documented decision on any unrelated pre-existing audit exception. Hold on any unknown checkout, privacy, security or fulfillment regression.

## 2. Instrument and restage the exact candidate — engineering and QA

- In `scripts/agent-readiness/browser.mjs`, replace bare catches with allowlisted failure codes, route template, step, width, HTTP status, duration, build and policy revision. Record navigation, server response, usable form, CASS, lock, review, Stripe ready and Link visibility separately. Keep total wall time separate from active time. Never emit raw Playwright errors, request URLs, DOM, cookies, addresses, tokens or payment secrets. Test redaction in `scripts/agent-readiness/readiness.test.mjs`.
- Supply a reproducible synthetic fixture using [the runner contract](../../scripts/agent-readiness/README.md). The original temporary journey script is outside the repository. Exercise deposit at 1,995 cents and Roku at 2,795 cents, choosing the tier before the recipient. Include save, fresh-context resume, review recovery, wrong capability and negative fitness cases. Validate the actual runner against the frozen address blocks and body together. Use a separate protected fixture for production. No discounts, free orders, card entry, payment submission or mail in live tests.
- Keep the **$19.95 Certified Mail** hero on all nine jobs for this release. This is a recommended default pending product review. Show all three prices immediately, preserve explicit tier choices and avoid implying Certified Mail is legally required. Defer non-bureau recipient ID retention in `SaveDraftLink.tsx` if the edited address, exact letter and chosen tier survive resume. A later metadata fix must preserve manual address edits.
- Keep `minInstances: 0` initially. Run at least three fresh-instance probes and ten warm repetitions per journey on staging, labeling cold starts only when supported by instance logs. Require each measured transition under 10 seconds, no challenges or rescue, active time under 90 seconds with a 60-second target. Investigate every failure. If startup is reproducibly responsible, compare a warm-instance deployment on staging. With operating-cost approval, set production `apphosting.yaml` to one minimum instance and retain the explicit staging override in `apphosting.staging.yaml`. Recheck the final candidate. A warm instance cannot fix provider or frontend stalls.

After review, push only the candidate to staging. Verify Firebase has switched 100% of staging traffic to its SHA. Use the same SHA for all evidence and promotion.

```sh
RC=$(git rev-parse HEAD)
git merge-base --is-ancestor origin/main "$RC"
git merge-base --is-ancestor origin/staging "$RC"
git push origin "$RC:refs/heads/staging"
DS_STAGE=https://staging.docketstamp.com
DS_PROD=https://docketstamp.com
node scripts/agent-readiness/browser.mjs html --base "$DS_STAGE" --build "$RC"
node scripts/agent-readiness/browser.mjs journey --base "$DS_STAGE" --fixture "$DS_FIXTURE" --stop-before-submit --build "$RC"
node "$POPPY_KIT/validate/index.ts" check "$DS_STAGE" --only discovery. --json
```

Set `POPPY_KIT` to the official kit’s company directory. Use a compatible Node runtime and installed Chromium. Run edge checks from actual residential and hosted networks. For each, set `NETWORK` to the actual network class and run the edge command in section 4 against staging first.

**Exit evidence** includes the 15 public page checks and five private URL cases, 27 tier links, 38 directory entries, all eligible job URLs in sitemap, OpenAPI, MCP and llms.txt, production-style crawler fixtures and blanket staging exclusion. Verify policy pause, restricted geography and storage failure suppress offers. Verify Poppy discovery with zero mandatory failures and explained skips. Repeat the independent MCP SDK handshake, tools list, preview and stage. Require both journeys at 320, 390 and 1280 px with readable frozen text, accessible controls and Link visible in an eligible session. Record actual successes and failures per width.

Preserve all six invariants through the release. Verify NAICS 713940 refusal with an allowed hardware control, self-help disclosures and qualified legal copy, single-page US Letter geometry and Lob clear zones, shared interpolation parity, immutable freeze before confirmation, and separate verification and dispatch credentials. Keep existing valid locks payable after a policy pause. Staging must use test payments, mock CASS and disabled advertising delivery. Check production bindings separately without copying secrets or customer data.

## 3. Capture the discovery baseline in parallel — acquisition

Before any push to main, run the [30 fixed prompts](SPRINT-0018.md#fixed-discovery-benchmark) on ChatGPT, Google AI Mode, Muse, Claude and Perplexity against current production. Store 150 unique dated rows, including excluded jobs, in `docs/sprints/evidence/SPRINT-0018/baseline.jsonl`. Record model, account state, browsing, locale, source URLs, price, selection and suitability. Record unavailable or untested cells honestly. Report observed coverage separately. Do not reconstruct a before-wave after indexing. If a full baseline is infeasible, obtain an explicit decision to accept reduced comparison coverage before promotion.

Validate only the baseline at this point. The full CLI also expects the follow-up and journeys.

```sh
node --input-type=module <<'NODE'
import { readFileSync } from 'node:fs';
import { scoreWave } from './scripts/agent-readiness/score.mjs';
const rows = readFileSync('docs/sprints/evidence/SPRINT-0018/baseline.jsonl', 'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line));
const result = scoreWave(rows);
console.log(result.cells, result.missing, result.observedEligible, result.unavailable, result.untested);
if (result.cells !== 150 || result.missing.length) process.exitCode = 1;
NODE
```

## 4. Promote once, verify immediately — release owner

Record the release owner, rollback operator, approved SHA, prior live build, evidence location and approval time. Require production approval for the specific candidate. Refresh the refs again. **Stop if main has moved, staging differs from the reviewed SHA, or Firebase is serving a different build.** Reintegrate changes and repeat affected gates. Do not force-push. If branch protection requires a PR, verify the final commit or merge tree and restage any changed artifact.

```sh
git fetch origin main staging
test "$(git rev-parse origin/main)" = 729b273e9e4142807f22b434c4f4e9e8668ea36d &&
test "$(git rev-parse origin/staging)" = "$RC" &&
git merge-base --is-ancestor origin/main "$RC" &&
git push origin "$RC:refs/heads/main"
```

Watch the automatic Firebase rollout. Verify deployed SHA and production traffic before testing. Do not trigger a duplicate deployment. Use the approved synthetic live fixture only after confirming the no-submit guard. A live lock can create a pending order and PaymentIntent. Exclude synthetic traffic from measurement and reconcile pending test attempts. Repeat the edge command from both network classes.

```sh
node "$POPPY_KIT/validate/index.ts" check "$DS_PROD" --only discovery. --json
node scripts/agent-readiness/browser.mjs html --base "$DS_PROD" --build "$RC"
node scripts/agent-readiness/browser.mjs edge --base "$DS_PROD" --network "$NETWORK" --fixture "$DS_PROD_FIXTURE" --stop-before-submit --build "$RC"
```

Check production canonicals, public crawler access, sensitive headers and absence of blanket staging noindex. Verify guest Stripe and eligible Link visibility, exact amounts and records, consent cookie behavior and opt-out suppression. Confirm zero live test charges, dispatches and advertising events. Monitor route failures, cold versus warm latency, lock errors, payment readiness, webhook failures, duplicate attempts, dispatch backlog and consent anomalies immediately, at 15 and 60 minutes, and next day. Compare counts and denominators with pre-release production.

## 5. Rollback and distribution

**Rollback immediately** for a private-data leak, policy bypass, wrong price or frozen document, duplicate charge or dispatch, consent regression, crossed environments or widespread checkout failure. For a template-only problem, an authorized administrator may pause new work for that template. Stop distribution, preserve evidence and check pending locks and payment webhooks. Restore the prior verified build through Firebase App Hosting rollback in the production project. If the previous artifact cannot be restored, the following fallback rebuilds the prior reviewed commit. Recheck configuration first.

```sh
firebase apphosting:rollouts:create docketstamp --project docketstamp --location us-central1 --git-commit 729b273e9e4142807f22b434c4f4e9e8668ea36d
```

Verify traffic, checkout and consent again. Preserve paid orders, drafts, locks and idempotency records. Reconcile in-flight attempts without regenerating documents or blindly retrying dispatch. Freeze new main pushes until a reviewed forward fix or revert aligns Git with the restored runtime.

After production smoke and both Poppy validations, run the six named-agent trials in [Sprint 0018](SPRINT-0018.md#autonomous-browser-matrix). Record unavailable products as untested. Once stable and authorized, submit the sitemap to Google and Bing, check Business Hub eligibility and verify MCP namespace ownership before publishing `server.json` or seeking directory listings. Compare independent listings against the tier registry. Repeat the benchmark after indexing and score matched observations using `node scripts/agent-readiness/score.mjs docs/sprints/evidence/SPRINT-0018`. Keep paid expansion and the $60 experiment separate.
