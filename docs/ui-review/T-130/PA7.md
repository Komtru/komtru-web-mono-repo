# PA7 — Application Status (T-130)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 9960 — Park Agent / Hub — TrustOps-owned onboarding, activation & lifecycle
- **Built:** http://localhost:3933/hub/application
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 10,816 of 224,400 (4.82%)
- **Side by side:** `PA7.png` (reference · built · heat map) — **heat map:** `PA7.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- The reference draws a four-step vertical timeline (received, identity checked, TrustOps review, activation), an `Application PH-10482` reference and a `View submitted evidence` button. The platform gives the applicant none of: a per-step history, an `identity checked` fact, a PH- reference, or a way to view their own uploads. The screen shows a three-row list (received time, TrustOps review, hub activation), the application's short id (the hub code once approved) and `Contact support`. Intended; each waits on a platform read.
- The `Keep operating elsewhere` note is a filled banner, not the reference's dashed card. Intended (shared banner).

Built against a stand-in with a scratch Park application route (the shared stand-in has none); see `README.md` in this folder.
