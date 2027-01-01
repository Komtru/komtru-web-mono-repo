# Komtru — feature map

**Written 2026-11-09.** This document replaces the layer epics as the unit of work. It does not
rewrite `docs/tickets/00-foundations.md` … `18-ui-master-v2.md`; it maps every one of their 168
tickets onto a feature, so the existing files stay valid as the detailed specification and the
T- ids keep working as references from git history, `docs/superpowers/plans/*.md` and
`docs/manager/RUN_LOG.md`.

## What changed and why

**The plan was split by layer, and the layers drifted apart.** Epics 00–12 are backend and
epics 13–18 are frontend. Nothing in that structure required the two halves to meet, so they
did not: 51 of the 58 finished tickets sit in epics 00–12 and only 7 in epics 13–18. A trade can today be proposed, funded,
shipped, inspected and settled over HTTP, while the consumer app renders AC1 — the screen that
says _"Your trades will appear here"_. The backend ran 58 tickets ahead of the UI because the
plan let it, and the progress number said 52% the whole way.

**The new unit is a feature, and the spine is the user journey.** A feature is a thing a
person can do — "Fund escrow", "Ship an item", "Open a dispute" — and it carries its backend
and its frontend together. The journeys are the ones the UI Living Master v2 already uses for
its desktop and tablet sections (Arrive & verify, Home, Discover, Propose & agree, Fund &
protect, Fulfil & dispatch, Deliver & inspect, Issues & resolution, Complete & grow), plus the
surfaces v2 draws separately: the merchant storefront, the account area, the TrustOps console,
the Park hub and the logistics partner portal. A feature is **Done** only when both ends are
done. There is no status for "the API works".

**Finished work is preserved, not discarded.** Every feature lists the T- ids it absorbs and
marks each `(done)` or `(todo)`, and each feature's backend scope says _already built_ where
that is true. Six features read **Backend done, UI outstanding** — F-024 Fund escrow, F-026
Accept, prove, prepare and ship, F-027 Confirm delivery and inspect, F-044 Account basics,
F-045 Verify yourself, F-051 Review identity and KYC. That is exactly the drift made visible:
the money, fulfilment, inspection and KYC engines are finished and unreachable. Thirteen
features are genuinely **Done**, because their screens shipped too.

**The numbers get worse on purpose.** Under the ticket count the build read 58/112 MVP (52%)
and 58/168 overall (35%). Under features it reads **13/51 MVP (25%)** and **13/79 overall
(16%)**. Nothing regressed; the old number counted layers and the new one counts things a user
can do. Twenty-five per cent is the honest reading of a product whose consumer app cannot yet
list a trade.

### How to read a feature

- **Absorbs** is load-bearing. Every T- id appears in exactly one feature's list, verified
  mechanically in [the verification section](#4-verification).
- **Depends on** lists _outstanding_ work only. A dependency already satisfied by a done ticket
  is not repeated, because it does not block anything. The graph is acyclic; see verification.
- **T-190 is folded in, not depended on.** It is done, and it re-scoped every UI ticket onto
  Living Master v2. It is absorbed by F-010, and every frontend scope below already means v2.
  No feature restates a dependency on it.
- **Status** is one of six words, and only `Done` counts toward the bars. `Done` means the feature
  is usable in an app, its absorbed tickets are done, and its relevant automated tests pass.
  Backend alone never closes one, and neither does UI over stubs. A local end-to-end walk
  ([local-check.md](../runbooks/local-check.md)) is optional, not a Done requirement.
  Screen changes still get the visual check.
  `Built, awaiting check` means merged but relevant tests have not all passed. `Built, check passed`
  means those tests pass while a named external condition still stops a real user; the progress
  note must name it. `Backend done, UI outstanding`, `Not started` and `Withdrawn` are the rest.
  The list is guarded by `scripts/test/progress-tickets.test.ts`.
- **MVP** is carried from `docs/MVP.md`'s current cut (shape C, escrow + merchant storefront).
  A feature is MVP if any ticket it absorbs is in that cut or is already done. Where an MVP
  feature's ticket graph reaches a deferred feature, `docs/MVP.md`'s dependency edits apply and
  the note says so.

## 1. Journeys

| Journey                                     | Features         | Why it is a journey                                                                                                                                                                                                                           |
| ------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Platform (not a user journey)**           | F-001–F-010 (10) | **Not a journey.** Infrastructure with no screen: toolchain, database, queues, crypto, the provider boundary, test isolation, the ledger core and the v2 screen remap. Grouped here rather than forced into a user story.                     |
| **Arrive & verify**                         | F-011–F-014 (4)  | Getting in at all: sign up, verify a phone, sign in, the shell you land in, the walkthrough.                                                                                                                                                  |
| **Home & discover**                         | F-015–F-016 (2)  | Finding something, or someone, to trade with.                                                                                                                                                                                                 |
| **Propose & agree**                         | F-017–F-021 (5)  | Turning an intention into an agreed trade. v2's four-stage Create a Trade lives here.                                                                                                                                                         |
| **The trade workspace**                     | F-022–F-023 (2)  | v2 replaced the separate buyer and seller trade screens with one role-aware tabbed workspace. Every later trade journey renders inside it, so it is its own band.                                                                             |
| **Fund & protect**                          | F-024–F-025 (2)  | Money into escrow.                                                                                                                                                                                                                            |
| **Fulfil & dispatch**                       | F-026 (1)        | The seller's half: prove, pack, ship.                                                                                                                                                                                                         |
| **Deliver & inspect**                       | F-027–F-029 (3)  | The buyer's half: receive, check, accept, release.                                                                                                                                                                                            |
| **Issues & resolution**                     | F-030–F-036 (7)  | When it goes wrong — cancel, refund, dispute, and execute a resolution. Includes the TrustOps decision screen, because a dispute is one journey with two ends.                                                                                |
| **Complete & grow**                         | F-037–F-039 (3)  | After the money moves: payouts, reviews, insights.                                                                                                                                                                                            |
| **Sell on Komtru**                          | F-040–F-043 (4)  | The merchant storefront: certification, listings, shop settings, customers.                                                                                                                                                                   |
| **Account, trust & support**                | F-044–F-048 (5)  | The Account tab and everything reached from it, plus messaging and help.                                                                                                                                                                      |
| **TrustOps console**                        | F-049–F-059 (11) | Staff work that has no consumer counterpart. Dispute decisions, identity review and merchant review are _not_ here — they sit in the journey they serve.                                                                                      |
| **Park network**                            | F-060–F-064 (5)  | The hub agent persona and the custody network. The signature feature, in the MVP since 2026-11-19.                                                                                                                                            |
| **Logistics partner**                       | F-065–F-066 (2)  | The partner portal and ship-to-company.                                                                                                                                                                                                       |
| **Desktop & tablet journeys**               | F-067–F-074 (8)  | v2 draws desktop and tablet as whole-journey layouts (Desktop · 01–11, Tablet · 01–11), not per-screen variants. Keeping that seam means the mobile journey ships first and the wide layouts follow, which is how the reference is organised. |
| **Launch & assurance (not a user journey)** | F-075–F-079 (5)  | **Not a journey.** Hosting, end-to-end suites, security review, load, and the final audit and first push.                                                                                                                                     |

## 2. The features

### Journey: Platform (not a user journey)

#### F-001 — Repo, toolchain and continuous integration

- **Journey:** Platform (not a user journey)
- **Actor:** platform
- **Absorbs:** T-001 (done), T-002 (done), T-003 (done), T-004 (done), T-006 (done)
- **Backend scope:** Monorepo, pnpm/turbo config, local Docker infra, five CI workflows and the build-agent tooling. Already built (T-001–T-004, T-006).
- **Frontend scope:** None. Infrastructure.
- **Status:** Done
- **Depends on:** none
- **MVP:** yes

#### F-002 — Shared design system, ui-kit and app foundations

- **Journey:** Platform (not a user journey)
- **Actor:** platform
- **Absorbs:** T-010 (done), T-011 (done), T-012 (done), T-013 (done), T-014 (done), T-015 (done), T-016 (done), T-017 (done)
- **Backend scope:** `shared-types` and `api-client`. Already built (T-010, T-015).
- **Frontend scope:** `ui-kit` tokens, primitives, layout shells and TrustOps patterns, the visual-check harness and the Next.js app foundation every frontend is built from. Already built (T-011–T-014, T-016, T-017).
- **Status:** Done
- **Depends on:** none
- **MVP:** yes
- **Note:** This is the only 'layer' feature that survives on purpose: it is a library, not a journey, and every UI feature consumes it.

#### F-003 — Backend skeleton, database, migrations, jobs and events

- **Journey:** Platform (not a user journey)
- **Actor:** platform
- **Absorbs:** T-020 (done), T-021 (done), T-022 (done), T-023 (done), T-024 (done)
- **Backend scope:** NestJS skeleton, Postgres/Drizzle foundation, the migration-safety CI gate, Redis/BullMQ scheduler and the outbox + typed event bus. Already built (T-020–T-024).
- **Frontend scope:** None. Infrastructure.
- **Status:** Done
- **Depends on:** none
- **MVP:** yes

#### F-004 — Backend cross-cutting: HTTP contract, crypto and the provider boundary

- **Journey:** Platform (not a user journey)
- **Actor:** platform
- **Absorbs:** T-025 (done), T-026 (done), T-028 (done)
- **Backend scope:** Pagination, idempotency keys, rate limits and request validation; platform crypto and identifiers; the outbound provider boundary with timeouts and circuit breakers. Already built (T-025, T-026, T-028).
- **Frontend scope:** None. Infrastructure.
- **Status:** Done
- **Depends on:** none
- **MVP:** yes

#### F-005 — Deterministic integration test suite

- **Journey:** Platform (not a user journey)
- **Actor:** platform
- **Absorbs:** T-029 (done)
- **Backend scope:** Give the integration suite its own Redis database and queue prefixes so parallel runs stop colliding (T-029).
- **Frontend scope:** None. Infrastructure.
- **Status:** Done
- **Progress note (2026-11-19), superseded by the 2027-01-01 note below — the soak has now run, and the `main`-branch caveat proved wrong: `gh workflow run --ref <branch>` runs the workflow file from that ref:** Code merged to `staging`: T-029's cause 3 is fixed (the run id now appears in worker **and template** database names), with run-scoped teardown, a per-worker BullMQ prefix for `startScheduler`, and `eventually()` diagnostics. **Not Done:** the 20-run criterion moved to CI (`.github/workflows/backend-infra-soak.yml`, dispatch-only) and **has never been run**. Locally it reached 6 consecutive green runs before an external SIGTERM under load average 68 — not a test failure. Two caveats in the ticket: a `workflow_dispatch` workflow is only dispatchable once it reaches the default branch `main`, and CI's Postgres runs at the image default of 100 connections because a service container cannot take compose's `command`.
- **Depends on:** none
- **MVP:** yes
- **Note:** No screen, and never will have one. It is on the MVP list because a flaky suite blocks every other feature's verification.
- **Progress note (2027-01-01):** **20 of 20 consecutive runs passed** in CI (run `53177664048`,
  3h46m, 419 test files a run, zero non-passing assertions across all twenty). The three flakes
  T-029 names each passed 20/20. The criterion had never been measured before: the soak workflow
  skipped turbo's `^build` so `@komtru/shared-types` had no `dist` and 290 files failed to
  resolve it, and `risk.int.test.ts` approved a watchlist entry on the real clock while freezing
  its own at 2026-11-29, so it had failed deterministically since 2026-12-29. Both fixed; neither
  was flakiness.

#### F-006 — Platform configuration and the fee schedule

- **Journey:** Platform (not a user journey)
- **Actor:** platform
- **Absorbs:** T-047 (done), T-048 (done)
- **Backend scope:** The fee schedule file and the configuration module with staff-editable values. Already built (T-047, T-048).
- **Frontend scope:** None of its own; the TrustOps configuration screens that edit it are F-056.
- **Status:** Done
- **Depends on:** none
- **MVP:** yes

#### F-007 — Notification delivery and the realtime transport

- **Journey:** Platform (not a user journey)
- **Actor:** platform
- **Absorbs:** T-045 (done), T-027 (done)
- **Backend scope:** Notification delivery pipeline (M11) and the authenticated socket gateway. Already built (T-045, T-027).
- **Frontend scope:** None of its own; notification preferences are F-046, and in-trade realtime is F-022.
- **Status:** Done
- **Depends on:** none
- **MVP:** yes

#### F-008 — Media and evidence storage

- **Journey:** Platform (not a user journey)
- **Actor:** platform
- **Absorbs:** T-040 (done), T-041 (done)
- **Backend scope:** Files and evidence uploads with client-direct Cloudinary, rotation and pools; avatar ingest. Already built (T-040, T-041).
- **Frontend scope:** None of its own; every upload and gallery surface (proof media, dispute evidence, KYC) is drawn by the feature that uses it.
- **Status:** Done
- **Depends on:** none
- **MVP:** yes

#### F-009 — Double-entry ledger core and the payment provider adapter

- **Journey:** Platform (not a user journey)
- **Actor:** platform
- **Absorbs:** T-070 (done), T-071 (done)
- **Backend scope:** Double-entry ledger with immutable postings, and the provider adapter with Paystack. Already built (T-070, T-071).
- **Frontend scope:** None. There is no screen for the ledger and there should not be.
- **Status:** Done
- **Depends on:** none
- **MVP:** yes
- **Note:** Kept out of the money journeys deliberately: it is the invariant everything else is checked against.

#### F-010 — Screen index remap to UI Living Master v2

- **Journey:** Platform (not a user journey)
- **Actor:** platform
- **Absorbs:** T-190 (done)
- **Backend scope:** None.
- **Frontend scope:** Remapped all 437 v2 screens onto tickets and re-scoped every undone UI ticket to Living Master v2 (T-190). Already done.
- **Status:** Done
- **Depends on:** none
- **MVP:** yes
- **Note:** Absorbed here rather than left as a dependency edge. Every frontend scope in this document already means v2; no feature restates a dependency on T-190.

### Journey: Arrive & verify

#### F-011 — Sign up, verify a phone, sign in and secure the device

- **Journey:** Arrive & verify
- **Actor:** buyer, seller
- **Absorbs:** T-030 (done), T-031 (done), T-032 (done), T-033 (done), T-036 (done), T-111 (done)
- **Backend scope:** Identity schema, sessions and principal resolution, registration/OTP/password login, usernames, and devices, MFA and passkeys. Already built (T-030–T-033, T-036).
- **Frontend scope:** Entry — Mobile Web (E1–E4, E3b), Terms & Privacy acceptance (TOS1, TOS2) and password reset (AC2, AC3). Built (T-111). _9 v2 screens._
- **Status:** Done
- **Depends on:** none
- **MVP:** yes
- **Note:** Done for email, phone and handle. Social sign-in is F-014 and was deliberately left out of T-111.

#### F-012 — App shell and navigation

- **Journey:** Arrive & verify
- **Actor:** buyer, seller
- **Absorbs:** T-110 (done), T-191 (done), T-222 (done)
- **Backend scope:** None.
- **Frontend scope:** App scaffold, the v2 desktop sidebar, tablet top nav, the offline screen (OF1) and the v2 mobile TabBar. Built (T-110, T-191, T-222). _2 v2 screens._
- **Status:** Done
- **Depends on:** none
- **MVP:** yes
- **Note:** The shell every other consumer feature renders inside. **Amended 2026-11-20 by the owner:**
  the Buy/Sell mode switch (Y2) and its Sell-mode tabs (Shop, Orders, Listings) are removed. There are
  no buyer and seller accounts; anyone buys and sells, and the side is chosen per trade on Start Trade
  (F-082). Design `docs/superpowers/specs/2026-11-20-one-account-trade-sides-design.md`.
  **Reversed in part 2026-11-22 by the owner:** the Buy/Sell switch comes back, with a separate Buy and
  Sell dashboard and nav (F-083). It is still one account. Design `docs/superpowers/specs/2026-11-22-buy-sell-dashboards-design.md`.

#### F-013 — First-time onboarding walkthrough

- **Journey:** Arrive & verify
- **Actor:** buyer, seller
- **Absorbs:** T-112 (todo)
- **Backend scope:** None — uses the notification opt-in from F-007.
- **Frontend scope:** First-Time Onboarding Walkthrough, OB1–OB5. _5 v2 screens._
- **Status:** Done
- **Depends on:** none
- **MVP:** yes

#### F-014 — Sign in with Google, Apple or Facebook

- **Journey:** Arrive & verify
- **Actor:** buyer, seller
- **Absorbs:** T-034 (todo)
- **Backend scope:** Google, Apple and Facebook OAuth with PKCE, the §7.4 linking decision tree, and JWKS caching (T-034).
- **Frontend scope:** The social buttons on E1, E2 and E4 plus the OAuth callback screen — T-034 owns them, since T-111 shipped without them (owner decision 2026-11-09).
- **Status:** Not started
- **Depends on:** none
- **MVP:** no
- **Note:** Deferred. The only feature that adds UI to an already-Done screen set.

### Journey: Home & discover

#### F-015 — Home, trade search and find-a-trade-by-code

- **Journey:** Home & discover
- **Actor:** buyer
- **Absorbs:** T-113 (done)
- **Backend scope:** None new. `GET /trades` and `GET /trades/by-code/:code` already ship in the trades module. The M19 listing index (T-057) is deferred with the catalogue.
- **Frontend scope:** Home — Mobile Web and its additional states (Z1, H-01–H-03, Customer-1, AC1 empty state), trade search (SE1, SE2) and Find a Trade by code (F1, F2). Browse Categories (K1, K2) is deferred with the catalogue. _10 v2 screens._
- **Status:** Done
- **Depends on:** none
- **MVP:** yes
- **Note:** The screen the owner's complaint is about: AC1 is the 'Your trades will appear here' placeholder.
  **Rescoped 2026-11-15 by the owner:** home lists the user's own trades — past, and pending their
  acceptance — and search covers trades only. That drops T-057 and the F-041 dependency, so this
  feature is Ready now and needs no new backend.

#### F-016 — View a seller's profile and Trust Passport

- **Journey:** Home & discover
- **Actor:** buyer
- **Absorbs:** T-114 (todo), T-102 (todo)
- **Backend scope:** Reputation and ratings (M12) — score inputs, decay and the `reputation.score_changed` event F-015's ranking already reads (T-102).
- **Frontend scope:** Seller / Business Discovery Profile (I1, I2, I4) and the buyer's trust tab (Customer-6). _4 v2 screens._
- **Status:** Done
- **Progress note (2026-12-07), local check — DONE:** `pnpm local-check --feature F-016` passes **45/45** (`docs/local-check/F-016/result.md`, commit `a8634190`), and it closes the one thing the staging check exposed: **a real seller can now get a passport URL.** The gap was never in the passport — it was that no screen in `web-app-ui` set a username, so every account's slug was `NULL` and every passport link was dead. `packages/api-client` now binds all four of M1 §10.3's handle routes, and **Account › Your handle** claims one (the platform's availability answer under the field, its suggestions beside it) or changes one under §6.4 with the reason the platform requires. The walk proves it in the order a user meets it: the buyer opens `/passport/localcheckhandle` and is told there is no passport there; an account the seeder deliberately left with no handle — the state the whole platform was in — claims it through the screen; and the buyer reopens **the very same URL**, where the passport now renders with the owner's name, record and badges, followed by I2's About, I4's Report or Block and Customer-6. The negative at the top is what makes it a proof that the claim did it. **It found a bug in the new screen before it merged**, the same one F-038's walk found an hour earlier: claiming invalidates `GET /me`, the component swapped Claim for Change, and the confirmation plus the passport link it had just created were unmounted. Fixed above the branch, test confirmed red first. **Two supporting changes:** a `nohandle` persona, reset on every seed because §6.4 quarantines a released handle for 90 days; and the seeder now keys accounts by **email**, because a handle the product can change is no longer a usable key. **Still not proven:** that a counter moves on a completed trade — this passport is a zero state, as the staging record's was — and the row sits after the F-044 group rather than on J3 Personal info, which is T-126's and unbuilt.
- **Progress note (2026-11-29):** Merged to `staging` (`87c17b2d`, migration `0060_reputation_schema`, `migration:safety` clean, CI green). New `reputation` module (M12 §4 score from counters; no decay, M12 defines none), passport/ratings/block/report routes, and I1, I2, I4, Customer-6 in the web app. Visual check 12.4–18.4% (`docs/ui-review/T-114/`). Not Done until checked on staging; reputation integration test runs on CI only. Owner questions in RUN_LOG 2026-11-29.
- **Progress note (2026-12-03), staging check:** The first scripted staging check ran against `https://staging.komtru.com` and **passed, 24/24 steps** (`docs/staging-check/F-016/result.md`, backend `ca80f53b`): a signed-in buyer reads a seller's Trust Passport (I1), the profile About tab (I2), Report or Block (I4) and their own trust history (Customer-6). **Still not Done**, for one reason the walk exposed: a passport slug resolves by username or storefront slug, the backend has `PUT /me/username`, and **no screen in `web-app-ui` sets one** — all nine accounts on staging have `username = NULL`, so before the check provisioned personas no passport on staging could be opened by anyone. A real seller cannot get a passport URL today. The check also only exercised the zero state (0 trades, score 50); that a counter moves on a completed trade is unproven and needs a writing walk.
- **Depends on:** F-015, F-032
- **MVP:** yes

### Journey: Propose & agree

#### F-017 — Propose a trade, invite the other party and order multiple items

- **Journey:** Propose & agree
- **Actor:** buyer, seller
- **Absorbs:** T-060 (done), T-061 (done), T-035 (done), T-049 (done), T-115 (todo)
- **Backend scope:** Trade schema, state machine and audit; the proposal flow; party lookup and invitations; Trade Standards by category. **Already built in full** (T-060, T-061, T-035, T-049). Multi-item ordering moved to F-080.
- **Frontend scope:** Create and propose a trade: seller pick (I3), Trade Standards (CTS1), proposal follow-through (Q1, R1), held-for-review (IF1), agreement (TC-05, TC-06), invite (G3), buyer tab (Customer-2), plus the IMEI entry points MI1, MI2 gated off until F-020. _12 v2 screens._
- **Status:** Done
- **Depends on:** F-020 _(post-MVP)_, F-021 _(MVP since 2026-11-19; adds the risk hold to this shipped flow)_ — **nothing blocking**
- **MVP:** yes
- **Note:** T-115's dependencies on IMEI (F-020) and the risk hold (F-021) are dropped for MVP, per docs/MVP.md. **Amended 2026-11-09:** multi-item ordering (T-063) was split out to F-080. T-063 depends on listings (T-056), so folding it in here made the whole buyer/seller trade arc wait on the merchant storefront — F-037 → F-040 → F-041 → F-017 — when a single-item trade needs no listings at all. Splitting it moves this feature from tier 4 to tier 1 and pulls the trade workspace forward with it.

#### F-018 — Create a trade: buyer starts, seller completes

- **Journey:** Propose & agree
- **Actor:** buyer
- **Absorbs:** T-192 (done)
- **Backend scope:** Served by F-017.
- **Frontend scope:** Create a Trade · Buyer starts (CT-B1–CT-B6) and Seller completes (CT-B7–CT-B10, CT-B2P, CT-B8P) — stages 1 and 2 of the v2 four-stage model. _12 v2 screens._
- **Status:** Done
- **Depends on:** F-017
- **MVP:** yes

#### F-019 — Create a trade: seller starts, buyer completes

- **Journey:** Propose & agree
- **Actor:** seller
- **Absorbs:** T-193 (done)
- **Backend scope:** Served by F-017.
- **Frontend scope:** Create a Trade · Seller starts (CT-S1–CT-S6) and Buyer completes (CT-S7, CT-S2F) — stages 3 and 4 of the four-stage model. _8 v2 screens._
- **Status:** Done
- **Depends on:** F-017, F-018
- **MVP:** yes
- **Note:** Split from F-018 at the four-stage seam: 20 screens in one ticket is two cycles, and the seller-start flow reuses the buyer-start components.

#### F-020 — Verify a phone IMEI before proposing

- **Journey:** Propose & agree
- **Actor:** buyer, seller
- **Absorbs:** T-067 (todo)
- **Backend scope:** IMEI verification against the provider boundary (T-067).
- **Frontend scope:** Unlocks MI1 and MI2, which F-017 draws but leaves disabled.
- **Status:** Not started
- **Depends on:** none
- **MVP:** no
- **Note:** Deferred. docs/MVP.md calls it 'the first thing to add back'.

#### F-021 — Hold a risky proposal for TrustOps review

- **Journey:** Propose & agree
- **Actor:** staff/TrustOps
- **Absorbs:** T-062 (todo), T-142 (todo)
- **Backend scope:** Proposal risk hold driven by the fraud signals of F-052 (T-062).
- **Frontend scope:** TrustOps · 03 · Proposals (OP-10, OP-11), and it turns on the IF1 held-for-review state F-017 already draws. _2 v2 screens._
- **Status:** Not started
- **Depends on:** F-052
- **MVP:** yes
- **Note:** **Brought into the MVP 2026-11-19 by the owner**, with Park, logistics and the core TrustOps console.

### Journey: The trade workspace

#### F-022 — Follow a trade in one role-aware workspace

- **Journey:** The trade workspace
- **Actor:** buyer, seller
- **Absorbs:** T-116 (todo), T-068 (todo)
- **Backend scope:** Trade realtime, notification fan-out and deep links over the F-007 socket gateway (T-068).
- **Frontend scope:** The canonical tabbed Trade Workspace — CWT-01–CWT-09 — plus the buyer's trades list and detail entry (Customer-3, Customer-5). _11 v2 screens._
- **Status:** Done
- **Depends on:** F-017
- **MVP:** yes
- **Note:** The spine screen. Every trade feature from here on renders a tab or a sheet inside it, which is why it is its own feature and comes before funding.

#### F-023 — Terms, agreement and payment detail in the workspace

- **Journey:** The trade workspace
- **Actor:** buyer, seller
- **Absorbs:** T-194 (todo)
- **Backend scope:** Served by F-017 and F-024.
- **Frontend scope:** Trade Workspace — Funding & Terms (TW-01–TW-04) and supporting sheets CWT-S01–CWT-S07 (terms, agreement, payment detail), plus the EX-01 lifecycle exception. _12 v2 screens._
- **Status:** Done
- **Depends on:** F-022
- **MVP:** yes

### Journey: Fund & protect

#### F-024 — Fund escrow

- **Journey:** Fund & protect
- **Actor:** buyer
- **Absorbs:** T-072 (done), T-117 (done)
- **Backend scope:** Funding a trade: escrow hold, the Buyer Protection Fee, pay-with-transfer and the funding state transitions. Already built (T-072).
- **Frontend scope:** Escrow Funding (V1, V2, V3) and its loading and failure states (AB3, AB4). _5 v2 screens._
- **Status:** Done
- **Progress note (2026-12-05), local check:** **A trade has now actually been funded.** `pnpm staging-check --feature F-024 --target local` passes **98/98** against the real API, the real worker and local Postgres (`docs/local-check/F-024/result.md`): the buyer reaches Fund & Protect, `POST /v1/trades/:id/payment/initiate` answers 200, the key guard reports `{"seen":true,"mode":"test"}`, the provider's own test checkout opens, and the trade ends on "Funds protected — ₦50,750 is now held in escrow · The payment provider confirmed this payment." **The §6.3 seller-identity gate was satisfied, not removed:** the seeder never writes `verification_level` — it submits a NIN, uploads a selfie through M20 and submits it to the liveness endpoint, then polls until the worker decides, and `trust.verification_level_changes` records `1 → 2, GRANT, PROVIDER_AUTO`. Verified here by reading the seeder. This answers the 2026-12-04 finding that nobody had ever funded a trade anywhere. **Still unproven on the deployment**, and now for one reason only: Paystack refuses `@komtru.invalid` as a payer address, so no staging run can fund until that persona's address changes — parked for the owner.
- **Progress note (2026-12-04), staging check:** `pnpm staging-check --feature F-024` **fails at 91 of 92 steps** against `https://staging.komtru.com` (`docs/staging-check/F-024/result.md`), and the status is left at `Done` **pending the owner**, because the failure is not evidence the feature is broken. Proven, with two consumer sessions acting on one trade: a buyer asks a named seller for an item; the seller states the Fashion specification, attaches its three photos, sets courier, charge, promise and ships-from address, and sends it back; the buyer accepts, lands on Fund & Protect with the platform's own item price, Buyer Protection Fee and total, chooses a card and asks the platform for a checkout. The platform then answers `403 — The seller is not identity-verified yet`, which is **correct**: design §6.3 refuses funding until the seller is `IDENTITY_VERIFIED` (Q12, answered "yes, to protect payouts"), and the provisioner pins every persona at `CONTACT_VERIFIED`. So **no provider checkout has ever been issued on staging and no card has ever been entered** — the provider leg and "Your funds are protected" are entirely unproven for a money feature, which is the material fact even though no defect is shown. The blocker is a fixture, parked for the owner: level 2 needs a verified NIN **and** a passed liveness check, and VF1's selfie step is a real camera with deliberately no file input. **A product finding, separate from the above:** the refusal arrives at the last press, after both parties have authored a whole agreement, in a sentence about somebody else, with no earlier warning — the platform knows the seller's level at proposal time.
- **Depends on:** F-022
- **MVP:** yes
- **Note:** The clearest case of the problem this document fixes: money can be held in escrow over HTTP today and no one can pay it in.

#### F-025 — Top up and pay from a Komtru Wallet

- **Journey:** Fund & protect
- **Actor:** buyer
- **Absorbs:** T-077 (todo), T-131 (todo)
- **Backend scope:** Komtru Wallet top-up ledger accounts (T-077).
- **Frontend scope:** Wallet Top-Up (AB7) and the wallet statement (SP-M10). _2 v2 screens._
- **Status:** Not started
- **Depends on:** F-024
- **MVP:** yes
- **Note:** Moved into the MVP by the owner on 2027-01-01. Wallet implementation details remain subject to the platform wallet decision in F-024.

### Journey: Fulfil & dispatch

#### F-026 — Accept, prove, prepare and ship an item

- **Journey:** Fulfil & dispatch
- **Actor:** seller
- **Absorbs:** T-064 (done), T-123 (done)
- **Backend scope:** Fulfilment: the ship step, delivery signals and deadlines. Already built (T-064).
- **Frontend scope:** Seller trade handling: Seller tabs (Seller-2, Seller-3), mandatory proof and counter-proposal (W1–W3, BR1), dispatch guard (SD1), Park waybill and handover OTP (X1, X2), Active Orders (AC8), seller pick (MI3). _11 v2 screens._
- **Status:** Done
- **Depends on:** F-017, F-062 _(MVP since 2026-11-19; turns on its Park path)_, F-066 _(MVP since 2026-11-19; turns on ship-to-company)_
- **MVP:** yes
- **Note:** Its dependencies on logistics packages (F-066) and Park (F-062) are dropped for MVP: the seller marks shipped and supplies their own tracking.

### Journey: Deliver & inspect

#### F-027 — Confirm delivery, inspect, complete and release

- **Journey:** Deliver & inspect
- **Actor:** buyer
- **Absorbs:** T-065 (done), T-074 (done), T-118 (done)
- **Backend scope:** Inspection and completion, and release and settlement. Both already built (T-065, T-074).
- **Frontend scope:** Delivery and inspection: confirm delivery (Z4, Z5), live logistics and buyer handover PIN (AB1, AB2), delivery extension (DE1–DE4), inspection checklist (BEI1, BEI2), buyer tab (Customer-4), seller pick (MI4). _12 v2 screens._
- **Status:** Done
- **Depends on:** F-022, F-062 _(MVP since 2026-11-19; turns on the AB1/AB2 pickup PIN)_
- **MVP:** yes
- **Note:** Its dependency on Park integration (F-062) is dropped for MVP — self-arranged delivery only, no hub custody and no pickup PIN.

#### F-028 — Delivery and evidence in the workspace

- **Journey:** Deliver & inspect
- **Actor:** buyer, seller
- **Absorbs:** T-195 (done)
- **Backend scope:** Served by F-026 and F-027.
- **Frontend scope:** Trade Workspace supporting sheets for delivery and evidence, CWT-S08–CWT-S13. _6 v2 screens._
- **Status:** Done
- **Depends on:** F-022
- **MVP:** yes
- **Note:** Closed 2026-11-17. Five screens merged 2026-11-13; CWT-S13 was held as a seam because no party-facing call attached a file to a trade or case. The owner answered on 2026-11-17: upload through the files endpoint, then attach the file to the evidence. `POST /trades/:id/evidence` and `GET /trades/:id/evidence` now do that, over the new append-only `trade_evidence_media` table (migration 0051), with the counterparty grant inside the attach transaction. Video is refused because `ALLOWED_CONTENT_TYPES` has no video type; the screen offers photos and PDFs. Dispatch is seller-only and inspection buyer-only, which deviates from the reference's "Both" label. Staff removal of evidence is `docs/runbooks/trade-evidence-removal.md`. **The status line carried explanatory prose until 2026-11-15**, which is not one of the three legal values and so broke `scripts/test/progress-tickets.test.ts`; the detail belongs here.

#### F-029 — Capture and compare proof media

- **Journey:** Deliver & inspect
- **Actor:** buyer, seller
- **Absorbs:** T-197 (todo)
- **Backend scope:** Served by F-008 (evidence storage) and F-027.
- **Frontend scope:** Trade execution · Proof media, PM-1–PM-8: mandatory seller proof capture, quality checks and the buyer's side-by-side comparison. _8 v2 screens._
- **Status:** Done
- **Depends on:** F-022
- **MVP:** yes
- **Note:** docs/MVP.md calls this 'the heart of inspection'. Split from F-027 because it is a self-contained capture-and-compare component used by fulfilment, inspection and disputes alike.

### Journey: Issues & resolution

#### F-030 — Cancel a trade and get a refund

- **Journey:** Issues & resolution
- **Actor:** buyer, seller
- **Absorbs:** T-066 (done), T-075 (done), T-119 (done)
- **Backend scope:** Post-funding cancellation and can't-fulfil refunds; refunds against the ledger with the Q4 fee rule (T-066, T-075).
- **Frontend scope:** Cancel a Trade (CT1, CT2, AR1) and Cancel After Funding (CR1–CR3, SC1, SC2). _8 v2 screens._
- **Status:** Done
- **Note (2026-11-12):** backend layer (T-066, T-075, migration 0049) merged; next: the T-119 UI layer (CT1, CT2, AR1, CR1–CR3, SC1, SC2).
- **Depends on:** none
- **MVP:** yes

#### F-031 — Lifecycle exceptions: expiry, withdrawal and inspection updates

- **Journey:** Issues & resolution
- **Actor:** buyer, seller
- **Absorbs:** T-198 (todo)
- **Backend scope:** Served by F-017, F-027 and F-030.
- **Frontend scope:** Lifecycle exceptions (WD-01 withdrawal, IE-03 inspection extension) and trade extras SP-M20–SP-M22, SP-M24. _6 v2 screens._
- **Status:** Built, check passed
- **Progress note (2026-12-05), local check:** **IE-03 is now proven, and it was the largest of this feature's three gaps** — `pnpm staging-check --feature F-031 --target local` passes **167/167** (`docs/local-check/F-031/result.md`). The walk funds a trade (the whole of F-024 in front of itself), the seller hands it over with waybill, receipt photo, driver and plate, the buyer confirms arrival — which is what opens the inspection window — and asks for 12 hours more. The platform records the ask **without moving the deadline**, tells the buyer the window stands until the seller answers, puts the original window, the requested window and the buyer's reason in front of the seller, and once approved the buyer's window reads as extended and the ask is spent. **Still not Done, and the two remaining gaps are real:** SP-M22, which is a placeholder because no route or rule allows a delivery address to change after funding, and expiry, which has not been observed anywhere.
- **Progress note (2026-12-03), staging check:** `pnpm staging-check --feature F-031` passes **66/66 steps** against `https://staging.komtru.com` (`docs/staging-check/F-031/result.md`). Proven end to end: a buyer proposes a trade to a named seller, sees it waiting, withdraws it with a reason, and WD-01 records the withdrawal with "Not funded" and "No funds are recorded as received"; the withdrawn trade then appears in SP-M21 history under the Cancelled filter; SP-M20 scan and SP-M24 notifications open. **Not proven, so this is not Done:** IE-03, the inspection extension, which needs a funded, shipped and delivered trade; SP-M22; and expiry, which cannot be observed on staging at all. **Finding:** an SP-M21 history row never names the item — it shows the amount, the counterparty and the outcome — while the search box above it offers to "Search by item, seller or code".
- **Progress note (2026-11-29):** Merged to `staging` (`a3bbb00e`, no backend change). WD-01, IE-03, SP-M20 (scan, camera path untested on a device), SP-M21 and SP-M24 are wired to existing routes; SP-M22 (change delivery address) is a placeholder because no route or rule allows a change after funding. Visual check 5.2–37.2% (SP-M20 is the typed-code fallback; `docs/ui-review/T-198/`). Owner questions in RUN_LOG 2026-11-29.
- **Depends on:** F-022, F-030
- **MVP:** yes

#### F-032 — Report an issue and open a dispute

- **Journey:** Issues & resolution
- **Actor:** buyer, seller
- **Absorbs:** T-080 (todo), T-081 (todo), T-120 (todo), T-196 (todo)
- **Backend scope:** Disputes core — opening, evidence windows, outcomes — and evidence comparison read models (T-080, T-081).
- **Frontend scope:** Buyer and seller dispute screens (Customer-7, Customer-8, Seller-7, Seller-8, H1, H2, AC6), evidence comparison (Y1), plus the workspace resolution and issue-reporting sheets (DI-01, CWT-S14–CWT-S18, SP-M23). _15 v2 screens._
- **Status:** Done
- **Progress note (2026-11-19):** Merged to `staging`, both layers in one cycle. Backend complete (migrations `0054`/`0055`, `migration:safety` clean; three invariants enforced in Postgres — one active case per trade, one open mediation offer per party, and a trigger refusing decisions that do not sum to escrow) and 12 of 15 screens. **Not Done:** no visual check, and CWT-S16/S17/S18 ship as honest placeholders because they are per-item views of a one-item trade and the orders module does not exist. The commission question is **answered** — commission comes from the seller — so F-033 and F-034 are unblocked.
- **Correction (2026-11-19, after the merge).** The note above first read as though the feature worked end to end. It did not. Running the real app found that **all five dispute routes crashed**: each page is a server component that passed a `render` function into the `'use client'` `WithDispute`, so `issue`, `dispute/status`, `dispute/evidence`, `dispute/withdraw` and `appeal` threw "Functions cannot be passed directly to Client Components" before drawing anything. 22 component tests, an axe pass and a green CI all missed it, because jsdom has no server/client boundary. Fixed the same day with a serialisable `screen` discriminant, and verified in a browser. The 19 integration tests also ran for the first time on CI: 18 pass, and one is **skipped against a real product gap** — withdrawing a dispute closes the case but strands the trade in `DISPUTED`, which has no exit but `RESOLVE_DISPUTE`, so the money stays held for ever. That needs the owner; see `docs/manager/RUN_LOG.md`.
- **Progress note (2026-11-20):** The visual check has now run on all 12 built screens (5.8–15.1%, most of it the 28px app-shell header offset; records in `docs/ui-review/T-120/` and `T-196/`). It found Seller-8 unreachable, now routed at `/trade/[id]/dispute/respond`. The replacement option is hidden on Seller-8 and Y1: it sent `RELEASE_SELLER_FULL` on a promise nothing enforces, and replacement belongs to F-034. **Owner decisions:** F-032 is Done without the evidence uploader on Customer-7, Seller-8 and AC6 (a follow-up). Withdrawing a dispute **resumes inspection with the time it had left**, and a dispute opened before inspection (from `SHIPPED` or `UNCONFIRMED_DELIVERY`) returns the trade to that status. **Not Done until the withdrawal fix lands**: it needs a migration (the `trade_action` enum and `trade.is_valid_transition`), so it follows F-065's `0057`.
- **Progress note (2026-11-28):** The withdrawal fix landed (`9f44db69`, migration `0058_dispute_withdrawal`). `WITHDRAW_DISPUTE` returns the trade to the status it was disputed from (`INSPECTION`, `SHIPPED` or `UNCONFIRMED_DELIVERY`) and resumes that status's clock with the time it had left. An opus review found no must-fix; its two should-fixes were fixed (an unconfirmed delivery with no grace clock is now refused rather than stranded, and a clock a sweep cancelled mid-dispute is found). `migration:safety` was clean. CI was green, including the previously skipped `allows a second dispute once the first is closed`, and the build deployed to staging. **Done**, per the owner's 2026-11-20 rule. Still open for the owner: confirm that resuming the `SHIPPED`/`UNCONFIRMED_DELIVERY` clocks is intended (the ruling named only the status); whether trades stranded on staging by earlier withdrawals need a one-off repair; the evidence uploader follow-up.
- **Depends on:** F-022, F-030
- **MVP:** yes
- **Note:** Largest issues feature at 15 screens; roughly two cycles. Resolution _execution_ is split out into F-033/F-034 because it is a different flow with its own tracks.

#### F-033 — Resolution execution: the return track

- **Journey:** Issues & resolution
- **Actor:** buyer, seller
- **Absorbs:** T-199 (todo)
- **Backend scope:** Served by F-030 (refund rails) and F-032.
- **Frontend scope:** Resolution Execution — Mobile Web, Track A return (RX-01–RX-09) and the shared return-custody entry points RX-18, RX-19. _11 v2 screens._
- **Status:** Built, check passed
- **Progress note (2026-12-13), local check:** `pnpm local-check --feature F-033` passes **208/208** against the real API, the real worker and local Postgres (`docs/local-check/F-033/result.md`). **The owner ruled on 2026-12-13 that Q10's default stands** — the refund moves at agreement, return shipping is self-arranged, there is no return window, and the seller cannot pause anything — so the reference's Track A is deliberately not what Komtru runs, and the four screens merged in `6dce66e3` are the right ones. The walk proves them: the buyer reaches RX-01 over a real decision and a real refund ("began when you agreed — it doesn't wait for the return", with `expectNoText: 'stays protected'`); RX-02 offers both methods and refuses both, with no Return Code; the **seller** on the byte-identical URL gets RX-05, not RX-02, with no held payout and no seller check; RX-07 reads over the ledger's own lines; and RX-06, RX-04 and `/return/nonsense` answer honestly instead of 404ing.
- **Not Done, and the reason is one missing button rather than a missing screen.** **No user of any Komtru app can reach a return at all.** A return is not a money outcome: Q10 records it as the agreed _note_ on a full refund, and the only code that writes that note is `respondToMediation`, when one party **accepts** the other's settlement offer (`mediation.service.ts:181`). A reviewer's decision cannot produce one — `review.service.ts:224` hard-codes `agreedNote: null`. The buyer can make the offer; **nobody can answer it.** `useRespondToSettlement` has **zero call sites in any app** and nothing in `web-app-ui` reads `dispute.proposals`; both verified by grep over app source. Walk steps 148–153 assert the consequence on the seller's own case screen: after the buyer offers the return, the seller sees "Awaiting a response" and no trace of the offer — no amount, no accept, no decline. So RX-01, RX-02, RX-05 and RX-07 are all correct and all unreachable, and C13's 48h mediation window can only ever time out. This is the hole F-035's record names as DX-29; it belongs to **F-034**, now the highest-leverage feature left.
- **How the walk reached the state, and what that costs the record.** A local-only `agree` step (`tools/staging-check/src/mediation.ts`) sends the request the missing button would send, from the seller's own signed-in page with the app's own `/api/auth/refresh` token. It fakes **the button and nothing else** — the MEDIATED decision, the agreed note, the appeal window, the escrow settlement, the refund row and every event are the platform's. No row written, no guard stubbed; it refuses any non-localhost target and `walks.test.ts` keeps it out of the staging table. A walk that had to go round the app to reach a state cannot also claim the app can reach it, and the record says so in three places.
- **Also unproven:** RX-07's "Refund released" hero — Paystack test mode left this stack's dispute refunds `pending` for 20–43 minutes, so the walk asserts "Refund on its way" and `expectNoText: 'Refund released'` rather than weakening the step, and the released wording stays pinned only by the unit test `return-track.test.tsx`. Plus RX-03, RX-08, RX-09, RX-18 and RX-19; the return screens at tablet and desktop width (the whole walk runs at 390px); the appeal on a mediated return; email; and the deployment.
- **Progress note (2026-11-29):** Partly built and merged (`6dce66e3`, no backend change): RX-01, RX-02, RX-05 and RX-07 show the return the platform supports today (refund at agreement per Q10 and F-035; return shipping self-arranged and untracked); RX-03, 04, 06, 08, 09, 18 and 19 are honest placeholders. A tracked return (escrow held until the seller confirms receipt, return window, Park/courier return) has no written rule and needs owner answers and its own schema (a `dispute_returns` table and an awaiting-return state). Status left at Not started because the feature cannot be done as drawn until then. Visual check 9.6–15.4% (`docs/ui-review/T-199/`).
- **Depends on:** F-030, F-032
- **MVP:** yes

#### F-034 — Resolution execution: replacement and mutual settlement

- **Journey:** Issues & resolution
- **Actor:** buyer, seller
- **Absorbs:** T-200 (todo)
- **Backend scope:** Served by F-030 and F-032.
- **Frontend scope:** Track B — Replacement (RX-10, RX-11) and Track C — Mutual settlement (RX-12–RX-15). _6 v2 screens._
- **Status:** Built, awaiting check
- **Depends on:** F-030, F-032, F-033
- **MVP:** yes
- **Progress note (2027-01-01):** Half built and merged. **RX-13, RX-14 and RX-15** ship the
  answer to a settlement offer, and with them the button that was missing: `CaseStatus` and
  `SellerNotice` now offer "Review the offer" over the existing `useRespondToSettlement`, so the
  gap recorded on 2026-12-13 — the buyer proposes, nobody can answer, C13's 48h window can only
  time out — is closed. 82 tests green across `settlement.test.tsx`, `dispute.test.tsx` and
  `return-track.test.tsx`; visual check 11.2–12.7% (`docs/ui-review/f-034/`). **RX-10 and RX-11
  are not built**: the platform has no replacement concept, only an agreed `note` on a money
  outcome. **RX-12 and RX-13's counter field are not built**: the mediation route demands both
  amounts summing to escrow, so a partial would need the client arithmetic T-200 forbids, while
  `amountsForOutcome` already exists to complete the unnamed side. Both need an owner decision;
  see the run log.

#### F-035 — Decide a dispute in TrustOps

- **Journey:** Issues & resolution
- **Actor:** staff/TrustOps
- **Absorbs:** T-143 (todo)
- **Backend scope:** Served by F-032 and the universal case of F-050.
- **Frontend scope:** TrustOps · 07 · Disputes & appeals, OP-20–OP-22, on `DecisionPanel`. _3 v2 screens._
- **Status:** Done
- **Progress note (2026-12-07), local check — DONE, and it found the route was dead:** `pnpm local-check --feature F-035` passes **178/178** (`docs/local-check/F-035/result.md`, commit `699bdbfc`). **The decision could never be recorded by anybody.** `POST /admin/disputes/:id/decide` declared `adminAction: { reason: 'REQUIRED' }`, which makes the mount look for a justification in `body.reason`, `query.reason` or `X-Admin-Reason`; the console sends none of those — it sends `rationale`, the field the reviewer types — and `decideBody` is a `z.strictObject` that would have refused a `reason` member if one had been added. There was no request any client could construct that the route accepted: every decision came back **400 “A reason is required”** with the form cleared and the case still waiting. The whole of F-035 had never worked in any environment, and nothing caught it because the two halves live in different files and the integration tests call the service rather than going through the mount. Fixed by letting a route name the body member carrying its justification, so the reviewer's own words reach the admin action log; guarded by a boot invariant that refuses to start a process whose route demands a reason its body cannot carry — the API was restarted against all 25 reason-requiring routes and this was the only one broken. Two regression tests, both confirmed red first. **The check venue was the other half.** A dispute reaches a reviewer only after C13's mediation window and M3 D2's evidence window close, and the shortest the two can be configured to is ~25 hours — the blocker the 2026-12-04 note describes. The walk now runs those clocks out with a local-only `elapse` step and lets the REAL worker run the REAL sweep (`tools/staging-check/src/clock.ts`); the only thing simulated is the calendar. Proven in the database: the case is `DECIDED`, the decision log holds `REFUND_BUYER_FULL` for the full ₦50,000, and the trade is `RESOLVED_REFUNDED`. **Not proven:** the appeal track (AC6, OP-21's overturn), which the platform still refuses with a 409 pending the owner, and a decision taken on submitted evidence — no evidence is filed in this run.
- **Progress note (2026-12-04), staging check NOT POSSIBLE in one run:** Investigated against the real deployment and the blocker is narrower and harder than it looked. The staff half is solved — the `trustops` persona signs in to `staging-ops.komtru.com` with a sealed authenticator and holds `DISPUTE_REVIEWER`, and F-052 drives that session end to end — but the dispute queue is empty and stays empty, because a dispute reaches it only when its evidence window closes ("A dispute appears here when its evidence window closes"). Funding is possible: staging holds Paystack **test** keys, so the checkout can be driven with a test card. The window cannot be waited out: `disputes.evidence_window_days` is an INTEGER with `min: 1` and `evidenceDeadline` takes whole days, so the shortest window the platform can be configured to is **24 hours**. A one-shot walk is therefore impossible, and writing the dispute straight into the database would make the check a lie about the very thing it checks. **What would unblock it:** a two-phase check — a `stage` run that funds and disputes a trade, and a `decide` run a day later that finds it in the queue. That is a harness change, not a walk, and it is an owner's call whether it is worth it.
- **Progress note (2026-11-29):** Merged to `staging` (`741af062`, no migration). A decision now settles escrow in its own transaction (DISPUTE_SPLIT journal, buyer refund row, `RESOLVE_DISPUTE` on the trade); before this, nothing moved the money. OP-20–OP-22 in the operations app, visual check 3.5–4.5% (`docs/ui-review/T-143/`). Appeal overturn is refused (409) pending the owner. Integration tests of the money path run on CI only; not yet clicked against a real backend.
- **Depends on:** F-032
- **MVP:** yes
- **Note:** Kept in the Issues journey, not the console journey: a dispute is one journey with two ends, and shipping the buyer's side without the staff decision screen would repeat exactly the mistake this re-plan corrects.

#### F-036 — Return custody at a Park hub

- **Journey:** Issues & resolution
- **Actor:** buyer, Park agent
- **Absorbs:** T-201 (todo)
- **Backend scope:** Park custody applied to returns, via F-061 and F-062 (no new backend of its own).
- **Frontend scope:** Track D — Return custody, RX-16, RX-17 (consumer) and RX-20, RX-21 (Park agent). _4 v2 screens._
- **Status:** Not started
- **Depends on:** F-033, F-061, F-062
- **MVP:** yes
- **Note:** **Brought into the MVP 2026-11-19 by the owner**, with Park, logistics and the core TrustOps console.

### Journey: Complete & grow

#### F-037 — Get paid out

- **Journey:** Complete & grow
- **Actor:** seller
- **Absorbs:** T-073 (done), T-124 (done)
- **Backend scope:** Payout accounts, preferences and payouts against the ledger (T-073).
- **Frontend scope:** Seller Payouts (AB5, AB6, WF1, PR1) and the seller money tab (Seller-6). _5 v2 screens._
- **Status:** Done
- **Depends on:** none
- **MVP:** yes
- **Progress note (2026-11-11):** T-073 (backend) merged; next: T-124 Seller Payouts UI (AB5, AB6, WF1, PR1, Seller-6) over the merged `/me/payout-accounts` and `/me/payouts` routes.
- **Progress note (2026-11-11, later):** T-124 UI merged to `main`. Both layers are built, but the feature stays `Backend done, UI outstanding` because no user can reach the screens yet: the Account Payouts row needs `viewer.hasSold`, and `resolveViewer` still returns the anonymous viewer. Next: fill the viewer seam (owner answered yes on 2026-11-12: `resolveViewer` returns the signed-in viewer with `hasSold`), then mark Done. Resume as in-flight work.
- **Progress note (2026-11-13):** Viewer seam filled and merged: `resolveViewer` reads `hasSold` and `certifiedMerchant` from the sealed session hint (backend `GET /me/viewer`), so a signed-in seller reaches `/account/payouts` from Account. `parkAgent` stays `'none'` until T-091. Feature Done.

#### F-038 — Leave a review

- **Journey:** Complete & grow
- **Actor:** buyer, seller
- **Absorbs:** T-127 (done)
- **Backend scope:** Served by F-016 — already built. T-102 shipped the rating window, `POST /trades/:id/rate` and `POST /ratings/:id/respond`.
- **Frontend scope:** Leave a Review (AC5, SR1, SR2). _3 v2 screens._
- **Status:** Done
- **Progress note (2026-12-07), local check — DONE:** `pnpm local-check --feature F-038` passes **195/195** (`docs/local-check/F-038/result.md`, commit `72290089`). This is the run the 2026-12-04 note said was missing, and it could only ever be local: nothing on the deployment can fund a trade, so nothing there can complete one, so `canRate` is false for every account on staging and the review screens are unreachable by design. The walk funds a trade (the whole of F-024), the seller hands it over, the buyer confirms arrival and releases the payment behind Z5's acknowledgement — which is what completes it — and the platform then **asks, unprompted**, on the buyer's notifications. DX-31 offers the review, AC5 posts five stars and a comment, the offer is gone when the same screen is opened again, and the seller rates the buyer and posts the one public response carrying the buyer's own words. That is FEATURE_MAP's own wording of Done for this feature, walked. **It found a defect that made the feature's success state unreachable and fixed it:** posting invalidates `GET /trades/:id/rating`, `canRate` flips, and `Offer` swapped the form for the already-rated screen — unmounting the state holding "this person just posted", so a buyer who had written a review was shown _"You have already reviewed this trade"_, a refusal, instead of "Review posted". The same on "Rating posted" and SR2's "Response posted". Fifteen existing tests stayed green through it because the fixture answered the same rating read before and after the post; two added tests make the read change as the server does, confirmed red first. **Also found, and NOT fixed:** Hand Over says the waybill receipt photo is attached before the platform can use it — the 202-and-a-worker race F-061 recorded on proof capture, found again on a second screen; the walk waits it out and the finding is in the record. **Still not proven:** the three deviations parked in the run log (the five-star control against a reference drawing three buckets, SR1's absent "what went well" tags, and the reference's "can't be edited after 24 hours" promise no route can keep), and that the DEPLOYED app does this — a local check closes a feature, a staging check clears a release.
- **Progress note (2026-12-04):** Built end to end and merged the same day it entered the MVP. No migration — `reputation` shipped in `0060`, so `0063` is still free. One backend addition, and it was genuinely missing: `GET /trades/:id/rating` (CONSUMER) answers whether this party may still rate and when the window shuts, because without it the entry point could only be drawn by computing the window on the device, which T-127 forbids. Everything else is T-102's and untouched. **Reachable, which was the owner's actual ask:** three entry points — DX-31's block that used to read "Reviews aren't open yet", the trade workspace, and the notification's deep link — all drawn from one pure `reviewInvite()` that returns nothing unless the server says `canRate`, so the offer disappears on already-rated, window-closed and not-finished, and nothing is drawn while the read is in flight or failed. There is no date arithmetic anywhere on the client. **And the platform now asks**: `trades.rating.invited` fires on trade completion, in each side's own words, in-app and push but deliberately no email (`tradeCatalogue.ts`'s rule is email only where money moved or a clock is running, and staging sends real mail) — its idempotency holds at two independent layers and a trade provably cannot complete twice. **A review raised 1 must-fix and 7 should-fix items, all addressed.** The must-fix is worth recording: a double-submit was answered "The terms changed while you were looking" instead of "You have already rated this trade", and the test that proved otherwise used a fixture shaped as the API cannot send one — the server's title in the `detail` slot — so nothing would have gone red. Fixed in both layers and the fixture corrected, confirmed red against the old code first. A second finding was F-061's shape caught early: the new route's scope was right but unasserted, so flipping it to `PUBLIC` would have handed the other party's name and comment to anyone with a trade uuid while the suite stayed green. Visual check AC5 14.23%, SR1 15.91%, SR2 15.52% (`docs/ui-review/T-127/`). **Not proven:** nothing has run against the deployed app — no real completion firing a real notification that a real person opens and rates from — which needs this deploy. **Three deviations are the owner's**, all parked in the run log: the five-star control against a reference that draws three buckets, SR1's absent "what went well" tags, and the reference's "can't be edited after 24 hours" promise, which no route in the platform can keep.
- **Depends on:** F-016
- **MVP:** yes
- **Note:** **Brought into the MVP 2026-12-04 by the owner.** The engine is already on staging and proven: F-016's staging check passed with a buyer reading a seller's reviews on the Trust Passport. Three things are missing, and all three are what make it a step rather than an endpoint. The screens. The `api-client` bindings — `packages/api-client/src/reputation.ts` binds the passport reads, block and report, and neither write endpoint. And the prompt: no notify template mentions a rating, so nobody is ever asked. **Not Done until a buyer who has just completed a trade is asked to rate the seller and can do it from the trade itself**, and the seller can answer. F-037 is the precedent to avoid — both layers were built and merged and the feature still was not Done, because no user could reach the screens.

#### F-039 — Seller insights, reporting and referrals

- **Journey:** Complete & grow
- **Actor:** seller
- **Absorbs:** T-105 (todo), T-125 (todo), T-106 (todo)
- **Backend scope:** Reporting, analytics and seller insights (M16) and referral and growth (M18) (T-105, T-106).
- **Frontend scope:** Seller Insights & Analytics (AN1) and its desktop frame (DX-33). _2 v2 screens._
- **Status:** Not started
- **Depends on:** F-016, F-052
- **MVP:** yes
- **Note:** Moved into the MVP by the owner on 2027-01-01. T-106 referral has no screen anywhere in v2 — see Gaps found.

### Journey: Sell on Komtru

#### F-040 — Apply for merchant certification and have it reviewed

- **Journey:** Sell on Komtru
- **Actor:** merchant, staff/TrustOps
- **Absorbs:** T-055 (todo), T-051 (done), T-121 (todo), T-154 (done)
- **Backend scope:** Merchant applications and certification; business verification with bank name-match, address and social proof. Business verification already built (T-051); certification outstanding (T-055).
- **Frontend scope:** Merchant verification (SO1–SO5), business verification result (BVR1), the account's merchant verification tab (M2), and the TrustOps review screen OP-61. _8 v2 screens._
- **Status:** Done
- **Progress note (2026-12-08):** **The local end-to-end walk passes, 79/79**, twice, with a full fixture reset between the two runs — `docs/local-check/F-040/result.md`. An account that had never applied walked SO1 to SO4, a reviewer holding KYC_ANALYST found it in the real queue, took the case and approved it with a reason and a cited policy, and the applicant's own SO5 then said "You're a verified merchant". Confirmed in Postgres independently of the screens: the application reads APPROVED with its four events in order (DRAFT → SUBMITTED → IN_REVIEW → APPROVED, the last two by STAFF and carrying the reason and the policy), three documents, one badge, and the MERCHANT capability ACTIVE. This is the first time anything in the repo has driven a merchant APPLICATION rather than writing its end state.
- **Progress note (2026-12-08), the owner's ruling:** the walk first landed as **Built, check passed**, because one step of it is not driven by the walk and a strict reading of Done says that holds a feature back. **The owner moved it to Done the same day**, and the reasoning is recorded here so nobody re-opens it from the note below: the thing standing in the way is a setting on a third party's account, not a line of Komtru's code or a screen a user cannot reach. **The open risk, which Done does not close:** `verifyPayoutAccount` resolves the account name, then calls `createTransferRecipient`, which Paystack answers **403** — "Sorry, We can't make the transfer to this recipient at the moment" — for 0000000000/057, 0000000000/044 and every other test pair tried directly against the API with this key, outside the app. Where that is true the account stays PENDING_VERIFICATION, SO4 draws "Checking with your bank" and never leaves it, and no merchant application can be sent at all. It is a Paystack business setting — transfers are not enabled behind this test key — and it stops **F-037** dead locally as well. **It would stop F-040 dead on any deployment whose Paystack business is in the same state, so confirm transfers are enabled on the staging and production businesses before release.** The walk steps around it the narrowest way there is: the seeder adds the account through the platform's own `POST /v1/me/payout-accounts` (so the encryption, the HMAC, the mask and the bank-code check are all the platform's) and writes ONLY the three columns the refused call would have filled.
- **Progress note (2026-12-08), on the T-055 name-match claim:** the 2026-11-28 note below says the bank name-match criterion is "unsigned (SO4 shows the banner but nothing checks the name)". **That is no longer true and should not be carried forward.** `verifyPayoutAccount` reads `readNameMatch` before it creates a recipient and FAILS the account with "The name on this account does not match your verified business name." on a MISMATCH. What is true, and narrower, is that the rule needs a verdict on record to act on: a first-time applicant has none, so the account is accepted on the provider's resolution alone — which is the owner's own decision 3, not a gap. SO4's sentence is still stronger than the rule for exactly the people most likely to read it.
- **Progress note (2026-11-28):** The scored visual check has now run on all seven screens through the platform stand-in (SO1 11.4%, SO2 13.6%, SO3 14.1%, SO4 12.9%, SO5 13.8%, M2 5.6%, BVR1 15.0%). Every screen rendered. Most of the difference is the shared `ScreenHeader` offset and the app shell. Three real layout deviations were fixed: two category columns on SO2, one compact upload box per document on SO3, and plain inputs for the CAC and account numbers. Records are in `docs/ui-review/T-121/`, merged in `aa2b66cc`. **Superseded in part:** the "bank name-match is unsigned" claim is retracted above.
- **Progress note (2026-11-19):** Merged to `staging`. T-055 and T-154 landed earlier; **T-121 is now built and merged** — all 7 screens, reframed as merchant verification per the owner (see T-121). The no-entry-point blocker is closed: Account › Verification reaches the flow in every state. **Not Done:** `pnpm visual-check` has never passed on these screens, so the epic 13 bar is unmet. Still open: the T-055 bank name-match criterion (unsigned off since 2026-11-15, SO4 shows the reference banner while enforcing nothing), no read-only view of an application in review, and the per-trade cap the copy alludes to is answered but unbuilt. See `docs/manager/RUN_LOG.md`.
- **Depends on:** F-037
- **MVP:** yes
- **Note:** Applicant and reviewer in one feature on purpose: a certification no one can approve is not a feature.

#### F-041 — List items and manage stock

- **Journey:** Sell on Komtru
- **Actor:** merchant
- **Absorbs:** T-056 (done), T-122 (done)
- **Backend scope:** Listing lifecycle, media and stock; optional listing association on trades; business verification required to publish; funding-time reservation with cancellation/refund release.
- **Frontend scope:** Shop and listings (Seller-1, Seller-4, Seller-5) and Edit Listing & Manage Stock (EL1, EL2). _5 v2 screens._
- **Status:** Done
- **Depends on:** F-040
- **MVP:** yes
- **Progress note:** Publish and republish require BUSINESS_VERIFIED across categories. Listing-originated trades store a nullable listing ID; funding reserves one tracked unit transactionally, full refunds release it once, and stock exhaustion at funding follows T-072's held-for-review/no-auto-refund rule. Focused backend, API-contract and UI tests pass; UI typecheck/lint and Seller-1/Seller-4 visual checks pass with deviations recorded under `docs/ui-review/T-122/`.
- **Note:** **Moved into the MVP by the owner on 2027-01-01.** The earlier cut of 2026-11-15 and
  withdrawal of 2026-11-20 are superseded. Party-to-party trades remain available; a trade
  started from a listing carries that listing's ID. F-017 already proved multi-item ordering is
  separate from this single-item listing flow. Merchant status lifts the selling limit (F-082).

#### F-042 — Shop settings and catalogue import

- **Journey:** Sell on Komtru
- **Actor:** merchant
- **Absorbs:** T-202 (todo)
- **Backend scope:** Served by F-040 and F-041.
- **Frontend scope:** Supporting · Shop settings (SP-M25–SP-M29) and Catalogue import (SP-M34–SP-M36). _8 v2 screens._
- **Status:** Not started
- **Depends on:** F-041
- **MVP:** yes
- **Note:** **Moved into the MVP by the owner on 2027-01-01.** The earlier deferral of 2026-11-15
  and withdrawal of 2026-11-20 are superseded. Catalogue import is bulk listing creation,
  and a shop with no listings is the seller profile F-016 already draws.

#### F-043 — Customers, tax documents and badges

- **Journey:** Sell on Komtru
- **Actor:** merchant
- **Absorbs:** T-203 (todo)
- **Backend scope:** Served by F-016, F-039 and F-041.
- **Frontend scope:** Supporting · Customers (SP-M37, SP-M38) and Tax & badges (SP-M39–SP-M42). _6 v2 screens._
- **Status:** Not started
- **Depends on:** F-016, F-039, F-041
- **MVP:** yes
- **Note:** Moved into the MVP by the owner on 2027-01-01. Tax documents and the merchant badge
  are part of the MVP; customers are grouped with the storefront managed through F-041.

### Journey: Account, trust & support

#### F-044 — Account basics, addresses, documents and system states

- **Journey:** Account, trust & support
- **Actor:** buyer, seller
- **Absorbs:** T-042 (done), T-046 (done), T-204 (done)
- **Backend scope:** Saved delivery addresses and the location catalog of states, cities and city requests. Already built (T-042, T-046).
- **Frontend scope:** Supporting · Account & settings address screens (SP-M01, SP-M02, SP-M33), Money & documents (SP-M11–SP-M13) and System states (SP-M14–SP-M19). _12 v2 screens._
- **Status:** Done
- **Depends on:** F-030, F-046
- **MVP:** yes
- **Note:** Closed 2026-11-17, built ahead of its F-030 and F-046 parents on the owner's call, extending the account shell from F-037 and F-045 rather than waiting. **SP-M15 (Update required) is wired but NOT LIVE** — it fires only on a 426 carrying problem code `UPGRADE_REQUIRED`, and the backend has no minimum-version concept, so nothing emits it; see `docs/ui-review/T-204/SP-M15.md`. Money and documents are bounded by what the ledger records: SP-M11 prints from the browser (no PDF service, no stated retention), SP-M13 is CSV over payouts and refunds only (no route lists a buyer's payments), and SP-M12 drops the reference's delivery promises. Display preferences (SP-M33) are device-only, in localStorage, applied before first paint by an inline script so accessibility settings do not flash their defaults. Three "ui-kit only" deviations are recorded in `docs/ui-review/T-204/README.md`. Tracked follow-ups: the 503 strip flaps when unrelated queries succeed, SP-M16 does not cover a cold return with a lapsed cookie, an inactive saved city blocks unrelated edits, `/status` has an offline-after-load gap, and the trade action screens keep their own 404 panel instead of SP-M19.

#### F-045 — Verify yourself, and close or recover an account

- **Journey:** Account, trust & support
- **Actor:** buyer, seller
- **Absorbs:** T-039 (done), T-050 (done), T-205 (done)
- **Backend scope:** Verification core (NIN/BVN, liveness, levels) and account lifecycle, recovery and NDPA hooks. Already built (T-050, T-039). A phone-number change flow was added on 2026-11-17 (see the note).
- **Frontend scope:** Account security and lifecycle: MFA setup (AS1, AS2, TF1, TF2), verification (VF1), close account (CA1, CA2) and Supporting · Account & settings SP-M03–SP-M05. _10 v2 screens._
- **Status:** Done
- **Depends on:** F-046
- **MVP:** yes
- **Note:** Closed 2026-11-17, built ahead of its F-046 parent on the owner's call: the account shell from F-037's payouts UI was extended rather than waiting for trust history. SP-M05 needed a backend that did not exist, so the owner asked for it and the feature grew a three-step change-number flow (`POST /me/phone/change`, `/confirm-current`, `/confirm-new`) with migration 0052 (`user_phones.change_state`, two partial unique indexes, two checks). That new code was reviewed twice on opus, which reproduced two working exploits against a live database — a concurrent-start race that bound a phone number the caller never proved, and an alarm redirect that sent the "your number was changed" SMS to the attacker. Both are closed and re-verified by probe: the invariant is now a database constraint, starting a change needs step-up (any factor, the owner's call), SMS factors are revoked rather than moved on a change, the OTP send budget is keyed per number so toll fraud is capped globally, and a 15-minute cooldown after a completed change stops the alarm being chained away. Declined by the owner: revoking other sessions on a change. Not done: no middleware redirects a suspended account to AS1/AS2, and there is no SMS second-method setup UI.
- **Progress note (2026-11-19):** Youverify wired as the first real KYC provider, on branch `f-045-youverify-kyc` (design: `docs/superpowers/specs/2026-11-19-youverify-kyc-design.md`). **The feature's name was overstated until now:** both backend tickets were Done, yet no user could start an identity check — VF1's submission forms render only inside a rejection branch, so a first-time user saw "Nothing to fix" and no control. That entry point now exists. **Live:** NIN and BVN against `api.sandbox.youverify.co`, verified against the real sandbox. **Built but unproven:** liveness through Youverify's browser SDK, resolved by a signed webhook at `POST /v1/webhooks/youverify` with a full delivery lifecycle (migration 0056) — no real delivery has ever been received, so the payload shape in `resolve-liveness.job.ts` is a guess that fails closed. **Blocked on account entitlements:** CAC answers 403 on both company endpoints and the bank name-match path is unknown (four candidates 404), so those two adapter methods refuse by name; liveness entitlement is unconfirmed. **Not deployed:** `TRUST_KYC_PROVIDER` stays `FAKE` everywhere, because flipping it would hard-fail the live `/verification/bank-account` route. Also fixed in passing: `normaliseRcNumber` stripped the CAC entity prefix, collapsing `RC1487322`, `BN1487322` and `LLP1487322` onto one §7 duplicate key — and Youverify rejects the stripped form outright. Status stays **Done** on the strength of the 2026-11-17 scope; the identity half is not yet real in any deployed environment.
- **Progress note (2026-11-19, later):** Youverify is now **live on staging** — `TRUST_KYC_PROVIDER=YOUVERIFY` against `api.sandbox.youverify.co`, with the webhook answering 200 at `https://staging-api.komtru.com/v1/webhooks/youverify`. Getting there exposed that the staging host had been deploying `main`, not `staging` (`REPO_REF` pinned in `/srv/komtru/deploy.conf`); corrected, so the box now runs `staging`. Two defects found by using it, both fixed on `f-045-liveness-abandon-and-vf1-wide`: closing the SDK without finishing left the request at `PROVIDER_PENDING` for the full 24h TTL, with VF1 stuck on "We're checking" and no control to press — there is now `POST /verification/liveness/session/:requestId/abandon`, landing in `EXPIRED` with a new `ABANDONED` reason that the status endpoint keeps out of `rejections` so the start control returns at once; and the failed-liveness retry offered the old photo-upload form, which could never produce the signed webhook a verdict arrives on, so it now reopens the SDK. The upload path (`ResubmitSelfie`) is gone from VF1; the `/verification/liveness` route itself is untouched. VF1 also gained the house wide-screen treatment (`md:760`, two columns at `lg`) — a recorded deviation, since `SCREEN_INDEX.md` draws it mobile-only. **Still unproven:** no real liveness webhook has been received, so `resolve-liveness.job.ts`'s payload shape remains a guess, and liveness entitlement on the Youverify account is still unconfirmed.

#### F-046 — Trust history, account and notification settings

- **Journey:** Account, trust & support
- **Actor:** buyer, seller
- **Absorbs:** T-126 (todo)
- **Backend scope:** Served by F-007, F-016 and F-045.
- **Frontend scope:** Trust History · Account · Notifications (M1, M3, J1–J4, LS1), notification preferences (NP1) and the account tabs (Customer-10, Seller-10). _10 v2 screens._
- **Status:** Done
- **Progress note (2026-12-07), local check:** `pnpm local-check --feature F-046` passes 30/30 (`docs/local-check/F-046/result.md`). **NP1 was the last hole, and it was a real one:** `GET`/`PUT /notification-preferences` have been on the platform since M11 §4.4, the Account rail has carried a "Notifications" row since the shell was built, and that row opened a 404 — so every account on Komtru has run on the delivery defaults with no way to change one. This cycle built the device half (`api-client` bindings and hooks, `src/account/notifications/`, the page route) and walked it: the matrix loads, marketing email is turned off, the save is confirmed, and then the walk LEAVES THE SCREEN AND COMES BACK, where the switch is still off. That last part is the feature — a screen can move a switch and say "Saved" having told the platform nothing, which is exactly the condition F-035 found its decision route in. The database afterwards holds exactly one row (`MARKETING/EMAIL`, opted out), which also proves the save sends only the pairs that moved rather than overwriting all thirty. The two deliberate absences are asserted too: `SECURITY` is stated in prose rather than drawn as a switch that cannot move (M11 D2 makes it bypass preferences entirely), and there is no `IN_APP` row, because that is the durable record the bell reads. **The rest of the scope was already standing and proven elsewhere:** Trust History is walked by F-016's local check (Customer-6), and Display, Privacy, Security, Statements, Refunds, Addresses and Handle are each another feature's screen and another feature's record. **What nothing proves yet:** that a notification is then actually WITHHELD — that is the pipeline's half, and reading what was and was not sent needs an inbox this machine does not have (`MAILJET_SANDBOX=true`). A staging run is what would close that.
- **Harness note:** the walk vocabulary gained `expectSwitch` for this feature. A settings screen is the one place where "the control is on the screen" proves nothing — what a person came to check is which way it is set, and a ui-kit `Toggle` is a `role="switch"` button whose whole state is in `aria-checked`, with no text for `expectText` to find. It refuses rather than passes when the attribute is missing.
- **Depends on:** F-016
- **MVP:** yes

#### F-047 — Message the other party

- **Journey:** Account, trust & support
- **Actor:** buyer, seller
- **Absorbs:** T-108 (todo), T-128 (todo)
- **Backend scope:** Trade messaging over the F-007 socket gateway (T-108).
- **Frontend scope:** Messaging Inbox (AC7, MC1) and the message tabs (Customer-9, Seller-9). _4 v2 screens._
- **Status:** Not started
- **Depends on:** none
- **MVP:** yes
- **Note:** Moved into the MVP by the owner on 2027-01-01.

#### F-048 — Raise and resolve a support ticket

- **Journey:** Account, trust & support
- **Actor:** buyer, seller, staff/TrustOps
- **Absorbs:** T-100 (todo), T-129 (todo), T-151 (todo)
- **Backend scope:** Support tickets (M10) (T-100).
- **Frontend scope:** Help & Support (L1), Supporting · Help & contact (SP-M06–SP-M09) and the TrustOps customer-success queue (OP-41–OP-43). _8 v2 screens._
- **Status:** Not started
- **Depends on:** none
- **MVP:** yes
- **Note:** Moved into the MVP by the owner on 2027-01-01. Grouped end to end so the console side never ships ahead of the customer side again.

### Journey: TrustOps console

#### F-049 — Staff sign-in, console shell and roles

- **Journey:** TrustOps console
- **Actor:** staff/TrustOps
- **Absorbs:** T-037 (done), T-038 (done), T-140 (done)
- **Backend scope:** RBAC catalog, staff login, admin endpoints and staff invitations. Already built (T-037, T-038).
- **Frontend scope:** Console scaffold, permission-filtered sidebar and staff auth; TrustOps · 09 team screens OP-28 and OP-33. Built (T-140). _2 v2 screens._
- **Status:** Done
- **Depends on:** none
- **MVP:** yes
- **Note:** Genuinely Done. Note T-140's recorded follow-ups: `GET /admin/me` and staff-scoped MFA routes.

#### F-050 — Work queue and the universal case

- **Journey:** TrustOps console
- **Actor:** staff/TrustOps
- **Absorbs:** T-107 (done), T-141 (done)
- **Backend scope:** Universal case model, work queue and rule-based advisory. Already built (T-107).
- **Frontend scope:** Work queue and universal case: TrustOps · 01 Orient (OP-01–OP-04), the case views OP-12 and OP-19, and the mobile check-in P1. Built (T-141). _7 v2 screens._
- **Status:** Done
- **Depends on:** none
- **MVP:** yes

#### F-051 — Review identity and KYC

- **Journey:** TrustOps console
- **Actor:** staff/TrustOps
- **Absorbs:** T-052 (done), T-144 (done)
- **Backend scope:** Duplicate identity detection and the KYC review queue. Already built (T-052).
- **Frontend scope:** TrustOps · 02 · People & network identity review, OP-05 and OP-06. _2 v2 screens._
- **Status:** Done
- **Depends on:** none
- **MVP:** yes

#### F-052 — Fraud signals and restrictions

- **Journey:** TrustOps console
- **Actor:** staff/TrustOps
- **Absorbs:** T-101 (todo), T-145 (todo)
- **Backend scope:** Risk and fraud (M13): signals, scores and restrictions (T-101).
- **Frontend scope:** TrustOps · 06 · Risk (OP-17, OP-18) and · 14 · Risk & compliance (OP-44, OP-45). _4 v2 screens._
- **Status:** Built, check passed
- **Progress note (2026-12-04), staging check:** `pnpm staging-check --feature F-052` passes **75/75 steps** against `https://staging-ops.komtru.com` and `https://staging.komtru.com` together (`docs/staging-check/F-052/result.md`). Proven end to end, with a staff session on the console and a consumer session on the app at the same time: a reviewer opens a review on a named person, takes the case, pauses their trading for the single-reviewer limit of 24 hours with a reason saved to the Trust Trail, and the buyer is then actually stopped — a proposal they have filled in completely is refused on Send. The clean-up proves the other half: the hold is lifted, the same proposal goes through on the retry, the trade is withdrawn and the case is cleared, so staging is handed back as it was found. **Not proven, so this is not Done:** nothing here comes from a rule firing — the review is opened by hand, and only one rule (payment-decline velocity) is seeded; a FULL_FREEZE and its second approver cannot be walked with one staff persona; OP-44 and OP-45 (compliance, watchlists) are untouched. **Findings are in the record** — five of them, including that a paused buyer is told only "Please contact support and we will help.", that nothing warns them until the last button, and that a fraud analyst has no way to look a person up.
- **Progress note (2026-11-29):** Merged to `staging` (`ca80f53b`, migration `0061_risk_schema`, `migration:safety` clean). New `risk` module (signals from existing events, rules as data, restrictions enforced on trades and payouts through ports, FRAUD review cases, watchlists) and OP-17, OP-18, OP-44, OP-45 in the operations app; visual check 2.8–4.1% (`docs/ui-review/T-145/`). Only the one documented rule (payment-decline velocity) is seeded; other thresholds await the owner. Risk integration tests run on CI only. Owner questions in RUN_LOG 2026-11-29.
- **Depends on:** none
- **MVP:** yes
- **Note:** **Brought into the MVP 2026-11-19 by the owner**, with Park, logistics and the core TrustOps console.

#### F-053 — Settlement operations, chargebacks and reconciliation

- **Journey:** TrustOps console
- **Actor:** staff/TrustOps
- **Absorbs:** T-076 (todo), T-146 (todo)
- **Backend scope:** Chargebacks, reconciliation and settlement operations (T-076).
- **Frontend scope:** TrustOps · 04 and · 10 money operations (OP-13, OP-14, OP-34, OP-35) and the fulfilment exception OP-50. _5 v2 screens._
- **Status:** Not started
- **Depends on:** F-030
- **MVP:** yes
- **Note:** **Brought into the MVP 2026-11-19 by the owner**, with Park, logistics and the core TrustOps console. Reconciliation is infrastructure with a console surface; it is in the console journey rather than a money journey because no buyer or seller ever sees it.

#### F-054 — Directory, roles, approvals and impersonation

- **Journey:** TrustOps console
- **Actor:** staff/TrustOps
- **Absorbs:** T-103 (done), T-150 (todo)
- **Backend scope:** Administration: impersonation and the admin action log (M14) (T-103). Already built — T-103 merged before this feature was picked up, and the feature map read `Not started` over a merged backend until 2026-12-08.
- **Frontend scope:** TrustOps · 09 · Team & access (OP-26, OP-27, OP-29–OP-32) and the directory search OP-25. _7 v2 screens._
- **Status:** Built, awaiting check
- **Progress note (2026-12-08):** Merged to `staging` (`c21efb15`, **no backend change and no migration** — T-103 was already in). Six of the seven screens are wired to real routes: the account directory, a person page with an audited PII reveal, role grant and revoke, impersonation start and stop, the staff invite form, onboarding progress, roles and privileges, and approvals with the two-person rule. **Not Done, and the gaps are structural rather than unfinished UI:** the platform has no tier model, no roster route (nothing lists who holds a role, or a person's roles and last-active time — the permission `role.view` exists but no route uses it), and no access-review campaigns, so **OP-32 ships as an honest "not available" screen** and OP-25's tier grid, OP-26's role chips, OP-29's six setup steps, three OP-27 form fields and OP-31's privilege editing and money limits are not drawn. Each absence was verified route by route against the backend, not assumed. **Finding parked for the owner:** `approvalListResponse` carries no payload, so a role-grant approver sees a truncated id and free text but not which role they are approving — a T-103 gap that weakens the two-person rule. Visual check 3.09–4.66% (`docs/ui-review/T-150/`); the walks reach default states only, so the approval banner and the whole person page are covered by tests and not by images.
- **Depends on:** none
- **MVP:** yes
- **Note:** **Brought into the MVP 2026-11-19 by the owner**, with Park, logistics and the core TrustOps console.

#### F-055 — Audit, compliance and the trust trail

- **Journey:** TrustOps console
- **Actor:** staff/TrustOps
- **Absorbs:** T-104 (todo), T-152 (todo)
- **Backend scope:** Audit and compliance (M15): the trust trail and retention (T-104).
- **Frontend scope:** TrustOps · 08 search & audit (OP-23, OP-24), · 11 audit & assurance (OP-36, OP-37), · 12 OP-40 and · 15 OP-52. _6 v2 screens._
- **Status:** Not started
- **Depends on:** F-054
- **MVP:** yes
- **Note:** **Brought into the MVP 2026-11-19 by the owner**, with Park, logistics and the core TrustOps console.

#### F-056 — Console overview, configuration, reporting and the location catalog

- **Journey:** TrustOps console
- **Actor:** staff/TrustOps
- **Absorbs:** T-153 (todo), T-155 (todo)
- **Backend scope:** Served by F-006 (configuration) and F-039 (analytics); location catalog management endpoints already exist in F-044.
- **Frontend scope:** TrustOps · 12 rules (OP-38, OP-39), · 15 OP-49, · 21 insight & reporting (OP-65, OP-66), · 22 partners & configuration (OP-70, OP-71), plus location catalog management — which has no v2 screen (see Gaps found). _7 v2 screens._
- **Status:** Not started
- **Depends on:** F-039
- **MVP:** no
- **Note:** Deferred.

#### F-057 — TrustOps: operations control, knowledge, quality and governance

- **Journey:** TrustOps console
- **Actor:** staff/TrustOps
- **Absorbs:** T-215 (todo), T-216 (todo)
- **Backend scope:** Served by F-052 and F-055.
- **Frontend scope:** TrustOps · 15 · Operations control (OP-46–OP-48), · 17 · Knowledge & quality (OP-53, OP-54) and · 18 · Governance (OP-55–OP-58). _9 v2 screens._
- **Status:** Not started
- **Depends on:** F-052, F-055
- **MVP:** no
- **Note:** Deferred. Two v2 tickets merged: nine screens is one cycle.

#### F-058 — TrustOps: treasury, communications and field audits

- **Journey:** TrustOps console
- **Actor:** staff/TrustOps
- **Absorbs:** T-217 (todo), T-218 (todo)
- **Backend scope:** Served by F-053 and F-055.
- **Frontend scope:** TrustOps · 20 · Communications & treasury (OP-62–OP-64) and · 23 · Field audits (AU-1–AU-4, OP-72). _8 v2 screens._
- **Status:** Not started
- **Depends on:** F-053, F-055, F-064
- **MVP:** no
- **Note:** Deferred.

#### F-059 — TrustOps: people development and the TrustOps tablet

- **Journey:** TrustOps console
- **Actor:** staff/TrustOps
- **Absorbs:** T-219 (todo), T-220 (todo)
- **Backend scope:** Served by F-049.
- **Frontend scope:** TrustOps · 24 · People development (OP-73–OP-75) and · 25 · Tablet (OP-T1–OP-T6). _9 v2 screens._
- **Status:** Not started
- **Depends on:** F-021, F-035, F-054, F-060
- **MVP:** no
- **Note:** Deferred.

### Journey: Park network

#### F-060 — Apply to run a Park hub and have it approved

- **Journey:** Park network
- **Actor:** Park agent, staff/TrustOps
- **Absorbs:** T-090 (done), T-091 (partial: hub staff invites and release-right approval not built), T-130 (done), T-147 (partial: the geo.manage inline "Add city" is not built)
- **Backend scope:** Park schema, and hub onboarding, activation and lifecycle (T-090, T-091).
- **Frontend scope:** Park Hub Registration & Onboarding (PH1–PH6), the TrustOps-owned lifecycle screens PA7, PA8, and the TrustOps Park applications queue (OP-07–OP-09). _11 v2 screens._
- **Status:** Done
- **Local check (2026-12-05): PASS, 111/111** (`docs/local-check/F-060/result.md`). The TrustOps half the staging check could not reach. An identity-verified applicant went through PH1–PH5 and **submitted**; `trustops`, holding `PARK_OPERATIONS`, took it off the OP-07 queue, opened OP-08, read `Identity verified (level 2)` / `1 file submitted · not yet confirmed` / `No hub at this address`, opened the authorization image, confirmed it, approved with a reason and a policy, and the hub appeared on TO-PA3 as `PRIMARY_AGENT` with all four rights and `Activated`; the applicant's PA7 then read “Approved / Your hub is live”. Confirmed in Postgres: application APPROVED, hub ACTIVE+OPEN, an `ACTIVATED` hub event, the case CLOSED. **Not proven:** nothing on the deployment, and T-091's hub staff invites and release-right approval are not built and were not walked.
- **Progress note (2026-12-04), staging check:** `pnpm staging-check --feature F-060` passes **61/61 steps** against `https://staging.komtru.com` (`docs/staging-check/F-060/result.md`), and the status deliberately does **not** advance, because only the applicant half was reachable. Proven against the real backend: a person finds the Park Agent row on Account and opens the application; PH1 saves the terminal, the catalogue state and city and a phone, and the platform keeps it; PH2 records a real file upload as a government-issued ID; PH3's mandatory authorization gate is satisfied by a second upload; PH4 collects no bank or payout detail at all (design C23); PH5 reads every saved fact back with no empty row and offers "Submit for review"; PA7 then reports the draft honestly as not yet sent. Re-ran three times against the same draft, so it is repeatable. **Not proven, and this is why it is not Done:** (1) **submit itself**, held back on purpose — there is no applicant route that withdraws or deletes an application (`park/http/routes.ts` offers only `GET`/`PUT /park/applications/me`, `submit` and `resubmit`), and after submit PH1–PH5 all read "This application can't be edited right now", so one press would wedge this walk permanently for every later deploy with no staff persona able to undo it; (2) **the whole TrustOps half** (OP-07, OP-08, TO-PA3) — the console gates reads on `park.view` and decisions on `park.manage`, both held only by `SUPER_ADMIN`, `OPERATIONS_ADMIN` and `PARK_OPERATIONS`, and the staging-check staff persona holds `DISPUTE_REVIEWER` and `FRAUD_ANALYST`, so OP-07 would draw "Park applications are not part of your role"; (3) **activation would be refused even with that role**, because `unresolvedChecks` pushes an `IDENTITY` check while `users.verification_level` is under `IDENTITY_VERIFIED_LEVEL` (2) and the provisioner pins every persona at `CONTACT_VERIFIED` (1). Both unblocking steps are owner decisions, parked in the run log. **Left on staging:** one DRAFT application on the buyer persona with two private placeholder documents; nothing reached the TrustOps queue, no case and no hub. **Found:** PH1's "Motor park" is free text, so the duplicate-hub guard (operator, branch and address) is only as good as two agents' spelling of the same terminal — the city beneath it is a catalogue.
- **Progress note (2026-12-03):** Built on branch `f-060-park-onboarding`, migration `0062_park_schema`, `migration:safety` clean after recording the lock and invariants. Backend: park schema (hubs, applications, agents, parcels, three append-only event logs), applicant draft/submit/resubmit, TrustOps queue and review, evidence matrix, authority confirmation, approve/request-changes/reject, activation in one transaction, hub lifecycle (suspend, reinstate, close, reopen, reverify, change primary), TrustOps-led registration, notifications and advisory. Screens: PH1-PH6, PA7, PA8 (web-app-ui), OP-07, OP-08, OP-09 (operations-app), and `park-agent-app` is now a Next host with logistics sign-in. All 11 screens exist but none was walked against the real backend: the visual checks used scratch fixture servers. Not built: hub staff invites and release-right approval, OP-08 "Add city" and the per-right approval checklist, PH3 video slot, a stand-in scenario and walks for the Park screens. Owner work: Vercel project and DNS for `park.komtru.com`.
- **Depends on:** F-065
- **MVP:** yes
- **Note:** **Brought into the MVP 2026-11-19 by the owner**, with Park, logistics and the core TrustOps console. It is the first Park agent app feature, so it also brings up `park-agent-app`'s host (a Vercel project and its DNS record), which F-075 left for this wave.

#### F-061 — Log an arrival, inspect and hold an item in custody

- **Journey:** Park network
- **Actor:** Park agent
- **Absorbs:** T-092 (done), T-170 (done), T-171 (partial: the arrival leg does not name who will collect), T-172 (done)
- **Backend scope:** Custody operations API (T-092).
- **Frontend scope:** Park agent app scaffold, login and hub context (no v2 screen — see Gaps found), hub dashboard and log arrival (U1, U2), and inspection, damage and incidents (U3, U6, PA10). _5 v2 screens._
- **Status:** Done
- **Local check (2026-12-05): PASS, 206/206** (`docs/local-check/F-061/result.md`). A real funded trade shipped through the hub, then as the agent: U1 (hub identity, the trade code under Arriving as “Expecting drop-off”), U2 with the **typed trade-code fallback** and the seller's own drop-off PIN validated server-side, the parcel screen and its append-only custody timeline, and U3 with a real photo and a **DAMAGED** seal → U6 “Damage logged”, the parcel locked and escrow protected. The dashboard filed it under Exceptions and the **buyer** was told “On hold while Komtru looks into it” on their own screen. Confirmed in Postgres: `EXCEPTION_RAISED` with `seal_state = DAMAGED` and a photo, a `PARK_EXCEPTION` hold on the trade, and an OPEN `CUSTODY` case. **Not proven:** the deployment; the destination-hub leg, which is unreachable by construction rather than unbuilt (X2 sends only a destination hub, so `AT_DESTINATION_HUB` copy can never be read — a buyer sees “In the hub's custody”); and what TrustOps does with the custody case.
- **Progress note (2026-12-04):** Both layers built and merged. Backend (T-092): ten `LOGISTICS` agent routes, arrival by trade code or waybill with the leg detected server-side, inspection with a sealed-state and a validated `CUSTODY_EVIDENCE` photo, 4-digit PINs (domain-separated HMAC plus per-party encryption, constant-time compare, three-strike lock that freezes release and opens a custody case), exceptions, and the four `park.parcel.*` events. No migration — F-060's schema carried it. A review raised 4 must-fix items, all fixed: a damaged or tampered seal was being logged and then waved through with no hold on the trade; the arrival route authorised after it looked up, so trade codes could be probed; the custody timeline had no deterministic order (two rows in one transaction shared `now()`, fixed with `clock_timestamp()`); and cross-hub authorisation was tested on 1.5 of the ten routes. Two leaks closed: `livePin` returned rows carrying `pin_hash` and `pin_enc` to the agent surface, and `detail.idempotencyKey` was exposed on the events endpoint. **A park agent could not finalize a custody photo at all** — the only finalize route in the repo is `CONSUMER` scope and the check is strict equality — so every inspection would have 422'd; fixed with a `LOGISTICS` finalize under the park agent surface rather than by widening the consumer route. Frontend (T-170–T-172): U1 4.49%, U2 3.83%, U3 12.07%, U6 6.09%, PA10 5.11% against the reference, every custody write through the durable retry queue with an idempotency key and honest queued/retrying/confirmed states, and no money on any screen (C23). Verified: 455 backend tests (park and files, infra on), 71 app tests, 380 api-client tests, 152 visual-check tests, lint and typecheck clean. **Not proven:** nothing has run against the real deployment; barcode scanning and camera capture are tested only with an injected detector, never on a phone; U6's visual check needed a stand-in write, so it proves layout and copy rather than the real route; and the 12-second wait for a photo to reconcile is a guess at the real job's latency. **Not met:** T-171's "the arrival leg shows who will collect" — parked for the owner, see the run log.
- **Depends on:** F-060
- **MVP:** yes
- **Note:** **Brought into the MVP 2026-11-19 by the owner**, with Park, logistics and the core TrustOps console.

#### F-062 — Safe handover at the hub

- **Journey:** Park network
- **Actor:** Park agent, buyer
- **Absorbs:** T-093 (done), T-173 (done)
- **Backend scope:** Park and trade integration — custody events wired into the trade state machine (T-093).
- **Frontend scope:** Safe handover (U4, U5), which turns on the AB1/AB2 pickup PIN screens F-027 already draws. _2 v2 screens._
- **Status:** Done
- **Local check (2026-12-05): PASS, 232/232** (`docs/local-check/F-062/result.md`). Inspected INTACT, the buyer read their pickup PIN off their own screen with the never-over-the-phone warning, then U4: a wrong PIN gave U5 “PIN doesn't match — parcel stays held” and **“Two more attempts before this gets flagged for TrustOps review”**, a second gave **“One more attempt”** — both counts are the server's own 422 and the app counts nothing — and the real PIN released it: “Handed over”, the cash handling fee named as cash with no amount anywhere (C23), the parcel in the Handover log, and the trade moved to INSPECTION by the release alone, money still held. **Not proven:** the deployment; and **the three-strike 409 lock**, which cannot be proven on the same parcel as a handover — the cap counts the successful attempt, so a released parcel reads 3 of 3 and a third wrong PIN would freeze release. It needs a one-parcel walk of its own.
- **Progress note (2026-12-04):** Both layers built and merged in one cycle. Backend (T-093): the Park branch of the ship step creates the parcel and issues both PINs, `GET /trades/:id/park-handover` serves each party only their own leg (the request carries no leg at all), coverage endpoints per §7.8, four event subscribers wiring custody into the trade state machine, a staff route to lift a custody hold, and the hourly ageing sweep. **No migration** — every enum, column and setting already existed, so `0063` is still free and the deploy carries none. Direction stayed one-way: park reaches trades through a port, and trades never imports park. Frontend (T-173): U4 and U5 at 3.47% and 4.65% of pixels against the reference, the locked state and the attempts count both read from the server's own 422 and 409 so the app counts nothing itself, plus X2's Park branch and AB2 in the consumer app. **A review found 5 must-fix and 8 should-fix items, all addressed.** The worst was a money defect the codebase had predicted in capitals: `tradeRelease.ts` states a contract that whoever writes a `trade_hold` must lock the trade `FOR UPDATE` in the same transaction, and closes "it stops being theoretical the day it does" — F-062 was that day and the hold went in on a plain read, so a release posted at the same instant as a hold could settle to the seller **and** hold the trade. Both hold writers now take the lock as their first statement, and two concurrent-transaction tests prove it. Second worst: a `PARK_EXCEPTION` hold had no exit anywhere in the product, so an agent reporting a crushed box would have frozen escrow with no payout, no cancellation and an overdue sweep waiting forever. **And one the review missed, found only by running the single suite that boots a real server: four subscriber names carried two dots, which the event bus refuses inside `start()` — the park module would have crashed every API and worker process at boot.** A test now starts the module against a real bus, so that fails in a second rather than on deploy. **Not proven:** nothing has run against the deployed backend; every frontend assertion is against a mock; and the visual check uses a stand-in release route, so it proves layout, copy and the two answers rather than the three-attempt cap or that a release moves the trade. **Narrower than the criterion:** X2 sends only a destination hub, so every Park trade is a one-hub journey and the destination-receipt leg F-061 built is unreachable from the app — parked for the owner.
- **Depends on:** F-061
- **MVP:** yes
- **Note:** **Brought into the MVP 2026-11-19 by the owner**, with Park, logistics and the core TrustOps console.

#### F-063 — Park fees, handover log, hub tools and stock count

- **Journey:** Park network
- **Actor:** Park agent
- **Absorbs:** T-094 (todo), T-174 (todo), T-206 (todo)
- **Backend scope:** Park cash-fee notices and the handover log (T-094).
- **Frontend scope:** Handover log, hub profile and staff (PE1, PA9) and Supporting · Hub tools and Hub count (SP-M30–SP-M32, SP-M43–SP-M45). _8 v2 screens._
- **Status:** Built, awaiting check
- **Progress note (2026-12-08):** Merged to `staging` (`eb7d05b9`, **no migration**). Backend: one file (`park/services/cashFee.ts`) reads the fee schedule and a source-scan test keeps it that way; the cash-fee notice is on both handover legs and `GET /park/fees/cash-handling`, the buyer is notified on arrival at the **final** hub only, and `GET /park/agent/handovers` returns counts by period and recent releases with no money values. All 8 screens are built in `park-agent-app` with the C23 deviations applied — no earnings, balance, withdraw or payout row anywhere. **The T-094 ledger criterion is now genuinely proven:** the old assertion compared 0 against 0 on a scene with no ledger rows and drove only the subscriber; `release-ledger.int.test.ts` seeds a funded trade with a real escrow journal, drives the real `releaseParcel`, runs every subscriber, and asserts journals, lines and per-account balances are unchanged — proven by two separate mutations, and the two weak 0-vs-0 tests were deleted. **Not Done, and three gaps need the owner before they can be:** there is no stock-count table or route, so **SP-M45's "Komtru sees it at once" is not met** and the count stays on the phone (adding one needs a migration, refused here against a parallel branch); no staff-invite endpoint exists, so PA9's "+ Add staff" is text — **T-091's criterion "hub staff invites by agents with `can_add_staff`" was never built, on a feature already marked Done**; and there is no agent-side hours route, so SP-M31 is read-only. **Money documents left contradictory on purpose:** `docs/runbooks/fees.md` and `config/fees.yaml` still state that a Park parcel keeps the fee it was snapshotted under, while the code reads the schedule live and `snapshotParkCashFee` has no caller. Both now carry a note saying so; the rule itself is the owner's to settle. Visual check 3.11–35.98% (`docs/ui-review/T-174/`, `T-206/`) — the high scores are the removed money block and the reference's permanent camera viewfinder, each recorded.
- **Depends on:** F-060, F-061, F-062
- **MVP:** yes
- **Note:** **Brought into the MVP 2026-11-19 by the owner**, with Park, logistics and the core TrustOps console.

#### F-064 — Park network oversight in TrustOps

- **Journey:** Park network
- **Actor:** staff/TrustOps
- **Absorbs:** T-095 (todo), T-148 (todo)
- **Backend scope:** Park TrustOps read models (T-095).
- **Frontend scope:** TrustOps · 05 · Custody (OP-15, OP-16) and · 19 · Network & merchants Park views (OP-59, OP-60). _4 v2 screens._
- **Status:** Not started
- **Depends on:** F-060, F-062
- **MVP:** yes
- **Note:** **Brought into the MVP 2026-11-19 by the owner**, with Park, logistics and the core TrustOps console.

### Journey: Logistics partner

#### F-065 — Logistics companies, teams and the partner portal

- **Journey:** Logistics partner
- **Actor:** logistics partner
- **Absorbs:** T-085 (todo), T-086 (todo), T-160 (todo), T-161 (todo)
- **Backend scope:** Logistics schema and Park seed; logistics auth, companies and members (T-085, T-086).
- **Frontend scope:** Logistics portal scaffold and login, and team management — neither has a v2 screen (see Gaps found).
- **Status:** Done
- **Progress note (2026-12-07), local check:** `pnpm local-check --feature F-065` passes 36/36 (`docs/local-check/F-065/result.md`), and it closes BOTH gaps the staging note left open. The console onboarding screen now exists — it arrived with F-066's cycle (`operations-app` `Onboard.tsx`, OP-67) and was never re-checked — so the walk drives a TrustOps admin through creating a company that demonstrably did not exist a step earlier, around a point of contact with no Komtru account: the platform takes the INVITED branch, says so, and the company's own roster then states that nobody can act for it until the invitation is accepted. That is the walk WRITING, which the staging walk declines to do. It can write here precisely because it cannot be read here: locally `MAILJET_SANDBOX=true`, so the invitation is handed to Mailjet and discarded, nobody is mailed, and the message is unreadable on this machine. **The two records are complementary, and neither is redundant:** this one proves the console half and the INVITED branch end to end against the real API, the real migrations and the real database; the 2026-12-03 staging record proves the half this one cannot — that the email actually arrives and that a first sign-in accepts the invitation on the deployed portal. The portal half of this run signs in a DIFFERENT company's operator, which also proves the portal shows one company, its own, and not the one just created.
- **Progress note (2026-12-03), staging check:** `pnpm staging-check --feature F-065` passes against `https://staging-logistics.komtru.com` (`docs/staging-check/F-065/result.md`): a logistics operator signs in to the partner portal with their Komtru account, that first sign-in accepts the company invitation (INVITED → ACTIVE), and they land on their own company's Team screen with the invite and role controls an admin should have. The DNS move the runbook left open has happened. **Not Done:** the console still has no screen for onboarding a logistics company (admin API only), and the walk reads without writing — it never sends an invite, because that would send real email.
- **Progress note (2026-11-20):** in progress — both layers built on branch `f-065-logistics-companies` (migration `0057`, logistics integration tests 50/50 locally); next: review (opus, auth work), fix, merge; then the F-032 withdrawal migration follows it.
- **Progress note (2026-11-28):** Reviewed, fixed and merged to `staging` on 2026-11-21 (`96f32d4d`, then the concurrency, scope and listener integration tests in `c0c1619a`); `.github/workflows/logistics-ops.yml` exists. **Not Done:** no logistics partner can use it yet, because the `logistics-ops` app has no deployed host (a Vercel project plus a DNS record at qservers.net, added by hand). The eight owner questions from the 2026-11-20 run log entry are still open and unanswered.
- **Depends on:** none
- **MVP:** yes
- **Note:** **Brought into the MVP 2026-11-19 by the owner**, with Park, logistics and the core TrustOps console. It is the first partner portal feature, so it also brings up `logistics-ops`'s host (a Vercel project and its DNS record), which F-075 left for this wave.

#### F-066 — Ship through a logistics company

- **Journey:** Logistics partner
- **Actor:** seller, logistics partner
- **Absorbs:** T-087 (todo), T-162 (todo), T-149 (todo)
- **Backend scope:** Package pipeline and ship-to-company (T-087).
- **Frontend scope:** Partner portal packages (no v2 screen) and the TrustOps logistics screens OP-51, OP-67–OP-69. _4 v2 screens._
- **Status:** Done
- **Progress note (2026-12-05):** Backend, partner portal and console built and merged in one cycle. **No migration** — T-085 already landed `logistics_packages` and `logistics_package_status_events`, so `0063` is still free; `pnpm migration:safety` reports 63 replayed, 290 invariants, 0 errors. `POST /trades/:code/ship/company` creates a `REQUESTED` package and parks fulfilment at `AWAITING_SHIPMENT`; the portal accepts, rejects with a required reason, advances `PICKED_UP → PACKAGED → SHIPPED` with tracking required at `SHIPPED`, and delivers. Every out-of-order jump is a 409 from `canTransitionPackage` in `domain/`, proved from **every** stage by `it.each`, while a repeat of the stage already held is an idempotent replay rather than a 409 — deliberately two different things. `DELIVERED` publishes `logistics.package.delivered` in §7.5's shape with source `PARTNER_PORTAL`. A module-start test boots the module against a **real event bus**, which is the class of defect that crashed every API process when the park module shipped. Verified independently: 172 logistics and notify tests pass, nothing under `drizzle/` is touched, and the cross-company refusal is asserted on **every** route rather than a sample — another company's package answers 404 exactly as a package that does not exist, so it is not an existence oracle. Visual check OP-67 4.06%, OP-68 4.05%, OP-69 5.75%, OP-51 4.01%. **A real layout bug the screenshots caught and no unit test would have:** the partner detail's right column painted over the left, because an `auto` grid track cannot shrink below `DataTable`'s `min-w-[640px]`.
- **Progress note (2026-12-08), local check:** `pnpm local-check --feature F-066 --app http://localhost:3011` passes **190/190** (`docs/local-check/F-066/result.md`). The walk funds a real trade, has the seller pick **Staging Check Logistics** off the platform's own list of enabled companies, and then works the package in the partner portal from `REQUESTED` to `DELIVERED` — accepting it, revealing each party's number at the one stage it belongs to, and advancing it a stage at a time. Both client-side refusals are driven rather than described: a rejection with no reason and a shipment with no tracking number are each stopped. **The disclosure question is settled.** The same detail screen is asserted twice, two steps apart: the buyer's street is ABSENT while the job is only requested and PRESENT the moment it is accepted, while a phone number is on neither. **And the courier's work reaches the trade**: `deliverPackage` only publishes, so the proof is at the far end — the buyer finds the inspection window already open, is never asked to confirm receipt (`PARTNER_PORTAL` is a trusted source, §6.2), and the database shows the package `DELIVERED` with its tracking number against a trade in `INSPECTION`.
- **The phone gap is FIXED, and the walk now runs at 390px from end to end — `pnpm local-check --feature F-066 --app http://localhost:3011` passes 189/189 without ever touching the window.** The defect was one branch: `DispatchRoute` drew the phone's own dispatch step (CWT-S08) below 768px and `ShipOrder` above it, so `shipHref` — the only link anywhere meaning "seller, ship this" — landed a phone seller on a screen hard-coded to "Delivery: Arranged by you" whose single action was the waybill form. The chooser was never the problem: `/trade/:id/ship` draws it perfectly well at 390px and `ShipMethodChoice`'s own comment says it was written for mobile web. **Nothing linked there.** `DispatchRoute` now renders `ShipOrder` at every width, the phone keeps DX-19's handover checklist, and X2 "Hand Over" — a mobile web screen in the reference — is reachable again through the "Hand over step by step" link the wide layout already had. The dead CWT-S08 component and its test are deleted. **The same fix unhides Park:** F-061 (205/205) and F-062 (231/231) also now pass at phone width, so this one branch had been hiding two shipped features from every seller not on a laptop.
- **Correcting this feature's own earlier note.** It said "the chooser is only drawn at or above 768px". **That was wrong** — the chooser has no width gate at all, and reading it that way nearly bought a layout change nobody needed. What was true is narrower: nothing routed a phone to it. A finding about a screen is worth re-reading against the code before it is acted on.
- **The earlier note's "gap that matters" is closed.** It said the courier payload carries "no address, no item, no party's name or contact", so "the pipeline is complete and the courier is never told where to go". The owner decided the disclosure on 2026-12-05 and `34cf0d4e` shipped it the same day; the note was written before that landed and was left standing. Both halves are now driven by the walk.
- **Found, needing its own ticket:** **OP-51 is a screen-mapping defect.** The reference screen draws _Courier claims_, and no claims module exists anywhere in Komtru, so that 4.01% compares the Packages list against a screen about something else entirely.
- **Depends on:** F-065
- **MVP:** yes
- **Note:** **Brought into the MVP 2026-11-19 by the owner**, with Park, logistics and the core TrustOps console. Turns on the ship-to-company path F-026 leaves out for MVP.

### Journey: Desktop & tablet journeys

#### F-067 — Desktop: arrive, home and discover

- **Journey:** Desktop & tablet journeys
- **Actor:** buyer, seller
- **Absorbs:** T-207 (done)
- **Backend scope:** Served by F-011, F-015, F-016 and F-045.
- **Frontend scope:** Desktop · 01 · Arrive & verify (DX-01, DX-02), · 02 · Home (DX-03–DX-05) and · 03 · Discover (DX-06, DX-08, DX-09). _8 v2 screens._ DX-03 and DX-04, the Buy and Sell dashboards, moved to F-083 on 2026-11-22. **DX-07 browse categories was cut on 2026-12-08 by the owner:** it browses a catalogue, and listings went with the F-041 withdrawal on 2026-11-20 — the same cut that took DX-20 and the DX-31/DX-32 shop panels out of F-069. It had been counted in scope for eighteen days, which is eighteen days in which F-067 could not have reached Done whatever was built.
- **Status:** Done
- **Depends on:** F-015, F-016
- **MVP:** yes
- **Progress note (2026-11-19), entry screens:** DX-01 Welcome — Log in is built and merged to `staging` (6.2% of pixels differ through the stand-in). By the owner's direction, every other entry screen (welcome, sign up, verify, terms, terms updated, reset and set password, session expired, service notice, update required, too many attempts) uses DX-01's two-column frame on desktop, and the onboarding walkthrough OB1–OB5 a centred card; none of those is drawn wide, so they are read by eye (`docs/ui-review/entry-wide.md`, `docs/ui-review/onboarding-wide.md`). Phone is pixel-identical to staging on all 24 captures. The Trade Code box needs a session (`/find` and `GET /trades/by-code` are authenticated), so a logged-out visitor goes through log in, or sign up, and lands on the trade. "Keep me signed in" is not built: the platform has no session-length option. **Not started:** DX-02 (identity verification, being rebuilt in the F-045 YouVerify work), DX-03–DX-09.
- **Progress note (2026-11-22), desktop batch 1:** On the owner's direction (desktop and tablet first), DX-05
  and TX-04 (new user: the empty state and the ways in side by side), DX-06 and TX-05 (search with side and
  state filters, a column on desktop and chips below it, results two to a row from tablet up) and DX-09
  (find a trade: the code on the left, the result on the right) are built and merged to `staging`. DX-06
  searches the person's own trades, not listings, which are withdrawn. DX-03, DX-04, TX-02 and TX-03 came
  with F-083. **Not built:** DX-07 browse categories (needs listings, F-041, withdrawn), DX-02 (waits on the
  YouVerify rebuild), DX-08 and TX-06 (F-016). **Not Done:** the scored visual check has not run (captures only).
- **Progress note (2026-12-08), DX-08 / TX-06 built — and two blockers above this line had gone stale.**
  The note above says DX-08 and TX-06 wait on F-016 and DX-02 on the YouVerify rebuild. **Both were
  finished weeks ago** — F-016 is Done and F-045 is Done — so two screens sat recorded as blocked by
  things that had shipped. Read a blocker against the thing it names before believing it; this is the
  third time in four days a stale note has been the obstacle rather than the code.
  **Built: DX-08 and TX-06**, the seller's public Trust Passport at a tablet's and a desktop's width.
  The reference asks one thing of this screen — "the Start a Trade panel stays in view while scrolling" —
  so from `md` up the way in leaves the foot of the column and becomes a sticky rail beside the record,
  carrying the promise ("Agree on the terms first. Nothing is paid until you accept the agreement.") and
  DX-09's Trade Code as a way in for someone who was sent a code instead. It is **one element at every
  width**, not two copies behind a media query: on a phone it is still the bar F-016 pinned to the bottom,
  so the order a screen reader meets the page in is the same everywhere, and that order is asserted.
  `ui-kit` gained **`WideColumn`** beside `ScreenColumn` and `RAIL_COLUMNS`; `TradeColumn` is now that
  same component under its trade-screen name, so the three breakpoints have one definition instead of two
  that could drift at a width nobody tests.
  **Left out of DX-08 deliberately, each recorded rather than guessed:** the listings grid and "Completed
  trades by category" need a catalogue, withdrawn with F-041; "Standards that apply" quotes a per-category
  inspection window and cancellation rule that no passport response carries. F-070's precedent holds — a
  plausible number on a trust page is worse than no number.
- **Progress note (2026-12-08), the walk at width — `Built, check passed`.**
  `pnpm local-check --feature F-067 --app http://localhost:3001` passes **31/31**
  (`docs/local-check/F-067/result.md`). DX-05, DX-06, DX-09 and DX-08 are each opened in a 1280px
  window and asserted with `expectDesktop`; TX-04, TX-05 and TX-06 at 834px with the new
  `expectTablet`; and the walk then returns to 390px and checks the phone drawing is unchanged.
  Until this run **nothing in this repository had opened these screens above 390px** — five of them
  were built responsive on 2026-11-22 and merged on the strength of captures alone.
  **The DX-08 rail is asserted both ways on purpose.** Its copy is `hidden md:block`, so it sits in the
  phone's DOM and only `display: none` keeps it off the screen; a positive assertion alone would have
  passed whether or not the width mattered. The walk asserts the same sentence present at 1280px and
  **absent at 390px**, which is what makes the pair mean anything. That is the false-guard shape the run
  log has recorded four times, caught here before it was written rather than after.
  **`expectTablet` was proved by making it fail**, not by reading a green line: pointed at
  `/passport/:slug/report`, which is `ScreenColumn` with no width rules at all, it refuses with
  "the widest thing on this screen is 480px inside a 794px window". The first candidate for that control,
  `/account`, passed — and was right to: `AccountSections` is `md:max-w-[760px] md:columns-2`.
  **Why `check passed` and not `Done`: DX-02 is the one screen left, and nothing blocks it.** Identity
  verification has no drawing above a phone, and the YouVerify rebuild it was waiting for shipped with
  F-045. It is buildable today and wants the next cycle on this feature.
  **Found, needing its own ticket (F-071's, not this one's):** the passport's own neighbours stop at the
  phone. `ReportOrBlock` (I4), `PassportTabs` (I2) and `MyPassport` (Customer-6) carry not one `md:` or
  `lg:` rule between them, so the journey is wide for DX-08 and 480px for all three screens reached from
  it.
- **Progress note (2026-12-08), DX-02 at width — `Done`.** The last named gap is closed and the feature moves from
  `Built, check passed` to `Done`: `pnpm local-check --feature F-067` passes **44/44**
  (`docs/local-check/F-067/result.md`). **Three claims in the note above this one were stale.**
  (1) DX-02 is **not undrawn above a phone.** Its app counterpart is `/account/verification`, not `/verify`
  (which is the SMS-code entry screen), and `Verification.tsx` had carried a wide treatment since F-045:
  `md:max-w-[760px]`, and from `lg` the form beside a "What's needed" checklist. Nobody had opened it above
  390px, so nobody knew. (2) What it **lacked** was the reference's right-column trust content. It now has
  **"Why we ask"** from `md` up: the licensed provider, "Who sees it → Only a Verified badge", "What we store
  → The outcome, not the raw numbers". Each line was checked against what the platform does (module 6 D1 keeps a
  masked value, a keyed hash and the outcome and never the raw NIN or BVN; the public passport shows
  "Verified Identity" and no number). (3) The `buyer` persona is below IDENTITY_VERIFIED, so the submission
  start is the state the screen draws; `halfverified` is for F-084's contact steps and is not needed.
  **The walk asserts it both ways:** "Only a Verified badge" present at 1280px and at 834px and **absent at
  390px**, the same words each time (the copy is `hidden md:block`, so it sits in the phone's DOM). **The
  negative was proved by making it fail**, by pointing the phone check at a desktop window: it refuses with
  "'Only a Verified badge' is on the screen, and a pass means it is not".
  **Left out, deliberately:** the reference's "Progress · Step 2 of 4 · about 2 minutes left" panel, because
  nothing supplies a step count or a time estimate and a plausible number on a trust page is worse than none;
  and the reference's date-of-birth field and "photo of a government ID" upload, because identity here is a NIN
  or BVN and a selfie through the provider's own SDK, which is what F-045 built. **Not proved:** the form once
  opened (the NIN and BVN fields) at width, and the selfie step, which is the provider's own camera.

#### F-068 — Desktop: propose, agree and fund

- **Journey:** Desktop & tablet journeys
- **Actor:** buyer, seller
- **Absorbs:** T-208 (done)
- **Backend scope:** Served by F-017, F-023 and F-024.
- **Frontend scope:** Desktop · 04 · Propose & agree (DX-10, DX-10B, DX-11–DX-14) and · 05 · Fund & protect (DX-15–DX-17). _9 v2 screens._
- **Status:** Done
- **Progress note (2026-11-19):** Merged to `staging`. Built together with F-072 as one responsive pass, because `SCREEN_INDEX.md` pairs DX-10/TX-07, DX-10B/TX-07B and DX-15/TX-10 as the same screen at two widths. 8 of the pair's 20 screens built. **Not Done:** no visual check; DX-13 is blocked on the missing superseded-terms-versions route (logged as O2, now hit by two features); DX-14/TX-09 was left to F-032, which owned the workspace.
- **Depends on:** F-018, F-019, F-023, F-024
- **MVP:** yes
- **Progress note (2026-11-22), desktop batch 2:** The seller's start (CT-S1 to CT-S4) now uses the buyer's
  frame (stage rail, stage, contract so far). The request review (DX-12, TX-08) shows the offer beside the
  response, propose a change (DX-13 at width, not the reference's three-version comparison, which still needs the
  superseded-terms route, O2) shows the terms beside what changes, and agreed terms (DX-14) shows the agreement
  beside the next steps. The checkout (DX-15) had its payment methods squeezed into a 200px column on desktop;
  fixed. Merged to `staging`. **Not Done:** the scored visual check has not run (captures only); DX-16 and DX-17
  were not reworked.
- **Progress note (2026-12-08), the journey at 1280px — `Done`.** `pnpm local-check --feature F-068` passes
  **175 steps** (`docs/local-check/F-068/result.md`): a real trade carried by two people in a 1280px window
  from the first step — buyer request, seller review, seller completion, a counter-proposal round at ₦48,000
  answered with ₦50,000, acceptance, and a funded Paystack test checkout. DX-10, DX-10B, DX-11, DX-12, DX-13,
  DX-14, DX-15 and DX-17 are each asserted.
  **Three of the four blockers recorded above were stale, all resolved on 2026-12-05 and never written down.**
  DX-13's O2 blocker is gone: `GET /trades/:id/terms/versions` landed in `201ecf4f`, and the three-panel
  comparison the reference draws was built in `e44c7774` the same afternoon — the walk reads it on a real
  counter-proposal. DX-14 is not "left to F-032"; it renders a wide agreed-terms screen with a "Your next
  step" rail. DX-16 and DX-17 were not "not reworked"; both got two-column layouts. **That is the sixth stale
  note in five days**, and the first where the work existed three days before the note denying it.
  **`expectBeside` was added, because `expectDesktop` could not see this feature's defect.** Both width steps
  measure the widest block under `<main>`, so a frame whose rail is simply drawn _under_ the stage passes
  them — the limitation recorded against F-072 this morning. The new step names one thing from each panel and
  asserts the first is entirely left of the second, with a `stacked: true` control used at 390px. Two blocks
  in one column share a left edge, so it cannot be satisfied by stacking.
  **It was proved by breaking the real app, not by reading a green line:** with the decision column's grid
  rule removed from `ProposeWorkspace`, the walk failed at DX-12 — "What the buyer asked for" (x 204–1256) is
  not left of "What you confirm becomes the accepted specification" (from x 243) — **while `expectDesktop` on
  the step before it passed on that same broken frame.** Reverted and re-run.
  **One real defect, found and fixed:** `WaitingOnThem` ("Request sent"), the screen every proposal and every
  counter-proposal ends on, was a 480px phone column marooned in the window. It now uses `ProposeWorkspace`,
  the Trade Code and the way out beside the status; a phone stacks them in the order it always did.
  **Not proved:** DX-16 (Verifying) lasts only seconds until the provider confirms, so no walk can stand on
  it — it is covered by `apps/web-app-ui/test/fund-wide.test.tsx` (12/12) and nothing more. `ClaimInvitation`,
  the invited person's first screen, is still a phone column; this journey never reaches it and it belongs to
  invitations. No scored `pnpm visual-check`, per the 2026-12-04 ruling.

#### F-069 — Desktop: fulfil, deliver, inspect and complete

- **Journey:** Desktop & tablet journeys
- **Actor:** buyer, seller
- **Absorbs:** T-209 (done)
- **Backend scope:** Served by F-026, F-027 and F-037. The F-041 dependency went with the 2026-11-15 catalogue cut; DX-31 and DX-32 lose their shop panel.
- **Frontend scope:** Desktop · 06 · Fulfil & dispatch (DX-18–DX-20), · 07 · Deliver & inspect (DX-21–DX-23, DX-38) and · 09 · Complete & grow (DX-31, DX-32). _9 v2 screens, 8 after the cut._ **DX-20 create listing is out of scope:** it is the catalogue listing form, and listings went with the F-041 withdrawal on 2026-11-20 — the same ruling that took DX-07 out of F-067 on 2026-12-08 and the DX-31/DX-32 shop panels out of this feature. It was recorded as “not built (F-041, deferred)” rather than as cut, so for eighteen days it read as a screen still owed.
- **Status:** Done
- **Depends on:** F-022, F-026, F-027, F-028, F-037
- **MVP:** yes
- **Progress note (2026-11-19):** Merged to `staging` with F-073 as one responsive pass, built by two agents split by journey (fulfil and payouts; deliver and inspect), each reviewed and fixed. **7 of 9 screens built:** DX-18 orders (no bulk bar: no endpoint, couriers out of MVP, messaging deferred), DX-19 dispatch workspace, DX-21 trades workspace, DX-23 inspect and compare, DX-38 evidence, DX-31 trade completed (at `/trade/[id]/completed`, because `/complete` is F-018's; drawn only from recorded activity, no review form while F-038 is deferred) and DX-32 payouts and performance (no fulfilment-rate, dispatch-time or returns KPIs: no data). **Not built:** DX-20 create listing (F-041, deferred) and DX-22 Park pickup (needs F-062). **Not Done:** those two screens, and the deviations listed in `docs/ui-review/T-209/` await the owner. Visual check ran through the stand-in for every built screen (3–8% of pixels differ).

- **Progress note (2026-12-08), local check:** `pnpm local-check --feature F-069` passes **196/196** (`docs/local-check/F-069/result.md`), and the Park pickup half **206/206** (`docs/local-check/F-069/DX-22/result.md`). The walk funds a real trade, then drives both personas through it in a 1280px window: the seller opens Orders, picks “Arrange it myself”, uploads the receipt photo and dispatches; the buyer confirms arrival, inspects, opens the evidence and releases the payment. Each screen is asserted with `expectDesktop`, with `expectBeside` for the arrangement it is drawn in, and with the same words asserted absent or stacked at 390px. **All 8 in-scope screens are now proved at a desktop's width** — DX-18, DX-19, DX-21, DX-22, DX-23, DX-38, DX-31, DX-32. **DX-22 Park pickup was built here:** its blocker (“needs F-062”) was stale — F-062 is Done, the hub, PIN and parcel state were already read, and the screen only ever lacked a layout. **Three defects found and fixed:** DX-38's evidence was crammed into a 640px reading column in a 1280px window and both `expectDesktop` and a plain `expectBeside` passed it, so the step gained an `apart` distance (`Frame` gained `fill`); Inspect & Confirm still told the buyer “Reporting an issue isn't in the app yet” after F-070 shipped the dispute flow, and is now a “Report an issue” button to the intake; and Orders waited in a 480px phone column under a table that spans the window. **Left out, with no figure invented:** the fulfilment-rate, dispatch-time and returns KPIs on payouts, the bulk bar and the due-time column on orders (no endpoint), and DX-22's “inspection starts 12 hours after arrival” clock, “Ready since” and “Hold period” (the platform opens the window at handover, and the parcel read carries neither row). **Not proved by mutation:** DX-32's tiles and DX-21's trade-list absences at 390px, and DX-22's `expectBeside`. The record names commit `c04a03d3`; the only app change after it was Pickup, which this journey never opens. No pixel comparison was run — the local check closes the feature since 2026-12-04.

#### F-070 — Desktop and tablet: issues and resolution

- **Journey:** Desktop & tablet journeys
- **Actor:** buyer, seller
- **Absorbs:** T-221 (todo)
- **Backend scope:** Served by F-032, F-033 and F-034.
- **Frontend scope:** Desktop · 08 · Issues & resolution (DX-24–DX-30) and Tablet · 08 · Issues & resolution (TX-15–TX-18). _11 v2 screens._
- **Status:** Built, check passed
- **Depends on:** F-032, F-033, F-034
- **MVP:** yes
- **Note:** The one device feature that covers both desktop and tablet: T-190 split it out of T-210 and T-214 precisely because its journey is MVP while the rest of those tickets is not.
- **Progress note (2026-12-07), local check:** `pnpm local-check --feature F-070 --app http://localhost:3011` passes **194/194** (`docs/local-check/F-070/result.md`). The walk funds a real trade, opens a dispute, runs both windows out, has TrustOps decide it (the whole of F-035), then opens the buyer's case, appeal and evidence screens in a 1280px window and asserts each with the new `expectDesktop` step — then returns to 390px and checks the phone layout still reads the same. **Built:** DX-24 (report an issue — adapted from the reference's slide-over to a page with the trade in the rail, because our route is a page and there is no screen behind it to dim), DX-25 (both sides' evidence in two columns), DX-26 (the decision, with the case timeline railed) and DX-30 (the appeal), plus RX-02/RX-05/RX-07 and the withdraw, seller-notice and intake sheets, which have no desktop drawing of their own and take the same shape. The tablet half (TX-15–TX-18) comes with it: the layouts are one responsive pass at `md`, as F-068 and F-069 were.
- **Not Done, and the reason is three screens that have nothing to draw:** **DX-29 settlement negotiation has no flow behind it.** The platform carries the whole exchange — `POST /disputes/:id/mediation/proposals` and `.../proposals/:proposalId/respond` — and `api-client` exports a hook for each, but `useRespondToSettlement` has **zero call sites in any app** and nothing reads `dispute.proposals`. So a party can propose a settlement and the other party has no screen on which to see it, accept it, counter it or decline it, and C13's 48h mediation window can only ever time out. That is a missing flow, not a missing layout, and building it inside a layout pass would have shipped an untested money path. **DX-28 (the seller's return check)** is the same story: `/trade/:id/return/check` is an RX-06 "not available yet" stub, and a check that releases or pauses a refund is a money rule Q10 and F-035 do not have. **DX-27's return progress stepper, custody events and return receipt** are omitted because no return record, hub intake, tracking or ETA is recorded anywhere. Each needs its own ticket.
- **Found, needing its own ticket:** **the decision screen must not state a money rail from the decision alone.** DX-26 draws a "Financial state" block, and the obvious implementation reads `decision.amountToBuyerMinor`. That is wrong twice on this platform: a refund carries its fee back with it (Q4), so the decision's share is not the refund — `test/return-track.test.tsx` already pins that it is never printed as one — and a refund with return begins when the parties agree rather than when the parcel arrives (`ReturnApproved`), so "Protected / after the return / Held" contradicts the screen above it. The rail was written, caught in review against those two facts, and removed; the screen now says nothing about the money rather than something plausible. Stating it truthfully needs `GET /trades/:id/refunds`, which these screens do not read.
- **Harness note:** the walk vocabulary gained **`expectDesktop`** for this feature, and it closes a hole far wider than F-070. Every consumer-app walk runs at 390×844 (`run.ts` picks `PHONE` for the `app` target), so for all 44 features marked Done, "Done" had only ever meant "works on a phone" — nothing in this repository had ever asserted what a screen looks like on a desktop. Measured across all 108 app routes at 1440px before this work: 68 drew a 480px phone column marooned in a 1260px window and 12 drew an action as a bar up to 1212px wide, all of it invisible to a green check. The step makes two mechanical claims — no painted action wider than 560px, and the content is not still phone-width in a desktop window — and it refuses rather than passes when it cannot measure (no `<main>`, or a window too narrow to be a desktop). It ignores controls over 56px tall, because a trade row is a painted clickable card that is _meant_ to span its column.

#### F-071 — Desktop: messages, trust, account, help and settings

- **Journey:** Desktop & tablet journeys
- **Actor:** buyer, seller
- **Absorbs:** T-210 (todo), T-211 (todo)
- **Backend scope:** Served by F-044, F-046, F-047 and F-048.
- **Frontend scope:** Desktop · 10 · Messages, trust & account (DX-34–DX-37) and · 11 · Help, documents & settings (SP-D01–SP-D06). _10 v2 screens._
- **Status:** Not started
- **Depends on:** F-016, F-044, F-046, F-047, F-048
- **MVP:** no
- **Note:** Deferred: messaging and help are deferred.
- **Progress note (2026-11-22), desktop batch 3:** The account home (DX-37) and the privacy, display, security
  and statements sections flow their groups into two balanced columns from tablet up (`AccountPage`); saved
  addresses (SP-D03) run two to a row; screens not built yet are a centred card. Merged to `staging`. **Not
  built:** help (SP-D01, F-048), trade history and documents (SP-D04), shop settings and team (SP-D05, SP-D06),
  notifications (DX-35, the feed is F-046's), messages (DX-34, F-047) and the Trust Passport (DX-36, F-016).
  **Not Done:** the scored visual check has not run (captures only).

#### F-072 — Tablet: arrive, home, discover, propose and fund

- **Journey:** Desktop & tablet journeys
- **Actor:** buyer, seller
- **Absorbs:** T-212 (done)
- **Backend scope:** Served by F-015, F-017, F-023 and F-024.
- **Frontend scope:** Tablet · 01 Arrive (TX-01), · 02 Home (TX-02–TX-04), · 03 Discover (TX-05, TX-06), · 04 Propose & agree (TX-07, TX-07B, TX-08, TX-09) and · 05 Fund & protect (TX-10). _11 v2 screens._
- **Status:** Done
- **Progress note (2026-11-19):** Merged to `staging` as part of the F-068 responsive pass — see that feature's note. **Not Done.**
- **Progress note (2026-11-19), entry screens:** TX-01 Log in is built and merged to `staging` (3.4% of pixels differ at 820px; the harness's own 560px tablet frame measures the phone layout). Every other entry screen and the onboarding walkthrough use TX-01's centred card on tablet; see F-067's entry note. TX-02–TX-06 not started.
- **Depends on:** F-015, F-018, F-019, F-023, F-024
- **MVP:** yes
- **Progress note (2026-11-22), desktop batch 1:** On the owner's direction (desktop and tablet first), DX-05
  and TX-04 (new user: the empty state and the ways in side by side), DX-06 and TX-05 (search with side and
  state filters, a column on desktop and chips below it, results two to a row from tablet up) and DX-09
  (find a trade: the code on the left, the result on the right) are built and merged to `staging`. DX-06
  searches the person's own trades, not listings, which are withdrawn. DX-03, DX-04, TX-02 and TX-03 came
  with F-083. **Not built:** DX-07 browse categories (needs listings, F-041, withdrawn), DX-02 (waits on the
  YouVerify rebuild), DX-08 and TX-06 (F-016). **Not Done:** the scored visual check has not run (captures only).
- **Progress note (2026-11-22), desktop batch 2:** The seller's start (CT-S1 to CT-S4) now uses the buyer's
  frame (stage rail, stage, contract so far). The request review (DX-12, TX-08) shows the offer beside the
  response, propose a change (DX-13 at width, not the reference's three-version comparison, which still needs the
  superseded-terms route, O2) shows the terms beside what changes, and agreed terms (DX-14) shows the agreement
  beside the next steps. The checkout (DX-15) had its payment methods squeezed into a 200px column on desktop;
  fixed. Merged to `staging`. **Not Done:** the scored visual check has not run (captures only); DX-16 and DX-17
  were not reworked.
- **Progress note (2026-12-08):** **TX-06 is built**, with DX-08 — one responsive pass over the public Trust
  Passport, as F-068 and F-069 were. See F-067's 2026-12-08 note for what it draws, what it leaves out and
  why, and for the two stale blockers found above it.
- **Progress note (2026-12-08), the walk at width — `Built, check passed`.** TX-04, TX-05 and TX-06 are
  asserted at 834px by F-067's walk (**31/31**, `docs/local-check/F-067/result.md`) with the new
  `expectTablet` step. That step exists because of this feature: `expectDesktop` refuses below 1000px —
  rightly, since a phone passing a desktop assertion would be the worst possible record — which left the
  tablet unassertable by anything at all. F-073's note records the same hole on the visual-check side,
  where the harness compares tablet screens at 560px and so scores the phone layout; **this closes it for
  the local check only, and F-073's remains open.**
  **Not Done:** TX-07 to TX-10 (propose, agree and fund) were built in the 2026-11-22 batch and are still
  asserted by nothing at any width, and TX-01 has only ever been read by eye.
- **Progress note (2026-12-08), propose, agree and fund at 834px — `Done`.** The two named gaps are closed:
  `pnpm local-check --feature F-072` passes **140/140** (`docs/local-check/F-072/result.md`). It is F-024's own
  walk, a real trade funded through the provider's test checkout with the real API and worker, run with both
  people in an 834px window and an `expectTablet` at each screen: TX-07 (item and delivery), TX-08 (the seller's
  review), TX-07B (the seller completes it), the buyer's acceptance, TX-09 (the agreed trade, opened before it is
  paid for) and TX-10 (Fund & Protect). TX-01 is asserted by signing out: the headline and "Have a Trade Code?"
  present at 834px and **absent at 390px**. TX-07's contract preview is asserted both ways on the same stage
  narrowed from 834px to 390px.
  **The walk found two real defects on its first run, which is what it was for.** The seller's request review
  (`SellerRequest`) and the buyer's acceptance (`ReviewAccept`) were `ScreenColumn`, a 480px phone column in an
  834px window, merged on 2026-11-22 and asserted by nothing. Both now use `ProposeWorkspace` (the frame
  `AnswerProposal` uses), the decision beside what is decided; a phone stacks them as it always did.
  **The negatives were proved by making them fail**, by removing the narrowing step: "'Updates as you type' is on
  the screen, and a pass means it is not", and "'Have a Trade Code?' is on the screen, and a pass means it is not".
  **Not proved, and stated on the record:** `expectTablet` measures the widest block under `<main>`, not whether two
  panels are side by side, so "the preview beside the stage" is shown by the contract-preview pair and by the
  screenshots, not by geometry. **TX-08's own drawing (Accept proposal / Counter-proposal / Decline) is
  `AnswerProposal`, a counter-proposal received, and no journey a buyer can take reaches it**: the buyer's start
  screens only send requests, so the walk asserts TX-08 on `SellerRequest`. `AnswerProposal` is still asserted by
  nothing at any width. The sticky pay bar is not asserted. The visual check still scores tablet screens at
  560px (F-073's note), so nothing here is a pixel comparison with the reference.
  **Not part of this feature, found on the way:** the walk also asserts DX-01's headline at 1280px.

#### F-073 — Tablet: fulfil, deliver, inspect and payouts

- **Journey:** Desktop & tablet journeys
- **Actor:** buyer, seller
- **Absorbs:** T-213 (done)
- **Backend scope:** Served by F-026, F-027 and F-037.
- **Frontend scope:** Tablet · 06 · Fulfil & dispatch (TX-11, TX-12), · 07 · Deliver & inspect (TX-13, TX-14, TX-22) and · 09 · Complete & grow (TX-19). _6 v2 screens._
- **Status:** Done
- **Depends on:** F-026, F-027, F-028, F-037
- **MVP:** yes
- **Progress note (2026-11-19):** Merged to `staging` with F-069 (see that note). **All 6 screens built:** TX-11 orders (list with a detail pane), TX-12 dispatch, TX-13 trade workspace, TX-14 inspect and compare, TX-22 evidence, TX-19 payouts. **Not Done:** the harness compares tablet screens at the reference frame's 560px, below the app's 768px `md` breakpoint, so its tablet score measures the phone layout; the agents re-rendered the reference at 820px by hand (TX-13 3.9%, TX-14 10.0%, TX-22 7.4%; TX-11, TX-12 and TX-19 read by eye). The harness needs a tablet width before this can pass, and the deviations in `docs/ui-review/T-213/` await the owner.

- **Progress note (2026-12-08), local check:** `pnpm local-check --feature F-073` passes **189/189** (`docs/local-check/F-073/result.md`), commit `efc5c059`, against a production build — two dev-server attempts failed on 20s `page.goto` timeouts while Next recompiled `/orders` and `/account/payouts`, which was environmental. **All 6 screens are proved at 834px:** TX-11, TX-12, TX-13, TX-14, TX-22, TX-19, each with `expectTablet`, `expectBeside` and the same words asserted absent or stacked at 390px. **The 560px visual-check blocker is dead:** it said the harness compares tablet screens below the app's 768px `md` breakpoint, so its tablet score measured the phone layout. Since 2026-12-04 the local check is what closes a feature and `pnpm visual-check` is a release gate, so the walk closes this at a real 834px and the harness limitation no longer holds the feature back. **F-073 has no pixel score, by design, and the 560px harness bug is still open** for whoever needs the release gate to read a tablet. **Not proved by mutation:** TX-22's pill-switch steps and TX-13's trade-list absence at 390px. **Found and left for F-074:** at 834px the account shell's top navigation is wider than the window, so TX-19 sits under a bar that runs off the right edge. It is the shell's, shared by every account screen, and `expectTablet` cannot see it.

#### F-074 — Tablet: messages, account and help

- **Journey:** Desktop & tablet journeys
- **Actor:** buyer, seller
- **Absorbs:** T-214 (todo)
- **Backend scope:** Served by F-046, F-047 and F-048.
- **Frontend scope:** Tablet · 10 · Messages & account (TX-20, TX-21) and · 11 · Help & settings (SP-T01–SP-T03). _5 v2 screens._
- **Status:** Not started
- **Depends on:** F-046, F-047, F-048
- **MVP:** no
- **Note:** Deferred.

### Journey: Launch & assurance (not a user journey)

- **Progress note (2026-11-22), desktop batch 3:** The account home (DX-37) and the privacy, display, security
  and statements sections flow their groups into two balanced columns from tablet up (`AccountPage`); saved
  addresses (SP-D03) run two to a row; screens not built yet are a centred card. Merged to `staging`. **Not
  built:** help (SP-D01, F-048), trade history and documents (SP-D04), shop settings and team (SP-D05, SP-D06),
  notifications (DX-35, the feed is F-046's), messages (DX-34, F-047) and the Trust Passport (DX-36, F-016).
  **Not Done:** the scored visual check has not run (captures only).

#### F-075 — Hosting and real deploy jobs

- **Journey:** Launch & assurance (not a user journey)
- **Actor:** platform
- **Absorbs:** T-005 (done)
- **Backend scope:** Real deploy jobs per app, a Dockerfile per app and the GitHub remote (T-005).
- **Frontend scope:** None. Infrastructure.
- **Status:** Done
- **Depends on:** none
- **MVP:** yes
- **Note:** Done 2026-11-19, when the owner answered Q1 and shipped it. The backend deploys from CI to EC2 (production from `main`, staging from `staging`); the web apps deploy through Vercel's git integration, which replaced the per-app Dockerfiles in the original scope. logistics-ops and park-agent-app have no host until their post-MVP waves. Details on T-005.

#### F-076 — End-to-end critical paths

- **Journey:** Launch & assurance (not a user journey)
- **Actor:** platform
- **Absorbs:** T-180 (todo)
- **Backend scope:** Playwright critical paths against the real backend (T-180).
- **Frontend scope:** Exercises the shipped screens; adds none.
- **Status:** Not started
- **Depends on:** F-026, F-027, F-062, F-064, F-066
- **MVP:** yes
- **Note:** End to end is propose → fund → deliver → inspect → release, plus the dispute path, plus (since the owner brought them into the MVP on 2026-11-19) the Park handover, ship-to-company and Park network console paths through F-062, F-064 and F-066.

#### F-077 — Security review

- **Journey:** Launch & assurance (not a user journey)
- **Actor:** platform
- **Absorbs:** T-182 (todo)
- **Backend scope:** Security review of the whole surface (T-182).
- **Frontend scope:** None.
- **Status:** Not started
- **Depends on:** F-076
- **MVP:** yes

#### F-078 — Definition-of-done audit and first push

- **Journey:** Launch & assurance (not a user journey)
- **Actor:** platform
- **Absorbs:** T-183 (todo)
- **Backend scope:** Definition-of-done audit and the first push to the remote (T-183).
- **Frontend scope:** None.
- **Status:** Not started
- **Depends on:** none
- **MVP:** yes
- **Note:** Depends on every other feature; for the MVP cut, on every MVP feature. The "first push" half is overtaken: the owner pushed to `Komtru/komtru-web-mono-repo` and deployed from it on 2026-11-19 (F-075), so what is left is the definition-of-done audit.

#### F-079 — Load and resilience

- **Journey:** Launch & assurance (not a user journey)
- **Actor:** platform
- **Absorbs:** T-181 (todo)
- **Backend scope:** Load and resilience testing (T-181).
- **Frontend scope:** None.
- **Status:** Not started
- **Depends on:** F-076
- **MVP:** no
- **Note:** Deliberately after the MVP ships, when there is real traffic shape to test against.

#### F-080 — Order multiple items in one trade

- **Journey:** Propose & agree
- **Actor:** buyer, seller
- **Absorbs:** T-063 (todo)
- **Backend scope:** Orders and multi-item trades (M9) — several items under one escrowed trade.
- **Frontend scope:** The item steps inside the Create a Trade flow. v2 draws no screen of its own for this (gap 6), so it extends F-018's and F-019's stages rather than adding a surface.
- **Status:** Not started
- **Depends on:** F-017, F-041
- **MVP:** no
- **Note:** **Deferred 2026-11-15 by the owner**, with F-041, for the reason this note already gave.
  Split out of F-017 on 2026-11-09. It genuinely needs listings (T-056 via F-041); the rest of proposing a trade does not, and keeping them together put the entire trade journey behind the storefront.

#### F-081 — Verify your email and phone from the verification screen

- **Journey:** Account, trust & support
- **Actor:** buyer, seller
- **Backend scope:** Four `/me` routes over one service — add or replace an **unverified** email or phone and prove it with a code. Reuses the `EMAIL_VERIFICATION` and `PHONE_VERIFICATION` OTP purposes (already in the enum, previously unused), the per-destination send budget, and `applyVerificationProgress` for the level change. `GET /me` gains a `contacts` block. No migration.
- **Frontend scope:** A contact section on VF1 (`/account/verification`): a badge per channel and a code sheet for whichever is unproven. _No new screen._
- **Status:** Done
- **Depends on:** F-045
- **MVP:** yes
- **Note:** Opened and done 2026-11-18; plan `docs/superpowers/plans/2026-11-18-f-081-verify-contacts.md`. Scope is **add + verify only**, the owner's call: changing an address that is already verified stays impossible, and that is what keeps this off the account-takeover path — `start` only ever writes an unverified row, so no request here can move a contact somebody already proved. No step-up gate, unlike F-045's phone change. Found because an account registered phone-first could never reach `CONTACT_VERIFIED`: the email captured at registration was never challenged, and no route existed to challenge it afterwards, so `POST /trades/:id/send` refused with "Confirm both your email address and your phone number". The whole-branch review on opus reproduced a working exploit against a live database, as F-045's did: `start` replaces the unproven row but `issueOtp` only supersedes challenges with the SAME destination hash, so two starts left the first code live against the second address — spending it verified an address the caller never controlled, locking its real owner out of it permanently through the global verified-unique index. Closed by binding `confirm` to the challenge's destination hash, the guard `mfa.service.ts`, `staff-invitation.service.ts` and `phone-change.service.ts` already carry. The same pass fixed a NULLS FIRST ordering bug that would have stopped `ALREADY_VERIFIED` firing once a channel held two rows, added the missing `OTP_ISSUED`/`OTP_FAILED`/`EMAIL_VERIFIED`/`PHONE_VERIFIED` audit rows, and restored 15 T-039 route tests an earlier commit had overwritten. Deferred: `start` remains an authenticated 5-per-hour "send to any address I name" primitive with no step-up (now audited), and its per-destination budget is shared across OTP purposes, so it can burn a stranger's send budget — both pre-existing properties of `issueOtp`, widened by this route.

#### F-082 — One account: choose your side per trade, and the selling limit

- **Journey:** Sell on Komtru
- **Actor:** buyer, seller, merchant
- **Backend scope:** A certified merchant can buy (the sell-only rule is gone). The selling limit for an
  account without merchant status — ₦200,000 per trade and ₦2,000,000 per Lagos day, set in
  `config/fees.yaml` under `casual_sell_limit` — enforced wherever the seller commits: creating a trade
  as seller, sending it, countering and accepting. `POST /trades/preview` reports what is left today.
- **Frontend scope:** No Buy/Sell switch and no Shop, Orders or Listings tabs. Start Trade asks "Are you
  buying or selling?" and opens the buyer's or the seller's flow; the seller's flow warns over the limit
  and points to merchant status. _No new reference screen._ **Amended 2026-11-22:** the switch and the
  Sell tabs come back under F-083. The side step and the limit stay.
- **Status:** Done
- **Progress note (2026-12-05), local check:** **Done.** Both halves staging could not reach now pass — `pnpm staging-check --feature F-082 --target local`, **33/33** (`docs/local-check/F-082/result.md`). **The per-day cap:** a casual seller who has already committed the day's allowance is refused ₦200,000, which is _exactly_ the per-trade cap and so cannot be the per-trade rule refusing it; the screen reads "Over what you can sell today … you have ₦100,000 left today" and Continue is disabled. The day is committed by sending nine real trades through the platform's own routes, reading `sellLimit` off the preview before each — never by writing a total. **The merchant half:** an account holding an ACTIVE MERCHANT capability carries straight past the ₦200,000 cap with no warning, because the cap is what merchant status lifts, and can still take the buyer side, which the 2026-11-20 ruling made true. Together with the staging record's per-trade half, every part of the feature is proven.
- **Progress note (2026-12-04), staging check:** `pnpm staging-check --feature F-082` passes **26/26 steps** against `https://staging.komtru.com` (`docs/staging-check/F-082/result.md`). Proven end to end: `/trade/new` asks "Are you buying or selling?" with the current mode's side marked Selected; choosing to sell opens the seller's own flow on an account that has only ever bought; a ₦250,000 price is stopped there and then with "Over your ₦200,000 limit per trade" and a pointer to merchant status; lowering it to ₦50,000 clears the warning and the flow carries on, so it was the limit and not the account. Nothing was sent. **Not proven, so this is not Done:** the per-day half of the limit ("Over what you can sell today"), which needs committed sales and therefore funding, and the merchant half — a certified merchant buying, and certification lifting the limit — because the `merchant` persona has never been provisioned.
- **Depends on:** F-012, F-017, F-040
- **MVP:** yes
- **Note:** Opened 2026-11-20 by the owner. Design
  `docs/superpowers/specs/2026-11-20-one-account-trade-sides-design.md`. A trade counts toward the day
  once the seller has committed to it (accepted, or the seller's own terms are on the table), on the day
  it was accepted or the seller's terms were put up; cancelled, declined, rejected, expired and
  cancelled-and-refunded trades do not count.

#### F-083 — Buy and Sell dashboards behind a switch

- **Journey:** Account, trust & support
- **Actor:** buyer, seller, merchant
- **Backend scope:** One account, unchanged from F-082. A summary read for each dashboard if the trade list
  cannot supply it (money figures come from the backend, never computed in the browser).
- **Frontend scope:** The Buy/Sell switch (Y2) returns for every account, as a view preference, free to
  flip. Buy: Home, Trades, Messages, Discover, Account, with Trades listing only the trades where the
  person is the buyer. Sell: Shop, Orders, Payouts, Messages, Account, with Orders listing only the trades
  where they are the seller. Buy · Home is the buyer's dashboard (Z1, H-01, DX-03, TX-02). Sell · Shop is
  the seller's dashboard (Seller-1, H-02, DX-04, TX-03), with the KPI strip and, without merchant status,
  what is left of today's selling limit. Orders brings back AC8 and DX-18 from before F-082. Create a trade
  keeps "Are you buying or selling?" and preselects the side the person is in. No Listings.
- **Status:** Done
- **Progress note (2026-12-05), local check:** **Done.** `pnpm staging-check --feature F-083 --target local` passes **24/24** (`docs/local-check/F-083/result.md`), proving the direction the staging walk could not: an account that has **sold**. Sell · Shop draws the seller's dashboard for the account that took the seller side of a funded trade, Orders lists it under Active Orders with the buyer's name, and switching to Buy shows the buyer's dashboard with no sign of it — the same trade, present on one side and absent on the other, which is what a side filter means. The staging record proves the empty direction; neither is the whole feature alone. **Two open findings, neither stopping a user from doing the thing:** a link or bookmark straight to `/shop` still draws Sell's dashboard under Buy's navigation, because the mode is a cookie the switch writes; and the In-escrow and Returns tiles stay blank because the platform does not report those numbers yet. Both need their own work and are recorded here rather than held against the switch.
- **Progress note (2026-12-04), staging check:** `pnpm staging-check --feature F-083` passes **31/31 steps** against `https://staging.komtru.com` (`docs/staging-check/F-083/result.md`). Proven end to end: Buy · Home lists the person's own trades; pressing **Sell** lands on `/shop` with the KPI strip the platform can actually report and the merchant-status pointer, and the phone navigation becomes Shop and Orders; Orders is empty on an account with eight purchases, which is the side filter proving itself; pressing **Buy** returns to Home with Buy's navigation and those trades. **Not proven, so this is not Done:** the filter in the other direction, since the persona has sold nothing and "Trades lists only purchases" therefore has nothing to exclude, and the In-escrow and Returns tiles, which the platform does not report. **Defect found on the deployed app:** a link or bookmark straight to `/shop` draws Sell's dashboard under **Buy's** navigation — the mode is a cookie the switch writes, so arriving without pressing the switch leaves the two disagreeing. Pressing it makes them agree, so the walk passes; it is still wrong for anyone who bookmarks their shop.
- **Depends on:** F-082
- **MVP:** yes
- **Note:** Opened 2026-11-22 by the owner. Design `docs/superpowers/specs/2026-11-22-buy-sell-dashboards-design.md`. Someone who has not chosen lands on Buy. A
  certified merchant lands on Sell and can switch to Buy.
- **Progress note (2026-11-22):** Merged to `staging`. Built in one pass: the switch for everyone (merchants start
  on Sell), the Sell nav, Shop with the KPI strip (the payout balance, to ship, with the buyer) and the
  merchant-status pointer, Orders (AC8, DX-18) back from git, Trades and Home split by side, and Start Trade
  preselecting the mode's side with a Continue. Reviewed; the fixes are in (Shop's see-all opens every sale,
  side-filtered paging keeps reading). The reference's In escrow and Returns inbound tiles are left out: the
  platform reports neither. **Not Done:** `pnpm visual-check` has not been run on Shop and Home (captures only),
  and the switch has not been tried on staging.

#### F-084 — Tell people which verification step they still owe

- **Journey:** Account, trust & support
- **Actor:** buyer, seller
- **Backend scope:** None. Reads `GET /me` (`contacts`, `verificationLevel`) and the verification status F-045
  already serves.
- **Frontend scope:** A "Finish verifying" card at the top of Buy's Home and Sell's Shop (F-083), naming each
  missing step and linking to it on VF1: confirm your email (signed up with a phone), confirm your phone (signed
  up with an email), and verify your ID (required on Sell, where it lets buyers pay into your trades;
  recommended on Buy). An ID check in review says so. The card can't be dismissed while a required step is open,
  and the optional one has "Not now". _No new reference screen._
- **Status:** Done
- **Progress note (2026-12-05), local check:** **Done.** `pnpm staging-check --feature F-084 --target local` passes **32/32** (`docs/local-check/F-084/result.md`), proving the half no deployed persona can reach, because the provisioner verifies both contacts on everyone. An account that confirmed one contact and not the other is told exactly which one it owes, in words that name the one it has: Buy · Home reads "Confirm your phone — You signed up with your email…", marked Required, "1 step left before you can trade freely", with the email step absent because it is done; Sell · Shop makes both steps Required, the count 2, and offers no "Not now". Pressing "Not now" on Buy removes the optional ID step and leaves the required contact step, so the card is about what is owed rather than what was dismissed. The "In review" and "Try again" states remain unwalked — they belong to the ID check itself (F-045) rather than to telling someone what they owe.
- **Progress note (2026-12-04), staging check:** `pnpm staging-check --feature F-084` passes **35/35 steps** against `https://staging.komtru.com` (`docs/staging-check/F-084/result.md`). Proven end to end: the "Finish verifying" card sits on both dashboards and says a different thing per side — Buy · Home offers it as "Recommended. A verified ID raises your trust…" with a "Not now", while Sell · Shop states "1 step left before you can trade freely.", warns that "Buyers can't pay into a trade you're selling until your ID is verified.", marks it "Required" and offers **no** "Not now"; the step opens VF1 at its identity section; pressing "Not now" removes the card on Buy while the required copy survives on Sell. **Not proven, so this is not Done:** the email and phone steps at all, because the provisioner verifies both contacts on every persona and nobody exists in the half-verified state those steps are written for, and the "In review" and "Try again" states, which need a real ID check in flight. **Found:** "Not now" is stored per device, so the same person is asked again on their phone — intended, but it reads like the first dismissal failing.
- **Depends on:** F-081, F-083
- **MVP:** yes
- **Note:** Opened 2026-11-22 by the owner. Design `docs/superpowers/specs/2026-11-22-verification-checklist-design.md`.
  Information only: every refusal stays the server's. Offered and not chosen: a status on the Account →
  Verification row, a prompt at the blocked action, and an onboarding step after sign-up.
- **Progress note (2026-11-22):** Merged to `staging`. The card is `src/home/VerificationChecklist.tsx` over the
  pure rules in `src/home/verificationSteps.ts`, at the top of Home and Shop, empty states included. Contact
  steps need only `/me` and show even when the verification status can't be read; the ID step joins once it is
  read (In review, Try again, Required on Sell, Recommended with Not now on Buy, remembered per account on the
  device). VF1 gained `#contact` and `#identity` and scrolls to them once they render. Reviewed and fixed. No
  reference frame exists for the card, so it was checked by eye through the stand-in
  (`docs/ui-review/F-084/README.md`). **Not Done:** not yet seen on staging.

## 3. Coverage table

Every ticket in `docs/tickets/`, in id order, with the feature that absorbs it.

| T- id | Title                                                                     | Ticket status | Feature | Feature status               |
| ----- | ------------------------------------------------------------------------- | ------------- | ------- | ---------------------------- |
| T-001 | Cannibalization audit                                                     | Done          | F-001   | Done                         |
| T-002 | Monorepo scaffold and shared config                                       | Done          | F-001   | Done                         |
| T-003 | Local infrastructure and environment wiring                               | Done          | F-001   | Done                         |
| T-004 | CI workflows per app                                                      | Done          | F-001   | Done                         |
| T-005 | Hosting confirmation and real deploy jobs                                 | Done          | F-075   | Done                         |
| T-006 | Build-agent tooling prerequisites                                         | Done          | F-001   | Done                         |
| T-010 | `shared-types` foundations                                                | Done          | F-002   | Done                         |
| T-011 | `ui-kit` tokens, fonts and brand mark                                     | Done          | F-002   | Done                         |
| T-012 | `ui-kit` core primitives and Storybook                                    | Done          | F-002   | Done                         |
| T-013 | `ui-kit` layout shells                                                    | Done          | F-002   | Done                         |
| T-014 | `ui-kit` TrustOps patterns                                                | Done          | F-002   | Done                         |
| T-015 | `api-client`                                                              | Done          | F-002   | Done                         |
| T-016 | Visual-check harness                                                      | Done          | F-002   | Done                         |
| T-017 | Next.js app foundation                                                    | Done          | F-002   | Done                         |
| T-020 | Backend skeleton                                                          | Done          | F-003   | Done                         |
| T-021 | Database foundation                                                       | Done          | F-003   | Done                         |
| T-022 | Migration-safety check                                                    | Done          | F-003   | Done                         |
| T-023 | Redis, BullMQ and scheduler                                               | Done          | F-003   | Done                         |
| T-024 | Domain events: outbox and typed bus                                       | Done          | F-003   | Done                         |
| T-025 | HTTP cross-cutting: pagination, idempotency, rate limits, validation      | Done          | F-004   | Done                         |
| T-026 | Platform crypto and identifiers                                           | Done          | F-004   | Done                         |
| T-027 | Socket gateway                                                            | Done          | F-007   | Done                         |
| T-028 | Outbound provider calls                                                   | Done          | F-004   | Done                         |
| T-029 | Isolate the integration suite's shared Redis and queues                   | Not started   | F-005   | Not started                  |
| T-030 | Identity schema                                                           | Done          | F-011   | Done                         |
| T-031 | Sessions, tokens and principal resolution                                 | Done          | F-011   | Done                         |
| T-032 | Registration, OTP and password login                                      | Done          | F-011   | Done                         |
| T-033 | Username system                                                           | Done          | F-011   | Done                         |
| T-034 | Social login                                                              | Not started   | F-014   | Not started                  |
| T-035 | Party lookup and invitations                                              | Done          | F-017   | Not started                  |
| T-036 | Devices, MFA and passkeys                                                 | Done          | F-011   | Done                         |
| T-037 | RBAC catalog, staff login and admin endpoints                             | Done          | F-049   | Done                         |
| T-038 | Staff invitations                                                         | Done          | F-049   | Done                         |
| T-039 | Account lifecycle, recovery and NDPA hooks                                | Done          | F-045   | Backend done, UI outstanding |
| T-040 | Files and evidence (M20)                                                  | Done          | F-008   | Done                         |
| T-041 | Avatars                                                                   | Done          | F-008   | Done                         |
| T-042 | Saved delivery addresses                                                  | Done          | F-044   | Backend done, UI outstanding |
| T-045 | Notifications delivery pipeline (M11)                                     | Done          | F-007   | Done                         |
| T-046 | Location catalog: states, cities and city requests                        | Done          | F-044   | Backend done, UI outstanding |
| T-047 | Fee schedule file                                                         | Done          | F-006   | Done                         |
| T-048 | Configuration (M17)                                                       | Done          | F-006   | Done                         |
| T-049 | Trade Standards by category                                               | Done          | F-017   | Not started                  |
| T-050 | Verification core: NIN/BVN, liveness, levels                              | Done          | F-045   | Backend done, UI outstanding |
| T-051 | Business verification, bank name-match, address, social proof             | Done          | F-040   | Not started                  |
| T-052 | Duplicate identity detection and KYC review queue                         | Done          | F-051   | Done                         |
| T-055 | Merchant applications and certification                                   | Not started   | F-040   | Not started                  |
| T-056 | Listings lifecycle, images and stock                                      | Done          | F-041   | Done                         |
| T-057 | Search and discovery (M19)                                                | Not started   | F-015   | Not started                  |
| T-060 | Trade schema, state machine and audit                                     | Done          | F-017   | Not started                  |
| T-061 | Proposal flow                                                             | Done          | F-017   | Not started                  |
| T-062 | Proposal risk hold and TrustOps review                                    | Not started   | F-021   | Not started                  |
| T-063 | Orders and multi-item trades (M9)                                         | Not started   | F-017   | Not started                  |
| T-064 | Fulfilment: ship step, delivery signals, deadlines                        | Done          | F-026   | Backend done, UI outstanding |
| T-065 | Inspection and completion                                                 | Done          | F-027   | Backend done, UI outstanding |
| T-066 | Post-funding cancellation and can't-fulfil refunds                        | Not started   | F-030   | Not started                  |
| T-067 | IMEI verification                                                         | Not started   | F-020   | Not started                  |
| T-068 | Trade realtime, notifications and deep links                              | Not started   | F-022   | Not started                  |
| T-070 | Double-entry ledger core                                                  | Done          | F-009   | Done                         |
| T-071 | Provider adapter and Paystack                                             | Done          | F-009   | Done                         |
| T-072 | Funding a trade                                                           | Done          | F-024   | Done                         |
| T-073 | Payout accounts, preferences and payouts                                  | Not started   | F-037   | Not started                  |
| T-074 | Release and settlement                                                    | Done          | F-027   | Backend done, UI outstanding |
| T-075 | Refunds                                                                   | Not started   | F-030   | Not started                  |
| T-076 | Chargebacks, reconciliation and settlement operations                     | Not started   | F-053   | Not started                  |
| T-077 | Komtru Wallet top-up                                                      | Blocked       | F-025   | Not started                  |
| T-080 | Disputes core                                                             | Not started   | F-032   | Not started                  |
| T-081 | Evidence comparison and dispute read models                               | Not started   | F-032   | Not started                  |
| T-085 | Logistics schema and Park seed                                            | Not started   | F-065   | Not started                  |
| T-086 | Logistics auth, companies and members                                     | Not started   | F-065   | Not started                  |
| T-087 | Package pipeline and ship-to-company                                      | Not started   | F-066   | Not started                  |
| T-090 | Park schema                                                               | Not started   | F-060   | Not started                  |
| T-091 | Hub onboarding, activation and lifecycle                                  | Not started   | F-060   | Not started                  |
| T-092 | Custody operations API                                                    | Not started   | F-061   | Not started                  |
| T-093 | Park and trade integration                                                | Not started   | F-062   | Not started                  |
| T-094 | Park cash-fee notices and handover log                                    | Not started   | F-063   | Not started                  |
| T-095 | Park TrustOps read models                                                 | Not started   | F-064   | Not started                  |
| T-100 | Support tickets (M10)                                                     | Not started   | F-048   | Not started                  |
| T-101 | Risk and fraud (M13)                                                      | Not started   | F-052   | Not started                  |
| T-102 | Reputation and ratings (M12)                                              | Not started   | F-016   | Not started                  |
| T-103 | Administration: impersonation and admin action log (M14, adapted)         | Not started   | F-054   | Not started                  |
| T-104 | Audit and compliance (M15)                                                | Not started   | F-055   | Not started                  |
| T-105 | Reporting, analytics and seller insights (M16)                            | Not started   | F-039   | Not started                  |
| T-106 | Referral and growth (M18)                                                 | Not started   | F-039   | Not started                  |
| T-107 | Universal case model, work queue and advisory                             | Done          | F-050   | Done                         |
| T-108 | Trade messaging                                                           | Not started   | F-047   | Not started                  |
| T-110 | App scaffold and shells                                                   | Done          | F-012   | Done                         |
| T-111 | Entry and authentication                                                  | Done          | F-011   | Done                         |
| T-112 | First-time onboarding                                                     | Not started   | F-013   | Not started                  |
| T-113 | Home and discovery                                                        | Not started   | F-015   | Not started                  |
| T-114 | Seller profile and Trust Passport                                         | Not started   | F-016   | Not started                  |
| T-115 | Create and propose a trade                                                | Not started   | F-017   | Not started                  |
| T-116 | Buyer trade core and canonical trade detail                               | Not started   | F-022   | Not started                  |
| T-117 | Escrow funding                                                            | Done          | F-024   | Done                         |
| T-118 | Delivery, pickup PIN and inspection                                       | Not started   | F-027   | Backend done, UI outstanding |
| T-119 | Cancellation and refunds                                                  | Not started   | F-030   | Not started                  |
| T-120 | Disputes (buyer and seller)                                               | Not started   | F-032   | Not started                  |
| T-121 | Apply for merchant certification                                          | Not started   | F-040   | Not started                  |
| T-122 | Shop and listings                                                         | Done          | F-041   | Done                         |
| T-123 | Seller trade handling and shipping                                        | Not started   | F-026   | Backend done, UI outstanding |
| T-124 | Seller payouts                                                            | Not started   | F-037   | Not started                  |
| T-125 | Seller insights                                                           | Not started   | F-039   | Not started                  |
| T-126 | Trust, account and settings                                               | Not started   | F-046   | Not started                  |
| T-127 | Reviews                                                                   | Not started   | F-038   | Not started                  |
| T-128 | Messaging                                                                 | Not started   | F-047   | Not started                  |
| T-129 | Help and support                                                          | Not started   | F-048   | Not started                  |
| T-130 | Park Hub application                                                      | Not started   | F-060   | Not started                  |
| T-131 | Wallet top-up                                                             | Blocked       | F-025   | Not started                  |
| T-140 | Console scaffold, shell and staff auth                                    | Done          | F-049   | Done                         |
| T-141 | Work queue and universal case                                             | Done          | F-050   | Done                         |
| T-142 | Trade proposals                                                           | Not started   | F-021   | Not started                  |
| T-143 | Disputes                                                                  | Not started   | F-035   | Not started                  |
| T-144 | Identity review                                                           | Done          | F-051   | Done                         |
| T-145 | Fraud signals and restrictions                                            | Not started   | F-052   | Not started                  |
| T-146 | Settlement operations                                                     | Not started   | F-053   | Not started                  |
| T-147 | Park applications, registration and lifecycle                             | Not started   | F-060   | Not started                  |
| T-148 | Park network and custody                                                  | Not started   | F-064   | Not started                  |
| T-149 | Logistics companies and packages                                          | Not started   | F-066   | Not started                  |
| T-150 | Directory, roles and approvals                                            | Not started   | F-054   | Not started                  |
| T-151 | Support tickets console                                                   | Not started   | F-048   | Not started                  |
| T-152 | Audit and compliance                                                      | Not started   | F-055   | Not started                  |
| T-153 | Overview, configuration, notifications and analytics                      | Not started   | F-056   | Not started                  |
| T-154 | Merchant certification review                                             | Not started   | F-040   | Not started                  |
| T-155 | Location catalog management                                               | Not started   | F-056   | Not started                  |
| T-160 | Portal scaffold and login                                                 | Not started   | F-065   | Not started                  |
| T-161 | Team management                                                           | Not started   | F-065   | Not started                  |
| T-162 | Packages                                                                  | Not started   | F-066   | Not started                  |
| T-170 | App scaffold, login and hub context                                       | Not started   | F-061   | Not started                  |
| T-171 | Hub dashboard and log arrival                                             | Not started   | F-061   | Not started                  |
| T-172 | Inspection, damage and incidents                                          | Not started   | F-061   | Not started                  |
| T-173 | Safe handover                                                             | Not started   | F-062   | Not started                  |
| T-174 | Handover log, hub profile and staff                                       | Not started   | F-063   | Not started                  |
| T-180 | End-to-end critical paths                                                 | Not started   | F-076   | Not started                  |
| T-181 | Load and resilience                                                       | Not started   | F-079   | Not started                  |
| T-182 | Security review                                                           | Not started   | F-077   | Not started                  |
| T-183 | Definition-of-done audit and first push                                   | Not started   | F-078   | Not started                  |
| T-190 | Remap the screen index to Living Master v2 and re-scope the UI tickets    | Done          | F-010   | Done                         |
| T-191 | Rework T-110 shells to the v2 desktop, tablet and mode switch             | Done          | F-012   | Done                         |
| T-192 | Create a trade: buyer starts, seller completes                            | Not started   | F-018   | Not started                  |
| T-193 | Create a trade: seller starts, buyer completes                            | Not started   | F-019   | Not started                  |
| T-194 | Trade workspace supporting screens: funding, terms, agreement and payment | Done          | F-023   | Done                         |
| T-195 | Trade workspace supporting screens: delivery and evidence                 | Done          | F-028   | Done                         |
| T-196 | Trade workspace supporting screens: resolution and issue reporting        | Not started   | F-032   | Not started                  |
| T-197 | Proof media: capture, check and compare                                   | Done          | F-029   | Done                         |
| T-198 | Lifecycle exceptions and trade extras                                     | Not started   | F-031   | Not started                  |
| T-199 | Resolution execution: return track                                        | Not started   | F-033   | Not started                  |
| T-200 | Resolution execution: replacement and mutual settlement                   | Not started   | F-034   | Not started                  |
| T-201 | Resolution execution: return custody at the hub                           | Not started   | F-036   | Not started                  |
| T-202 | Seller shop settings and catalogue import                                 | Not started   | F-042   | Not started                  |
| T-203 | Seller customers, tax documents and badges                                | Not started   | F-043   | Not started                  |
| T-204 | Account basics, money documents and system states                         | Not started   | F-044   | Backend done, UI outstanding |
| T-205 | Account security and lifecycle                                            | Not started   | F-045   | Backend done, UI outstanding |
| T-206 | Park agent hub tools and hub count                                        | Not started   | F-063   | Not started                  |
| T-207 | Desktop: arrive, home and discover                                        | Done          | F-067   | Done                         |
| T-208 | Desktop: propose, agree and fund                                          | Done          | F-068   | Done                         |
| T-209 | Desktop: fulfil, deliver, inspect and complete                            | Done          | F-069   | Done                         |
| T-210 | Desktop: issues and resolution, messages, trust and account               | Not started   | F-071   | Not started                  |
| T-211 | Desktop: help, documents and settings                                     | Not started   | F-071   | Not started                  |
| T-212 | Tablet: arrive, home, discover, propose and fund                          | Done          | F-072   | Done                         |
| T-213 | Tablet: fulfil, deliver, inspect and payouts                              | Done          | F-073   | Done                         |
| T-214 | Tablet: issues, messages, account and help                                | Not started   | F-074   | Not started                  |
| T-215 | TrustOps: operations control, knowledge and quality                       | Not started   | F-057   | Not started                  |
| T-216 | TrustOps: governance                                                      | Not started   | F-057   | Not started                  |
| T-217 | TrustOps: treasury and communications                                     | Not started   | F-058   | Not started                  |
| T-218 | TrustOps: field audits                                                    | Not started   | F-058   | Not started                  |
| T-219 | TrustOps: people development                                              | Not started   | F-059   | Not started                  |
| T-220 | TrustOps: tablet                                                          | Not started   | F-059   | Not started                  |
| T-221 | Desktop and tablet: issues and resolution                                 | Not started   | F-070   | Built, check passed          |
| T-222 | Re-base TabBar to v2 mobile styling                                       | Done          | F-012   | Done                         |

## 4. Verification

Computed from `docs/tickets/*.md` by parsing every `### T-nnn — …` heading.

```
Total T- ids found in docs/tickets/ : 168
Total T- ids mapped to a feature    : 168
Unmapped ids                        : none
Double-mapped ids                   : none
Features                            : 79
Feature dependency cycles           : none
```

Per-journey totals:

| Journey                                 | Features | T- ids  | v2 screens | Done   | Backend done, UI outstanding | Not started |
| --------------------------------------- | -------- | ------- | ---------- | ------ | ---------------------------- | ----------- |
| Platform (not a user journey)           | 10       | 31      | 0          | 9      | 0                            | 1           |
| Arrive & verify                         | 4        | 11      | 16         | 2      | 0                            | 2           |
| Home & discover                         | 2        | 4       | 16         | 0      | 0                            | 2           |
| Propose & agree                         | 5        | 11      | 34         | 0      | 0                            | 5           |
| The trade workspace                     | 2        | 3       | 23         | 0      | 0                            | 2           |
| Fund & protect                          | 2        | 4       | 7          | 0      | 1                            | 1           |
| Fulfil & dispatch                       | 1        | 2       | 11         | 0      | 1                            | 0           |
| Deliver & inspect                       | 3        | 5       | 26         | 0      | 1                            | 2           |
| Issues & resolution                     | 7        | 12      | 53         | 0      | 0                            | 7           |
| Complete & grow                         | 3        | 6       | 10         | 0      | 0                            | 3           |
| Sell on Komtru                          | 4        | 8       | 27         | 0      | 0                            | 4           |
| Account, trust & support                | 5        | 12      | 44         | 0      | 2                            | 3           |
| TrustOps console                        | 11       | 23      | 66         | 2      | 1                            | 8           |
| Park network                            | 5        | 15      | 30         | 0      | 0                            | 5           |
| Logistics partner                       | 2        | 7       | 4          | 0      | 0                            | 2           |
| Desktop & tablet journeys               | 8        | 9       | 70         | 0      | 0                            | 8           |
| Launch & assurance (not a user journey) | 5        | 5       | 0          | 0      | 0                            | 5           |
| **Total**                               | **79**   | **168** | **437**    | **13** | **6**                        | **60**      |

Progress, old unit against new:

|             | Old (tickets) | New (features) |
| ----------- | ------------- | -------------- |
| MVP         | 58/112 (52%)  | 13/51 (25%)    |
| Whole build | 58/168 (35%)  | 13/79 (16%)    |

The 437 rows of `screens-v2.tsv` are accounted for as well: the 79 features carry
437 mapped v2 screens, which is every row of
`docs/design-reference/SCREEN_INDEX.md`.

## 5. Gaps found

Listed, not invented. No ticket was created and no scope was added.

1. **Location catalog management (T-155) maps to zero v2 screens.** The console needs a way to
   add cities and resolve city requests — T-046 exposes the endpoints and `docs/MVP.md` names Q16
   as blocking on which cities seed the catalog — but Living Master v2 draws no screen for it.
   Absorbed into F-056 with no frontend.
2. **The Park agent app has no sign-in screen (T-170).** U1–U6 start at the hub dashboard. The
   app needs scaffold, login and hub context and v2 does not draw them. Absorbed into F-061.
3. **The logistics partner portal has no screens at all (T-160, T-161, T-162).** Portal scaffold,
   login, team management and packages are specified in epic 15 and drawn nowhere in v2. F-065
   and F-066 are the only non-platform features with zero frontend reference.
4. **Staff login, staff MFA and staff invitation acceptance have no reference screen** — stated
   in T-140 itself. F-049 is marked Done on that basis; the screens were built without a
   reference.
5. **Referral and growth (T-106) has no screen anywhere in v2.** It is backend-only and deferred.
   Parked inside F-039 rather than given a surface this document would have had to invent.
6. **Multi-item orders (T-063) has no screen of its own.** The item steps live inside v2's
   Create a Trade flow and the only order-level screen is Active Orders (AC8), owned by T-123.
   Absorbed into F-017 so the proposal backend ships whole.
7. **`tools/tickets/progress.py` over-counts the MVP by three.** `mvp_ids()` regex-scrapes T- ids
   out of `MVP.md`'s Included prose, so it picks up T-201, T-210 and T-214 from the sentences
   that say they are _deferred_ ("Return custody at a hub (T-201) stays deferred"; "split out of
   T-210 and T-214"). The real cut is 77 included, making the old MVP target 109 rather than 112
   and the old percentage 53% rather than 52%. This document uses the prose cut, so F-036, F-071
   and F-074 are marked MVP **no**.

## 6. Features that were hard to place

- **The trade workspace (F-022).** v2 collapsed 14 v1 trade screens into one tabbed, role-aware
  surface of 9 screens with 18 supporting sheets, 4 funding/terms screens, 4 lifecycle
  exceptions, 8 proof-media screens and 5 trade extras — 48 screens, four or five cycles in one
  journey. It is split along the seams the reference itself uses: the workspace shell (F-022),
  terms and payment (F-023), delivery and evidence (F-028), proof media (F-029), resolution
  sheets (inside F-032) and lifecycle exceptions (F-031). Each is one cycle and each has a
  distinct backend owner.
- **Dispute decisions (F-035).** T-143 is a console ticket, but putting it in the TrustOps
  journey would reproduce the exact failure this re-plan fixes: a dispute a buyer can open and
  nobody can decide. It sits in Issues & resolution, with staff as the actor.
- **Desktop and tablet (F-067–F-074).** These look like a layer, and they are the one place the
  layer shape survives. It survives because v2 draws them that way: Desktop · 01–11 and
  Tablet · 01–11 are whole-journey layouts, not responsive variants of individual screens, and
  T-190 already scoped the tickets that way. Each feature is named for the journey it covers, so
  the mobile journey and its wide layout are adjacent in build order rather than in separate epics.
- **The ledger core and reconciliation (F-009, F-053).** The temptation is to call F-009 "Pay for
  a trade" and F-053 "Get your money back". Neither is true: the ledger has no screen and
  reconciliation is a staff tool. F-009 is a platform feature; F-053 is a console feature. Being
  honest about this is cheaper than a feature whose definition of done nobody can demonstrate.
