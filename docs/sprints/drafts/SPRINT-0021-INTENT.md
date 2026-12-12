# Sprint 0021 intent — Geographic availability and credit dispute hold

## Seed

“I accept these recommendations please build a sprint plan with codex only and I will review before we start work.”

**Planning lane** — Codex only. Draft for Zeke, December 12, 2026. Planning confers no authority to implement, operate an admin control, change campaigns, contact anyone or deploy.

## Pyramid Index

- **L0** — Protect new preparation without losing eligible visitors or disturbing valid prior orders.
- **L1** — Hold paid credit disputes nationwide. Preserve discovery for partially served templates. Require declarations across interactive and API paths. Separate later terminology cleanup.
- **L2** — [Context](#context), [constraints](#constraints), [success criteria](#success-criteria), [open questions](#open-questions).

## Context

- The December 12 review observed production revision 0, nine available templates and unrestricted geography. The isolated mock returned 9 public jobs by default, 6 with a tenant property rule and 0 with both rules. The existing checkout transaction denied new ineligible orders. Recheck live state during authorized execution.
- [Sprint 0018](../SPRINT-0018.md) deliberately suppresses restricted offers. [0019](../SPRINT-0019.md) filters Instagram links. Sprint 0020 is a separate draft for search and conversion measurement. Keep its working changes intact, especially the browser runner and ledgers.
- [Chapter 0001](../../chapters/CHAPTER-0001-reliable-commerce-and-customer-continuity.md) fits through draft continuity, immutable orders, server authority and reversible releases. [Semantic index](../../SEMANTIC-INDEX.md) is not configured.
- Follow [AGENTS](../../../AGENTS.md), [Master](../../DOCKETSTAMP_MASTER_BUILD_SPEC.md), [Agentic](../../DOCKETSTAMP_AGENTIC_EXPANSION.md), [governance](../SPRINT-0012.md) and the [prior state review](../../legal/STATE_LAUNCH_REVIEW_2026-10-20.md). Primary code is in src/lib/docket/template-policy.ts, lib/template-policy-store.ts, app/api/docket, app/api/mcp, src/components/docket and src/hooks. See tests/public-job-policy.test.ts and scripts/agent-readiness/browser.mjs.

## Constraints

Use only Codex. Preserve all six invariants, canonical slugs and aliases, human-controlled audited policy, existing stricter settings and the prior lock cutoff. Scope legal questions for counsel. Separate technical acceptance from outside decisions. No legal clearance inferred. No operations or implementation during planning.

## Success criteria

Hold credit-report-dispute-request nationwide independently. Keep debt validation distinct. With only these controls, eight templates remain discoverable. Exclude AZ, CA and NC by explicit residence and for all three tenant properties, never by recipient or mailing address. Align disclosures, samples, admin controls, agent and public discovery. Test missing, conflicting, blocked and allowed states, legacy drafts, failures, old locks and rollback. Plan the separate template naming and canonical documentation follow-up. Include advertising checks, open orders and legal follow-up with owners.

## Open questions

How should we prevent an accidental reset after a credit-only policy save? How should a user correct a stored residence without silently replacing it on resume? How do we roll back without reopening excluded work or losing the catalog?
