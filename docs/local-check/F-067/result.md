# F-067 — Arrive, home and discover, at a desktop’s and a tablet’s width (DX-05, DX-06, DX-08, DX-09)

- **Result:** **PASS**
- **Ran:** 2026-12-08T14:39:00.691Z
- **App:** http://localhost:3001 (target `app`) against http://localhost:7813
- **Persona:** buyer — @stagingcheckbuyer, komtru-buyer-aiw865hc6xack3keyz7nm8us@mailinator.com
- **Commit:** `c8fabacf`
- **Side effects:**
  - Reads only. No trade, no money, no email, and nothing written to this laptop’s Postgres.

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

The home and discover screens have a layout for the window they are opened in. DX-05 (home), DX-06 (search), DX-09 (find a trade by code) and DX-08 (a seller’s public Trust Passport) are each opened in a 1280px window and asserted with `expectDesktop`, which fails both ways a phone screen fails on a desktop — an action painted as a bar across the window, and the 480px phone column left marooned in it. DX-08 is also asserted on the one thing the reference asks of it that exists only at width: the Start a Trade panel beside the record rather than under it, carrying the promise that nothing is paid until the terms are accepted. The same four screens are then opened at 834px for TX-04, TX-05 and TX-06, and the walk returns to 390px and checks the phone drawing still reads the same, so the width work is an addition rather than a replacement. DX-02 (identity verification, which is `/account/verification` in this app, not `/verify`) is opened at 1280px and at 834px as the `buyer`, who is below IDENTITY_VERIFIED, so the submission start is the screen drawn; its right column carries “Why we ask” from `md` up, asserted present at both widths and ABSENT at 390px, the same words each time. It does NOT prove DX-05’s new-user empty state: this persona has a history, and an empty home needs an account that has never traded. It does not prove DX-02’s form once opened (the NIN or BVN fields) or the reference’s “Progress: step 2 of 4” panel, which is deliberately not built because nothing supplies a step count or a time estimate, and DX-07 is not in scope at all — it browses a catalogue that was withdrawn with F-041. It is not a pixel check against the reference either; that is `pnpm visual-check`.

## Steps

1. pass — open a laptop window — every walk before F-070 ran only at 390px
2. pass — the buyer’s home
3. pass — DX-05 — home uses the window it was given
4. pass — screenshot F-067-DX-05-home-desktop
5. pass — discover: search
6. pass — DX-06 — the filters in a column, the results beside them
7. pass — screenshot F-067-DX-06-search-desktop
8. pass — discover: find a trade by its code
9. pass — DX-09 — the code on the left, the result on the right
10. pass — screenshot F-067-DX-09-find-desktop
11. pass — the verification screen
12. pass — see “Verify your identity”
13. pass — DX-02 — the form and the checklist side by side
14. pass — and the right column says who sees the result, which the reference puts under "Why we ask"
15. pass — and what is kept
16. pass — screenshot F-067-DX-02-verify-desktop
17. pass — a seller’s public Trust Passport
18. pass — see “Trust Passport”
19. pass — DX-08 — the record uses the window
20. pass — the Start a Trade panel the reference keeps in view, which the phone does not draw
21. pass — screenshot F-067-DX-08-passport-desktop
22. pass — a tablet — the same screens at 834px
23. pass — the verification screen on a tablet
24. pass — see “Verify your identity”
25. pass — DX-02 at a tablet — the form is not the phone column
26. pass — and "Why we ask" starts at `md`, so a tablet gets it too
27. pass — open /home
28. pass — TX-04 — home is not a phone column on a tablet either
29. pass — open /search
30. pass — TX-05 — search keeps its two columns
31. pass — open /passport/stagingcheckmerchant
32. pass — TX-06 — the passport uses a tablet’s width
33. pass — and the rail starts at `md`, so a tablet gets it too
34. pass — screenshot F-067-TX-06-passport-tablet
35. pass — back to 390px — the phone drawing must be untouched by all of it
36. pass — open /passport/stagingcheckmerchant
37. pass — the passport still reads on a phone
38. pass — and still carries the record and the checks, in the one column F-016 drew
39. pass — and the rail’s promise is NOT on the phone — the same words the desktop asserted
40. pass — the phone keeps the bar F-016 pinned to the foot of the column
41. pass — screenshot F-067-still-a-phone-screen
42. pass — the verification screen on a phone
43. pass — the start of the form is still drawn
44. pass — and "Why we ask" is NOT on the phone — the same words the desktop asserted

## What this run found

- The passport’s own neighbours have no layout above a phone. `ReportOrBlock` (I4), `PassportTabs` (I2, the About and Reviews tabs) and `MyPassport` (Customer-6) are `ScreenColumn` with not one `md:` or `lg:` rule between them, so each is a 480px column in a 794px tablet window and a 1260px desktop one. Measured, not guessed: pointing this walk’s tablet assertion at `/passport/:slug/report` fails with “the widest thing on this screen is 480px inside a 794px window”. DX-08 is reached from the passport and these three are reached from DX-08, so the journey is wide for one screen and narrow for the next three. They belong to F-071 (DX-36, the Trust Passport in the account journey) rather than to F-067, and they want their own ticket.

## Screenshots

- `docs/local-check/F-067/01-F-067-DX-05-home-desktop.png` (not committed; re-run to regenerate)
- `docs/local-check/F-067/02-F-067-DX-06-search-desktop.png` (not committed; re-run to regenerate)
- `docs/local-check/F-067/03-F-067-DX-09-find-desktop.png` (not committed; re-run to regenerate)
- `docs/local-check/F-067/04-F-067-DX-02-verify-desktop.png` (not committed; re-run to regenerate)
- `docs/local-check/F-067/05-F-067-DX-08-passport-desktop.png` (not committed; re-run to regenerate)
- `docs/local-check/F-067/06-F-067-TX-06-passport-tablet.png` (not committed; re-run to regenerate)
- `docs/local-check/F-067/07-F-067-still-a-phone-screen.png` (not committed; re-run to regenerate)
