# F-084 — Tell people which verification step they still owe

- **Result:** **PASS**
- **Ran:** 2026-12-04T17:38:50.833Z
- **App:** https://staging.komtru.com (target `app`) against https://staging-api.komtru.com
- **Persona:** buyer — @stagingcheckbuyer, staging-check-buyer@komtru.invalid
- **Staging commit:** `aeff4efc`
- **Side effects:**
  - Reads only on staging. “Not now” writes one key into this run’s own browser storage, which is thrown away with the browser context — the platform is never told.

## What a pass means

A person is told, on the dashboard they land on, which verification step they still owe and what it would let them do — and the card says a different thing on each side of the switch, because the step matters differently: on Buy · Home their unverified ID is “Recommended”, with a “Not now” that puts it away; on Sell · Shop the same step is “Required”, reading “Buyers can’t pay into a trade you’re selling until your ID is verified”, with no way to dismiss it. The card names only what is actually owed — this account’s email and phone are both confirmed, and neither is mentioned — and each step opens the verification screen at the place it is done.

## Steps

1. pass — open the dashboard a buyer lands on
2. pass — the card is at the top of Home
3. pass — and says how much is left
4. pass — naming the step that is owed
5. pass — and what it is for on this side
6. pass — nothing already done is asked for — this account’s email is confirmed
7. pass — nor its phone
8. pass — nothing on Buy is required of them
9. pass — screenshot F-084-home-recommended
10. pass — follow the step to where it is done
11. pass — the verification screen opened
12. pass — at the identity section
13. pass — which is the step the card named
14. pass — and the contacts the card did not mention are shown as done
15. pass — screenshot VF1-identity-section
16. pass — back to Home
17. pass — switch to the selling side
18. pass — the card is at the top of Shop too
19. pass — and on this side it counts as something that blocks them
20. pass — the reason is the seller’s one, not the buyer’s
21. pass — see “Required”
22. pass — a required step cannot be put away
23. pass — and is not softened
24. pass — screenshot F-084-shop-required
25. pass — switch back to Buy
26. pass — the optional step is offered again
27. pass — put the optional step away
28. pass — the card goes, because nothing else was owed on this side
29. pass — do not see “Verify your ID”
30. pass — and the dashboard underneath it is otherwise unchanged
31. pass — screenshot F-084-home-not-now
32. pass — switch to Sell once more
33. pass — the required step is still on Shop
34. pass — put away on Buy, still demanded on Sell
35. pass — screenshot F-084-shop-still-required

## What this run found

- The card can only ever say what this account owes, and this account owes one thing. The email and phone steps — the ones F-084 is mostly about, for somebody who signed up with one and not the other — are unreachable with the personas as provisioned: the provisioner verifies both contacts, so no persona exists in the half-verified state those steps are written for.
- “In review” and “Try again” are unreachable for the same reason. Both come from a real ID check in flight or rejected, and no walk submits one — an ID check on staging goes through NIN or BVN and a selfie against the national record.
- “Not now” is remembered per account in the browser’s own storage, so it is per DEVICE: the same person on their phone is asked again. That is the design, and it is worth saying out loud, because a person who puts it away twice may read the second ask as the first one not having worked.

## Screenshots

- `docs/staging-check/F-084/01-F-084-home-recommended.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-084/02-VF1-identity-section.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-084/03-F-084-shop-required.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-084/04-F-084-home-not-now.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-084/05-F-084-shop-still-required.png` (not committed; re-run to regenerate)
