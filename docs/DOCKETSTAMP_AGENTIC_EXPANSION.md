# DocketStamp consumer technology templates and agent API

Use the [Master registry and pricing](DOCKETSTAMP_MASTER_BUILD_SPEC.md#2-current-registry-and-pricing) and the [versioned agent contract](../src/lib/docket/agent-contract.ts). The nine compiled templates include the three consumer technology letters. Section 4 and the scoped amendments govern handoff and availability. The original examples in sections 2 and 3 are retained for history. Current registry definitions supersede their earlier addresses, slugs, prose and fields.

## 1. GUARDRAIL REFINEMENT (HARDWARE OEM vs. FITNESS CLUBS)
- **Rule Update for `src/lib/docket/guardrails.ts`:** `assertNonFitnessEntity()` strictly blocks `NAICS 713940` physical gym, health club, and studio memberships (Equinox, Planet Fitness, LA Fitness, Crunch, Orangetheory, ABC Fitness, etc.). It MUST ALLOW consumer electronics and connected hardware manufacturers (e.g., Withings Inc., Garmin, Ecobee, LG, Samsung, Canon, Sonos) so users can send hardware warranty, privacy, and arbitration notices.

---

## 2. Original hardware recipient examples
Use the [recipient directory](../src/lib/docket/data/verified-recipients.ts) and current template compatibility. A listing is a suggestion. The customer verifies the intended destination and delivery requirements.

| `id` | `brandName` | `formalRecipientLine` | `addressLine1` | `city` | `state` | `zip` | `recommendedTier` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `leg_wth` | Withings | Withings Inc. — Legal & Consumer Dispute Dept. | 225 Franklin Street, Floor 26 | Boston | MA | 02110 | `certified_return_receipt` |
| `leg_ecb` | Ecobee | Generac / ecobee Inc. — Legal Department | 207 Queens Quay West, Suite 600 | Toronto / US Agent: Waukesha | WI | 53189 | `certified_return_receipt` |
| `leg_lg` | LG Electronics | LG Electronics USA, Inc. — Attn: Legal Dept. (Arbitration/Disputes) | 111 Sylvan Avenue | Englewood Cliffs | NJ | 07632 | `certified_return_receipt` |
| `leg_sam` | Samsung Electronics | Samsung Electronics America, Inc. — Office of the General Counsel | 85 Challenger Road | Ridgefield Park | NJ | 07660 | `certified_return_receipt` |
| `leg_cnn` | Canon USA | Canon U.S.A., Inc. — Legal Division & Consumer Affairs | One Canon Park | Melville | NY | 11747 | `certified` |
| `leg_sns` | Sonos | Sonos, Inc. — Legal Department | 301 Coromar Drive | Goleta | CA | 93117 | `certified_return_receipt` |
| `leg_rku` | Roku | Roku, Inc. — General Counsel & Arbitration Opt-Out | 1173 Coleman Avenue | San Jose | CA | 95110 | `certified` |
| `leg_tsl` | Tesla | Tesla, Inc. — Legal Department (Consumer Disputes) | 1 Tesla Road | Austin | TX | 78725 | `certified_return_receipt` |

---

## 3. Original examples for templates 07–09

Their canonical slugs are `product-complaint-refund-request`, `arbitration-opt-out-procedure-request` and `personal-data-deletion-request`, respectively. Keep supported legacy aliases for saved drafts.

### Template 07: `07-pre-arbitration-dispute.ts`
- **Slug:** `pre-arbitration-notice-of-dispute-and-refund-request`
- **Category:** `cancellation` (or `consumer_rights`)
- **Title:** `Pre-Arbitration Notice of Dispute & Feature Paywall Refund Request`
- **Document Header:** `FORMAL PRE-ARBITRATION NOTICE OF DISPUTE AND REFUND REQUEST`
- **RE Line:** `RE: Mandatory Pre-Arbitration Notice of Dispute — {{productOrServiceName}} ({{accountOrSerialIdentifier}})`
- **Recommended Tier:** `certified_return_receipt` (`$27.95`)
- **Recipient Mode:** `verified_or_manual_corp`
- **Fields:**
  - `productOrServiceName` (`text`, max 60, Tag: `PRODUCT / DEVICE NAME`)
  - `accountOrSerialIdentifier` (`text`, max 45, Tag: `SERIAL / ACCOUNT ID`)
  - `purchaseDate` (`date`, Tag: `PURCHASE DATE`)
  - `disputeTriggerCategory` (`select`:
      - `"Post-Purchase Removal or Paywalling of Advertised Feature"`
      - `"Unilateral Modification of Material Terms of Service"`
      - `"Injection of Unsolicited Commercial Advertisements on Hardware"`
      - `"Breach of Express or Implied Hardware/Software Functionality"`,
      Tag: `DISPUTE BASIS`)
  - `factualSummary` (`textarea_short`, max 200, Tag: `FACTUAL STATEMENT`)
  - `requestedResolutionAmount` (`currency`, Tag: `REFUND AMOUNT REQUESTED`)
- **Deterministic Body Prose:**
  1. `PLEASE TAKE NOTICE that the undersigned consumer, {{senderFullName}}, hereby submits this formal written Pre-Arbitration Notice of Dispute pursuant to the mandatory informal dispute resolution provisions of the governing Terms of Service for {{productOrServiceName}} (Account/Device Identifier: {{accountOrSerialIdentifier}}, acquired on {{purchaseDate}}).`
  2. `NATURE OF DISPUTE: {{disputeTriggerCategory}}. Specifically: {{factualSummary}}`
  3. `This post-purchase modification or restriction materially diminishes the core functionality and bargained-for value of {{productOrServiceName}} as represented at the time of purchase.`
  4. `REQUESTED RESOLUTION: To resolve this matter amicably prior to the filing of formal consumer arbitration or small claims proceedings, please remit a full refund/settlement in the amount of {{requestedResolutionAmount}} (or confirm permanent restoration of the affected functionality without recurring fees) to {{senderFullName}} at {{senderFullAddress}} within thirty (30) days of receipt of this notice.`

---

### Template 08: `08-arbitration-opt-out.ts`
- **Slug:** `30-day-mandatory-arbitration-opt-out-notice`
- **Title:** `30-Day Mandatory Arbitration & Class-Action Waiver Opt-Out Notice`
- **Document Header:** `FORMAL WRITTEN NOTICE OF OPT-OUT FROM ARBITRATION AND CLASS WAIVER`
- **RE Line:** `RE: Timely Notice of Opt-Out from Mandatory Arbitration — {{productOrPlatformName}} ({{accountIdentifier}})`
- **Recommended Tier:** `certified` (`$19.95`)
- **Recipient Mode:** `verified_or_manual_corp`
- **Fields:**
  - `productOrPlatformName` (`text`, max 60, Tag: `COMPANY / PLATFORM NAME`)
  - `accountIdentifier` (`text`, max 60, Tag: `ACCOUNT EMAIL OR SERIAL #`)
  - `termsEffectiveOrPurchaseDate` (`date`, Tag: `TERMS / PURCHASE DATE`)
- **Deterministic Body Prose:**
  1. `PLEASE TAKE NOTICE that the undersigned consumer and account holder, {{senderFullName}}, hereby exercises the right to formally opt out of the mandatory binding arbitration provision and class-action waiver set forth in the Terms of Service or User Agreement governing {{productOrPlatformName}} (accepted or effective on {{termsEffectiveOrPurchaseDate}}).`
  2. `ACCOUNT & DEVICE IDENTIFICATION: Consumer Name: {{senderFullName}} | Registered Account / Email / Device Identifier: {{accountIdentifier}} | Registered Mailing Address: {{senderFullAddress}}.`
  3. `Please record this timely postmarked election in my permanent account file confirming that I retain all rights to resolve disputes before a court or regulatory agency of competent jurisdiction, and mail written confirmation of this opt-out registration to {{senderFullAddress}}.`

---

### Template 09: `09-biometric-privacy-deletion.ts`
- **Slug:** `statutory-health-and-biometric-data-deletion-demand`
- **Title:** `Statutory Health, Biometric & Telemetry Data Erasure Demand`
- **Document Header:** `STATUTORY NOTICE OF CONSENT REVOCATION AND DATA ERASURE DEMAND`
- **RE Line:** `RE: Statutory Data Erasure & Revocation of Consent — Account: {{accountEmailOrId}}`
- **Recommended Tier:** `certified` (`$19.95`)
- **Recipient Mode:** `verified_or_manual_corp`
- **Fields:**
  - `accountEmailOrId` (`text`, max 60, Tag: `ACCOUNT EMAIL / ID`)
  - `deviceOrAppCategory` (`select`:
      - `"Connected Health & Biometric Sensor Device"`
      - `"Smart Home & Environmental Telemetry Appliance"`
      - `"Connected Vehicle & Location Telemetry System"`
      - `"Cloud Application & Consumer Profile Account"`,
      Tag: `DEVICE / DATA CATEGORY`)
  - `applicablePrivacyFramework` (`select`:
      - `"Applicable State Consumer Data & Biometric Privacy Statutes (including CCPA/CPRA, MHMDA, TDPSA, and BIPA)"`
      - `"General Consumer Data Protection & Revocation of Processing Consent"`,
      Tag: `STATUTORY BASIS`)
- **Deterministic Body Prose:**
  1. `PLEASE TAKE NOTICE that the undersigned consumer, {{senderFullName}}, hereby revokes all prior consent for the collection, secondary profiling, AI training ingestion, or marketing solicitation derived from my {{deviceOrAppCategory}} associated with Account Identifier {{accountEmailOrId}}.`
  2. `Pursuant to {{applicablePrivacyFramework}}, I formally request the complete and permanent deletion of all personal, telemetry, health, and biometric records linked to {{accountEmailOrId}} across your production databases, analytics warehouses, and third-party data processors.`
  3. `Please immediately cease all promotional communications tied to my device usage and mail written certification confirming complete data erasure to {{senderFullAddress}} within the applicable statutory response period.`

---

## 4. AGENTIC HANDOFF & STAGED DRAFT ARCHITECTURE

### 4.1 Guest preparation and authorized browser operation

Under [Sprint 0018](sprints/SPRINT-0018.md), customers may use their own authorized browser agents to operate the same accessible controls. Preparation requires no account, key, OAuth grant or wallet. A customer can continue in the same browser or privately transfer a seven-day review link to another device. Anyone with that link can open the saved draft.

Neither prefill nor staging grants authority to sign or pay. Require the same explicit typed signature adoption, affirmation, verification, frozen review and payment authorization on every path. Preserve the six invariants and transactional availability checks. WebMCP exposes draft entry, status and preview through document.modelContext with compatibility fallbacks. The agent platform manages its user approval boundary. DocketStamp never infers authorization from the browser identity.

### 4.2 Discovery and draft handoff

1. Read [OpenAPI](../app/.well-known/openapi.json/route.ts), [llms.txt](../app/llms.txt/route.ts) or MCP `list_docket_notices` for currently listed templates. Only compatible directory suggestions should appear in `search_verified_recipients`. The historical instruction to publish every compiled slug is superseded. Use `requiredLocationFields` and `allowedLocationValues` for the selected job.
2. Ask for explicit declarations before other personal details. Supported URL prefill and WebMCP use the same controls and checks as manual preparation. Keep private contents and bearer links out of analytics, public URLs and logs.
3. MCP `preview_docket_notice` shows provisional content without saving. `POST /api/docket/stage` and MCP `stage_certified_notice` validate the draft and save it for seven days. Use the returned private `reviewUrl` exactly as supplied. Treat `stageId` as opaque.
4. `GET /api/docket/stage/[stageId]` rechecks policy before exposing saved content. See the Sprint 0021 amendment below for conflicts. Draft prices come from `DOCKET_PRICING_TIERS`. Only the frozen checkout fixes the final amount. Staging supplies no address verification, signature, payment or dispatch authority.

---

## Scoped copy authority update — 2026-10-20 (SPRINT-0011)

For customer-facing titles, deterministic notice prose, SEO metadata, and agent discovery descriptions/options, [SPRINT-0011](sprints/SPRINT-0011.md) supersedes conflicting copy above. Keep demands tied to user-reported facts and qualify legal effects by applicable coverage, conditions, and exceptions. Preserve enum values for staged-draft compatibility, publish both those machine values and their display labels, and resolve recognized debt communication and privacy-framework choices to safe deterministic text before both preview and print. Preserve canonical slugs, schemas, transport contracts, the fitness blocker, UPL disclosures, and all other system invariants.


## Template governance authority update — 2026-10-20 (SPRINT-0012)

[SPRINT-0012](sprints/SPRINT-0012.md) adds a persistent availability overlay to the compiled notice registry. The original nine templates had explicit migration defaults. Sprint 0021 supersedes the previous credit and geographic defaults for missing documents. Future templates default paused. Only authorized human administrators can change global/per-template enabled state, review/source metadata and residence/property rules. Current-review requirements bind approval to a content digest and expiration; approval never auto-enables a template. Source labels and operator review records are not legal clearance.

Public discovery and preparation consult current policy. Residence is explicitly declared through `consumerResidenceState`; tenant property state is `propertyState`, the same field used for deposit citations. Neither is inferred from sender/recipient addresses or IP. REST/MCP staging, resumed drafts and server checkout enforce the same policy. New stage/frozen-order persistence reads policy in the same Firestore transaction; locks committed before a policy update remain valid through later payment and dispatch. Store policy revision, digest, declared nexus and decision time with new orders. Paid snapshots and six invariants remain unchanged. Admin revision/digest checks, request idempotency and successful audit records are atomic. Policy read/parse failures deny new work.

The admin panel is a review/availability control, not a legal prose editor. Residence/property gates are the two supported geography dimensions; other factual eligibility rules require separate design and review. The [official-template opportunity review](legal/OFFICIAL_TEMPLATE_PRODUCT_REVIEW_2026-10-20.md) designs a future California area without launching new templates or granting provider/reuse clearance.

## Sprint 0021 — Discovery, declarations and saved links

REST, OpenAPI, MCP and WebMCP use the same [availability rules](DOCKETSTAMP_MASTER_BUILD_SPEC.md#sprint-0021--geographic-availability-and-credit-hold) as the site. Listing proves only that some users qualify. Under the geographic exclusion, collect explicit consumerResidenceState and, for tenant letters, propertyState. Never infer either from an address, company or network. A blocked declaration takes precedence over the other missing field. Return the geographic reason for AZ, CA or NC. Withdraw the paused credit letter across aliases and examples.

Recheck saved links against current policy before returning private contents. Prompt only for missing declarations. A conflicting declaration requires a fresh draft, leaving the original and its expiry intact. Check policy in the transaction that stages a letter or creates a lock. Honor existing valid locks, including unpaid ones, from their frozen snapshots. No payment confirmation or dispatch authority changes.
