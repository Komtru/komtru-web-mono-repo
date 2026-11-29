# SP-M22 — Change delivery address (T-198)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 11386 — Supporting · Trade extras
- **Built:** http://localhost:4503/trade/0190b0a0-0000-7000-8000-000000000501/address
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 23,289 of 224,400 (10.38%)
- **Side by side:** `SP-M22.png` (reference · built · heat map) — **heat map:** `SP-M22.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

**Shell chrome and the stand-in.** The built screen sits in `AppShell` (shot with `--content main`): the shell header and the real tab bar replace the reference's own top bar and sticky footer, and every line below the header is offset by it, which is most of the heat map. The shot ran against the production build and the visual stand-in (`lifecycle` scenario where noted), so names, amounts and dates are illustrative.

**Real differences (intended, and why)**

- **Not built as drawn: an honest stop.** No route changes a delivery address once a trade is agreed, there is no seller confirmation for it, and the courier-cost difference and who pays it are not documented rules, so the address picker, the cost summary and "Ask the seller to confirm" are not drawn. The screen says the address can't be changed from the app yet. Owner question.
