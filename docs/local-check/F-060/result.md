# F-060 — Apply to run a Park hub and have it approved

- **Result:** **PASS**
- **Ran:** 2026-12-05T09:56:57.145Z
- **App:** http://localhost:3001 (target `app`) against http://localhost:7813
- **Persona:** merchant — @stagingcheckmerchant, staging-check-merchant@komtru.invalid
- **Also signed in:** trustops — @stagingcheckstaff, staging-check-staff@komtru.invalid, on http://localhost:3002
- **Commit:** `1399fd73`
- **Side effects:**
  - Writes: one Park hub application on the merchant persona, carried all the way to APPROVED, with two private placeholder documents (tools/staging-check/fixtures/staging-check-document.png) on it.
  - Writes: a LIVE PARK HUB — ACTIVE and OPEN in Ikeja, Lagos — with the merchant persona as its primary agent on the Komtru Park logistics company, plus the hub log, the Trust Trail entries and the staff audit rows the approval makes. None of it can be undone through any screen.
  - NOT RE-RUNNABLE against the same database. An approved application cannot be withdrawn, re-opened or replaced by its applicant — PH1 to PH5 answer "This application can't be edited right now" and the Account row becomes "Active" pointing at the Park app — so a second run fails at the first click. Re-running means a fresh applicant persona or a fresh local database. This is the platform's own shape, not the harness's, and it is the same reason the staging walk stops before submit.
  - The new hub does NOT widen Park coverage: its primary agent is INVITED until their first logistics sign-in, and §7.8 covers a city only through an ACTIVE agent who can receive and an ACTIVE agent who can release. Aba stays the one city Park serves locally, which is what F-061 and F-062 depend on.
  - Messages: the applicant is told their application was received and then approved. Local only — every address is a persona on a reserved TLD and the mail goes to Mailpit.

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

The half of F-060 no deployed run can reach: an application that is SENT, decided by a person, and turned into a live hub. An identity-verified applicant registers the terminal (PH1), attaches a government ID (PH2) and the proof of park authorization the platform refuses a submit without (PH3), accepts hub terms that collect no bank detail at all (PH4), reads the whole application back on PH5 and presses "Submit for review"; PH6 says it is with TrustOps and PA7 agrees. On the console a TrustOps reviewer holding PARK_OPERATIONS finds it in the Park network applications queue (OP-07), opens it (OP-08), reads the evidence matrix — which says the applicant's identity IS verified, because the platform itself raised them to level 2 — takes the application, opens the authorization document and confirms it by hand, and only then may approve: the platform refuses an approval while any check is open and names the one that is. Approving creates the hub, and TO-PA3 is the hub appearing on All hubs as ACTIVE and OPEN with the applicant as its PRIMARY_AGENT holding receive, inspect, release and add-staff, an ACTIVATED entry in its log, and a re-verification date. The applicant's own PA7 then reads "Your hub is live".

## Steps

1. pass — open Account, where the Park Agent row lives _(merchant)_
2. pass — the way into the Park network is offered on the account _(merchant)_
3. pass — and this account has never applied _(merchant)_
4. pass — open the hub application _(merchant)_
5. pass — the first of the five steps is on the screen _(merchant)_
6. pass — see “1 / 5” _(merchant)_
7. pass — the application is still the applicant’s _(merchant)_
8. pass — fill label:Motor park _(merchant)_
9. pass — fill label:Terminal / branch name _(merchant)_
10. pass — fill label:Full address _(merchant)_
11. pass — choose “Lagos” _(merchant)_
12. pass — choose a city from the platform’s own catalogue _(merchant)_
13. pass — fill label:Your phone number _(merchant)_
14. pass — the applicant is told a person decides this _(merchant)_
15. pass — screenshot PH1-register-hub _(merchant)_
16. pass — save the terminal and go on _(merchant)_
17. pass — the hub details were accepted and step 2 opened _(merchant)_
18. pass — see “2 / 5” _(merchant)_
19. pass — nothing failed on the way here _(merchant)_
20. pass — fill label:Full name _(merchant)_
21. pass — attach a government-issued ID _(merchant)_
22. pass — the document uploaded and the platform kept it on the application _(merchant)_
23. pass — the upload really succeeded _(merchant)_
24. pass — click button:Continue to authorization _(merchant)_
25. pass — step 3 opened _(merchant)_
26. pass — see “3 / 5” _(merchant)_
27. pass — attach the proof of park authorization _(merchant)_
28. pass — the gate the platform puts on submit is satisfied _(merchant)_
29. pass — see “1 of 3 added.” _(merchant)_
30. pass — click button:Continue to hub terms _(merchant)_
31. pass — step 4 opened _(merchant)_
32. pass — the hub is told it is not paid by Komtru _(merchant)_
33. pass — no bank detail is asked for anywhere on this screen _(merchant)_
34. pass — accept the terms _(merchant)_
35. pass — click button:Continue to review _(merchant)_
36. pass — the last step opened _(merchant)_
37. pass — the terminal the platform saved is read back _(merchant)_
38. pass — with the city from the catalogue _(merchant)_
39. pass — the identity document is recorded on the application _(merchant)_
40. pass — and so is the authorization evidence _(merchant)_
41. pass — not one row of the application is still empty _(merchant)_
42. pass — so the platform offers to send it rather than ask for more _(merchant)_
43. pass — screenshot PH5-review _(merchant)_
44. pass — send it to TrustOps — the press the staging walk could not make _(merchant)_
45. pass — PH6 — the platform took it _(merchant)_
46. pass — and says a specialist decides next _(merchant)_
47. pass — and that nothing is unlocked yet _(merchant)_
48. pass — screenshot PH6-submitted _(merchant)_
49. pass — open where the application stands (PA7) _(merchant)_
50. pass — PA7 reports it as sent, where the staging run could only read a draft _(merchant)_
51. pass — see “In review” _(merchant)_
52. pass — and the hub is not live yet _(merchant)_
53. pass — screenshot PA7-in-review _(merchant)_
54. pass — the reviewer opens the Park queue _(trustops)_
55. pass — see “Park network applications” _(trustops)_
56. pass — PARK_OPERATIONS is enough to read it — on staging this is all the console would say _(trustops)_
57. pass — the application the applicant just sent is in the queue _(trustops)_
58. pass — with the status the platform gave it _(trustops)_
59. pass — and where the hub is _(trustops)_
60. pass — rather than registered by TrustOps _(trustops)_
61. pass — screenshot OP-07-park-queue _(trustops)_
62. pass — open it for review _(trustops)_
63. pass — OP-08 opened _(trustops)_
64. pass — see “Approving turns an applicant into a live hub. It is decided by a person, on the evidence.” _(trustops)_
65. pass — the application the applicant filled in is read back _(trustops)_
66. pass — see “Evidence matrix” _(trustops)_
67. pass — the identity check the staging run would have failed is SATISFIED, in the platform’s own words _(trustops)_
68. pass — and the authorization is present but nobody has vouched for it _(trustops)_
69. pass — the duplicate check is clear _(trustops)_
70. pass — see “Nobody owns this application yet.” _(trustops)_
71. pass — screenshot OP-08-review _(trustops)_
72. pass — take it, which is what lets them decide it _(trustops)_
73. pass — and the platform asks for a separate, recorded act before it will take an approval _(trustops)_
74. pass — open the evidence _(trustops)_
75. pass — the signed file is drawn _(trustops)_
76. pass — screenshot OP-08-authorization-evidence _(trustops)_
77. pass — fill label:What you checked _(trustops)_
78. pass — click button:Confirm proof of authorization _(trustops)_
79. pass — the confirmation is recorded against a named person _(trustops)_
80. pass — choose to approve _(trustops)_
81. pass — the platform says what approving does before it is done _(trustops)_
82. pass — and no check is still open — the identity gate that refuses this on staging is satisfied here _(trustops)_
83. pass — fill label:Reason _(trustops)_
84. pass — fill label:Policy cited _(trustops)_
85. pass — screenshot TO-PA3-decision _(trustops)_
86. pass — approve the application _(trustops)_
87. pass — the decision is the platform’s now _(trustops)_
88. pass — with the reviewer’s own reason against it _(trustops)_
89. pass — screenshot TO-PA3-approved _(trustops)_
90. pass — open All hubs _(trustops)_
91. pass — see “All hubs” _(trustops)_
92. pass — the network is not empty _(trustops)_
93. pass — find the hub just created _(trustops)_
94. pass — the approval really made a hub _(trustops)_
95. pass — and it is live _(trustops)_
96. pass — and taking parcels _(trustops)_
97. pass — screenshot TO-PA3-all-hubs _(trustops)_
98. pass — open the new hub _(trustops)_
99. pass — the hub carries the terminal the applicant registered _(trustops)_
100. pass — see “3 Local Check Way” _(trustops)_
101. pass — with the re-verification date activation set _(trustops)_
102. pass — and the applicant is its primary agent _(trustops)_
103. pass — holding the four duties activation grants _(trustops)_
104. pass — and the hub log records who did it and why _(trustops)_
105. pass — screenshot TO-PA3-hub _(trustops)_
106. pass — the applicant looks again _(merchant)_
107. pass — PA7 says the decision went their way _(merchant)_
108. pass — and the hub is activated _(merchant)_
109. pass — with the way into it _(merchant)_
110. pass — nothing is waiting on anybody now _(merchant)_
111. pass — screenshot PA7-approved _(merchant)_

## Screenshots

- `docs/local-check/F-060/01-PH1-register-hub.png` (not committed; re-run to regenerate)
- `docs/local-check/F-060/02-PH5-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-060/03-PH6-submitted.png` (not committed; re-run to regenerate)
- `docs/local-check/F-060/04-PA7-in-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-060/05-OP-07-park-queue.png` (not committed; re-run to regenerate)
- `docs/local-check/F-060/06-OP-08-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-060/07-OP-08-authorization-evidence.png` (not committed; re-run to regenerate)
- `docs/local-check/F-060/08-TO-PA3-decision.png` (not committed; re-run to regenerate)
- `docs/local-check/F-060/09-TO-PA3-approved.png` (not committed; re-run to regenerate)
- `docs/local-check/F-060/10-TO-PA3-all-hubs.png` (not committed; re-run to regenerate)
- `docs/local-check/F-060/11-TO-PA3-hub.png` (not committed; re-run to regenerate)
- `docs/local-check/F-060/12-PA7-approved.png` (not committed; re-run to regenerate)
