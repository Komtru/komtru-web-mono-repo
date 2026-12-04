# F-082 — One account: choose your side per trade, and the selling limit

- **Result:** **PASS**
- **Ran:** 2026-12-04T23:33:18.773Z
- **App:** http://localhost:3001 (target `app`) against http://localhost:7813
- **Persona:** merchant — @stagingcheckmerchant, staging-check-merchant@komtru.invalid
- **Also signed in:** seller — @stagingcheckseller, staging-check-seller@komtru.invalid, on http://localhost:3001
- **Commit:** `d064fece`
- **Side effects:**
  - Reads only. No trade is created: the seller’s flow writes nothing until “Send to buyer”, and this walk stops before it — on the casual seller’s half it could not get there if it tried, because the platform disables the control.
  - Needs setting up, and the setting-up writes: `pnpm local-check:sell-day` must have run today, and it leaves up to ten sent trades between the two consumer personas. They are deliberately not cancelled afterwards — a cancelled trade stops counting towards the day, which would undo the state this walk needs. They stop counting at midnight Lagos, so the walk needs the script again tomorrow.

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

Both halves of F-082 that no deployed run can reach. **The per-day cap:** a casual seller who has already committed today’s allowance is refused a price that is fine on its own — ₦200,000 is exactly the per-trade cap, so the per-trade rule has nothing to say, and the platform refuses it because of what is left today, in its own arithmetic and naming the figure. The day is committed first by `tools/staging-check/scripts/commit-sell-day.mjs`, which does it by sending real trades through the platform’s own routes, never by writing a total. **The merchant half**, which no deployed persona can show because the merchant persona was never provisioned: an account holding an ACTIVE MERCHANT capability has NO selling limit. The same seller flow that refuses a casual seller a ₦250,000 trade — over the ₦200,000 per-trade cap — carries a merchant straight past it with no warning and no mention of merchant status, because the cap is what merchant status lifts. And the merchant can still take the BUYER side, which the 2026-11-20 ruling made true and design §6.3’s original “sell-only while ACTIVE” would have refused.

## Steps

1. pass — start a trade without saying which side first _(merchant)_
2. pass — the platform asks which side _(merchant)_
3. pass — and a certified merchant is still offered the buyer side _(merchant)_
4. pass — see “I’m selling” _(merchant)_
5. pass — screenshot F-082-local-merchant-which-side _(merchant)_
6. pass — choose to sell _(merchant)_
7. pass — the seller’s own flow opened _(merchant)_
8. pass — name the buyer persona _(merchant)_
9. pass — leave the field, which runs the lookup _(merchant)_
10. pass — the buyer was found _(merchant)_
11. pass — fill label:Item _(merchant)_
12. pass — fill label:Agreed price _(merchant)_
13. pass — the category is settled, so the platform has priced the trade and knows the limit _(merchant)_
14. pass — and a merchant is not stopped at a price a casual seller is _(merchant)_
15. pass — nor told to get merchant status _(merchant)_
16. pass — carry on, which a casual seller at this price cannot _(merchant)_
17. pass — the flow moved on — so merchant status, not the price, is what decided it _(merchant)_
18. pass — screenshot F-082-local-merchant-over-the-casual-cap _(merchant)_
19. pass — the casual seller starts a sale of their own _(seller)_
20. pass — see “Who are you trading with?” _(seller)_
21. pass — name the buyer persona _(seller)_
22. pass — leave the field, which runs the lookup _(seller)_
23. pass — see “Profile found” _(seller)_
24. pass — fill label:Item _(seller)_
25. pass — fill label:Agreed price _(seller)_
26. pass — the category is settled, so the platform has read this seller’s limit _(seller)_
27. pass — the price on its own is within what a casual seller may put on one trade _(seller)_
28. pass — and yet it is refused — because of the day, which is F-082’s second rule _(seller)_
29. pass — the platform names the cap it is enforcing _(seller)_
30. pass — and what is left of it, with the two ways out _(seller)_
31. pass — one of which is offered as a link _(seller)_
32. pass — and the flow does not move on, where for the merchant above it did _(seller)_
33. pass — screenshot F-082-local-over-what-you-can-sell-today _(seller)_

## Screenshots

- `docs/local-check/F-082/01-F-082-local-merchant-which-side.png` (not committed; re-run to regenerate)
- `docs/local-check/F-082/02-F-082-local-merchant-over-the-casual-cap.png` (not committed; re-run to regenerate)
- `docs/local-check/F-082/03-F-082-local-over-what-you-can-sell-today.png` (not committed; re-run to regenerate)
