# PH3 — Proof of Park Authorization (T-130)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 7007 — Park Hub Registration & Onboarding — Mobile Web · Complete Flow
- **Built:** http://localhost:3933/hub/register/authorization
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 28,960 of 224,400 (12.91%)
- **Side by side:** `PH3.png` (reference · built · heat map) — **heat map:** `PH3.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- The reference's grid counts `photos` and a `video`, and PH5 reads `1 of 3 photos · 0 of 1 video`. The platform's KYC upload accepts photos and PDFs only, so the grid is three slots and PH5 reads `n of 3 files`. Intended; video is not supported.
- The reference grid's first tile shows a loading shimmer; here every empty tile is a plus. Intended.
- Header and count as PH1. The locked-submit note matches the reference's wording and tone; its icon is a padlock rather than an alert ring.

Built against a stand-in with a scratch Park application route (the shared stand-in has none); see `README.md` in this folder.
