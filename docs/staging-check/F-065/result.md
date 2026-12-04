# F-065 — Logistics companies, teams and the partner portal

- **Result:** **PASS**
- **Ran:** 2026-12-04T10:03:53.451Z
- **App:** https://staging-logistics.komtru.com (target `logistics`) against https://staging-api.komtru.com
- **Persona:** logistics — @stagingcheckcourier, staging-check-logistics@komtru.invalid
- **Side effects:**
  - Reads only. The walk types nothing into the invite form and clicks no row control — "Send invite" would send real email, and a role change would be a permanent write.
  - One standing fixture, made once by the provisioner and not by this walk: the logistics company "Staging Check Logistics" and the courier persona’s ADMIN membership in it.
  - The persona’s first ever sign-in flips that membership from INVITED to ACTIVE, which is the product behaviour being proved. Every run after the first finds it already ACTIVE.

## What a pass means

A logistics operator signs in to the partner portal at staging-logistics.komtru.com with their Komtru account, that first sign-in accepts their company’s invitation, and they land on their own company’s Team screen: the company is named, they are listed on the team, and as an admin they are offered the controls to invite someone and change a role.

## Steps

1. pass — the portal accepted the session and opened the Team screen
2. pass — the portal names itself
3. pass — the access check finished, and the screen is this company’s team
4. pass — nothing is still loading
5. pass — the persona is not in the default company
6. pass — the membership was found
7. pass — the roster loaded
8. pass — the roster is drawn
9. pass — the operator is on the team — their first sign-in accepted the invitation
10. pass — the acceptance really took
11. pass — see “Waiting to sign in ·”
12. pass — the portal explains how someone joins
13. pass — see “Waiting to sign up ·”
14. pass — screenshot T-161-team
15. pass — an admin is offered the invite form
16. pass — the role can be chosen
17. pass — see “Send invite”
18. pass — the persona really holds ADMIN, not the read-only view
19. pass — the company is enabled
20. pass — screenshot T-161-invite

## Screenshots

- `docs/staging-check/F-065/01-T-161-team.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-065/02-T-161-invite.png` (not committed; re-run to regenerate)
