# Sprint 0019 · first hosted candidate

December 8, 2026 Chicago time. Firebase App Hosting for docketstamp-staging served `e6bc1ce6dbbcbe606c4ad2f9bdd160718ac7b790` at 100% on `build-2026-12-09-001`. Previous staging build was `build-2026-12-08-008`. The build identifiers use UTC.

## Publisher

The uninitialized private GET returned 200 with ETag `"0"` and an empty list. Anonymous and reader GET, reader PUT and upload, and publisher report access all returned 401. Nine synthetic, locally generated square PNGs were uploaded. Each was inaccessible before publication. A one-tile PUT and nine-tile PUT returned 200 with revisions 1 and 2. A stale PUT returned 412. Empty, cross-origin, unsupported-placement, reserved-placement and restricted-topic replacements returned 400. Repeated HTML reads and authenticated GET retained revision 2. Nine published WebP responses decoded at 600 px with no EXIF. The cohort index was READY and both expiry policies ACTIVE.

## Browser evidence

Chrome with an Instagram-like mobile user agent and Playwright WebKit with an iPhone Safari user agent at 320 and 390 CSS px rendered 11 links and nine images with no overflow, page errors or observed advertising requests. Both engines passed directory → Back → carousel → Back → deposit link with the original session and first touch. Plain links worked without JavaScript. Blocking the hub’s external script files still produced the expected first and current touches on a fast exit. These were emulations. The [five-run 4G profile](e6bc1ce-performance.json) measured 593 ms median CTA availability.

## Checkout evidence

A synthetic 390 px deposit letter reached frozen review and the Stripe test Payment Element with Link visible for guest and signed-in browsers. Both orders had the expected environment, account ownership state, notice, Certified tier, test payment mode, original hub tag, current tile and hub landing. The guest capability recovery check denied an invalid capability and recovered the same frozen hash with the correct capability. An overlapping signed-in run hit HTTP 429 for telemetry. A separate retry returned 201 for both edit and checkout.

A separate synthetic $19.95 guest order passed the same checks. The provider fixture checked the staging order mode, test publishable key and Stripe intent identity, amount, currency, unconfirmed state and non-live flag before using a test payment method via Stripe.js. Stripe reported success in test mode and DocketStamp confirmation returned 200. No live payment or production mail was authorized. The staging reader reported one excluded test under `deposit_carousel`, zero conflicting tags and three observed edits and checkouts for that tag across the test runs. The partial-day paid count was null. Staging coverage started at `2026-12-09T00:21:22.688Z`. This is not the production timestamp.
