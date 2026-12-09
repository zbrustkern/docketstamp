# Sprint 0019 verification follow-up

The Codex measurement review found that fixed-button clicks could name an unknown revision. Resolved in `fbe9406`. The bootstrap page can serve fixed buttons at r0. All later button revisions must exist for this environment and be within retention. Tests exercise both missing and expired revisions, mismatched destinations and the bootstrap case.

The offline Firestore adapter covers projection read semantics. Hosted staging checks use the actual cohort index, field masks and credential separation. See the [staging record](../evidence/SPRINT-0019/README.md) for results and remaining device checks.

The full repository test command stops at the pre-existing Google Ads destination audit. This sprint does not change that destination or grant it an exception. Physical iPhone coverage and independent review remain open. Keep production disabled.
