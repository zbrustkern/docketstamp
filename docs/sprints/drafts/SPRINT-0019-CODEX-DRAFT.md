# SPRINT-0019 — Instagram hub attribution and publishing

**Draft · December 8, 2026 · Codex only · Planning only**
**Chapter:** [CHAPTER-0001](../../chapters/CHAPTER-0001-reliable-commerce-and-customer-continuity.md)

## Pyramid Index

- **L0:** Credit an observed Instagram selection through verified payment while counting one visit.
- **L1:** Preserve session continuity, enable scoped publishing, disclose incomplete measurement.
- **L2:** Architecture, phased delivery, acceptance and release dependencies below.

## Overview and use cases

Build `/ig` from the [intent](SPRINT-0019-INTENT.md), governed by AGENTS.md, both canonical specifications and transactional template policy. Preserve all six invariants: fitness exclusion, deterministic self-help/disclosures, single-page postal geometry, shared interpolation, freeze-before-pay and Lob key separation.

A visitor selects a post, prepares a letter and pays through guest, signed-in or express checkout. A non-clicking visitor retains `bio_hub`. Muse publishes and reads back tiles without engineering or access to customer records. Operators distinguish selected-post intent from the unknowable originating Instagram impression.

## Architecture

### One-session attribution

Current code rotates sessions when campaign evidence changes, including social landing; `AttributionTracker` deduplicates entry events, while `social-report.ts` credits the earliest entry. Fix both explicitly.

Add `/ig` to acquisition/public-path gates and recognize the three approved `bio_hub*` codes through shared vocabulary validation. On an eligible `instagram/organic_social/docketstamp_launch/bio_hub` arrival, retain the existing tab-scoped session and 30-minute inactivity expiry. Store immutable hub-entry identity separately from mutable selection.

Before same-tab navigation, synchronously record `{selectionId, sequence, revision, content, destination, kind}` and update only current-session attribution. First touch stays unchanged. A pending transition matching that destination and campaign bypasses rotation despite changed content/landing; arbitrary tagged URLs retain existing rotation rules. Preserve original landing `/ig`; destination is separate. Back/reload never resets selection to `bio_hub`. Latest explicit tile/button selection wins; expiry or unrelated campaigns end eligibility. New tabs and unavailable storage receive no inferred continuity.

Emit `ig_hub_viewed` per page instance and `ig_hub_selected` per activation through the existing retry queue, retaining stable event IDs. Validate bounded fields and manifest revision server-side. Extend event ingestion atomically with an environment/session hub summary: entry time, latest sequence, selected dimensions and deduplicated activity. Handle out-of-order retries deterministically; never let an older selection overwrite newer evidence.

Reporting replaces the qualifying hub entry's dimensions with its latest observed selection, counting that session once on its entry's Chicago day. Read summaries across report boundaries; do not select only clicks within the requested dates. Draft/checkout events retain their event-time selection; frozen orders retain lock-time attribution, even after later clicks. Verified financial facts remain the only money authority. Historical and unrelated rows retain existing behavior.

Add daily `ig_hub`: views, distinct sessions, tile/button activations by code, and entry-day sessions without an observed click. Clicks/views use occurrence day. Label no-click and latest-selection results provisional as of the ingestion watermark. Use independent `reliable_since`, partial/unavailable coverage and null-versus-zero semantics; missing telemetry never proves abandonment.

### Secure publishing

Implement authenticated GET/PUT `/api/social/ig-hub` plus scoped POST `/api/social/ig-hub/images`. Use separate environment-specific publisher digests, constant-time comparison, per-request revocation checks, distributed quotas and fail-closed authentication. Publisher credentials cannot read stats/orders; stats credentials cannot publish. Never expose credentials in browser code or logs.

Accept 1–9 unique tiles, newest-first, titles ≤60 characters, valid dates and approved privacy-safe codes. Allow only `/letters` and registered `/send/*` destinations; reject queries, fragments, encodings, backslashes and external/protocol-relative URLs. Apply fitness/copy controls and current availability policy; publishing grants no template authority.

Upload JPEG/PNG bytes separately, ≤2 MiB and bounded decoded pixels; sniff, decode, re-encode and strip metadata with `sharp`. Return opaque upload IDs scoped to environment/publisher. Store owned immutable thumbnails; reject SVG, hotlinks and arbitrary object paths. Bound PUT to 64 KiB. Require GET's revision through `If-Match`; atomically publish a complete validated manifest after image persistence. Retain prior revisions/assets for rollback; failures preserve the last good page. Return sanitized manifests, never storage internals or customer identifiers.

## Phased tasks and files

1. **Contracts:** update `lib/acquisition.ts`, `lib/acquisition-client.ts`, `lib/stats/social-touch.ts`, `lib/admin-console/contracts/index.ts`; add `lib/social/ig-hub-*` validation/storage/auth modules.
2. **Publishing/page:** add `app/api/social/ig-hub/**`, `app/ig/page.tsx`, `components/IgHub.tsx`; server-render branded header, fixed buttons, thumbnails, FAQ/legal links, mandatory disclosures, noindex and clean OG. Keep links functional without JavaScript; optimize images and minimal hydration.
3. **Measurement:** update `components/AttributionTracker.tsx`, measurement client/store, `app/api/telemetry/route.ts`, `lib/stats/social-{source,report}.ts`, Firestore rules/indexes. Verify `CheckoutModal.tsx` and lock-and-intent preserve selected snapshots.
4. **Evidence:** extend acquisition/social/telemetry tests; add hub publishing/browser fixtures and a rollback/key-transfer runbook.

## Definition of done

Demonstrate one session → tile-tagged draft/checkout/frozen order; test payment stays excluded from customer money. Cover no-click, repeated selections, navigation, expiry, midnight/DST, retries, missing storage/events, guest/express paths and unrelated campaigns. Reject malformed images/paths/tags, cross-environment keys, stale revisions and cross-role access. Verify failure recovery, privacy and invariant regressions. Record Safari/Instagram iPhone evidence at 390px and measured 4G loading against the approximately one-second target.

## Risks, dependencies and open questions

Depend on verified Muse reporting baseline, ready indexes, environment storage and reviewed launch assets. Resolve retention, thumbnail rights and first production owner. Multi-selection can separate visit credit from earlier conversions; document this limitation. Production remains unverified pending separate release checks. No deployment or credential issuance is authorized here.
