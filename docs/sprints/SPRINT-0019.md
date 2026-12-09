# SPRINT-0019 — Instagram bio hub and post attribution

Chapter: CHAPTER-0001 — Reliable commerce and customer continuity

**Active · December 8, 2026 · Decision owner Zeke · Codex plan, reviewed separately by Antigravity.** Review refinements incorporated December 8. Antigravity approved the corrective staging build. Zeke approved deployment to production with the bio swap on hold. See the [staging evidence and independent review checklist](evidence/SPRINT-0019/README.md). Physical iPhone checks remain part of the profile handoff.

## Pyramid Index

- **L0** — Let Muse publish Instagram links independently and measure which selection leads to a draft and a verified paid mailing.
- **L1** — A one-post launch grows to nine. One visit receives one placement. A publisher can change tiles only. Reporting distinguishes missing evidence from zero.
- **L2** — [Visitor experience](#visitor-experience), [credit rule](#credit-rule), [publishing contract](#publishing-contract), [daily reporting](#daily-reporting), [acceptance](#definition-of-done), [release](#release-and-rollback).

## Overview

Build the API version in one sprint with separate publishing and measurement checks. A tap tells Muse which post a visitor **selected**. Instagram’s shared bio URL cannot establish which impression brought them there. Report “selected post” and keep the two generic buttons separate from creative performance. Leave Facebook and Instagram’s direct deposit link alone.

At `b02d8ee`, [acquisition capture](../../lib/acquisition-client.ts) rotates the session when tagged evidence changes, including landing path. The [tracker](../../components/AttributionTracker.tsx) emits one logical entry per session and [social reporting](../../lib/stats/social-report.ts) credits the earliest entry. Fix both paths together. One change alone either doubles visits or leaves post rows with conversions and no visit. `conflicting_tags` already covers conflicting parameters in a URL. Preserve that diagnostic.

## Use cases

| Observed journey in a fresh session | Primary social credit | Hub evidence |
| --- | --- | --- |
| Opens the tagged hub and leaves | One `bio_hub` session | One view, one session, one no-click as observed |
| Taps A, returns, taps B, edits, browses C, then pays for the original letter | B gets one session, draft, checkout and qualifying mailing | Each of A, B and C gets one tap |
| Opens the directory button and chooses a letter | `bio_hub_letters` persists into that letter | One button tap, no invented tile click |
| Opens a shared tagged destination directly | Existing tagged arrival behavior | No hub view or click inferred |
| Muse replaces the list while another editor has it open | No historical relabeling | Stale editor must reload before saving |

## Architecture

### Visitor experience

Serve [the proposed bio link](https://docketstamp.com/ig?utm_source=instagram&utm_medium=organic_social&utm_campaign=docketstamp_launch&utm_content=bio_hub) as server-rendered HTML. Keep navigation functional before hydration. No login, popup, embed, new pixel or blocking analytics request. Keep the existing marketing consent controls and third-party route restrictions.

1. Small logo and “Make it formal. We'll print and mail it.” Use Midnight Slate `#0F172A`, white paper, Registry Blue `#0284C7`, Action Amber `#D97706`, Merriweather headings and Inter controls. Check accessible contrast and visible focus.
2. Two prominent links, **Get your deposit back** → `/send/security-deposit-letter` with `bio_hub_deposit`, then **See all letters** → `/letters` with `bio_hub_letters`. Keep Zeke’s goal-oriented CTA. The page describes preparation and mailing without promising recovery or offering representation.
3. “From our latest posts” uses a two-column phone grid with square thumbnails, descriptive text and generous tap targets. Launch with the one real carousel, grow to 6–9, newest first. No fillers. Reserve image space and lazy-load below the fold. Before first publish, omit the empty grid.
4. “Self-help mailing utility, not a law firm.” Retain the full existing public compliance footer and statutory disclosures using the homepage’s demo convention. Link `/#faq`, `/privacy`, `/terms`, `/disclaimer` and `/return-policy`. Apply `noindex`, omit from sitemap and use a stable query-free Open Graph URL and owned brand card.

Generate each real anchor from a validated path plus exactly `utm_source=instagram&utm_medium=organic_social&utm_campaign=docketstamp_launch` and its own `utm_content`. Never forward incoming values. The second Instagram profile link continues directly to deposit with its existing tag.

### Credit rule

**Recommendation for v1** — Give the visit to the last explicit selection before the first real draft edit. Record every tap. This gives Muse a stable denominator for draft and paid conversion. Keep source, medium and campaign fixed. [Google’s campaign guidance](https://support.google.com/analytics/answer/11242841?hl=en) distinguishes session and event attribution. The edit boundary is a DocketStamp product decision.

1. Admit `/ig` in both acquisition and social public-path gates. Reuse `public_information`. Only a clean, tagged Instagram organic launch hub arrival qualifies for refinement. Count untagged hub views and sessions in hub totals only, so they can exceed Instagram rows. A tap from a bare hub records the activation there and follows normal tagged arrival rules at the destination. Do not reclassify the bare entry. Keep direct, paid, cross-campaign, ambiguous and malformed arrivals on their existing rules.
2. Install a tiny first-party listener before the server-rendered links become interactive. Record only a validated arrival class, display ID, timestamps and the selected item/revision in tab storage. Drain pending observations in order before normal acquisition capture on the hub or destination. Let the hydrated tracker adopt those IDs and remove the early listener so a tap is counted once. Do not persist raw URLs or bypass consent. If scripts or storage fail, the tagged anchor still works. Unobserved views and taps can be missed. Never infer them from a destination UTM. Record `ig_hub_viewed` once per genuine page display including Back restoration, never on prefetch, rerender or hydration replay. Record `ig_hub_selected` on actual pointer or keyboard activation. Use one event ID per activation and reuse it on retry. Handle same-tab activation synchronously before navigation, with a short-lived, one-use session marker bound to the exact revision, tag, destination and campaign. Preserve normal new-tab behavior. Never block the link.
3. Consume a matching transition before the usual evidence comparison. Keep the session ID, entry timestamp, original `/ig` landing and immutable `firstObserved`. Until pinned, update only the current social content. After pinning, consume matching transitions without rotation or changing content. A later C tap is a separate event while the client and order both retain B. Guard repeat capture on the destination, refresh and history traversal, including Back to the tagged hub. Never allow generic URL parameters to bypass session rotation. Expire state with the existing tab session after 30 minutes of inactivity or on unrelated acquisition. Without reliable continuity, allow navigation and ordinary tagged capture, with no fabricated join.
4. Pin the selected content before `draft_edit_started`, falling back to the first checkout or lock for a resumed flow without a new edit. Pin on the client before emitting the milestone or constructing the lock request. Keep the projection independent of checkout. The server’s `document_locked` event bypasses the client event store and lacks acquisition data. Leave `createOrderUnderPolicy` untouched. A lock-only fallback preserves order attribution even if session evidence is incomplete. Carry the pinned snapshot through directory selection, workspace cleanup, guest, signed-in, retry and available Express flows. A new external campaign follows normal rules. No changes to order ownership, verification, document generation, payment authority or dispatch.
5. Persist bounded evidence through the existing business event queue. Define strict event-specific fields for kind, revision, monotonic sequence and safe placement. Validate against the rendered revision and fixed mappings server-side, including delayed retries. Derive environment and classification server-side. Reject arbitrary properties. Retain only aggregate-safe labels and opaque internal joins. Never put session or order identifiers in links, the page, hub API or report.
6. In the accepted-event transaction maintain a small environment/session projection for eligible events. Keep earliest view, first click time, highest valid selection sequence and earliest pinned snapshot with its sequence. Prefer the pin over later taps. Use stable tie breaks and the existing duplicate/conflict check. Reordered delivery must converge. Preserve original events and frozen orders. A missing click with an observed pinned selection can recover session credit but cannot create a click. Flag inconsistent evidence and suppress uncertain no-click counts.

### Publishing contract

Use the API in v1. A repository file would keep Zeke on the critical path for every post. Stage each image once so replacing nine tiles never requires sending nine base64 images together.

| Request | Contract |
| --- | --- |
| `GET /api/social/ig-hub` | Return 200 with `{"tiles":[...]}`, reusable image IDs and a strong ETag. Bootstrap with `{"tiles":[]}` and `ETag: "0"`. Never return storage credentials, original files or previous lists. |
| `POST /api/social/ig-hub/images` | Accept raw `image/jpeg` or `image/png` up to 2 MB (2,000,000 bytes). Return 201 with `{"image":"<upload-id>"}` scoped to this environment. |
| `PUT /api/social/ig-hub` | Accept `application/json` up to 64 KiB with upload IDs only. Require the exact GET ETag in `If-Match` (428 if absent). Replace the entire list atomically. Return 200 with the new ETag and canonical list. On a stale revision return 412 and have Muse re-read before merging. |

Verify Muse can GET, upload raw bytes, send conditional PUT and GET again in staging. Use the upload-ID option in the brief. Reject an empty PUT so removing the only tile requires a replacement or operator rollback. Example first PUT body

```json
{"tiles":[{"utm_content":"deposit_carousel","title":"Moved out. Still no deposit?","destination":"/send/security-deposit-letter","image":"<upload-id>","posted_at":"2026-12-08"}]}
```

- **Authorization.** Mirror the stats handler’s timing-safe digest comparison with a separate, revocable publisher record per environment. Require an enabled bearer on all three operations, recheck authority at commit and fail closed on missing or overlapping credentials. Authenticate before reading bodies. Limit request rate, bytes, pixels, decode time and concurrency. Return private no-store responses and fixed errors. Deny unsupported methods and direct client writes. Publish access grants no stats, order, template, reader configuration or bucket access.
- **Validation.** Enforce a strict schema, 1–9 distinct nonreserved tags, real YYYY-MM-DD dates newest first with stable same-day ordering, and plain titles of 1–60 characters after trimming. Target 40 for readability. Use exact lowercase public codes up to 48 characters starting with a letter and single underscore or hyphen separators. Reuse the full token, date and private-identifier checks. Reject unknown or hashed labels, `other`, reserved button/hub codes and duplicate post codes. Never recycle a retired code for a different post. Recognize the three reserved placements exactly. Extend reviewed placement words for common posts such as `deadline`, `certified`, `mail`, `lease`, `warranty`, `checklist`, `guide` and `tips`, without expanding campaign vocabulary.
- **Self-service naming.** Include a tested naming guide and a guaranteed fallback for new subjects. Muse can always mint `post_YYYYMMDD_NN` using the post date and a unique sequence, for example `post_20261208_02`. Accept existing safe tags such as `deposit_carousel`. On unknown words return 400 with `{"error":"unsupported_placement","index":0,"suggested":"post_20261208_02"}` using an unused safe code for that date. Never echo rejected text. Reserve published codes per environment so retired posts keep their identity. Apply the same reviewed placement rules to capture, frozen snapshots and historical reporting. Do not let publishing write reader approvals. Token syntax and a fitness check alone admit personal names.
- **Routes and policy.** Match exact public paths against `/letters` and enabled canonical `/send/<job>` entries for v1. Reject URLs, redirects, encoded separators, query strings, fragments, traversal, private routes and unknown jobs. Recheck availability at render, including fixed buttons. Hide paused choices and retain the directory if policy is unavailable. Never grant eligibility through the hub.
- **Content.** Run `assertNonFitnessEntity` on normalized public text including split tag words. Reject markup, private data patterns, outcome guarantees and restricted material. Muse visually checks each title and image before publishing for personal details, tracking codes, prohibited topics and unsupported claims. Automated checks cannot certify text embedded in pixels. Use only reviewed public creative.
- **Storage.** Verify signatures and actual decoded format, reject corrupt, animated or oversized inputs, orient, fit the complete cover inside a square with navy margins, strip metadata and re-encode with Sharp. Store one immutable 600×600 thumbnail capped at 250 KB per private `ig_hub_assets_v1` Firestore document. Exempt the payload from indexes. Keep bytes out of the manifest. Serve only published versions through a first-party, versioned image route. Never expose original files. Verify byte round-trip and expiry in hosted staging because the local mock serializes JSON.
- **Retention.** Mark unused uploads for [Firestore TTL](https://firebase.google.com/docs/firestore/ttl) after 24 hours and reject expired IDs immediately even if deletion lags. In one transaction verify references, clear expiry on referenced assets and publish the complete manifest. Keep current and rollback revisions and their assets protected. Retain every superseded revision for at least 48 hours after replacement to cover the 24-hour retry window and delayed browsing. When a revision leaves rollback protection, schedule cleanup only for assets no longer needed by any protected version, with at least the same grace period. Keep compact tag reservations independently of asset expiry.
- **Freshness.** Render `/ig` with `force-dynamic` and no shared HTML caching. Read the current small manifest on each request and check public availability separately. Cache immutable versioned thumbnails independently. Verify public readback across instances after publication. Avoid relying on [instance-local invalidation](https://nextjs.org/docs/app/guides/self-hosting#multi-instance-cache-coordination). On failure serve a safe last good version or fixed links. A rejected write cannot blank the page.

### Daily reporting

Keep the existing `rows` shape and model, money reconciliation and separate non-additive 30-day first-touch comparison. Join eligible hub entries to their projection in bounded batches before grouping. Substitute only the session’s resolved content on the original entry day. Never add a second entry or rewrite past order dimensions. Draft, checkout and capture retain their event dates. Sum by placement across landing/template splits before computing rates.

Add top-level `ig_hub` with one record per requested America/Chicago day and `coverage.ig_hub` with its own `reliable_since`, status, gaps and as-of time. Example for two sessions, one of which tapped the launch carousel

```json
{"ig_hub":[{"day":"2026-12-09","hub_views":3,"hub_sessions":2,"tile_clicks":{"deposit_carousel":1},"button_clicks":{"bio_hub_deposit":0,"bio_hub_letters":0},"hub_no_click":1,"hub_no_click_provisional":true}]}
```

- Count eligible view and activation events by occurrence day after retry deduplication. Count each hub session once on its first hub-view day. Count that cohort’s sessions with no observed tile or button selection as of the read. Never subtract raw clicks from sessions. A tap after midnight updates the prior day’s no-click result and leaves the click on the new day. Recent results can change with activity and delayed events. No-click is observed behavior, never a claim about intent.
- Query first-view cohorts by date and load projections by internal key independently of the requested click window. Scope by environment and existing customer/test classification. Exclude suspected bots. Preserve the 31-day range, deterministic pagination and bounded read/deadline controls. Test indexes before cutover. Isolate new reads so a hub failure cannot hide unrelated rows or financial facts. Mark affected attribution incomplete when a join fails.
- Use an independent `igHubReliableSince` and recorded outages. Preserve observed positives on partial days. Return null for unknown totals or maps, zero or empty maps only with full coverage. For partial maps missing keys are unknown. Include fixed button keys and preserve retired observed tags. Keep the old reader cutover unchanged. Never backfill assumed visits. Return `coverage.ig_hub.as_of` as UTC and a daily `hub_no_click_provisional` boolean. Mark true for active cohorts or pending retries, conservatively through at least 24 hours after the day ends. Report the observed count while provisional. Reserve null for insufficient evidence.

## Implementation plan

| Phase | Work and exit gate |
| --- | --- |
| 1 · Baseline | Reconcile the [Muse reader rollout](../acquisition/2026-12-08-muse-production-plan.md) against the actual target revision. Capture failing fixtures for rotation and first-entry credit. Freeze the API examples and expected rows. |
| 2 · Content | Build private publishing, thumbnail serving, last-good rollback and the mobile page behind an environment switch. Prove one and nine tiles, key separation and unchanged public output after rejection. |
| 3 · Measurement | Ship contracts and indexes before emitters. Implement capture, selection, pinning, summary and report together. Prove one visit end to end, including a reordered retry and midnight boundary. |
| 4 · Verification | Run offline suites, then authorized staging and device checks. Record sanitized evidence under `docs/sprints/evidence/SPRINT-0019/`. Supply the publishing and rollback runbook. Keep release approval separate. |

## Files summary

| Area | Primary files |
| --- | --- |
| New hub | `app/ig/page.tsx`, `components/IgHub.tsx`, `app/api/social/ig-hub/route.ts`, `images/route.ts` beneath it, public thumbnail route and `lib/social/ig-hub-*` |
| Capture | `lib/stats/social-touch.ts`, `lib/acquisition.ts`, `lib/acquisition-client.ts`, `components/AttributionTracker.tsx`, `src/components/docket/{DocumentWorkspace,CheckoutModal}.tsx` |
| Evidence | `lib/admin-console/contracts/index.ts`, `lib/admin-console/measurement/{client,store}.ts`, `app/api/telemetry/route.ts`, `firestore.rules`, `firestore.indexes.json` |
| Read and verify | `lib/stats/social-{source,report,handler}.ts`, `app/api/stats/social/route.ts`, `app/api/docket/lock-and-intent/route.ts`, acquisition, telemetry, publishing and social tests |

## Definition of done

- [ ] A fresh tagged visit → `deposit_carousel` → first edit → checkout → qualifying capture yields **1 session, 1 draft, 1 checkout, 1 paid mailing** summed across that placement’s rows (null template on entry and the selected template downstream), zero duplicate hub sessions in the primary rows and zero new `conflicting_tags`. Original first touch remains `bio_hub`. Prove the positive financial case with isolated fixtures. A real staging test payment must retain the tag and increment `excluded_test`, never customer revenue.
- [ ] Exercise both buttons, no click, multiple posts before and after editing, a direct shared link, duplicate URL parameters, Facebook, paid social and Google regression cases. Throttle hydration and tap before React loads. Verify one view and one tap on replay and working tagged navigation with scripts disabled. Test refresh, Back, new tabs, expiry, blocked storage, consent withdrawal, retry, reordered evidence, simultaneous revisions and midnight/DST. Verify no false executive attribution conflict. Prove reported days agree across narrow and wide date queries.
- [ ] Test guest and signed-in checkout, lock replay, free/test exclusions, refunds and disputes. Verify available Express or wallet methods through the existing Payment Element. Record unsupported device/method combinations as untested. Never add a new payment integration for this sprint.
- [ ] Prove unauthorized, revoked, wrong-environment and wrong-role keys fail both ways, including image upload. Test missing/stale preconditions, 64 KiB manifest limit, invalid dates/tags/destinations, hidden jobs, oversized or disguised images, missing assets, failed writes, cache refresh and rollback. Verify GET and public page agree. Publish three versions, replay the first after 23 hours, and verify old evidence, current assets and rollback. Exercise descriptive and fallback labels through retirement. Confirm an unreviewed name-like label stays private. Scan rendered HTML, metadata, logs, network, errors, APIs and aggregates for private details, tracking numbers and secrets.
- [ ] On an actual iPhone, verify Instagram’s in-app browser and Safari at 390 CSS px. Also test 320 px, keyboard and zoom. Record five cold 4G-profile runs with device, throttling and build, targeting median usable CTAs within about one second. Report LCP, bytes and any miss. Verify no layout shift from thumbnails, no popups and working plain links.
- [ ] Run `npx tsc --noEmit`, `npm run build`, `npm run test:attribution`, `npm run test:robustness`, `npm run test:template-governance` and `npm test`. Explicitly include `tests/social-stats.test.ts`, `tests/telemetry-ingestion.test.ts` and new hub tests in the offline harness since the attribution script alone misses them. Check 3,500-byte client compaction and 4,096-byte ingestion. Verify read limits, coverage before/during/after cutover, outage isolation and known zeros.
- [ ] Preserve [all six invariants](../../AGENTS.md) and transactional template policy. Regression-test the fitness exclusion and hardware allowance, deterministic self-help disclosures, single-page postal geometry, preview/print parity, immutable freeze before payment and isolated Lob keys. Use staging mock CASS and test dispatch only.

## Risks, dependencies and open questions

The main risk is believable but incorrect attribution when telemetry is lost or arrives late. Keep uncertain joins visible and never use client events as financial evidence. The first-edit rule intentionally keeps one placement across multiple letters in one session. Evaluate per-letter attribution separately if repeated multi-letter use becomes material.

Before release, confirm the deployed reader baseline, Firestore TTL and index readiness, the conditional upload workflow with Muse, Muse’s approved launch artwork and the device tester. Retain revisions for at least the telemetry retry window plus cache lifetime. The independent review supports the first-edit cutoff.

## Release and rollback

1. Verify the served staging revision, indexes, isolated storage, reader and publisher role matrix. Record redacted fixture counts, mobile timings and last-good revision. A planned URL is not a live result.
2. After separate production approval, verify capture on the served build, set the actual UTC hub cutover and confirm authenticated readback. Give Zeke the [tagged bio URL](https://docketstamp.com/ig?utm_source=instagram&utm_medium=organic_social&utm_campaign=docketstamp_launch&utm_content=bio_hub), [tile API URL](https://docketstamp.com/api/social/ig-hub) and verified timestamp. Transfer the independent key only through Muse’s secure form.
3. Muse uploads and verifies the launch carousel before switching “Make it formal” and ending manual swaps. Keep the second direct link intact. On failure restore the previous bio target, disable publishing or restore the previous manifest, revert affected capture if needed and record the coverage gap. Preserve all drafts, locks, financial facts and the original reader cutover.
