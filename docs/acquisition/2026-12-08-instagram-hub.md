# Instagram publishing and measurement · Sprint 0019

## Scope and ownership

This release is staging only. Use [the test hub](https://staging.docketstamp.com/ig?utm_source=instagram&utm_medium=organic_social&utm_campaign=docketstamp_launch&utm_content=bio_hub). Zeke owns publication approval, environment access and rollback. Muse supplies reviewed public art and editorial copy. Leave the existing direct deposit profile link and Facebook campaigns untouched.

## Publish a post

Use a server-side client. Keep the publisher bearer in secure storage. Send `Authorization: Bearer <publisher>` on each request, with redirects disabled. The separate report credential is read-only. Never put either credential in a URL, browser bundle, ticket or report.

1. GET [the staging manifest](https://staging.docketstamp.com/api/social/ig-hub). Save its quoted ETag exactly. The initial response is `{"tiles":[]}` with ETag `"0"`.
2. POST the raw bytes of one JPEG or PNG to [the staging image endpoint](https://staging.docketstamp.com/api/social/ig-hub/images). Set `Content-Type: image/jpeg` or `image/png`. Limit the image to 2,000,000 bytes, 16 million decoded pixels and one frame. Review the square center crop. A successful 201 response contains `{"image":"<upload-id>"}`. Unpublished uploads expire after 24 hours.
3. Prepend the new tile and retain up to eight older ones. PUT the **whole** list as `application/json` with `If-Match` set to the ETag from step 1. Reuse image IDs. Example with one post

```json
{"tiles":[{"utm_content":"deposit_carousel","title":"Moved out. Still no deposit?","destination":"/send/security-deposit-letter","image":"<upload-id>","posted_at":"2026-12-08"}]}
```

4. Verify the returned list and ETag against a fresh GET and open the hub. If a write times out, read before retrying. On 412 fetch again and merge any concurrent edits. A missing precondition returns 428. Rejected updates preserve the last good revision. A 401 requires the right environment and credential. Back off on 429. Do not automatically replace the list on 503.

## Editorial checks

Use 1–9 real posts, descending by date. Aim for 40 characters per title with a hard limit of 60. Review text and art for personal information, codes, prohibited fitness topics and promises of legal outcomes. Metadata stripping cannot remove visible details. Choose only `/letters` or an enabled canonical `/send/<job>` path. No query, fragment or external URL. The page adds all tags.

Use one stable lowercase placement per creative, up to 48 characters. Start with a letter and separate words with a single underscore or hyphen. Examples include `deposit_carousel`, `deposit_deadline_carousel`, `certified_mail_reel` and `post_20261208_02`. On `unsupported_placement` use the suggested post date and sequence or another unique safe code. Keep a retired code retired. Never use a customer reference, private name or the fixed hub/button codes. Reordering or correcting a current post should preserve its original code.

## Interpret the report

Query [social stats](https://staging.docketstamp.com/api/stats/social) with the reader bearer and inclusive `since` and `until` Chicago dates (YYYY-MM-DD, at most 31 days). Count all taps, including exploration, separately from placement credit. The most recent same-tab choice before first edit gets the session. Checkout or lock serves as the fallback. Later clicks cannot move that frozen order. This measures selection intent. It cannot identify the original Instagram impression.

Sum primary rows across template splits for a placement before computing conversion rates. Never add first-touch comparison rows. Staging payments appear under excluded tests. Use `coverage.ig_hub` separately from order coverage. An unobserved count on a partial day is unknown. Visits without a recorded click remain provisional while sessions or upload retries are active. A subsequent-day click updates the entry-day cohort. Direct tagged links do not prove a hub click. Bare hub visits contribute to hub totals even when there is no tagged entry. Blocked scripts, storage or consent can leave gaps.

## Operations

- Check the environment in Firebase before any change. Verify the cohort composite index, both TTL policies and the payload indexing exemption. Firestore client access remains denied. Never transfer staging keys or staging dates into production.
- Use distinct random 32-byte base64url credentials. Store only SHA-256 hex digests under `ig_hub_publishers_v1/{environment}` and `social_readers_v1/{environment}`. Set `enabled: false` to revoke, rotate to a fresh digest and verify that the old credential fails. Change only the publisher record to rotate a publishing key.
- After a verified capture, set only the reader’s `igHubReliableSince` ISO UTC field. Preserve `reliableSince`. Record outages in `igHubOutages` as UTC start/end pairs. Keep unknown counts unavailable during gaps.
- For a bad edit, disable the publisher first. Inspect the previous protected manifest at `ig_hub_v1/{environment}.previous`. Use an authorized operator transaction to republish that exact validated list at a new revision, retaining historical revisions and reservations. A retired code is intentionally unavailable through publisher PUT. For urgent withdrawal disable the route with `IG_HUB_DISABLED=true` on staging or restore the prior staging build. Never point a rollback at production. Existing immutable image caches can persist for one day. If the link ever goes live, restore the previous bio target until verified.
- Before any future production rollout, obtain Zeke’s approval after independent review, enable production explicitly, verify project and mode isolation, repeat the hosted checks, transfer the publisher credential through Muse’s secure form and give Zeke the verified URLs and UTC cutover. No production change is included here.
