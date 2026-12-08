# SP-M45 — Count the hub — summary (T-206)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 10210 — Supporting · Hub count
- **Built:** http://localhost:3926/count
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 20,193 of 224,400 (9.00%)
- **Side by side:** `SP-M45.png` (reference · built · heat map) — **heat map:** `SP-M45.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- "Items / Returns" are not drawn; the four cells are Matched, Missing, Extra, Frozen as the reference. The reference's example is one missing parcel and one extra; the stand-in count here is a different count.
- **What "Save the count on this phone" does, and does not:** a missing parcel marked "I can't find it" is reported to TrustOps as a custody incident through the durable queue (the same call as PA10), with a stable Idempotency-Key and an honest receipt. "A courier collected it", "Something else" and extras are kept on this phone only, and the screen says so. The reference says "Komtru sees it at once": it does not, because Komtru has no endpoint or table for a stock count. Unmet: a count record the server stores.
- "Save the count on this phone" stays disabled until every missing parcel has an explanation, which the reference does not draw.
- The shell's hub header row (hub name, code, role, sign-out) and the back/title bar sit above the content, as on every screen in this app; the reference frame starts at its own title bar. Intended, shell-wide.
