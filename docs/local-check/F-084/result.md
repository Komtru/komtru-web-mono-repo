# F-084 — Tell people which verification step they still owe

- **Result:** **PASS**
- **Ran:** 2026-12-04T23:35:35.788Z
- **App:** http://localhost:3001 (target `app`) against http://localhost:7813
- **Persona:** halfverified — @localcheckhalfverified, local-check-halfverified@komtru.invalid
- **Commit:** `d064fece`
- **Side effects:**
  - Reads only. “Not now” writes one key into this run’s own browser storage, which is thrown away with the browser context — the platform is never told.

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

The half of F-084 no deployed persona can reach: an account that confirmed one contact and not the other is told exactly which one it owes, in words that name the one it has. On Buy · Home the card reads “Confirm your phone — You signed up with your email…”, marked Required, and says “1 step left before you can trade freely”; the email step is absent, because that one is done. The ID step sits beside it as Recommended with a “Not now”. On Sell · Shop the same two steps are BOTH Required, the count becomes 2, and no step offers “Not now”. Pressing “Not now” on Buy removes the optional ID step and leaves the required contact step in place — so the card is about what is owed, not about whether it has been dismissed. Each step opens VF1 where it is done, and the contact section shows the phone as Not verified with a Verify button while the email reads as done.

## Steps

1. pass — open the dashboard a buyer lands on
2. pass — the card is at the top of Home
3. pass — one of the two owed steps is required on this side
4. pass — and it is the contact this account never confirmed
5. pass — named in terms of the contact they DO have
6. pass — and what it is for
7. pass — a contact is not optional on either side
8. pass — nothing already done is asked for — this account’s email IS confirmed
9. pass — the ID step is owed too
10. pass — and on Buy it is only recommended
11. pass — screenshot F-084-local-home-half-verified
12. pass — follow the contact step to where it is done
13. pass — the verification screen opened
14. pass — at the contact section
15. pass — the phone is shown as unproven
16. pass — with the way to prove it
17. pass — screenshot VF1-local-contact-section
18. pass — back to Home
19. pass — switch to the selling side
20. pass — the card is at the top of Shop too
21. pass — and on this side the ID counts as blocking too
22. pass — the reason is the seller’s one
23. pass — the contact step is still owed
24. pass — nothing on this side can be put away
25. pass — screenshot F-084-local-shop-both-required
26. pass — switch back to Buy
27. pass — put the optional ID step away
28. pass — the optional step goes
29. pass — and the card stays, because a contact is still owed
30. pass — see “Confirm your phone”
31. pass — see “1 step left before you can trade freely.”
32. pass — screenshot F-084-local-home-not-now

## Screenshots

- `docs/local-check/F-084/01-F-084-local-home-half-verified.png` (not committed; re-run to regenerate)
- `docs/local-check/F-084/02-VF1-local-contact-section.png` (not committed; re-run to regenerate)
- `docs/local-check/F-084/03-F-084-local-shop-both-required.png` (not committed; re-run to regenerate)
- `docs/local-check/F-084/04-F-084-local-home-not-now.png` (not committed; re-run to regenerate)
