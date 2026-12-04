# F-031 — Lifecycle exceptions: expiry, withdrawal and inspection updates

- **Result:** **PASS**
- **Ran:** 2026-12-04T09:57:09.318Z
- **App:** https://staging.komtru.com (target `app`) against https://staging-api.komtru.com
- **Persona:** buyer — @stagingcheckbuyer, staging-check-buyer@komtru.invalid
- **Side effects:**
  - Writes: one delivery address on the buyer persona, the first time this runs. Kept, not deleted: the proposal form cannot be completed without one, and re-creating it every run would be the noisier choice.
  - Writes: one trade, proposed and then withdrawn in the same run. Both rows are permanent on staging. No money moves — the trade never reaches PENDING_PAYMENT, so nothing is ever funded or refunded.
  - Messages: a proposal notice and a withdrawal notice to staging-check-seller@komtru.invalid, a registry persona on a reserved TLD that resolves nowhere. Staging sends real email, so no other address may ever be typed into the seller field.

## What a pass means

A buyer can withdraw a trade request they sent before the other side answers: they propose a trade to a named seller, see it waiting, withdraw it with a reason, and the trade ends on WD-01 — the withdrawal is recorded, the trade status reads “Withdrawal recorded”, the payment state reads “Not funded”, and the screen states that no funds were received. The trade extras reachable without a trade — SP-M20 scan, SP-M21 history, SP-M24 notifications — open and draw their own content. This is NOT the whole feature, and a pass must not be read as one. It does not prove IE-03, the inspection extension, which needs a funded, shipped and delivered trade; it does not prove SP-M22, which is an honest placeholder on a route keyed by a trade id this walk cannot name; and it does not prove expiry, which on staging today cannot be observed at all. **Finding (2026-12-03):** the SP-M21 history row names nobody’s item — it shows the amount, the counterparty and the outcome, so a person scanning their history cannot see WHAT was traded, while the search box above it offers to “Search by item, seller or code”. See “What this does not prove” in docs/runbooks/staging-check.md.

## Steps

1. pass — open scan a Trade Code (SP-M20)
2. pass — see “Scan”
3. pass — the typed-code fallback is offered
4. pass — screenshot SP-M20-scan
5. pass — open notifications (SP-M24)
6. pass — see “Notifications”
7. pass — screenshot SP-M24-alerts
8. pass — start a trade as the buyer
9. pass — see “Tell us what you’re buying”
10. pass — name the seller by their handle
11. pass — leave the field, which runs the lookup
12. pass — the seller was found on staging
13. pass — fill label:What are you buying?
14. pass — fill label:Agreed price
15. pass — the trade standard was matched
16. pass — the account may take the buyer side of a trade
17. pass — click button:Continue
18. pass — see “Item & delivery”
19. skip — fill label:Name for this address

- not on the screen on this run

20. skip — fill label:Recipient name

- not on the screen on this run

21. skip — fill label:Recipient phone

- not on the screen on this run

22. skip — fill label:Street address

- not on the screen on this run

23. skip — choose “Lagos”

- not on the screen on this run

24. skip — choose “Ikeja”

- not on the screen on this run

25. skip — click button:Save address

- not on the screen on this run

26. pass — the address was accepted
27. pass — the saved address is now the chosen one
28. pass — click button:Continue
29. pass — see “Trade terms”
30. pass — the cancellation term a withdrawal relies on
31. pass — click button:Review
32. pass — see “Before you send”
33. pass — screenshot CT-B4-review
34. pass — click button:Send Trade proposal
35. pass — the proposal reached the seller (CT-B5)
36. pass — see “Your Trade Code”
37. pass — screenshot CT-B5-sent
38. pass — open the buyer’s trades
39. pass — see “Your Trades”
40. pass — the new request is waiting for the seller’s answer
41. pass — open the trade
42. pass — the workspace shows it waiting on them
43. pass — withdrawal is offered
44. pass — screenshot WD-01-before
45. pass — withdraw the request
46. pass — the confirmation asks for a reason
47. pass — see “Nothing has been paid.”
48. pass — fill label:Reason (optional)
49. pass — confirm the withdrawal
50. pass — WD-01 — the withdrawal is recorded
51. pass — the trade status says so
52. pass — the payment state says so
53. pass — see “No funds are recorded as received”
54. pass — nothing failed on the way
55. pass — screenshot WD-01-withdrawal-recorded
56. pass — open the trade history (SP-M21)
57. pass — see “History”
58. pass — the history has something in it now
59. pass — the history can be searched
60. pass — the withdrawn trade is in the history
61. pass — and it is shown as ended, not still live
62. pass — screenshot SP-M21-history
63. pass — filter to the trades that ended
64. pass — it is filed under the ended trades
65. pass — the filter found it
66. pass — screenshot SP-M21-history-cancelled

## What this run found

- A history row never names the item. It carries the counterparty, the amount and the outcome — so a person scanning their past trades cannot see WHAT was traded, while the search box directly above it offers to “Search by item, seller or code”.

## Screenshots

- `docs/staging-check/F-031/01-SP-M20-scan.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-031/02-SP-M24-alerts.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-031/03-CT-B4-review.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-031/04-CT-B5-sent.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-031/05-WD-01-before.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-031/06-WD-01-withdrawal-recorded.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-031/07-SP-M21-history.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-031/08-SP-M21-history-cancelled.png` (not committed; re-run to regenerate)
