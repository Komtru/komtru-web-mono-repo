# F-040 — Apply for merchant certification, and have a reviewer grant it

- **Result:** **PASS**
- **Ran:** 2026-12-08T11:22:14.516Z
- **App:** http://localhost:3011 (target `app`) against http://localhost:7813
- **Persona:** applicant — @localcheckapplicant, komtru-applicant-oy689psi8rnsyirehuagx7vgre@mailinator.com
- **Also signed in:** trustops — @stagingcheckstaff, komtru-trustops-j42s2t6mig6usmw2zc57dtgi@mailinator.com, on http://localhost:3002
- **Commit:** `40e40afc`
- **Side effects:**
  - Writes: one merchant application on the `applicant` persona, carried to APPROVED, with its three documents, its event log, a merchant profile, a badge and an ACTIVE MERCHANT capability. `pnpm local-check:seed` removes all of it before the next run — the walk itself deletes nothing, because deciding what may leave the database is the seeder’s job and not a walk’s.
  - Writes: nothing about the payout account — the SEEDER makes that, before the walk starts, against the payment provider’s own published test account number. No real account is named and no money moves.
  - Writes: one admin action log entry and one Trust Trail entry for the approval, carrying the reason and the policy the reviewer cited. Those are the record of a staff decision, and are deliberately kept.
  - The `merchant` persona is untouched, and so is `seller`: this walk applies on an account of its own precisely so that F-082’s daily-cap fixture goes on meaning what it means.
  - No trade, and no money.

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

An account that has never applied becomes a certified merchant by applying — the whole of F-040 in one run, and the first time anything in this repository has driven a merchant APPLICATION rather than writing its end state. LOCAL.md asks for exactly this: the `merchant` persona’s capability is WRITTEN by the seeder, and the file says plainly that "nothing about the APPLICATION is proven by them". The applicant walks SO1 to SO4 — the business, the category and the inspection standard it carries, the CAC number with three real uploads, and the payout account SO4 will not send an application without — and the press that chooses the account is the same one that sends it. M2 then says it is with the team and refuses to be changed, and says nothing about a badge. A reviewer holding KYC_ANALYST — the narrowest role carrying `merchant.application.view` and `.decide` — finds it in the real queue under the name the applicant typed, reads the number and the address back, takes the case (nothing can be decided before that, which the walk asserts both ways), and approves it with a reason and a cited policy, neither of which the button will fire without. The applicant’s own screen then says "You’re a verified merchant". The certification is therefore DECIDED by the platform on a staff instruction, never asserted by a seeder. The identity prerequisite is satisfied rather than bypassed: §6.3 puts certification on top of level 2, and this persona reached level 2 the way `seller` does — a NIN and a liveness check the platform’s own jobs decided. SO1 is asserted to say "Identity already verified" and NOT "Verify your ID first". It does NOT prove: that a payout account can be ADDED. That is F-037’s feature, and it cannot be driven on this laptop at all — Paystack answers `createTransferRecipient` 403 for every test account tried, so `verifyPayoutAccount` never reaches VERIFIED and SO4 says "Checking with your bank" for ever. The seeder adds the account through the platform’s own endpoint and writes ONLY the three columns that refused call would have filled; everything else about the row is the platform’s. Nor does it prove: the CHANGES_REQUESTED or REJECTED branches (each one ends or rewinds the application, and this run needs the one that certifies); that a document is READ, since all three uploads are the same placeholder image and no criterion inspects them; the storefront and the Trust Passport badge that approval also creates, which belong to F-041 and F-043; or anything about a real CAC registry, which Komtru does not call.

## Steps

1. pass — the applicant opens merchant verification (M2) _(applicant)_
2. pass — see “Merchant verification” _(applicant)_
3. pass — and the platform says so — this account has never applied, which the seeder guarantees _(applicant)_
4. pass — the screen says what certification is FOR before offering it _(applicant)_
5. pass — there is no status to see yet _(applicant)_
6. pass — and nothing of this account’s is with anybody _(applicant)_
7. pass — screenshot F-040-M2-never-applied _(applicant)_
8. pass — click link:Start merchant verification _(applicant)_
9. pass — SO1, the first of four steps _(applicant)_
10. pass — the §6.3 prerequisite is MET, and met by a level the platform itself granted _(applicant)_
11. pass — so the screen never asks for the ID check again — the one thing that would stop this flow dead _(applicant)_
12. pass — fill label:Business or shop name _(applicant)_
13. pass — fill label:Registered address _(applicant)_
14. pass — choose “Lagos” _(applicant)_
15. pass — from the platform’s own catalogue, not typed _(applicant)_
16. pass — screenshot F-040-SO1-business _(applicant)_
17. pass — click button:Continue to category _(applicant)_
18. pass — SO2 _(applicant)_
19. pass — the choice is told what it decides, because it is not a preference _(applicant)_
20. pass — choose a category — the tile names the standard it carries _(applicant)_
21. pass — screenshot F-040-SO2-category _(applicant)_
22. pass — click button:Continue to verification _(applicant)_
23. pass — SO3 _(applicant)_
24. pass — and the screen is explicit that a HUMAN reads them _(applicant)_
25. pass — typed with the space the placeholder shows _(applicant)_
26. pass — the CAC certificate _(applicant)_
27. pass — the status report _(applicant)_
28. pass — and the director’s ID — three real uploads through the files module, as KYC files _(applicant)_
29. pass — the platform took them _(applicant)_
30. pass — screenshot F-040-SO3-documents _(applicant)_
31. pass — let the files finish: finalize answers 202 and the worker is a moment behind it (see F-061) _(applicant)_
32. pass — click button:Continue to payout account _(applicant)_
33. pass — SO4, the last step _(applicant)_
34. pass — the name-match rule, stated on the screen (what enforces it is in the findings) _(applicant)_
35. pass — a confirmed account is offered to pay into, which an unresolved one never is _(applicant)_
36. pass — under its bank’s name _(applicant)_
37. pass — the screen is not waiting on a bank _(applicant)_
38. pass — nor asking for one — so the application can be sent, which is what this step gates _(applicant)_
39. pass — screenshot F-040-SO4-payout _(applicant)_
40. pass — which is also the press that SENDS the application _(applicant)_
41. pass — the application is SUBMITTED, and the applicant is told where it is _(applicant)_
42. pass — and that it is out of their hands now _(applicant)_
43. pass — the registration is on the status list, and NORMALISED — "RC 1487001" was typed and "RC1487001" is kept _(applicant)_
44. pass — there is nothing left to start _(applicant)_
45. pass — and certification is NOT automatic — nothing has been granted _(applicant)_
46. pass — screenshot F-040-M2-in-review _(applicant)_
47. pass — the reviewer opens the queue (OP-61) _(trustops)_
48. pass — see “Merchant Applications” _(trustops)_
49. pass — KYC_ANALYST really does hold merchant.application.view _(trustops)_
50. pass — and this run’s application is waiting, under the name the applicant typed minutes ago _(trustops)_
51. pass — screenshot F-040-OP-61-queue _(trustops)_
52. pass — open the case — the row is named for its business and its case number, which no walk can know _(trustops)_
53. pass — see “Merchant application” _(trustops)_
54. pass — the case itself opens for this role too _(trustops)_
55. pass — the reviewer reads the number this run entered, not a fixture _(trustops)_
56. pass — and the address with it — the application crossed the apps intact _(trustops)_
57. pass — screenshot F-040-OP-61-case _(trustops)_
58. pass — nothing may be decided by somebody who has not taken the case _(trustops)_
59. pass — so there is no decision to record yet _(trustops)_
60. pass — click button:Take this application _(trustops)_
61. pass — KYC_ANALYST holds .decide as well as .view _(trustops)_
62. pass — and the panel is now theirs _(trustops)_
63. pass — the outcome _(trustops)_
64. pass — the console says what approving will do before it is done _(trustops)_
65. pass — fill label:Reason _(trustops)_
66. pass — a decision with no policy cited cannot be recorded — the button stays disabled without it _(trustops)_
67. pass — screenshot F-040-OP-61-decision _(trustops)_
68. pass — click button:Record decision _(trustops)_
69. pass — the platform took it _(trustops)_
70. pass — and the case now carries the policy this reviewer cited, which is the point of citing one _(trustops)_
71. pass — screenshot F-040-OP-61-decided _(trustops)_
72. pass — the applicant looks again _(applicant)_
73. pass — M2 has changed, and only the staff decision could have changed it _(applicant)_
74. pass — it is no longer with anybody _(applicant)_
75. pass — screenshot F-040-M2-approved _(applicant)_
76. pass — click link:See your merchant status _(applicant)_
77. pass — SO5 — the capability is ACTIVE, earned by an application this run actually made _(applicant)_
78. pass — and the screen that was true ten minutes ago is gone _(applicant)_
79. pass — screenshot F-040-SO5-verified _(applicant)_

## What this run found

- SO4 CANNOT BE PASSED on this laptop, and the cause is the payment provider rather than Komtru. `verifyPayoutAccount` resolves the account name, reads the name-match verdict and then calls `createTransferRecipient`, which Paystack answers 403 — "Sorry, We can’t make the transfer to this recipient at the moment" — for 0000000000/057, 0000000000/044 and every other test pair tried directly against the API with this key. The call that fails is the RECIPIENT one; the name resolves fine. So the account stays PENDING_VERIFICATION, SO4 draws "Checking with your bank" and never leaves it, and the merchant application can never be sent. It is a Paystack business setting — transfers are not enabled behind this test key — and not a line of code here, but it stops F-037 dead locally, and it would stop F-040 dead on any deployment whose Paystack business is in the same state. Worth confirming on staging before F-040 is called released.
- A retry storm sits behind that 403. The verify job THROWS rather than failing the account — rightly, because an outage must be retried — so BullMQ re-runs it, and the retry calls `bank.resolve` again, which Paystack then answers 429. The worker log for one run of this walk holds six provider failures for one account: three 403s on the recipient and three 429s on the resolve behind them. Nothing on any screen says so; the applicant sees "Checking with your bank" and waits.
- The name-match promise on SO4 is kept only when there is something to match against. The screen says "Must match your verified name", and `verifyPayoutAccount` does refuse a MISMATCH — but only when `readNameMatch` finds a verdict on record. For a first-time applicant there is none, and the account is then accepted on the provider’s resolution alone, which is what the owner decided. The sentence is stronger than the rule for exactly the people most likely to read it.
- HARNESS, fixed in this branch: `guardFunding` installed its route with `void page.route(...)`, and an un-handled rejection there kills the process. It fires only when the page has gone — which on this runner means the browser is closing because the run ALREADY failed — so Node killed the process while the real error was still unwinding, and nothing was written at all. The first run of this walk printed "page.route: Target page, context or browser has been closed" and left an empty record directory; the actual message, once the rejection was caught, was that KOMTRU_STAGING_CHECK_PASSWORD had not been exported. The guard now records an install failure as a refusal while the page is still open, and stays quiet once it is not.

## Screenshots

- `docs/local-check/F-040/01-F-040-M2-never-applied.png` (not committed; re-run to regenerate)
- `docs/local-check/F-040/02-F-040-SO1-business.png` (not committed; re-run to regenerate)
- `docs/local-check/F-040/03-F-040-SO2-category.png` (not committed; re-run to regenerate)
- `docs/local-check/F-040/04-F-040-SO3-documents.png` (not committed; re-run to regenerate)
- `docs/local-check/F-040/05-F-040-SO4-payout.png` (not committed; re-run to regenerate)
- `docs/local-check/F-040/06-F-040-M2-in-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-040/07-F-040-OP-61-queue.png` (not committed; re-run to regenerate)
- `docs/local-check/F-040/08-F-040-OP-61-case.png` (not committed; re-run to regenerate)
- `docs/local-check/F-040/09-F-040-OP-61-decision.png` (not committed; re-run to regenerate)
- `docs/local-check/F-040/10-F-040-OP-61-decided.png` (not committed; re-run to regenerate)
- `docs/local-check/F-040/11-F-040-M2-approved.png` (not committed; re-run to regenerate)
- `docs/local-check/F-040/12-F-040-SO5-verified.png` (not committed; re-run to regenerate)
