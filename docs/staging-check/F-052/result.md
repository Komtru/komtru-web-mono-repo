# F-052 — Fraud signals and account restrictions

- **Result:** **PASS**
- **Ran:** 2026-12-04T10:00:21.324Z
- **App:** https://staging-ops.komtru.com (target `ops`) against https://staging-api.komtru.com
- **Persona:** trustops — @stagingcheckstaff, staging-check-staff@komtru.invalid
- **Also signed in:** buyer — @stagingcheckbuyer, staging-check-buyer@komtru.invalid, on https://staging.komtru.com
- **Side effects:**
  - Writes: one risk review on the buyer persona, opened by hand and cleared at the end of the run. The review and its Trust Trail entries are permanent on staging.
  - Writes: a TRADE_HOLD on the buyer persona for the single-reviewer limit (24 hours). LIFTED in the clean-up — and if the clean-up fails the run is red, because a hold left in force stops every later walk that trades.
  - Writes: one trade, proposed on the retry after the lift and withdrawn in the same clean-up. No money moves.
  - Messages: a proposal notice and a withdrawal notice to staging-check-seller@komtru.invalid, and whatever the platform notifies the restricted person with — the buyer persona, on a reserved TLD that resolves nowhere.

## What a pass means

A TrustOps reviewer opens a fraud review on a named person, takes the case, and pauses their trading for the single-reviewer limit — and the person is then actually stopped in the consumer app: their trade proposal is refused, in the words M13 D4 allows, naming no rule and no reason. The clean-up proves the other half: the reviewer lifts the hold, the same proposal goes through on the retry, and the case is closed behind it.

## Steps

1. pass — open the fraud review queue (OP-17) _(trustops)_
2. pass — see “Risk signals” _(trustops)_
3. pass — see “Unusual patterns, ranked by how much they put at risk” _(trustops)_
4. pass — screenshot OP-17-risk-queue _(trustops)_
5. pass — start a review by hand _(trustops)_
6. pass — the console asks who it is about _(trustops)_
7. pass — name the buyer persona by their account reference _(trustops)_
8. pass — choose “Behaviour” _(trustops)_
9. pass — fill label:Why (saved to the Trust Trail) _(trustops)_
10. pass — click button:Open review _(trustops)_
11. pass — the review opened and the case is on the screen (OP-18) _(trustops)_
12. pass — it is about the person who was named _(trustops)_
13. pass — the case carries their reference _(trustops)_
14. pass — nothing is already paused on this account _(trustops)_
15. pass — screenshot OP-18-case-opened _(trustops)_
16. pass — take it, because only the taker may decide it _(trustops)_
17. pass — see “Your action” _(trustops)_
18. pass — the decision pattern is on the screen _(trustops)_
19. pass — the case is this reviewer’s to decide, so the actions are offered _(trustops)_
20. pass — choose the hold a single reviewer may apply _(trustops)_
21. pass — see “They cannot send or accept a proposal” _(trustops)_
22. pass — fill label:Reason (saved to the Trust Trail) _(trustops)_
23. pass — click button:Record decision _(trustops)_
24. pass — the console says the decision took effect _(trustops)_
25. pass — and the restriction is listed on the person _(trustops)_
26. pass — see “In force” _(trustops)_
27. pass — a 24-hour hold needs no second approver _(trustops)_
28. pass — screenshot OP-18-trade-hold-in-force _(trustops)_
29. pass — the restricted buyer starts a trade _(buyer)_
30. pass — see “Tell us what you’re buying” _(buyer)_
31. pass — fill label:Who’s the seller? _(buyer)_
32. pass — leave the field, which runs the lookup _(buyer)_
33. pass — see “Profile found” _(buyer)_
34. pass — fill label:What are you buying? _(buyer)_
35. pass — fill label:Agreed price _(buyer)_
36. pass — the category is settled, so the form will move on _(buyer)_
37. pass — click button:Continue _(buyer)_
38. pass — see “Item & delivery” _(buyer)_
39. skip — fill label:Name for this address _(buyer)_

- not on the screen on this run

40. skip — fill label:Recipient name _(buyer)_

- not on the screen on this run

41. skip — fill label:Recipient phone _(buyer)_

- not on the screen on this run

42. skip — fill label:Street address _(buyer)_

- not on the screen on this run

43. skip — choose “Lagos” _(buyer)_

- not on the screen on this run

44. skip — choose “Ikeja” _(buyer)_

- not on the screen on this run

45. skip — click button:Save address _(buyer)_

- not on the screen on this run

46. pass — an address is chosen _(buyer)_
47. pass — click button:Continue _(buyer)_
48. pass — see “Trade terms” _(buyer)_
49. pass — click button:Review _(buyer)_
50. pass — see “Before you send” _(buyer)_
51. pass — try to send it while the hold is on _(buyer)_
52. pass — the restricted buyer is refused, in the words a user reads _(buyer)_
53. pass — and the half of the refusal that says what happened is NOT shown (the finding) _(buyer)_
54. pass — and nothing was sent to the seller _(buyer)_
55. pass — the refusal names no signal, rule or category (M13 D4) _(buyer)_
56. pass — screenshot F-052-buyer-refused _(trustops)_

## Putting staging back

These ran after the walk, pass or fail. A failure here means staging is still holding what the walk did.

57. pass — give the reason the Trust Trail keeps _(trustops)_
58. pass — lift the trade hold _(trustops)_
59. pass — the hold is no longer in force _(trustops)_
60. pass — screenshot F-052-hold-lifted _(trustops)_
61. pass — send the same proposal again _(buyer)_
62. pass — with the hold lifted the same proposal goes through _(buyer)_
63. pass — and the refusal is gone _(buyer)_
64. pass — open /trades _(buyer)_
65. pass — open the trade this check created _(buyer)_
66. pass — withdraw it _(buyer)_
67. pass — wait for label:Reason (optional) _(buyer)_
68. pass — fill label:Reason (optional) _(buyer)_
69. pass — confirm the withdrawal _(buyer)_
70. pass — see “Your withdrawal is recorded” _(buyer)_
71. pass — clear the review _(trustops)_
72. pass — fill label:Reason (saved to the Trust Trail) _(trustops)_
73. pass — click button:Record decision _(trustops)_
74. pass — the review is closed behind the check _(trustops)_
75. pass — and it is closed as cleared _(trustops)_

## What this run found

- A paused buyer is told only “Please contact support and we will help.” The platform refuses with two sentences — what happened, then who to ask — and the review screen draws the second one alone, so the half that says anything happened to their account never reaches them.
- Nothing warns the buyer until the very last button. The hold stops the send and nothing before it: they name the seller, describe the item, agree a price, choose a delivery address and read the terms, and are refused on “Send Trade proposal”. The screen has a banner for an account that may not buy — `allowedRoles` — but it is about merchant capability and never consults a restriction.
- A reviewer cannot find anybody. Opening a review needs the person’s KMT-U reference typed in by hand, and no screen in the consumer app shows it — it appears only on the notice a suspended person is given. The console’s own People section is a different role, and Trades is not built, so a fraud analyst holding exactly the roles this feature needs has no way to look a person up.
- The risk console never shows a person’s name. A case is headed by the handle and the reference (`username ?? publicId`); the display name is not among the facts the case reads.
- The confirmation after clearing a case cannot be seen. “The case is cleared.” is written into the decision panel, and clearing ends the case, which replaces that whole panel with “How it ended” in the same render.

## Screenshots

- `docs/staging-check/F-052/01-OP-17-risk-queue.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-052/02-OP-18-case-opened.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-052/03-OP-18-trade-hold-in-force.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-052/04-F-052-buyer-refused.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-052/05-F-052-hold-lifted.png` (not committed; re-run to regenerate)
