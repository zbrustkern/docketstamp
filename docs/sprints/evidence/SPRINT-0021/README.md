# Sprint 0021 staging review

December 12, 2026 · Staging only · [Acceptance and recovery](../../SPRINT-0021.md#acceptance-matrix)

Staging base `0e4b801` served revision 0 with all nine offers unrestricted. Expected clean-document readback is revision 0 with eight public jobs, excluding only credit disputes. No admin writes. A saved policy needs independent inspection and human activation. Do not infer production coverage from this test.

## Local verification

- Next production build with staging settings, TypeScript and whitespace check passed. The build uses the variable Merriweather font after the static-weight download failed.
- Passed governance (48), agent readiness (82), docket (43), robustness (41), Instagram (44), attribution (36), experiment (19), replacement (141), Firebase (8), address intake (13), Stripe bootstrap (11), admin auth, go-live, security, payment mode, Meta and unit economics. The geography suite enumerates 2,601 pairs per tenant letter, with 2,304 eligible.
- The aggregate npm test stops at the pre-existing unverified advertising destination in lib/admin-console/advertising/web-purchase.ts:11, also documented in [Sprint 0018](../../SPRINT-0018.md). Ran downstream suites separately. No audit exception added. Zeke owns disposition before promotion.

## Release controls

Zeke owns production approval, the credit-only audited pause, inventory of existing locks, Google and Meta exclusions, counsel review and later geographic activation. All remain pending, with review due before any production promotion or new spend. No hold automatically expires. Record the revision, reason, audit reference and UTC time at each cutoff. Reconfirm unchanged protected settings and effective coverage on readback.

The pre-sprint build suppresses partially covered offers and is unsuitable for rollback. Retain holds and emergency pauses, repair forward on a compatible build, rerun the offline policy matrix and hosted checks, verify the exact public list and both denials, then reopen only after review. Keep prior locks frozen. A production recovery target still needs approval.
