# F-016 — View a seller's profile and Trust Passport

Scope: T-102 (reputation, M12) and T-114 (I1, I2, I4, Customer-6). Spec: `docs/specs/module-12-reputation.md`.
Migration slot: 0060 (the only one in this batch).

## Decisions taken (documented defaults; owner questions are in the final report)

- **New module `reputation`** (the `trust` module is M6 identity confidence and stays separate, M12 §0).
- **Score** is M12 §4 verbatim, computed in one pure function from the counters, never writable (D1). No
  decay: M12 does not define one and the feature map's word "decay" has no formula behind it, so none is shipped.
- **Counters** move on events only: `trades.trade.state_changed` to `SETTLED` (completed, both parties) and to
  `CANCELLED_REFUNDED` (cancelled, both parties); `disputes.dispute.opened` (involved, no score effect, D3);
  `disputes.dispute.resolved` and `disputes.appeal.resolved` (at-fault). Fault is attributed only on a FULL
  outcome from a reviewer (REFUND_BUYER_FULL: seller; RELEASE_SELLER_FULL: buyer). Partial and mediated: none.
  One `dispute_records` row per dispute makes an appeal overturn move the fault instead of double-counting it.
- **Event name** `reputation.score.changed`: the platform envelope needs three segments, `score_changed` has two.
- **Ratings** after COMPLETED/SETTLED within `reputation.rating_submission_window_days` (14); one per party per
  trade; one public response per rating. Backend only here: the screens are F-038 (AC5, SR1, SR2).
- **Passport** is public at `GET /passports/:slug` (slug = username, or a certified merchant's storefront slug);
  a user who switched off discoverability by username is a 404, the same as nobody.
- **I4** needs a real backend: `user_blocks`, `user_reports`; block is enforced where a proposal is sent.
- Listings (I2's first tab) do not exist in the MVP (F-041), so the tab says so rather than drawing a catalogue.

## Tasks

1. Domain, test first: `score.ts`, `fault.ts`, `rating.ts` (window and eligibility), `passport.ts` (view mapping).
2. Schema + migration 0060 (`reputation_profiles`, `ratings`, `rating_responses`, `reputation_score_events`
   append-only, `dispute_records`, `user_blocks`, `user_reports`).
3. Services (counters, ratings, passport reads, safety) and subscribers; module, barrel, registry.
4. Routes: `GET /passports/:slug`, `/passports/:slug/ratings`, `GET /me/passport`, rating routes, I4 routes.
5. Trades: optional `blocks` port refusing a send to someone who blocked the sender.
6. `@komtru/api-client` endpoints and hooks.
7. Screens in `apps/web-app-ui`: public `/passport/[slug]` (I1), `/passport/[slug]/listings` (I2 tabs),
   `/passport/[slug]/report` (I4), signed-in `/account/passport` (Customer-6).
8. Visual check records in `docs/ui-review/T-114/`, review, fixes.

Verification is scoped to files touched: unit tests by path, `tsc` and eslint on `backend-api`, `api-client`,
`web-app-ui` only. Integration tests are written but not run here (infra is the orchestrator's).
