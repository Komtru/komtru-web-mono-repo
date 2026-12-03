# F-016 — View a seller's profile and Trust Passport

- **Result:** **PASS**
- **Ran:** 2026-12-03T17:39:20.907Z
- **App:** https://staging.komtru.com (target `app`) against https://staging-api.komtru.com
- **Persona:** buyer — @stagingcheckbuyer, staging-check-buyer@komtru.invalid
- **Staging commit:** `ca80f53b (backend on the host)`
- **Side effects:** none — this walk only reads

## What a pass means

A signed-in buyer can open a seller’s Trust Passport from its public link, read the seller’s record (trades completed, fulfilment rate, active since, unresolved disputes), see the badges and reviews, reach the profile’s About tab and the Report or Block page, and read their own trust history.

## Steps

1. pass — open the seller’s Trust Passport
2. pass — the page is the Trust Passport
3. pass — the passport exists
4. pass — the passport loaded
5. pass — the seller is named
6. pass — the record is on the page
7. pass — see “Fulfilment rate”
8. pass — see “Active since”
9. pass — see “Unresolved disputes”
10. pass — the badges section is drawn
11. pass — the way in is offered
12. pass — screenshot I1-trust-passport
13. pass — open the seller’s profile, About
14. pass — the About tab names the record
15. pass — see “Member since”
16. pass — screenshot I2-profile-about
17. pass — open Report or Block
18. pass — the report page is reachable
19. pass — screenshot I4-report-or-block
20. pass — open the buyer’s own trust history
21. pass — the session was accepted (no bounce to /login)
22. pass — the buyer can read their own passport
23. pass — see “Badges earned”
24. pass — screenshot Customer-6-trust-history

## Screenshots

- `docs/staging-check/F-016/01-I1-trust-passport.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-016/02-I2-profile-about.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-016/03-I4-report-or-block.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-016/04-Customer-6-trust-history.png` (not committed; re-run to regenerate)
