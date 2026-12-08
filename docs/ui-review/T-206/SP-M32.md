# SP-M32 — Commission statement (T-206)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 10148 — Supporting · Hub tools
- **Built:** http://localhost:3926/statement
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 6,968 of 224,400 (3.11%)
- **Side by side:** `SP-M32.png` (reference · built · heat map) — **heat map:** `SP-M32.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- **C23, intended:** the reference draws a "Commission statement": ₦ per parcel, a monthly total (₦42,300), per-line rates and "Paid every Friday". Komtru pays an agent nothing, so none is built. This is a **handover statement**: handovers in the last 30 days and all time, and the recent handovers.
- "Download statement" writes a CSV of the handovers on screen (hub, trade code, the time the server recorded). It has no amount column. The reference's "Item received" and "Return handled" lines are not drawn: only handovers are in the read model.
- The shell's hub header row (hub name, code, role, sign-out) and the back/title bar sit above the content, as on every screen in this app; the reference frame starts at its own title bar. Intended, shell-wide.
