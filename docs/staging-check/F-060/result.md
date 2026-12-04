# F-060 — Apply to run a Park hub and have it approved

- **Result:** **PASS**
- **Ran:** 2026-12-04T17:38:14.927Z
- **App:** https://staging.komtru.com (target `app`) against https://staging-api.komtru.com
- **Persona:** buyer — @stagingcheckbuyer, staging-check-buyer@komtru.invalid
- **Staging commit:** `aeff4efc`
- **Side effects:**
  - Writes: one DRAFT Park hub application on the buyer persona, with the terminal details above. Kept, not deleted — there is no applicant route that withdraws one — and re-run against the same draft, so a second run overwrites the same row rather than making another.
  - Writes: two private KYC documents on that application (an identity document and one authorization evidence file), uploaded from tools/staging-check/fixtures/staging-check-document.png. They are plain placeholder images, obvious to anyone who opens them, and a re-run replaces the same two slots.
  - Does NOT submit. Nothing reaches the TrustOps queue, no case is opened, and no hub is created.
  - Messages: nobody. No address or number is typed into any field except the buyer persona’s own number, as the hub’s contact number.

## What a pass means

A person can apply to run a Park hub from their own account: they find the Park Agent row on Account, register the terminal (PH1) and the platform keeps it, prove their identity with a document they upload (PH2), satisfy the mandatory proof-of-authorization gate with evidence they upload (PH3), accept the hub terms — which collect no bank or payout detail at all (PH4) — and reach a complete application on PH5 where the platform offers to send it to TrustOps, with the identity document and the authorization evidence both recorded against it. PA7 then reports exactly where it stands. This is HALF the feature and a pass must not be read as the whole: the walk STOPS at “Submit for review” and never presses it, so nothing here proves submission, the TrustOps queue (OP-07), the review (OP-08) or the TO-PA3 activation that turns an applicant into a live hub. Both reasons are concrete and neither is about this deployment — see the findings below and “What has been proven” in docs/runbooks/staging-check.md.

## Steps

1. pass — open Account, where the Park Agent row lives
2. pass — the way into the Park network is offered on the account
3. pass — open the hub application
4. pass — the first of the five steps is on the screen
5. pass — see “1 / 5”
6. pass — see “Turning a motor park terminal into a verified Komtru custody point”
7. pass — the application is still the applicant’s
8. pass — fill label:Motor park
9. pass — fill label:Terminal / branch name
10. pass — fill label:Full address
11. pass — choose “Lagos”
12. pass — choose a city from the platform’s own catalogue
13. pass — fill label:Your phone number
14. pass — the applicant is told a person decides this
15. pass — screenshot PH1-register-hub
16. pass — save the terminal and go on
17. pass — the hub details were accepted and step 2 opened
18. pass — see “2 / 5”
19. pass — nothing failed on the way here
20. pass — fill label:Full name
21. pass — attach a government-issued ID
22. pass — the document uploaded and the platform kept it on the application
23. pass — the upload really succeeded
24. pass — and the application really holds it
25. pass — screenshot PH2-verify-identity
26. pass — click button:Continue to authorization
27. pass — step 3 opened
28. pass — see “3 / 5”
29. pass — see “Anyone could claim to run a park counter — this evidence is what stops that.”
30. pass — attach the proof of park authorization
31. pass — the gate the platform puts on submit is satisfied
32. pass — see “1 of 3 added.”
33. pass — the evidence is on the application
34. pass — screenshot PH3-prove-authorization
35. pass — click button:Continue to hub terms
36. pass — step 4 opened
37. pass — see “4 / 5”
38. pass — see “Collected in cash from the buyer at handover”
39. pass — the hub is told it is not paid by Komtru
40. pass — and that no payout account is wanted
41. pass — no bank detail is asked for anywhere on this screen
42. pass — accept the terms
43. pass — screenshot PH4-hub-terms
44. pass — click button:Continue to review
45. pass — the last step opened
46. pass — the terminal the platform saved is read back
47. pass — see “Staging Check Motors”
48. pass — with the city from the catalogue
49. pass — the identity document is recorded on the application
50. pass — and so is the authorization evidence
51. pass — and the agent who will be accountable for the hub
52. pass — and not one row of the application is still empty
53. pass — the application is complete, so the platform offers to send it rather than asking for more
54. pass — the platform offers to send it to TrustOps — and this walk deliberately stops here
55. pass — screenshot PH5-review
56. pass — open where the application stands (PA7)
57. pass — see “Hub application”
58. pass — PA7 tells the truth about an application that was never submitted
59. pass — and offers the way back to it
60. pass — nothing was sent to TrustOps by this run
61. pass — screenshot PA7-not-sent-yet

## What this run found

- Submitting cannot be walked, and the reason is that the platform gives an applicant no way back. An application leaves the applicant’s hands on submit — PH1 to PH5 all become “This application can’t be edited right now” — and the only routes that move it on are staff ones (approve, reject, request changes). There is no applicant route that withdraws or deletes an application. So one submit from the persona would wedge this walk permanently for every later deploy, and the walk stops at the button instead. What would unblock it: a staff persona that can decide (see the next finding), after which the submit can be walked and the clean-up can reject it, exactly as F-052 lifts the hold it applies.
- No staging persona can see a Park application at all. The console gates the queue and the review on `park.view` and every decision on `park.manage`, and both are held only by SUPER_ADMIN, OPERATIONS_ADMIN and PARK_OPERATIONS — while the trustops persona holds DISPUTE_REVIEWER and FRAUD_ANALYST. OP-07 would draw “Park applications are not part of your role”. What would unblock it: `PARK_OPERATIONS` added to that persona’s `staffRoles` in tools/staging-check/src/personas.ts and the provisioner re-run on the staging host (the role needs no second approver, so a fixture grant is possible); this run could not do it, because the provisioner is driven over ssh and this session was refused the ssh command.
- Even with the role, the APPROVAL half would still be refused on staging, for a reason worth knowing before anybody tries: `unresolvedChecks` refuses an activation while the applicant’s identity is unverified, and "verified" there means `users.verification_level` at or above IDENTITY_VERIFIED (2). The provisioner pins every persona at CONTACT_VERIFIED (1), and an ID check on staging goes through NIN or BVN and a selfie against the national record. So TO-PA3 needs either a persona raised to level 2 or a walkable ID check — and the console would say so plainly: “Cannot approve yet: the applicant’s identity is not verified”.
- The screen never says a park is typed rather than chosen. PH1’s first field is “Motor park”, free text, with “e.g. God is Good Motors” as its placeholder, so two agents at the same terminal can write its name two ways and the duplicate-hub check — which compares operator, branch and address — is only as good as their spelling. The city beneath it IS a catalogue.

## Screenshots

- `docs/staging-check/F-060/01-PH1-register-hub.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-060/02-PH2-verify-identity.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-060/03-PH3-prove-authorization.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-060/04-PH4-hub-terms.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-060/05-PH5-review.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-060/06-PA7-not-sent-yet.png` (not committed; re-run to regenerate)
