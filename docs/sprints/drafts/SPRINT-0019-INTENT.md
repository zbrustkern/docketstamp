# Sprint 0019 intent — Instagram post attribution

## Planning lanes

Codex only, with this session coordinating and GPT-6 Astra drafting. Zeke will validate separately with Antigravity. Planning only.

## Pyramid Index

- L0 — Credit an observed Instagram selection through verified payment while counting one visit.
- L1 — Give Muse independent tile publishing, keep the page fast and disclose incomplete evidence.
- L2 — Context covers continuity and measurement. Seed gives the page, API and acceptance contract.

## Context

At b02d8ee, Sprints 0016–0018 supply mobile checkout, business measurement and public job pages with guest preparation. The December 8 Muse rollout plan distinguishes staging code from verified production. See docs/acquisition/2026-12-08-muse-production-plan.md. Follow CHAPTER-0001, Reliable commerce and customer continuity, for reversible releases and privacy-safe evidence. Preserve both canonical specifications, transactional policy and all six invariants.

The public path and acquisition gates omit /ig. lib/acquisition-client.ts rotates on changed campaign evidence, including landing. components/AttributionTracker.tsx emits one entry per session. lib/stats/social-report.ts takes the first entry, so just retaining the session still credits the wrong row. Solve both without changing first touch, financial authority or unrelated campaign handling. The selected tile is a signal of intent. The originating Instagram impression is unknowable.

## Semantic Index

Not configured per docs/SEMANTIC-INDEX.md. Use repository sources directly.

## Seed

Zeke requested feasibility and a Codex-only sprint plan for the following Muse brief, with independent validation later.

### Eng prompt: DocketStamp Instagram link-in-bio page (`/ig`)

#### Why
Instagram captions can't hold links, so every Instagram visit arrives through the bio link and we can't tell which post sent it. We want a page we own, linked from the bio, where each recent post has its own tile and its own tag. People tap the post they just saw, the click arrives already labeled, and `/api/stats/social` can credit traffic, draft starts and paid mailings to individual Instagram posts. Facebook doesn't need this, since every Facebook post already carries its own link.

#### What to build

##### 1. Public page: `https://docketstamp.com/ig`
- Mobile-first: most visits come from the Instagram in-app browser on a phone. Fast (no heavy JS, under about 1 second on 4G), no login, no popups.
- Use the DocketStamp brand: Midnight Slate `#0F172A`, white paper, Registry Blue `#0284C7`, Action Amber `#D97706`, serif headlines and sans-serif UI.
- Layout, top to bottom:
  1. Small header with the logo mark and the tagline "Make it formal. We'll print and mail it."
  2. Two fixed buttons:
     - "Get your deposit back" → `/send/security-deposit-letter`
     - "See all letters" → `/letters`
  3. A "From our latest posts" grid with 6–9 tiles, newest first. Each tile has a square thumbnail, a short title of up to about 40 characters (for example "Moved out. Still no deposit?") and goes to that post's destination page.
  4. Footer: "Self-help mailing utility, not a law firm." plus the existing FAQ and legal links.
- Add `noindex` (this page is for Instagram traffic, not search) and a clean Open Graph card.

##### 2. Tagging and attribution
- The bio link will point to:
  `https://docketstamp.com/ig?utm_source=instagram&utm_medium=organic_social&utm_campaign=docketstamp_launch&utm_content=bio_hub`
- Each tile links to its destination with its own tag, for example:
  `/send/security-deposit-letter?utm_source=instagram&utm_medium=organic_social&utm_campaign=docketstamp_launch&utm_content=deposit_carousel`
  Fixed buttons get their own tags: `bio_hub_deposit` and `bio_hub_letters`.
- **Rule for the session:** when someone lands on `/ig` with `bio_hub` and then taps a tile, the tile's `utm_content` becomes the session's tag. Count this as a refinement, not a `conflicting_tags` issue. Anyone who views `/ig` but never taps stays `bio_hub`.
- Tags follow the current rules: lowercase, at most 48 characters, starting with a letter, with `_` or `-` between words, and no personal data. `bio_hub`, `bio_hub_deposit` and `bio_hub_letters` are new wording. Please add them to the recognized vocabulary (approved by Zeke).
- Carry tile tags through draft start, checkout and payment exactly as `/send/*` and bio tags are carried today, including express and guest checkout.

##### 3. Tile management (so posts don't wait on eng)
After each Instagram post goes live, Muse needs to add a tile. Please provide:
- `PUT https://docketstamp.com/api/social/ig-hub` with a **separate, revocable bearer key** that can only change the tile list. It must not read orders or anything else. The body is the full ordered tile list:
  ```json
  {"tiles":[{"utm_content":"deposit_carousel","title":"Moved out. Still no deposit?","destination":"/send/security-deposit-letter","image":"<base64 JPEG/PNG or upload id>","posted_at":"2026-12-08"}]}
  ```
- Validation: destination must be a same-site path (no outside URLs), utm_content must pass the tag rules, title at most 60 characters, images up to 2 MB. Store and serve your own copy of each image; don't hotlink Instagram, whose image URLs expire.
- `GET` on the same path returns the current list so Muse can read it back and confirm changes.
- Keep the last good version; a bad request must not blank the page.
- If an API is too much for v1, a JSON config file in the repo is fine and Zeke will pass updates along. The API is the version that scales.

##### 4. Stats additions to `/api/stats/social`
- No change to existing rows: tile tags show up as their own `utm_content` rows.
- Add an `ig_hub` block per day: `hub_views`, `hub_sessions`, `tile_clicks` by `utm_content`, `button_clicks` by tag, and `hub_no_click` sessions.
- Same coverage, null-vs-zero and `reliable_since` rules as today, with a new cutover timestamp for these fields.

#### Acceptance checks
- `/ig` loads on iPhone in the Instagram in-app browser and in Safari, and is readable at 390px wide.
- Bio link → `/ig` → tap a tile → draft start → test checkout records the tile's `utm_content` on the draft start and the checkout, with no `conflicting_tags` entry.
- A visit with no tap shows as `bio_hub` only.
- PUT with a bad destination or bad tag is rejected and the page doesn't change; GET returns the saved list.
- The tile key cannot read stats, and the stats key cannot write tiles.
- No personal data, order IDs or tracking numbers anywhere on the page or in its responses.

#### When it's live, send Zeke
1. The live `/ig` URL.
2. The tile-API URL (Muse will open a secure form for its key).
3. The cutover timestamp for the new stats fields.

Muse will then point the first bio link ("Make it formal") at `/ig`, load the first tile (the launch carousel), and stop the manual bio-link tag swaps. The second bio link, "Get your deposit back", stays a direct link because that's the highest-intent path.
