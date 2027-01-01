# Seller-4 — Create Listing (T-122)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 5614 — Seller — Mobile Web
- **Built:** http://localhost:3913/listings/new
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 18,665 of 224,400 (8.32%)
- **Side by side:** `Seller-4.png` (reference · built · heat map) — **heat map:** `Seller-4.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- The built editor collects photos, video, title, description, category, price and stock on one screen; the reference shows step 1 of 3 with photos, title and price, then “Continue to pricing terms.” No additional pricing-terms steps were invented for this feature.
- The current shared app shell and bottom navigation differ from the reference merchant navigation.
- The reference uses three photo slots and a sticky primary action; the editor uses native file inputs and an inline form submit.
