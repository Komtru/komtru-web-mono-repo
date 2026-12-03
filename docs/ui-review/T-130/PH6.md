# PH6 — Submitted — Pending Review (T-130)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 7082 — Park Hub Registration & Onboarding — Mobile Web · Complete Flow
- **Built:** http://localhost:3933/hub/register/submitted
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 21,369 of 224,400 (9.52%)
- **Side by side:** `PH6.png` (reference · built · heat map) — **heat map:** `PH6.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- The reference ends with a `Back to Switch Role` button. This app has no role-switch screen (Buy and Sell is a toggle in the shell), so the one action is `See application status`. Intended.
- The banner is the reference's warning banner with one added sentence that buyer and seller roles are unaffected. Ring, title and copy match the reference.

Built against a stand-in with a scratch Park application route (the shared stand-in has none); see `README.md` in this folder.
