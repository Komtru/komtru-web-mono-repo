# PH2 — Verify Your Identity (T-130)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 6989 — Park Hub Registration & Onboarding — Mobile Web · Complete Flow
- **Built:** http://localhost:3933/hub/register/identity
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 29,900 of 224,400 (13.32%)
- **Side by side:** `PH2.png` (reference · built · heat map) — **heat map:** `PH2.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- The ID upload is the shared upload box (plus icon, formats under it) rather than the reference's centred card. Intended.
- Header and count as PH1. A note that only the reviewer sees the document, and only until the decision, is added. Intended.

Built against a stand-in with a scratch Park application route (the shared stand-in has none); see `README.md` in this folder.
