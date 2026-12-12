# SPRINT-0021 — Geographic availability and credit dispute hold

**Codex planning draft · December 12, 2026 · Decision owner: Zeke · CHAPTER-0001.** Execution requires a separately accepted plan. This document authorizes no implementation, policy operation, deployment, advertising change or outreach.

## Overview

Hold `credit-report-dispute-request` nationwide independently of geography. Exclude AZ, CA and NC through explicit consumer residence for every template and explicit property state for all three tenant templates. Keep debt validation distinct and preserve discovery for partially served templates. With only these controls, eight templates remain discoverable; existing stricter controls may reduce that number.

Authority: [intent](SPRINT-0021-INTENT.md), [AGENTS](../../../AGENTS.md), [Master](../../DOCKETSTAMP_MASTER_BUILD_SPEC.md), [Agentic](../../DOCKETSTAMP_AGENTIC_EXPANSION.md), [chapter](../../chapters/CHAPTER-0001-reliable-commerce-and-customer-continuity.md), [governance](../SPRINT-0012.md) and [prior review](../../legal/STATE_LAUNCH_REVIEW_2026-10-20.md). Preserve all six invariants: fitness exclusion/hardware permission, deterministic self-help and mandatory disclosures, one-page postal geometry, shared interpolation, immutable freeze-before-pay snapshots and isolated Lob keys/modes. Preserve canonical slugs and aliases.

## Use cases

- An eligible resident discovers a tenant sample, declares residence and property state, then prepares the letter. A California recipient or mailing address alone does not block service.
- An excluded resident, excluded tenant property or credit-dispute request is stopped before new preparation, staging or checkout lock, including direct API calls.
- A returning customer supplies missing declarations without losing saved facts. Correcting an existing declaration is explicit; a URL or background request cannot silently replace it.
- An operator saves the credit hold first, later activates geography, and can recover a defective release while preserving both restrictions and the eligible catalog.

## Architecture

**Effective policy, not defaults alone.** `commitTemplateMutation()` persists the whole policy on a credit-only save. Later changes to `DEFAULT_GLOBAL` cannot affect that saved document. Use the existing human-authorized, revision-checked mutation path to persist geography after the compatibility release. No startup migration, document deletion or blind replacement. Derive each proposal from freshly loaded policy: union exclusions into blocklists, subtract them from allowlists, convert unrestricted rules to blocklists, and preserve disabled/review gates, template settings and metadata. Empty allowlists remain closed. Preserve atomic audit/idempotency and reject stale revision/digest saves. Show effective before/after coverage and the independent credit hold.

**Discovery versus preparation.** Replace the current empty-nexus discovery test with an explicit discoverability predicate: operationally available and at least one supported residence, plus at least one supported property state for tenant templates, satisfying intersected global/template rules. Empty or disjoint coverage stays hidden. Discovery never grants preparation authority; the existing evaluator still requires actual declarations. Read/parse failures deny new work.

**Gated resume.** `retrieveStagedDraft()` currently accepts an incoming residence over stored residence; hydration also prioritizes URL fields. Define structured missing/conflict/blocked/expired/retry states. Ordinary GET may fill missing nexus but must reject conflicting stored declarations, including disagreement between stored fields and policy metadata. Return minimal gate information until eligible; suppress editor, preview, save, signature and checkout during unresolved resume. Offer an explicit correction action that creates a new draft revision/capability under current transactional policy, preserving the original and compatible facts. Property correction must update the citation-driving field consistently. Reset signature/affirmation and checkout authority, invalidate affected verification, and ignore late responses. Never change a frozen order.

## Phased tasks and files

1. **Baseline and rollout contract — Codex; Zeke owns activation.** During authorized execution, recheck environment/build, persisted policy, credit-only history and stricter settings. Record expected intermediate/final coverage and cutoff timestamps. Start with `lib/template-policy-store.ts`, `src/lib/docket/template-policy.ts`, `components/admin/TemplateGovernancePanel.tsx`, `app/api/admin/console/templates/route.ts`. Prefer existing audited commands; add narrowly scoped proposal safeguards only where needed.

2. **Compatibility release — Codex.** Implement discoverability and declaration messaging across `src/lib/docket/letter-library.ts`, public gate/library/home/company components, `app/send/[jobSlug]/page.tsx`, `app/notices/[slug]/page.tsx`, `app/sitemap.ts`, `app/llms.txt/route.ts`, `app/api/mcp/route.ts`, `app/ig/page.tsx` and `lib/social/ig-{hub,rollback}.ts`. Align samples, prices/CTAs, disclosures, agent schemas/manifests and admin effective coverage. Withdraw credit offers; label geographic conditions without claiming legal clearance.

3. **Resume and enforcement — Codex.** Update `app/api/docket/stage/stage-store.ts`, stage retrieval/correction routes, `src/hooks/useAgentHydration.ts`, `useWebMcpTools.ts`, `src/components/docket/DocumentWorkspace.tsx` and `TemplateLocationFields.tsx`. Preserve partial ordinary fields, seven-day bearer-link privacy and current-policy checks at preview, stage, resume and `app/api/docket/lock-and-intent/route.ts`.

4. **Evidence, activation and recovery — Codex prepares; Zeke operates.** Plan targeted policy/store/admin/lock, public discovery and agent-stage checks plus browser journeys using existing suites and `scripts/agent-readiness/browser.mjs`. After compatibility evidence, retain/apply the credit-only hold, reload policy, apply the conservative global geography update, then verify effective responses and audited revisions. Do not report completion merely because a save succeeded.

## Acceptance

- Absent policy, persisted credit-only policy and already-stricter policy all converge through reviewed commands without resets; stale saves, replay and uncertain retries preserve audit integrity.
- Eight discoverable templates under only the requested controls; credit and aliases unavailable, debt distinct; empty/disjoint coverage and storage failures closed across web, social and agent discovery.
- Missing/invalid/conflicting/blocked/allowed declarations covered across UI, URL, recovery, REST, MCP, WebMCP and direct lock. Legacy links, expiry, retries, Back/refresh and delayed hydration preserve facts and cannot bypass gates. Recipient/mailing state never substitutes for nexus.
- Policy/order transaction races preserve the original cutoff: locks committed first retain later payment/dispatch using exact frozen bytes; new denied locks create no payment or postal side effects.
- Desktop/mobile evidence demonstrates gated resume and explicit correction. Results distinguish mocks, staging and live observations; no legal clearance follows from technical acceptance.

## Risks, dependencies and rollback

Deploy compatibility before geographic activation. Retain a verified rollback build containing discoverability, resume safety and enforcement fixes. Reverting to the old discovery predicate can erase the catalog; deleting/resetting policy can reopen excluded work. Roll back presentation independently, retain persisted restrictions, and use a forward repair if no compatible rollback exists. Rehearse eight-template discovery and denied new locks against the retained policy.

Preserve Sprint 0020 working changes, browser runner and ledgers. Zeke owns advertising/affiliate destination and geographic-targeting checks, plus an inventory/disposition of open orders; existing obligations continue unless separately directed. Counsel owns current AZ/CA/NC applicability, nationwide paid-credit classification and release criteria. Codex prepares a separate naming/canonical-documentation follow-up; this sprint does not rename templates or rewrite legal prose.

## Open questions

- Should correction use a new capability as proposed, or a versioned edit of the original with explicit concurrency control?
- Which verified build will serve as the compatibility rollback target?
- Who will counsel designate for each hold-release decision, and what evidence/review dates are required?
