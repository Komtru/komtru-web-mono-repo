# SP-M43 — Count the hub — start (T-206)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 10167 — Supporting · Hub count
- **Built:** http://localhost:3926/count
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 8,125 of 224,400 (3.62%)
- **Side by side:** `SP-M43.png` (reference · built · heat map) — **heat map:** `SP-M43.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- "Items / Returns / Frozen" become "Held / Frozen" with "Expected": Park has no returns custody. The expected list is the parcels in this hub's custody (received and not yet handed on, frozen ones included), read from the server when the count starts.
- "Last counted" is this phone's own record of the last count it sent, or "Not on this phone yet": Komtru stores no count (no endpoint, no table), so there is no server-side "4 days ago". If a count is in progress, "Continue counting" is offered beside "Start again".
- The three steps are a static list, not the reference's timeline with an active node. Minor.
- The shell's hub header row (hub name, code, role, sign-out) and the back/title bar sit above the content, as on every screen in this app; the reference frame starts at its own title bar. Intended, shell-wide.
