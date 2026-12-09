# Sprint 0019 · staging review

[Open the tagged hub](https://staging.docketstamp.com/ig?utm_source=instagram&utm_medium=organic_social&utm_campaign=docketstamp_launch&utm_content=bio_hub) · [Publishing instructions](../../../acquisition/2026-12-08-instagram-hub.md) · [Initial evidence](e6bc1ce.md)

## Final staging build for Antigravity

**Review commit `4f93dff218c5c79ea172a020af90b6d2e8ac6599`** on staging. Firebase confirmed 100% traffic to `build-2026-12-09-004` on December 8 at 6:44 pm Chicago time. The only application difference from the checkout candidate below is layout styling in the hub page. Checkout and payment were tested on the preceding commit. The final commit passed a fresh staging-configured build, TypeScript and all 32 hub suite tests.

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
