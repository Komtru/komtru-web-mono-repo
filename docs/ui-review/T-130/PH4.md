# PH4 — Handling Fee & Payout (T-130)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 7032 — Park Hub Registration & Onboarding — Mobile Web · Complete Flow
- **Built:** http://localhost:3933/hub/register/payout
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 31,086 of 224,400 (13.85%)
- **Side by side:** `PH4.png` (reference · built · heat map) — **heat map:** `PH4.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- Reference PH4 is `Handling Fee & Payout`: a fee of 300 naira per parcel, a weekly estimate and a GTBank payout account. Hubs are never paid through Komtru and there is no bank, account or fee figure anywhere in the park schema (design C23); the fee belongs to F-063. The screen is an acknowledgement only: how a hub earns, a checkbox, and Continue to review. A large deviation, intended, and most of this screen's difference score.
- Title is `Hub Terms`, not `Payout Setup`, and the button reads `Continue to review`. Intended.

Built against a stand-in with a scratch Park application route (the shared stand-in has none); see `README.md` in this folder.
