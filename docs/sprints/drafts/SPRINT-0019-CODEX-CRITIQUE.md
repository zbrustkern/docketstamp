# Sprint 0019 · Codex review

The coordinating Codex session reviewed the single [draft](SPRINT-0019-CODEX-DRAFT.md) against the repository and [brief](SPRINT-0019-INTENT.md). No external review is implied.

**Keep** the narrow navigation exception, distinct first touch, entry-day projection, separate upload and atomic publication. Both code paths matter. Rotating the session doubles visits, while simply stopping rotation leaves the historical entry on the generic tag. A single scoped API with a separate upload operation is feasible with the existing image and Firestore dependencies.

**Address before implementation**

1. A second selection after a draft can move its denominator to another post. Decide when credit settles. Include an exact multi-tap example and a retry that crosses midnight. A locked order always wins for money.
2. A tagged destination is publicly shareable. Require an observed activation for click counts, distinguish direct arrivals, and test Back on a real browser. Fix the split between capture, first edit and checkout before page polish.
3. The client compacts envelopes to 3,500 bytes. The server allows 4,096. Constrain the event schema and test transport, lost events and reordered delivery. Keep summary writes bounded and isolate hub read failures from unrelated metrics.
4. Validate the exact three new labels. Globally accepting the word hub broadens publishing rights. Keep private API readback separate from public images. Bound the manifest and decoded image size, preserve previous revision assets and test revocation.
5. Specify coverage and a numeric fixture. Staging payments count as excluded tests. Verify positive paid credit in an isolated financial fixture. Check the actual Payment Element and available express methods before claiming device coverage.
6. Make the one-tile rollout, deposit wording, mobile speed measurement, key delivery, independent cutover and rollback explicit. The locally present social reader has a separate production rollout plan.
