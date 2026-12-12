# DocketStamp discovery and autonomous browser execution

Revised December 8, 2026 · [Sprint 0018 and benchmark prompts](../sprints/SPRINT-0018.md) · [December 3 designs](2026-12-03-mailing-pages/PLAN.md)

Make DocketStamp the easiest credible service for an assistant to recommend and use for any supported mailing job. A customer should be able to give one instruction, have their authorized browser agent discover the right letter, compare the records and cost, and complete the standard guest journey. Measure how often DocketStamp is the first suitable recommendation and how often the job reaches an accurate, payment-ready review without rescue.

## Release contract

One server-rendered job page design covers all nine templates. One policy decision controls public offers across HTML, metadata, links, sitemap and agent discovery. One checkout applies the same validations to a person and an authorized browser agent. The [master build specification](../DOCKETSTAMP_MASTER_BUILD_SPEC.md), [agentic expansion](../DOCKETSTAMP_AGENTIC_EXPANSION.md), [copy policy](../sprints/SPRINT-0011.md) and [template governance](../sprints/SPRINT-0012.md) govern implementation.

The December 8 decision updates the expansion spec’s section 4.1 assumption about who operates the browser. In Phase 0, record that scoped change in `docs/DOCKETSTAMP_AGENTIC_EXPANSION.md` and align discovery instructions, tests, terms and affirmation wording. A user may operate the controls through an authorized agent. The same affirmative signature adoption, affirmation, exact snapshot confirmation and payment authorization apply to everyone. The platform manages its own approval settings. Never infer consent from a populated field, stored draft, agent identity or successful payment. REST and MCP staging stay free of account, payment and dispatch authority.

Capture the [fixed baseline](../sprints/SPRINT-0018.md#fixed-discovery-benchmark) before the first public rollout. Work through the phases in order. Record the build, policy revision, environment and date for each result. The commands below run from the repository root. Set `DS_STAGE` to the verified staging HTTPS origin and `DS_PROD` to `https://docketstamp.com`. Each file marked **new** is an implementation deliverable. Its command becomes runnable when that phase adds it. Use hosted browser checks on the deployed release candidate. Exercise destructive, failure and policy fixtures only against isolated test data.

### December 8 validator requirements

1. Lob reserves the address zone for structured dispatch data. Return persisted `frozenSenderAddress` and `frozenRecipientAddress` alongside `reviewPayload` on fresh, free and recovered locks. Verify their binding to the attempt and render them above the escaped body. Keep the physical HTML address zone empty.
2. Give staged and personally prefilled notice responses a bare canonical, private no-store, no-referrer and noindex, nofollow, noarchive, including `stage`, `stageId`, `field.*` and direct address inputs. Enforce no-store on stage POST and GET, including errors.
3. On public stateless MCP accept syntactically valid third-party origins and absent Origin, reject malformed origins and preserve wildcard CORS. Keep account and admin protections separate.
4. Treat a tier selected via URL, stage, UI or WebMCP as explicit across later recipient changes. Apply recipient defaults only before any explicit choice. Exercise Roku in a second call after choosing the receipt tier.
5. Expect the legacy deposit identifier in alias, chooser compatibility and migration registries. Flag its use for live preview selection or generated URLs. Sprint 0017 commit `8a34cc4` is merged into staging `aba963a`. Its earlier worktree is absent. Only planning files and untracked evidence were present at kickoff. Base this rollout on staging to exclude the main-only advertising change `729b273`.

## Phase 0 — Establish the offer

**Publication prerequisite.** Audit each claim from the Lob request through returned data, webhook processing, retained artifact, retrieval by an authorized customer and expiration. Inspect `src/lib/fulfillment/lob.ts`, `lib/fulfillment/lob.ts`, `app/api/webhooks/lob/route.ts` and `app/order/[id]/page.tsx`. Record a source, tested order type, customer access path, retention limit, missing-event behavior and review date for each claim. Redact identifying details. Distinguish order payment, provider submission, postal acceptance, attempted delivery, delivery and receipt availability.

| Registry tier | USD base | Publication rule |
| --- | ---: | --- |
| `first_class` | 1295 cents · $12.95 | Describe the order record, printing and First-Class postage. Specify which postal events are actually visible. |
| `certified` | 1995 cents · $19.95 | Verify where the tracking number and any available mailing, delivery or attempt records appear. |
| `certified_return_receipt` | 2795 cents · $27.95 | Explain the electronic Return Receipt request, retrieval if supplied and outcome when absent. A requested receipt cannot guarantee a signature. |

- Make `DOCKET_PRICING_TIERS` in `src/lib/docket/notices/index.ts` the single reviewed source for names, cents, USD formatting, service mapping, records and limitations. Derive display strings from cents. Replace parallel descriptions in `app/page.tsx` and consume the same facts in `src/components/docket/CheckoutModal.tsx`, the order page, job tables, structured data, `app/llms.txt/route.ts`, `app/.well-known/openapi.json/route.ts` and `app/api/mcp/route.ts`. Historical receipts use the purchased amount and frozen order facts.
- Remove “Maximum legal leverage”, guarantees of legally recognized proof, and unsupported permanent PDF or signature archives. Describe each record in administrative terms. Document evidence for one 8.5 × 11 inch US Letter sheet, window envelope, included printing/postage, preparation-to-handoff timing and separate delivery estimates. Resolve any unverified physical specification before publishing that claim. Where timing varies, explain the observable status and source of any estimate.
- Fix both stale deposit comparisons in `src/components/docket/InteractiveHomeWorkbench.tsx`. Use the canonical deposit slug and the shared fictional $1,500 deposit, $400 returned and $1,100 requested. Show the first eligible alternative if deposit is unavailable. Never copy sample values into a real draft. Preserve legacy aliases at ingress.
- In `app/layout.tsx` replace the global Product with Organization and WebSite identities and stable IDs. Reference that organization from each job Service. Check policy pages as well as the homepage and job pages for stray offers.

**Exit.** One price and evidence description per tier, zero contradictory claims, correct sample and fallback, and no global Product. Add **new** `tests/offer-facts.test.ts` for registry, consumer, schema and specimen checks. Treat the following source scan as an audit of every match.

```sh
rg -n -i 'maximum legal leverage|legally recognized proof|permanent .*archiv|full PDF proof archive|security-deposit-return-demand-letter' app src
node --import tsx --test tests/offer-facts.test.ts
npm run test:docket
npm run test:template-governance
```

## Phase 1 — Serve every eligible job in the first response

Create **new** `app/send/[jobSlug]/page.tsx` and `src/lib/docket/send-jobs.ts`. Map each job to one canonical entry in `ALL_DOCUMENT_TEMPLATES`. Test equality of both slug sets, unique routes, valid samples, compatible recipient IDs and all 27 job/tier combinations. Reject unknown jobs with 404. Keep the registry for job-specific copy, fictional inputs, FAQ and recipient purposes. Resolve policy, fields and prices from existing sources.

| Public path | Canonical editor slug | Specimen and recipient selection |
| --- | --- | --- |
| `/send/security-deposit-letter` | `security-deposit-accounting-request` | December 3 balance example, manual landlord, $19.95 Certified directly selectable alongside the $27.95 receipt option |
| `/send/move-out-notice` | `tenant-notice-of-intent-to-vacate` | December 3 move date, unit and forwarding address, manual landlord |
| `/send/landlord-repair-request` | `tenant-repair-and-maintenance-notice` | December 3 leak, first observation and access preference, manual landlord |
| `/send/credit-bureau-dispute-letter` | `credit-report-dispute-request` | Fictional reporting error, Equifax, Experian and TransUnion |
| `/send/debt-validation-letter` | `debt-dispute-information-request` | Fictional disputed reference, all ten eligible collector entries including Midland and PRA |
| `/send/contract-cancellation-letter` | `service-cancellation-request` | Telecom, security, warranty and insurance examples. Explain the NAICS 713940 fitness exclusion explicitly |
| `/send/product-refund-dispute-letter` | `product-complaint-refund-request` | Fictional hardware feature change and refund amount, compatible OEM departments |
| `/send/arbitration-opt-out-letter` | `arbitration-opt-out-procedure-request` | Supplied agreement and date, compatible corporate departments, verify agreement-specific channel and timing |
| `/send/data-deletion-request-letter` | `personal-data-deletion-request` | Device or app account deletion, compatible listed privacy contacts, manual entry where supported |

**Page design.** Lead with the job, a concrete sample, mailing price and review-before-payment path. Use a semantic comparison table with a direct `/notices/[slug]?tier=<tier>` link per row. Show verified physical format, envelope, inclusions, timing, records and limits. Render the fictional specimen through `interpolateNotice()` with fixed sample identifiers and dates. Include a suitability section naming intended users, exclusions, user-supplied facts and the self-help scope. Preserve required disclosures and the specimen footer. Qualify legal effects and distinguish requested response times from conditional statutory clocks. General pages omit unverified state deadlines. Use a self-canonical URL and route-local Service, three USD Offers and FAQPage generated from the visible questions and answers.

Use `VERIFIED_RECIPIENTS` in `src/lib/docket/data/verified-recipients.ts` and `resolveRecipientCompatibility` in `src/lib/docket/chooser-routing.ts`. The current directory contains 38 entries. Filter each purpose independently, including multi-purpose OEMs. Verify the actual submission channel and address before suggesting a recipient for a specific job. Render `/notices/[slug]?recipientId=<id>&tier=<tier>` links, preserve explicit tier choice over recommendations and support aliases on input. Directory presence alone cannot establish procedural suitability.

### Server rendering and policy

- Fetch `getPublicTemplateAvailability()` from `lib/template-policy-store.ts` on the server for `app/page.tsx`, `app/letters/page.tsx`, `app/companies/page.tsx`, `app/notices/[slug]/page.tsx` and the send route. Use force-dynamic rendering, no shared caching of policy responses, and request-scoped reuse for metadata and body. Remove build-time policy dependence on static notice params. Keep facts, required fields, prices, links and disclosures outside any search-param Suspense fallback. A private resume request must never serialize personal facts into publicly cacheable HTML.
- Seed `src/hooks/useTemplateAvailability.ts` and the clients in `src/components/docket/` — `InteractiveHomeWorkbench.tsx`, `HomeLetterChooser.tsx`, `LetterLibraryClient.tsx`, `CompanyDirectoryClient.tsx` and `DocumentWorkspace.tsx`. Supply real anchors before hydration. Refresh on relevant navigation, refocus and policy changes. Ignore stale responses, remove withdrawn links on denial and fail closed on read errors. Preserve local edits through a retry.
> **Sprint 0021 amendment.** [Partial coverage](../sprints/SPRINT-0021.md) now permits discovery whenever each applicable dimension has coverage. The empty-declaration rule below is historical. Personalized work still requires eligible declarations.

- Centralize public eligibility via `src/lib/docket/template-policy.ts`. Test `evaluateTemplateAvailability(entry, {})` as well as `entry.available`. A geographic restriction can require a declaration even for an enabled entry. Suppress restricted, paused, expired-review or unreadable entries across offers, CTAs, samples, schema, recipient links, discovery lists and sitemap. Direct restricted preparation uses the existing declaration path. Require explicit `consumerResidenceState` and tenant `propertyState` where applicable. Never infer either from IP or addresses. Preserve transactional checks on new stages and locks, recheck on resume, and honor valid prior locks.
- In `app/sitemap.ts` add `/companies` and every publicly eligible send and canonical notice URL. In `app/robots.ts` use the same rules for `*`, Googlebot, Google-Extended, Bingbot, OAI-SearchBot, ChatGPT-User, GPTBot, Claude-SearchBot, Claude-User, Claude-Agent, ClaudeBot, PerplexityBot, Perplexity-User, Meta-ExternalAgent and Meta-ExternalFetcher. Allow public marketing, catalog, directory and discovery. Disallow `/admin`, `/api/admin`, `/api/cron`, `/order`, `/docket`, `/account`, `/measurement`, `/api/docket/stage` and `/api/docket/attempts` in every group. Cover sensitive query variants such as `?stage=` and `field.*` in any parameter position. Keep private responses access-controlled, private/no-store and noindex, and prevent referrer leakage. Retain staging `Disallow: /` and `X-Robots-Tag: noindex, nofollow, noarchive` in `next.config.ts`.

**Gate 1.** Add **new** `tests/public-job-policy.test.ts` and `scripts/agent-readiness/browser.mjs` with a pinned Chromium runner in dev dependencies. Check curl-equivalent raw bodies excluding scripts and JS-disabled DOM for home including pricing, library, directory, all nine jobs and representative manual, bureau and OEM editors. Confirm facts, sample, route-appropriate links, clean canonicals, matching schema, sitemap and effective bot rules. Test all-enabled, each paused, restricted, review-expired, policy outage and warm-cache withdrawal fixtures. Require zero loading-only shells or leaked offers. The hosted checks compare to current live policy.

```sh
npm run build
node --import tsx --test tests/public-job-policy.test.ts
curl -fsS "$DS_STAGE/robots.txt"
curl -fsSI "$DS_STAGE/letters"
curl -fsS "$DS_STAGE/sitemap.xml"
curl -fsS "$DS_STAGE/send/security-deposit-letter"
node scripts/agent-readiness/browser.mjs html --base "$DS_STAGE"
node scripts/agent-readiness/browser.mjs html --base "$DS_PROD"
```

## Phase 2 — Complete the shared guest journey

**Happy path.** Discover job and tier → enter or restore facts → resolve only outstanding fields and address questions → review and sign → lock → confirm exact frozen letter and total → submit through Stripe. A fully staged browser should need only two navigation actions to reach the payment form, adoption/lock and frozen confirmation. Track required field interactions, affirmation, address decisions, wallet approval and payment separately. Auto-advance navigation only. Each required choice must be explicit.

1. Update `src/components/docket/DocumentWorkspace.tsx`, `src/components/docket/GuidedFieldDrawer.tsx`, `src/components/docket/TemplateLocationFields.tsx`, `src/components/docket/PostalAddressFields.tsx`, `src/components/docket/StickyExecutionBar.tsx` and `src/components/docket/CheckoutModal.tsx`. Use a linear DOM with required fields visible, native named controls, linked labels, distinct sender/recipient autocomplete sections, inline `aria-describedby` errors, first-error focus, status announcements and unobscured keyboard targets. Include location, recipient, address, notice fields, CASS decisions, typed /s/ signature, affirmation, tier, email, frozen confirmation and the accessible Stripe-hosted controls. Remove redundant modal hops, duplicated questions, anti-agent challenges and account gates.
2. Feed manual edits, `?field.*`, `?recipientId=`, `?tier=`, `?stage=` and WebMCP through the same validation and progression logic in `src/hooks/useAgentHydration.ts` and the workspace. Preserve deliberate tier choices, prevent late hydration overwriting edits and focus the first missing item. Advance once to consolidated review when complete. Apply equivalent postal formatting only when signed verification evidence supports it. Offer a single inline accept for changes requiring a decision. Never silently change unit, destination or recipient. On revision changes invalidate stale CASS evidence, signature, approval and attempts as appropriate. Recheck via `app/api/docket/verify-address/route.ts`.
3. Add **Save draft & copy review link** to the workspace using `app/api/docket/stage/route.ts`. Save only supported draft facts, recipient and tier. Preserve partial drafts and use the existing seven-day expiry. Show a manual-copy fallback if clipboard access fails. A saved link contains an opaque token and no literal personal fields. Treat it as a bearer secret because it retrieves personal data. Keep tokens, drafts, preview text and addresses out of logs, marketing, referrers, public fixtures and indexing. Never transfer adoption, affirmation, payment credentials, lock authority or CASS proof. Test cross-device restoration, expired links, storage failure, double click, blocked policy and edited drafts.
4. Preserve the typed signer match, affirmation and server checks in `app/api/docket/lock-and-intent/route.ts`. Bind the final review to `reviewPayload`, `snapshotHash`, attempt and current quote. Keep the sandboxed print view and add a selectable reading view in `FrozenDocumentReview`. Render the persisted sender and recipient above the escaped stamp, subject, paragraphs, signature and footer extracted from the frozen document. Verify the separate versioned `frozenReviewHash` binding to the existing HTML digest, addresses, order, draft revision, attempt, tier and final quote. Compare to persisted `documentHtml`. Both fresh and reused locks currently select a payment step if the payload is absent while the form also requires confirmation. Replace both branches with a visible retry for the same lock. Malformed or mismatched responses also block payment. Test history navigation, lost responses, supersession, refresh and repeated clicks. Never re-interpolate a paid order.
5. Verify Link eligibility, live and test domain configuration, ordinary guest card and supported wallet fallback with `lib/stripe.ts` and the Payment Element. Automatic payment methods alone cannot establish Link visibility. Use real Stripe test mode for the integrated path, `LOB_ENV=staging_mock_cass` and isolated simulated fulfillment. On production stop before submission. Apply the same policy, security and abuse limits to all callers. Keep checkout free of DocketStamp CAPTCHA, Turnstile and agent-specific steps. Record issuer or wallet authentication separately from site challenges.

**Gate 2.** At 320 px, 390 px and desktop, exercise keyboard, accessibility tree, zoom, inline CASS decisions, portable save, errors, Back, reflow and frozen text. Require zero hidden required controls, traps or occlusion. Time each action through the next usable state. Every transition must be under 10 seconds. Fail at 10 seconds and escalate any stall approaching 25 seconds.

**Gate 3A.** Compare all three base tiers across visible prices, descriptions, JSON-LD, checkout, lock and Stripe test PaymentIntents. Compare discounts against the final quoted cents. Prove all six invariants in the [sprint acceptance matrix](../sprints/SPRINT-0018.md#invariant-acceptance-matrix). Reconcile recovered attempts to a single payment and dispatch.

**Gate 4.** Identify the deployed edge, then repeat the public, stage, workspace, address, lock and payment-ready journey from residential and hosted Chromium sessions. Require zero challenges in the tested journeys. Verify private access controls and rate limits still work. Preserve a redacted trace for each failure. Re-run after protocol rollout.

Extend the Phase 1 runner with `journey` and `edge`. Require test credentials and an explicit staging-host allowlist for simulated orders. Use the edge command from each network. Live mode always stops before a charge.

```sh
npm run test:address-intake
npm run test:robustness
npm run test:payment-mode
npm run test:security
node scripts/agent-readiness/browser.mjs journey --base "$DS_STAGE" --fixture "$DS_FIXTURE" --stripe-test
node scripts/agent-readiness/browser.mjs edge --base "$DS_STAGE" --fixture "$DS_FIXTURE" --network hosted --stop-before-submit
node scripts/agent-readiness/browser.mjs edge --base "$DS_PROD" --fixture "$DS_FIXTURE" --network residential --stop-before-submit
```

## Phase 3 — Publish discovery and the direct handoff

**Website-only Poppy before live agents.** Create **new** `app/.well-known/poppy.json/route.ts`. Return HTTPS JSON with `protocol_version` set to `1.0`, DocketStamp organization name, the configured host serving that environment, and `web: {}` for signed-out browsing. Omit browser join and `poppy:browser-sign-in`. Check the canonical host after redirects. Run the official validator against staging, then production. Save each result before the next run and complete applicable manual checks. Both must pass before Gate 5. [Muse announcement](https://muse.ai/blog/poppy-personal-agent-protocol) · [Poppy specification](https://personalagentprotocol.org/docs/1.0/spec) · [Company validator](https://personalagentprotocol.org/kit/company)

**One preview contract.** Share normalization and rendering in **new** `src/lib/docket/renderer/notice-preview.ts` using `src/lib/docket/renderer/interpolate.ts`. Resolve addresses, category compatibility, derived values, enums, policy nexus, fit and tier once. Bind draft output to explicit render context so repeated reads of a revision agree. Include `previewText`, `complianceDisclosure`, `missingRequiredFields`, `invalidFields`, `recommendedTier`, `pricingTiers`, `totalCents` and `previewKind`. Include required address and location omissions, exclude optional blanks, and label placeholders in partial drafts. Preserve `previewSummary` for old clients. Distinguish a draft quote from a locked total. Before lock the text matches the current draft, including provisional stamp and signature state. After lock use only the immutable server payload and final quote. Validate parity for the same inputs, including escaped text, conditional language and all nine templates.

**Staging.** Update `app/api/docket/stage/stage-store.ts`, `app/api/docket/stage/route.ts` and `app/api/docket/stage/[stageId]/route.ts`. Extend both the store and the explicit response projection. Read legacy drafts without requiring new fields. Document this example in `app/llms.txt/route.ts`, `app/.well-known/openapi.json/route.ts` and `app/api/mcp/route.ts` using synthetic data.

1. Resolve a public job and compatible recipient. Send `noticeSlug`, `sender`, either `recipientId` or `customRecipient`, `fieldValues` including explicit location values, and `recommendedTier` to `POST /api/docket/stage` or `stage_certified_notice`. Preserve the existing request names. Normalize a supported `tier` alias and reject conflicting tiers.
2. Return the draft preview contract plus `stageId`, `expiresAt` and `reviewUrl` after durable persistence succeeds. Open `/notices/[slug]?stage=DS-STAGE-…` in the same browser to bypass retyping, or privately share that URL with the customer. Run current eligibility and required decisions through the shared UI. A failed write returns no usable link.
3. Publish canonical job URLs, field names, machine values and display labels, tier records, versioned examples and error/retry behavior in all three discovery surfaces. Update stale human-only instructions and preserve the distinction between a prepared draft and a mailing order.

**Remote MCP.** Keep `https://docketstamp.com/api/mcp` stateless and zero-auth. Implement the requested `2025-06-18` Streamable HTTP compatibility target plus existing `2024-11-05` clients. Negotiate supported versions on initialize, return the supported preference for unknown offers, and validate subsequent protocol headers including the specified missing-header fallback. Validate Origin when present, handle CORS preflight and the Accept pair, return empty HTTP 202 for accepted notifications including `notifications/initialized`, and 405 for unsupported GET streaming. Retain ping and recipient search. Add prices and canonical job URLs to `list_docket_notices`, implement `preview_docket_notice` without persistence, and return the same preview on `stage_certified_notice`. Exercise a pinned client and a current registry consumer. Record any later-version incompatibility before advertising support. [Transport](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) · [Lifecycle](https://modelcontextprotocol.io/specification/2025-06-18/basic/lifecycle)

**WebMCP.** In `src/hooks/useWebMcpTools.ts` detect `document.modelContext` first, then navigator and window. Register once per active workspace, clean up on unmount and preserve the ordinary DOM when unsupported. Correct the existing unrestricted field map by accepting all and only declared notice, address, location, recipient, tier and receipt email inputs. Share email state with checkout. Reject attempts to set derived values, signature adoption, approval, payment or dispatch via fill. Register read-only `get_docket_preview` for current draft or frozen text, tier and cents, and `get_docket_status` for policy, missing/invalid fields, CASS state and next action. Test fresh state after edits, lock, recovery and navigation. [Chrome guidance](https://developer.chrome.com/docs/modern-web-guidance/guides/webmcp/webmcp)

**Gate 3B.** Extend `tests/agent-stage-mcp.test.ts` and add **new** `tests/webmcp-tools.test.ts`. Check every method above, no writes during preview, negative cases, old clients, expiry, equal prices and claims across REST, MCP, WebMCP, llms.txt, OpenAPI and HTML, and both deployed Poppy results. Gate 3 closes only when 3A and 3B pass. Set `POPPY_KIT` to the official installed kit directory and follow its test identity instructions using Node 22.18 or later. Archive redacted validator results per host.

```sh
NODE_ENV=test USE_MOCK_FIRESTORE=true MOCK_FIRESTORE_MEMORY_ONLY=true LOB_ENV=staging_mock_cass node --require ./tests/admin-console/offline-preload.cjs --import tsx --test --test-concurrency=1 tests/agent-stage-mcp.test.ts tests/webmcp-tools.test.ts
curl -fsS "$DS_STAGE/.well-known/openapi.json"
curl -fsS "$DS_STAGE/llms.txt"
curl -fsS "$DS_STAGE/api/mcp" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' --data '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"docketstamp-check","version":"1"}}}'
curl -si "$DS_STAGE/api/mcp" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -H 'MCP-Protocol-Version: 2025-06-18' --data '{"jsonrpc":"2.0","method":"notifications/initialized"}'
node "$POPPY_KIT/validate/index.ts" check "$DS_STAGE"
node "$POPPY_KIT/validate/index.ts" check "$DS_PROD"
```

## Phase 4 — Prove completion and expand off-site discovery

**Gate 5.** Run the [six-cell matrix](../sprints/SPRINT-0018.md#autonomous-browser-matrix) with Muse, Grok Bot and Dots after both Poppy passes. Use one prompt per run, a fresh browser and synthetic facts. Record the observed discovery path, recipient, exact text comparison, tier, amount, Link visibility, rescue count, slowest transition, active and elapsed time, approval waits, and outcome. Aim for under 60 seconds active, require under 90 and every transition under 10. A site-imposed handoff, wrong price, omitted required confirmation, invisible Link in the eligible fixture or manual rescue fails the run. Record a platform-enforced approval separately. Mark unavailable products untested. End live runs at the ready-to-submit Payment Element. Complete charges only in Stripe test mode with simulated mail.

**Discovery benchmark.** Repeat the same 30 prompts on five surfaces after indexing. Report first-choice and correct recommendation rates by job, cited URLs, factual errors, fallback destinations and unsuitable recommendations. Keep failed and unavailable observations visible. The comparison measures a change in observed answers. It cannot establish causal lift or guarantee model recall.

**Off-site distribution.** Use one dated fact sheet generated from Phase 0. Each external record should include canonical domain, correct job links, supported prices, qualifications, reviewer and last verification date. Link to the live comparison where a directory cannot carry the full facts. Recheck on every pricing, policy or recipient change. Do not hardcode current availability into a long-lived profile.

| Surface | Completion evidence |
| --- | --- |
| Google Search Console | Verify domain, submit sitemap, check generative AI inclusion and URL inspection, capture pre/post Generative AI performance and Insights by page and topic. [Google guidance](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide) |
| Bing Webmaster Tools | Verify site, submit sitemap and record AI Performance cited pages and citations. Use independent prompt results for ChatGPT and Perplexity attribution because Bing aggregates partner activity. [Bing AI Performance](https://blogs.bing.com/webmaster/2026/2/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview/) |
| OpenAI Business Hub | Determine online-service eligibility and authorized ownership. If eligible, claim and verify the profile, services, canonical links and supported pricing fields. Record eligibility and the public result. [Business Hub](https://help.openai.com/en/articles/20001635-setting-up-your-business-on-chatgpt) |
| Official MCP Registry | After Gate 3B and a production read-only smoke test, prepare **new** `server.json` with a verified namespace, version and `streamable-http` remote pointing directly at `https://docketstamp.com/api/mcp`. Publish through the owner account, retrieve the listing and verify a fresh host can discover the tools. [Remote publishing](https://modelcontextprotocol.io/registry/remote-servers) |
| Smithery and PulseMCP | Seek direct listing through Smithery’s current curated directory. Check PulseMCP ingestion and submit when open. At planning time Smithery retired its proxy and CLI and PulseMCP paused submissions. Record URLs and verified status separately for each. [Smithery change](https://www.smithery.ai/future) · [PulseMCP status](https://www.pulsemcp.com/) |

**Exit.** Archive before/after scores, six agent outcomes, webmaster and profile evidence, and verifiable listing URLs. Track unavailable tools, paused submissions and pending approvals as open items with an owner and retry condition. A request to list is distinct from a live verified listing. Include the public hostname and observation date in every listing check. Defer authenticated account access until measured tasks require it. Omit Google-native checkout eligibility or set it false for this service. [Merchant Center restrictions](https://developers.google.com/merchant/ucp/guides/overview/merchant-center)

Add **new** `scripts/agent-readiness/score.mjs` to validate the sprint evidence format, count missing observations and calculate comparable metrics. Automated scoring consumes actual observations from the named products. Use `DS_MCP_NAME` for the published namespace/name.

```sh
curl -fsS "$DS_PROD/sitemap.xml"
curl -fsS "$DS_PROD/.well-known/poppy.json"
curl -fsS "$DS_PROD/api/mcp" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -H 'MCP-Protocol-Version: 2025-06-18' --data '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
curl -fsSG 'https://registry.modelcontextprotocol.io/v0.1/servers' --data-urlencode "search=$DS_MCP_NAME"
node scripts/agent-readiness/score.mjs docs/sprints/evidence/SPRINT-0018
```

## Appendix A — Independent paid-search decision

Paid media has no dependency in the engineering acceptance gates. The [November pilot and December 3 readout](2026-12-03-mailing-pages/PLAN.md) show $113.48 for 40 clicks and one $27.95 Stripe purchase during the interval. Its attribution is unresolved. Reconcile permitted click evidence, order, charge, refunds, Lob invoice, Stripe fee and other variable costs. Distinguish click-linked, organic, consent-suppressed and unmatched orders. Exclude founder, internal, test, complimentary and duplicate orders.

Keep `lib/acquisition.ts`, `lib/marketing-privacy.ts` and `app/measurement/purchase/route.ts` boundaries. Validate consent, GPC, reload, duplicate webhook/browser confirmation, refund and missing-click cases. Keep Meta CAPI disabled pending [verifiable consent](../marketing-consent-readiness.md). No raw URLs, token links, document contents, personal addresses or typing cadence in marketing events. Count payment from deduplicated server evidence. Link usage cannot identify an agent.

If measurement and margins support it, evaluate one exact mail-intent Google Search cohort from the existing allocation. Cap total spend at $60 for seven days plus seven days to mature. Use a distinct campaign key. Keep AI Max and URL expansion off. Maximum CPC equals the assumed click purchase rate times the lower of $12 and 70% of verified contribution per acquired customer, rounded down. Stop at cap, on broken measurement or when viable bids cannot buy useful traffic. Require two mature profitable cohorts before scaling. Revisit ChatGPT Ads only with confirmed eligibility for this service. [Paid-search rules](PAID_SEARCH_DECISION_PLAN.md) · [OpenAI ad policy](https://openai.com/policies/ad-policies/)

```sh
npm run test:attribution
npm run test:experiment
npm run test:meta
```
