# SP-M44 — Count the hub — scanning (T-206)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 10186 — Supporting · Hub count
- **Built:** http://localhost:3926/count
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 44,312 of 224,400 (19.75%)
- **Side by side:** `SP-M44.png` (reference · built · heat map) — **heat map:** `SP-M44.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- The reference draws a permanent camera box and a "Scan the next parcel" primary button. Built: the scanner opens from a button, and a typed field with "Add to the count" sits beside it, so a count never depends on the camera. This is most of the heat map.
- A progress bar with a real `progressbar` role instead of the reference's `.p2-stepbar`; the header's "7 / 12" counter is not repeated (the body says "1 of 3 found").
- Found, "Not on our list" and "Still to find" lists are drawn as bordered rows without the reference's icon tiles. "Frozen · counted, not opened" is the reference's own wording. The tally lives on the phone and nothing is sent to Komtru while counting.
- The shell's hub header row (hub name, code, role, sign-out) and the back/title bar sit above the content, as on every screen in this app; the reference frame starts at its own title bar. Intended, shell-wide.
- The screen compared is `/count/scan`, not `/count`: the walk starts at `/count` (SP-M43), presses "Start counting" and lands on `/count/scan`, and the "Built" line above names only the walk's start path. Recorded so the route is not misread.
