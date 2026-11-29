# SP-M21 — Trade history (T-198)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 11371 — Supporting · Trade extras
- **Built:** http://localhost:4503/trades/history
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 12,108 of 224,400 (5.40%)
- **Side by side:** `SP-M21.png` (reference · built · heat map) — **heat map:** `SP-M21.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

**Shell chrome and the stand-in.** The built screen sits in `AppShell` (shot with `--content main`): the shell header and the real tab bar replace the reference's own top bar and sticky footer, and every line below the header is offset by it, which is most of the heat map. The shot ran against the production build and the visual stand-in (`lifecycle` scenario where noted), so names, amounts and dates are illustrative.

**Real differences (intended, and why)**

- Rows are the shared trade row (amount, status chip, party, item and date) rather than the reference's compact title/amount rows, and every trade is listed, open ones included, under a month heading. The reference lists finished trades only; "everything, searchable" is its own caption.
- Search and the outcome filter work on the trades read so far (the platform has none); a typed search reads the rest of the list first.
- "Export statement" is an in-flow link to Statements (SP-M13), not a sticky button.
- The reference's seven-month sample is the stand-in's five trades here.
