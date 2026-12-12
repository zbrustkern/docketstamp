# Sprint 0020 intent — First-party search discovery and paid mailing measurement

## Seed and decisions

Zeke endorsed the December 9 recommendation and requested a Codex-only sprint plan. Prioritize Google and Bing webmaster work, the deposit and arbitration pages, first-party discovery QA and a six-cell staging checkout exercise. Defer MCP Registry publication, Smithery, PulseMCP and Business Hub. Revisit wider distribution on evidence of customer or partner demand. Treat this request as planning.

## Pyramid Index

- L0 — Find out whether visitors who discover either mailing page start a real draft and pay for a mailing.
- L1 — Verify indexing and discoverability, measure the two entry cohorts, and test both journeys on staging.
- L2 — See [Sprint 0018](../SPRINT-0018.md#autonomous-browser-matrix) for scenarios and [Sprint 0017](../SPRINT-0017.md#measurement-contract) for financial authority.

## Orientation

- [Chapter 0001](../../chapters/CHAPTER-0001-reliable-commerce-and-customer-continuity.md) guides measured growth and protects exact frozen documents. Use the [master](../../DOCKETSTAMP_MASTER_BUILD_SPEC.md) and [agent](../../DOCKETSTAMP_AGENTIC_EXPANSION.md) specifications and all six invariants.
- Sprints 0017–0019 supply reporting, discovery/checkout and Instagram attribution. Preserve their distinct cohorts. The [semantic index](../../SEMANTIC-INDEX.md) is unconfigured. Use the repository directly.
- Existing touch capture in `lib/acquisition.ts` recognizes Google/Bing organic, combines other referrals and stores a generic send landing surface. Check independent page-level evidence before proposing a minimal compatible addition. Search console query totals cannot identify purchasers.
- Review the two uncommitted browser-runner files, the existing Poppy report and the guarded staging runner. Production webmaster evidence and discovery QA use only public, canonical URLs. No third-party runtime package, account agent, production checkout trial, registry submission or ad change.

## Planning lane and success criteria

Codex GPT-6 Astra drafts and the coordinating Codex reviews. Specify bounded dates, denominators, missing evidence, access dependencies, test exclusions and a business decision. Distinguish six staging observations from production discovery, and a verified payment from postal fulfillment.
