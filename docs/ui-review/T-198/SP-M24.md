# SP-M24 — Notifications (T-198)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 11428 — Supporting · Trade extras
- **Built:** http://localhost:4503/alerts
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 11,742 of 224,400 (5.23%)
- **Side by side:** `SP-M24.png` (reference · built · heat map) — **heat map:** `SP-M24.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

**Shell chrome and the stand-in.** The built screen sits in `AppShell` (shot with `--content main`): the shell header and the real tab bar replace the reference's own top bar and sticky footer, and every line below the header is offset by it, which is most of the heat map. The shot ran against the production build and the visual stand-in (`lifecycle` scenario where noted), so names, amounts and dates are illustrative.

**Real differences (intended, and why)**

- Filters are All, Unread, Trades and Security. "Needs me" is not drawn: the feed carries no needs-a-response field. Trades covers trade, payment and dispute messages. Filters apply to the pages read.
- "Mark all read" is an in-flow link above the filters, and marks the unread rows held one by one, because the platform has no mark-all route. Each unread row also has "Mark read".
- Rows have no category icon and no tap-through: a feed row carries no link to its trade.
