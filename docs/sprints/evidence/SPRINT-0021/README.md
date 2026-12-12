# Sprint 0021 · Production release record

December 12, 2026 · [Production cutover](#production-cutover--december-12-2026) · [Acceptance and recovery](../../SPRINT-0021.md#acceptance-matrix)

## Original staging rehearsal · Historical results

Staging base `0e4b801` served revision 0 with all nine offers unrestricted. Expected clean-document readback is revision 0 with eight public jobs, excluding only credit disputes. No admin writes. A saved policy needs independent inspection and human activation. Do not infer production coverage from this test.

## Initial local verification before cleanup

- Next production build with staging settings, TypeScript and whitespace check passed. The build uses the variable Merriweather font after the static-weight download failed.
- Passed governance (48), agent readiness (82), docket (43), robustness (41), Instagram (44), attribution (36), experiment (19), replacement (141), Firebase (8), address intake (13), Stripe bootstrap (11), admin auth, go-live, security, payment mode, Meta and unit economics. The geography suite enumerates 2,601 pairs per tenant letter, with 2,304 eligible.
- The aggregate npm test stops at the pre-existing unverified advertising destination in lib/admin-console/advertising/web-purchase.ts:11, also documented in [Sprint 0018](../../SPRINT-0018.md). Ran downstream suites separately. No audit exception added. Zeke owns disposition before promotion.

## Release controls at rehearsal · Superseded by the cutover below

Zeke owns production approval, the credit-only audited pause, inventory of existing locks, Google and Meta exclusions, counsel review and later geographic activation. All remain pending, with review due before any production promotion or new spend. No hold automatically expires. Record the revision, reason, audit reference and UTC time at each cutoff. Reconfirm unchanged protected settings and effective coverage on readback.

The pre-sprint build suppresses partially covered offers and is unsuitable for rollback. Retain holds and emergency pauses, repair forward on a compatible build, rerun the offline policy matrix and hosted checks, verify the exact public list and both denials, then reopen only after review. Keep prior locks frozen. A production recovery target still needs approval.

## Production cutover · December 12, 2026

The [original release plan](PRODUCTION-PLAN.md) is historical. Zeke approved production and made both human policy saves. The production-preserving merge was `eb9dd7c337815bb07ecb8c2d17163d96938562ef`, tree `767a17914080f4732b9a803b62e93a85dfd83463`, identical to the local rehearsal. Both GitHub credential checks passed.

1. **Credit pause** at 15:49:06 UTC, revision 1, audit prefix `8d3ec183`. Review became required. The default original/unverified source entry was removed. The audit retains the before image. No other letter was paused.
2. **Compatible build** verified on 100% of traffic in staging build `build-2026-12-12-002` and then production build `build-2026-12-12-001`. The hub retained both buttons. [Staging HTML](eb9dd7c-staging-html.json) and [six simulated staging checkout journeys](eb9dd7c-staging-checkout.jsonl) passed without payment submission. Three saved-link conflicts returned 409 and the original reopened unchanged in another tab.
3. **Global exclusions** at 15:57:35 UTC, revision 2, audit prefix `1df684bd`. Residence and tenant property both exclude AZ, CA and NC. Four pending non-credit records had unknown residence at each cutoff. No prior orders were edited.
4. **Readback** passed [15 production routes and five private responses](eb9dd7c-production-html.json), [mobile and desktop checks](eb9dd7c-production-gate.txt) and the catalog check. The sitemap lists eight send pages and eight editors. MCP, OpenAPI and llms.txt agree. The Terms, Disclaimer, library and Instagram hub disclose coverage. The credit letter is unavailable. The allowed TX/Roku and DC/TX paths passed. No live checkout or mail was initiated.
5. **Recovery** for subsequent app changes can use the verified compatible build above with revision 2 intact. Keep the credit hold and both geographic limits. Never restore the older pre-geography build while these rules are active. A policy incident requires the human administrator to pause affected work and investigate.

Social publishing remains with Muse. Campaign settings, legal review and any future reopening are separate. This record describes operational coverage and does not establish legal clearance.


## Follow-up releases

- The terminology and reporting cleanup at `79f7c5a` served all traffic on staging build 003 and production build 002. Nine compiled definitions, 38 aliases, 27 rendered samples and review digests matched the original. Simulated address evidence is labeled separately from live checks. The old trust-label failure is resolved.
- The production-only Google verification tag and reviewed destination exception at `964e4b9` served all traffic on staging build 004 and production build 003. Both credential checks passed. The aggregate test suite now passes. See the [discovery scorecard](../SPRINT-0020/README.md) and [destination review](../SPRINT-0020/ADS.md).
- The original gate and block images document initial activation. The subsequent inline editor displays a neutral letter until eligibility is complete. It reuses explicit declarations, keeps residence independent from the rental address and offers a one-tap same-state choice. The admin panel separates one letter from all letters and previews edits before saving. Its mocked browser exercise blocks all network access.

## Open operations

Zeke owns these reviews. On December 14 review unresolved pre-cutoff locks, campaign geography and the conversion action status. Verify both ad platforms before resuming spend. Check with counsel about credit disputes and geographic scope on December 14 and before any reopening. All holds remain active until separately authorized. Muse owns the social cleanup and bio switch, subject to the existing publishing checks.
