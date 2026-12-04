# F-083 — Buy and Sell dashboards behind a switch

- **Result:** **PASS**
- **Ran:** 2026-12-04T17:39:17.111Z
- **App:** https://staging.komtru.com (target `app`) against https://staging-api.komtru.com
- **Persona:** buyer — @stagingcheckbuyer, staging-check-buyer@komtru.invalid
- **Staging commit:** `aeff4efc`
- **Side effects:**
  - Writes: nothing on staging. The chosen mode is kept in a cookie in this run’s own browser context, which is thrown away with the browser.

## What a pass means

One account, two views, and the switch really moves between them: Buy opens the buyer’s Home with their own trades on it; pressing Sell opens the seller’s Shop with the KPI strip the platform can report (the payout balance, what is waiting to ship, what is with the buyer) and the pointer to merchant status, and the navigation becomes Shop and Orders; Orders lists only what they are selling — nothing, on an account with eight trades it bought, which is the side filter proving itself; and pressing Buy puts them back on Home with the buyer’s navigation and those trades again. The switch is free to flip in both directions and nothing asks them to be a merchant first.

## Steps

1. pass — open the dashboard the person lands on
2. pass — Buy · Home is the buyer’s dashboard
3. pass — and it has their own trades on it
4. pass — the trades they bought
5. pass — the seller’s dashboard is not what they are looking at
6. pass — screenshot Z1-buy-home
7. pass — flip the switch to Sell
8. pass — Sell · Shop is the seller’s dashboard
9. pass — and switching took them to it
10. pass — the KPI strip reports the payout balance
11. pass — what is waiting to be shipped
12. pass — and what is with the buyer
13. pass — an account without merchant status is told the limit applies
14. pass — with the way to lift it
15. pass — and the seller’s dashboard shows only what they sold — nothing
16. pass — the navigation is Sell’s
17. pass — wait for link:Orders
18. pass — screenshot Seller-1-sell-shop
19. pass — open Orders
20. pass — see “Active Orders”
21. pass — nothing is here, on an account with eight trades
22. pass — see “When a buyer funds a trade with you, it appears here, ready to ship.”
23. pass — their eight PURCHASES are not listed as orders — the side filter holds
24. pass — screenshot AC8-orders
25. pass — flip the switch back to Buy
26. pass — Buy · Home again
27. pass — be on /home
28. pass — with their own trades back on the screen
29. pass — do not see “Your selling activity”
30. pass — and the navigation is Buy’s again
31. pass — screenshot DX-03-back-on-buy

## What this run found

- A link straight to /shop draws the seller’s dashboard under the BUYER’s navigation. The mode lives in a cookie the switch writes, and the shell draws whichever mode the cookie says — so somebody who bookmarks, or is linked to, Sell · Shop reads “Your selling activity” with Home, Trades, Messages and Account underneath it, and no Orders. Pressing the switch is what makes the navigation agree.
- Payouts is not on the phone’s tab bar in Sell. The shell gives one of the five destinations up for the raised Start Trade action — Discover in Buy, Payouts in Sell — so on a phone Sell reads Shop, Orders, Messages, Account, and the Payouts destination F-083 names is reached through the KPI tile or Account.
- Buy · Home and Sell · Shop both count only what the trade list has loaded, so the KPI figures read “…” until every page has arrived. On this account that is instant; on a seller with hundreds of orders it is the thing to watch.

## Screenshots

- `docs/staging-check/F-083/01-Z1-buy-home.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-083/02-Seller-1-sell-shop.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-083/03-AC8-orders.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-083/04-DX-03-back-on-buy.png` (not committed; re-run to regenerate)
