# SP-M31 — Shift & hours (T-206)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 10133 — Supporting · Hub tools
- **Built:** http://localhost:3926/shift
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 7,831 of 224,400 (3.49%)
- **Side by side:** `SP-M31.png` (reference · built · heat map) — **heat map:** `SP-M31.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- **Read-only, intended for now:** the reference draws an "open now" switch, a row per day with chevrons and "Add a closure (public holiday)". There is no agent-side endpoint to change a hub's operating state or hours (TrustOps controls the state; hours are one line of text), so the screen shows the state as a chip and the hours as Komtru holds them, and says changing them is not possible from the app yet. Unmet: setting hours and closures.
- Hours are one free-text line ("Mon to Sat, 7am to 7pm" in the stand-in), not the reference's three rows.
- The "Count the hub" row says "last counted" from this phone's own record, or that it has not been counted on this phone.
- The shell's hub header row (hub name, code, role, sign-out) and the back/title bar sit above the content, as on every screen in this app; the reference frame starts at its own title bar. Intended, shell-wide.
