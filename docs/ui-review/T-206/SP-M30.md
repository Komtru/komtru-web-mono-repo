# SP-M30 — Scan a parcel (T-206)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 10113 — Supporting · Hub tools
- **Built:** http://localhost:3926/scan
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 80,747 of 224,400 (35.98%)
- **Side by side:** `SP-M30.png` (reference · built · heat map) — **heat map:** `SP-M30.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- The reference draws a permanent camera viewfinder (a dark block with a rounded frame) and a hard-coded match ("PKG-44821 · matched / KMT-88213 · for Amaka O."). Built: a "Scan the waybill barcode" button that opens the real camera where the browser has `BarcodeDetector` (and says so where it does not), a field to type the code, and a match drawn from the parcels this hub expects. This is the bulk of the heat map: the viewfinder block is not drawn until the camera is opened.
- The match shows the trade code and the waybill on record, never "for Amaka O.": an agent is not given a party's name (§7.3; the same owner question parked on T-171). Intended.
- A code the hub does not expect says "Not expected at this hub" and "Log arrival" stays disabled. "Log arrival" opens U2 with the code filled in; the seller's PIN is still asked for there.
- The shell's hub header row (hub name, code, role, sign-out) and the back/title bar sit above the content, as on every screen in this app; the reference frame starts at its own title bar. Intended, shell-wide.
- The typed field and the "Type the code instead" link both go to the same place: U2 (`/arrival`) with the code filled in. The link is there for an agent whose camera is refused or absent and who has not noticed the field; it is not a second, different path. Intended.
