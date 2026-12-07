# F-065 — Onboard a logistics company, and its operator in the partner portal

- **Result:** **PASS**
- **Ran:** 2026-12-07T14:17:50.771Z
- **App:** http://localhost:3002 (target `ops`) against http://localhost:7813
- **Persona:** trustops — @stagingcheckstaff, komtru-trustops-j42s2t6mig6usmw2zc57dtgi@mailinator.com
- **Also signed in:** logistics — @stagingcheckcourier, komtru-logistics-iaaq67k2z45egmhcupziewhk@mailinator.com, on http://localhost:3003
- **Side effects:**
  - Writes: one logistics company, "Local Check Couriers", and one pending invitation on it. Both are DELETED by `pnpm local-check:seed` before the next run — the walk itself deletes nothing, because deciding what may be removed from a database is the seeder’s job.
  - Email: one invitation handed to Mailjet in SANDBOX, which accepts and discards it. Nobody is written to, which is precisely what lets this walk press a button the staging walk will not — on staging `MAILJET_SANDBOX=false` and the same press sends real mail to a real address.
  - Reads only in the partner portal: no invite is sent and no role is changed there.
  - No money, and no trade.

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

A logistics company exists because a TrustOps admin made one, and a logistics operator can work in the partner portal — the two halves of F-065, in one run. The console’s onboarding screen (which did not exist when the staging record was written) creates a company that was not there a step earlier, around a point of contact who has NO Komtru account, so the platform takes the INVITED branch: the console says it has written to them, and the company’s own roster then says, in the platform’s words, that nobody can act for it until that invitation is accepted. The portal half signs in a DIFFERENT company’s operator, which proves both that the portal works and that it shows one company — theirs — and not the one this run just created. It does NOT prove that the invitation EMAIL arrives: locally the backend posts to Mailjet in sandbox, which accepts and discards, and the message is unreadable on this machine. The staging record of 2026-12-03 is what proves that half, and the two records are complementary rather than either being complete. It also does not prove the LINKED branch (a contact who already has a Komtru account), nor a role change or a removal, which are permanent writes on a standing fixture that nothing needs.

## Steps

1. pass — open the courier companies list _(trustops)_
2. pass — see “Courier companies” _(trustops)_
3. pass — and the company this run is about does not exist yet — the seeder cleared it _(trustops)_
4. pass — screenshot F-065-OP-67-companies-before _(trustops)_
5. pass — start onboarding one _(trustops)_
6. pass — see “Onboard a company” _(trustops)_
7. pass — the screen states what onboarding does before it asks for anything _(trustops)_
8. pass — and is honest that there is no approval step behind it _(trustops)_
9. pass — fill label:Company name _(trustops)_
10. pass — choose “Email” _(trustops)_
11. pass — a point of contact with no Komtru account — which is what makes this the INVITED branch _(trustops)_
12. pass — screenshot F-065-OP-67-onboard-form _(trustops)_
13. pass — click button:Onboard the company _(trustops)_
14. pass — the platform took the INVITED branch, because this contact banks nowhere on Komtru _(trustops)_
15. pass — and says plainly that the company cannot act yet _(trustops)_
16. pass — it is not the LINKED branch _(trustops)_
17. pass — screenshot F-065-OP-67-onboarded _(trustops)_
18. pass — open the company just created _(trustops)_
19. pass — see “Roster” _(trustops)_
20. pass — the roster is empty, and the screen says why rather than looking broken _(trustops)_
21. pass — the company really exists _(trustops)_
22. pass — screenshot F-065-OP-68-company _(trustops)_
23. pass — back to the list _(trustops)_
24. pass — the company is now there — the same list that did not have it before _(trustops)_
25. pass — screenshot F-065-OP-67-companies-after _(trustops)_
26. pass — the portal accepted the operator’s Komtru session and opened their team _(logistics)_
27. pass — the portal names itself _(logistics)_
28. pass — the access check finished, and the screen is THEIR company’s team _(logistics)_
29. pass — and NOT the company this run just made — a partner portal shows one company, its own _(logistics)_
30. pass — nothing is still loading _(logistics)_
31. pass — the membership was found _(logistics)_
32. pass — the roster is drawn _(logistics)_
33. pass — the operator is on it — their first sign-in accepted their own invitation _(logistics)_
34. pass — and as an admin they may add people _(logistics)_
35. pass — they really hold ADMIN, not the read-only view _(logistics)_
36. pass — screenshot F-065-T-161-team _(logistics)_

## Screenshots

- `docs/local-check/F-065/01-F-065-OP-67-companies-before.png` (not committed; re-run to regenerate)
- `docs/local-check/F-065/02-F-065-OP-67-onboard-form.png` (not committed; re-run to regenerate)
- `docs/local-check/F-065/03-F-065-OP-67-onboarded.png` (not committed; re-run to regenerate)
- `docs/local-check/F-065/04-F-065-OP-68-company.png` (not committed; re-run to regenerate)
- `docs/local-check/F-065/05-F-065-OP-67-companies-after.png` (not committed; re-run to regenerate)
- `docs/local-check/F-065/06-F-065-T-161-team.png` (not committed; re-run to regenerate)
