# PA8 — Changes Requested (T-130)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 9985 — Park Agent / Hub — TrustOps-owned onboarding, activation & lifecycle
- **Built:** http://localhost:3933/hub/application/changes
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 34,258 of 224,400 (15.27%)
- **Side by side:** `PA8.png` (reference · built · heat map) — **heat map:** `PA8.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- The reference draws the requested document as a titled row with an icon and a `Requested by TrustOps · reason:` line. Here the title is the document's name and the line is the reviewer's own note. The `TrustOps note` is the decision's reason, as written.
- The reference's upload box says `max 10MB`; ours lists the formats the upload accepts (PDF, JPG, PNG, WebP). A requested field (not a document) is drawn as a link to its step, which the reference does not draw.
- The primary action follows the content rather than sitting at the foot. Intended.

Built against a stand-in with a scratch Park application route (the shared stand-in has none); see `README.md` in this folder.
