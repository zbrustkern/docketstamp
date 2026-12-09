# Sprint 0019 · staging review

[Open the tagged hub](https://staging.docketstamp.com/ig?utm_source=instagram&utm_medium=organic_social&utm_campaign=docketstamp_launch&utm_content=bio_hub) · [Publishing instructions](../../../acquisition/2026-12-08-instagram-hub.md) · [Initial evidence](e6bc1ce.md)

## December 8 remediation for independent review

Review `0e4b8011b89056ff07056d261ec2d8f13c0548e7` against the prior staging build `4f93dff`. The [publishing and rollback guide](../../../acquisition/2026-12-08-instagram-hub.md) explains how to read the new diagnostics and recover a retired post. Production stays disabled.

### Launch artwork and final build

Firebase reported 100% staging traffic on `build-2026-12-09-008` at 7:22 pm Chicago time. The supplied 1024×1280 JPEG passed the strict decoder. Revision 7 exposed clipped edges from center cropping. The final version fits the complete artwork within navy margins, preserving the stamp, headline and disclosure. Revision 8 serves a 600×600 WebP (13,050 bytes, no EXIF) as the first tile, followed by eight synthetic staging samples. The original JPEG was not committed.

- [WebKit 390 px](0e4b801-webkit-390.png) and [Chrome 320 px](0e4b801-chrome-320.png). Both engines at both widths passed the [tile check](carousel.cjs) with “Moved out a month ago. Still no deposit.” and the exact tagged security-deposit destination.
- [Checkout evidence](0e4b801-checkout.json) shows one additional session, draft, checkout and excluded Stripe sandbox payment on `deposit_carousel`, zero conflicting tags and HTTP 200 confirmation. The original touch stayed `bio_hub`. No live charge or production mail.
- The clean final commit passed TypeScript and 12 targeted suites, including 44 hub and 36 attribution tests. The prior Google Fonts fetch failure on the first corrective build cleared on retry without code changes.

### Reporting

Only eligible original `bio_hub` entries request session records. A missing document increments `missing_projections` once per distinct eligible session. Invalid, stale or inconsistent records count separately. Neither changes unrelated session coverage. Actual read errors, omitted Firestore snapshots and budget exhaustion still raise `ig_join_unavailable`. The isolated full-day fixtures passed the same cases that previously degraded a complete range. Financial coverage remains independent.

### Privacy and automation

For a shared bio visit with GPC, ad measurement disabled, marketing denied or inaccessible session storage, the destination can supply its ordinary tagged entry. The hub skips its own entry and does not create a click marker. Visits that never continue can remain unobserved. The Google flag can also reflect GPC, so the fix retains the existing privacy checks.

On the first corrective build, staging forwarded the same generic user agent for the visitor and crawler fixtures. The client now forwards a one-bit automation hint on hub telemetry from recognizable crawler user agents. The server may exclude such traffic. The hint cannot override server detection, identify visitors or grant access. This is a heuristic. Crawlers that impersonate ordinary browsers may remain indistinguishable.

[Seven staged browser probes](ed814b6-privacy.json) on `ed814b6` used the same telemetry code as the final image-only correction. The four restricted cases each emitted one destination entry and zero hub events. The crawler’s two events were classified as suspected bot and excluded. A deliberately dropped view added one missing projection. Two such test cases across the two corrective builds account for the two diagnostic records. Only the existing pre-cutover gap remained. The [browser check](privacy.cjs) records aggregate-safe values.

### Publishing recovery

On `e3e7faf` the publisher rejected a title containing a tracking number. A synthetic edit removed two existing placements and published an educational title with `ds_certified` at revision 5. A publisher attempt to restore retired codes failed with 409. The staging-only operator dry run identified protected revision 4 and nine tiles. Applying the same precondition restored all nine under revision 6. Their manifest digest matched the original and the HTML referenced every restored code and image. The original reader key and coverage timestamps were unchanged.

### Remaining checks

Use a physical iPhone for Instagram and Safari, including actual wallet availability. No physical iPhone was available. Zeke will arrange the independent follow-up review. The full test command still stops at the baseline Google Ads destination finding. No production deployment, reader rotation, credential transfer or profile change was performed.

## Earlier staging validation before remediation

**Previous commit `4f93dff218c5c79ea172a020af90b6d2e8ac6599`** on staging. Firebase confirmed 100% traffic to `build-2026-12-09-004` on December 8 at 6:44 pm Chicago time. The only application difference from the checkout candidate below is layout styling in the hub page. Checkout and payment were tested on the preceding commit. The final commit passed a fresh staging-configured build, TypeScript and all 32 hub suite tests.

- [Chrome at 390 px](4f93dff-chrome-390.png) and [WebKit at 320 px](4f93dff-webkit-320.png) show synthetic staging posts. Both engines passed at both widths. Back navigation through the directory, carousel and deposit button kept one session and the original hub touch. Fast taps before hydration preserved both tags and plain links worked without JavaScript. No page errors or advertising tag requests were observed on the hub.
- Enlarging text to 200% at 320 px had previously expanded the page to 357 px. The fix allows the wordmark to wrap and the grid to switch to one column. [All eight combinations](4f93dff-reflow.json) passed the [reflow test](reflow.cjs). Keyboard focus was visible and Enter recorded one activation.
- [Five cold profiles](4f93dff-performance.json) measured a median of **606 ms** for usable buttons, 616 ms for largest contentful paint and 537,830 transferred bytes. All runs had zero measured layout shift and both buttons ready within 701 ms.
- [Final report and API checks](4f93dff-report.json) confirmed revision 4, matching HTML, unchanged access boundaries and daily totals across date ranges. This snapshot includes additional synthetic browser runs after the checkout comparison.

## Checkout and rollback results

Firebase App Hosting confirmed that `build-2026-12-09-003` received 100% of staging traffic on December 8 at 6:36 pm Chicago time. The source was `3c62f4f`. Staging coverage began at `2026-12-09T00:21:22.688Z`. That partial day preserves positive counts and leaves unknowns null.

| Checkout window | Before | After | Change |
| --- | ---: | ---: | ---: |
| Hub sessions | 15 | 17 | +2 |
| Carousel clicks | 6 | 8 | +2 |
| Carousel sessions | 4 | 6 | +2 |
| Carousel draft starts | 3 | 5 | +2 |
| Carousel checkout starts | 3 | 5 | +2 |
| Carousel excluded tests | 1 | 2 | +1 |
| Conflicting tags | 0 | 0 | 0 |

The [sanitized checkout record](3c62f4f-checkout.json) covers a guest and a signed-in user. Both reached a $19.95 certified deposit letter and passed the frozen preview, order ownership, first-touch and selected-tile checks. The guest completed a Stripe sandbox payment with a non-live test method and received HTTP 200 on confirmation. The signed-in test stopped at the payment form. Link appeared in both. No wallet was charged or live mail sent. The daily report had one existing content diagnostic, unchanged during this window. Neither session generated attribution inconsistencies or missing selection warnings.

A conditional title update changed revision 2 to 3. Restoring the prior nine tiles produced revision 4. Public HTML and authenticated GET agreed after each change. The rollback used an active code and did not exercise privileged restoration of a retired code. Wrong-role and anonymous requests failed. Missing or stale preconditions, an empty manifest and an oversized request returned 428, 412, 400 and 413 respectively with no change to the manifest. One-day and two-day reads agreed on the hub totals for December 8.

[Five cold mobile loads](3c62f4f-performance.json) measured 640 ms median for both buttons to become usable, 664 ms median largest contentful paint, 537,542 transferred bytes per run and zero measured layout shift. Each run used a fresh 390 px Chrome context with disabled cache, 10 Mbps down, 5 Mbps up and 80 ms latency. All five runs were under one second for button readiness.

## What to review

The nine sample posts are synthetic staging fixtures. Use a fresh browser session for each journey. The hub measures the post selected after arrival. It cannot identify a particular Instagram impression. Both generic buttons have their own placement codes.

1. Tap **See all letters**, go Back, then open the deposit carousel. Begin a letter. Return to the hub and choose a different post. Expect every selection to count as a click, one visit credited to the carousel and original acquisition preserved as `bio_hub`.
2. Try a fresh tagged visit without tapping a post, a direct tagged destination and a new tab. A destination URL alone must never manufacture a hub selection. Missing telemetry can leave incomplete coverage.
3. On a physical iPhone, try Instagram’s in-app browser and Safari. Verify first tap during load, Back, zoom, keyboard focus, two-column layout, consent and available wallet methods. Staging uses test mode. Never use live credentials.
4. Check copy, editorial suitability and actual launch art with Muse. Publishing and reading use separate credentials. No credentials are included in this record.

## Offline evidence

The checkout candidate is `3c62f4f24f4853e8f1ea8b5ca0556e44461df355`. A clean archive passed TypeScript and the ig (32), attribution (36), robustness (41), template-governance (26), docket (43), payment-mode (26), security (10), address-intake (13), admin-auth (22), stripe-bootstrap (11), go-live and experiment (19) suites. The staging-configured Next.js build passed.

The isolated verified-capture fixture produced one session, one draft, one checkout and one paid mailing for `deposit_carousel`, original `bio_hub` and zero conflicting tags. This fixture is independent of the hosted test transactions. Publication tests advanced the clock to 23 and 49 hours after three revisions, verifying that delayed selections work during retention, expired evidence is rejected and current images and the rollback revision remain usable.

The full `npm test` run stopped at `audit:legacy`. It flags an unverified Google Ads destination at [web-purchase.ts line 11](../../../../lib/admin-console/advertising/web-purchase.ts#L11). This file is unchanged from the baseline. No audit exception was added.

## Release boundary

Use the [sprint plan](../../SPRINT-0019.md) for the release gates. Production remains disabled. Zeke will arrange independent Antigravity review. Physical iPhone Instagram and Safari, wallet authorization and real launch creative are outstanding. No profile link changes, production cutover or key transfer are included.
