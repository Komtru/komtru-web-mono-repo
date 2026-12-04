# F-083 — Buy and Sell dashboards behind a switch

- **Result:** **PASS**
- **Ran:** 2026-12-04T23:35:55.822Z
- **App:** http://localhost:3001 (target `app`) against http://localhost:7813
- **Persona:** seller — @stagingcheckseller, staging-check-seller@komtru.invalid
- **Commit:** `d064fece`
- **Side effects:**
  - Reads only. The chosen mode is a cookie in this run’s own browser context, thrown away with the browser.

## This ran on a local stack, not on a deployment

Every process in this run was on one laptop: the API and the BullMQ worker from this worktree, the Next
dev servers, and the Docker Postgres and Redis of `pnpm infra:up`. The accounts it signed in as were
created by `tools/staging-check/scripts/seed-local.mjs` in that local database, and the KYC provider is
the deterministic `FAKE` adapter that development defaults to (`TRUST_KYC_PROVIDER`), not a real one.

**What that proves:** the platform’s own code — this commit’s backend, this commit’s screens, the real
migrations, the real jobs and the real money guard — carries a real user through this flow end to end, and
every gate on the way was satisfied rather than removed.

**What it does not prove:** that the DEPLOYED apps do, on the deployed database, against the deployed
providers. A staging record under `docs/staging-check/` is the only thing that says that, and this file is
deliberately not one. Anything that depends on a real provider (a real NIN against the national record, a
real liveness camera, a real courier) is out of this run’s reach by construction.

## What a pass means

The direction of the side filter the staging walk could not reach: an account that has SOLD. Sell · Shop draws the seller’s dashboard for the account that took the seller side of the funded trade, Orders lists that order under Active Orders with the buyer’s name on it, and switching to Buy shows the buyer’s dashboard with no sign of it — the same trade, present on one side and absent on the other, which is what a side filter means. The staging record proves the empty direction; this one proves the full one, and neither is the whole feature on its own.

## Steps

1. pass — open the dashboard the person lands on
2. pass — Buy · Home is the buyer’s dashboard
3. pass — and not the seller’s
4. pass — screenshot F-083-local-buy-home
5. pass — flip the switch to Sell
6. pass — Sell · Shop is the seller’s dashboard
7. pass — and switching took them to it
8. pass — the KPI strip reports the payout balance
9. pass — what is waiting to be shipped
10. pass — this account HAS sold, which staging’s persona never had
11. pass — the navigation is Sell’s
12. pass — wait for link:Orders
13. pass — screenshot F-083-local-sell-shop
14. pass — open Orders
15. pass — see “Active Orders”
16. pass — the sell side is not empty — the funded trade is an order
17. pass — and the order names the buyer it is for
18. pass — screenshot F-083-local-orders
19. pass — flip the switch back to Buy
20. pass — Buy · Home again
21. pass — be on /home
22. pass — do not see “Your selling activity”
23. pass — and the navigation is Buy’s again
24. pass — screenshot F-083-local-back-on-buy

## Screenshots

- `docs/local-check/F-083/01-F-083-local-buy-home.png` (not committed; re-run to regenerate)
- `docs/local-check/F-083/02-F-083-local-sell-shop.png` (not committed; re-run to regenerate)
- `docs/local-check/F-083/03-F-083-local-orders.png` (not committed; re-run to regenerate)
- `docs/local-check/F-083/04-F-083-local-back-on-buy.png` (not committed; re-run to regenerate)
