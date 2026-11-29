# SP-M20 — Scan a Trade Code (T-198)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 11356 — Supporting · Trade extras
- **Built:** http://localhost:4503/scan
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 83,419 of 224,400 (37.17%)
- **Side by side:** `SP-M20.png` (reference · built · heat map) — **heat map:** `SP-M20.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

**Shell chrome and the stand-in.** The built screen sits in `AppShell` (shot with `--content main`): the shell header and the real tab bar replace the reference's own top bar and sticky footer, and every line below the header is offset by it, which is most of the heat map. The shot ran against the production build and the visual stand-in (`lifecycle` scenario where noted), so names, amounts and dates are illustrative.

**Real differences (intended, and why)**

- **The camera is not shown.** The headless browser has no camera, so the shot is the no-camera state: a note, a typed-code field and Open, in place of the viewfinder and "Type the code instead". With a camera the screen shows the live picture with the reference's prompt; that state is covered by unit tests of the code reader, not by this comparison.
- Recent trades are the person's latest trades by code and item, from the trades list. The reference's chevron rows and thumbnails are not drawn.
- A scan only ever opens `/trades/<code>`, the same lookup a typed code gets.
