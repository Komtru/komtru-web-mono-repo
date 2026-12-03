# PH5 — Review & Submit (T-130)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 7057 — Park Hub Registration & Onboarding — Mobile Web · Complete Flow
- **Built:** http://localhost:3933/hub/register/review
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 31,478 of 224,400 (14.03%)
- **Side by side:** `PH5.png` (reference · built · heat map) — **heat map:** `PH5.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- The reference's `Payout` group (handling fee, account) is not drawn, for the reason under PH4.
- `Authorization evidence` reads `1 of 3 files`, not `photos` and `video` (see PH3). A `Phone` row is added. Intended.
- Rows are the shared term list: label, value and a tick per row. Intended.

Built against a stand-in with a scratch Park application route (the shared stand-in has none); see `README.md` in this folder.
