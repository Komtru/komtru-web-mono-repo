# Seller-1 — My Shop (T-122)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 5527 — Seller — Mobile Web
- **Built:** http://localhost:3913/shop
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 15,048 of 224,400 (6.71%)
- **Side by side:** `Seller-1.png` (reference · built · heat map) — **heat map:** `Seller-1.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- The current Buy/Sell shell uses the Komtru brand and mode switch and a Shop/Orders/Payouts/Messages/Account nav; the reference shows a merchant identity header and Shop/Orders/Listings nav. This reflects the newer shared shell.
- The Shop KPIs show available payout balance and seller trade counts, omitting “In escrow” and “Fulfilment” because the API does not provide those figures; no monetary total or metric is fabricated.
- “Manage listings” and “Create listing” actions appear below the KPIs as F-041 entry points; the reference proceeds directly to “Needs your attention.”
