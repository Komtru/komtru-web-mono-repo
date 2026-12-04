# F-082 — One account: choose your side per trade, and the selling limit

- **Result:** **PASS**
- **Ran:** 2026-12-04T17:39:36.378Z
- **App:** https://staging.komtru.com (target `app`) against https://staging-api.komtru.com
- **Persona:** buyer — @stagingcheckbuyer, staging-check-buyer@komtru.invalid
- **Staging commit:** `aeff4efc`
- **Side effects:**
  - Reads only. No trade is created: the seller’s flow writes nothing until “Send to buyer”, and this walk stops two stages before it. The seller persona is named as the buyer and never messaged — naming somebody in the lookup field sends nothing.

## What a pass means

One account takes either side of a trade, and the seller side carries the casual selling limit. Start Trade asks “Are you buying or selling?” and marks the side of the mode the person is in; choosing to sell opens the seller’s own flow on the same account that has only ever bought; and a price over the ₦200,000 per-trade limit is refused there and then, before anything is sent, in words that name the limit and point at merchant status — while a price inside it clears the warning and the flow carries on. Nothing is sent: the walk goes no further than the stage after the price.

## Steps

1. pass — start a trade without saying which side first
2. pass — the platform asks which side this trade puts them on
3. pass — see “I’m buying”
4. pass — the same account is offered both sides
5. pass — the side of the mode they are in is already marked, so one tap confirms it
6. pass — see “You pay into escrow.”
7. pass — screenshot F-082-which-side
8. pass — choose to sell
9. pass — the seller’s own flow opened
10. pass — and it asks for a BUYER
11. pass — name the other persona as the buyer
12. pass — leave the field, which runs the lookup
13. pass — the buyer was found on staging
14. pass — fill label:Item
15. pass — fill label:Agreed price
16. pass — the category is settled, so the platform has priced the trade and knows the limit
17. pass — the seller is stopped at the price, before anything is sent
18. pass — and told what the limit is and why they have it
19. pass — with the way to lift it
20. pass — screenshot F-082-over-the-limit
21. pass — lower the price to inside the limit
22. pass — the warning lifts as soon as the price is within it
23. pass — carry on, which a seller over the limit cannot do
24. pass — the seller’s flow moved on — so the limit, not the account, was what stopped it
25. pass — nothing bars this account from selling
26. pass — screenshot F-082-within-the-limit

## What this run found

- The daily half of the limit cannot be seen by a persona that has never sold. `remainingTodayMinor` is the whole ₦2,000,000, so “Over what you can sell today” — the sentence a seller meets on their second or third sale of a day — is only reachable by funding trades, which no walk does yet.
- Nothing on the seller’s flow says what is left today BEFORE a price is typed. The limit surfaces as a warning about a number already entered; the remaining figure itself is only on Sell · Shop (F-083), one screen away.
- The merchant half of this feature is unwalkable with the personas that exist: that a certified merchant can now BUY, and that merchant status lifts the limit, both need an account with an ACTIVE merchant capability, and the merchant persona has never been provisioned.

## Screenshots

- `docs/staging-check/F-082/01-F-082-which-side.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-082/02-F-082-over-the-limit.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-082/03-F-082-within-the-limit.png` (not committed; re-run to regenerate)
