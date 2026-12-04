# F-024 — Fund escrow

- **Result:** **FAIL**
- **Ran:** 2026-12-04T20:40:26.429Z
- **App:** https://staging.komtru.com (target `app`) against https://staging-api.komtru.com
- **Persona:** buyer — @stagingcheckbuyer, staging-check-buyer@komtru.invalid
- **Also signed in:** seller — @stagingcheckseller, staging-check-seller@komtru.invalid, on https://staging.komtru.com
- **Staging commit:** `7528fdbb`
- **Side effects:**
  - Money: pays a real checkout against staging’s Paystack keys. The harness refuses to open one unless the deployment answered with a TEST key (`payments.ts`), and the only card details a walk may type are the provider’s own documented test card — but read that guard before running this, because it is the only thing between this walk and a card being charged.
  - Writes: one trade, carried from a buyer’s request to an accepted agreement and then funded. Every row is permanent on staging, and a funded trade cannot be unfunded through any screen.
  - Writes: a delivery address on the seller persona, the first time this runs, because the seller cannot say where the item ships from without one. Kept, like the buyer’s.
  - Writes: three placeholder photos against the trade as the seller’s proof of the item. The category asks for three; the fixtures are obviously not photographs of anything.
  - Leaves behind: the trade itself, in whatever state the run reached. This walk deliberately has NO clean-up. A clean-up could only find the trade again as “the newest row in the buyer’s list”, and clean-up steps run even after one of them has failed — so a guard that said “only cancel an unfunded trade” would not stop the cancel that follows it. Cancelling a trade the walk did not create is worse than leaving one it did.
  - Messages: a proposal notice, a revised-terms notice, an acceptance notice and a funding notice between staging-check-buyer@komtru.invalid and staging-check-seller@komtru.invalid, both registry personas on a reserved TLD that resolves nowhere. Staging sends real email.

## What a pass means

A buyer can put money into escrow on a real trade: they ask a named seller for an item, the seller fills in the specification the category asks for and sends it back, the buyer accepts and is taken straight to Fund & Protect, where the platform states the item price, the Buyer Protection Fee and the total; the buyer chooses a card, reviews the amount, pays in the provider’s checkout, and the trade reads “Your funds are protected”. This is the walk every other unreachable half of the platform waits on — the inspection extension (F-031 IE-03), the per-day selling limit (F-082), the sell-side filter on Orders (F-083) and the staged half of F-035 all need a trade that has really been funded, and none of them can be walked until this one passes.

## Steps

1. pass — start a trade as the buyer _(buyer)_
2. pass — see “Tell us what you’re buying” _(buyer)_
3. pass — name the seller by their handle _(buyer)_
4. pass — leave the field, which runs the lookup _(buyer)_
5. pass — the seller was found on staging _(buyer)_
6. pass — fill label:What are you buying? _(buyer)_
7. pass — fill label:Agreed price _(buyer)_
8. pass — the trade standard was matched _(buyer)_
9. pass — click button:Continue _(buyer)_
10. pass — see “Item & delivery” _(buyer)_
11. skip — fill label:Name for this address _(buyer)_

- not on the screen on this run

12. skip — fill label:Recipient name _(buyer)_

- not on the screen on this run

13. skip — fill label:Recipient phone _(buyer)_

- not on the screen on this run

14. skip — fill label:Street address _(buyer)_

- not on the screen on this run

15. skip — choose “Lagos” _(buyer)_

- not on the screen on this run

16. skip — choose “Ikeja” _(buyer)_

- not on the screen on this run

17. skip — click button:Save address _(buyer)_

- not on the screen on this run

18. pass — the address was accepted _(buyer)_
19. pass — the saved address is now the chosen one _(buyer)_
20. pass — click button:Continue _(buyer)_
21. pass — see “Trade terms” _(buyer)_
22. pass — click button:Review _(buyer)_
23. pass — see “Before you send” _(buyer)_
24. pass — click button:Send Trade proposal _(buyer)_
25. pass — the request reached the seller (CT-B5) _(buyer)_
26. pass — screenshot F-024-request-sent _(buyer)_
27. pass — the seller opens the app _(seller)_
28. pass — switch to the selling side, where their sales are _(seller)_
29. pass — open the trades they are selling _(seller)_
30. pass — the new request is in their list _(seller)_
31. pass — open the request _(seller)_
32. pass — see “Trade Request” _(seller)_
33. pass — the details are the seller’s to fill in _(seller)_
34. pass — click link:Complete the details _(seller)_
35. pass — see “Item Details” _(seller)_
36. pass — and the platform says what they are for _(seller)_
37. pass — fill label:Brand _(seller)_
38. pass — fill label:Size _(seller)_
39. pass — state the condition _(seller)_
40. pass — attach the first photo of the item _(seller)_
41. pass — attach staging-check-item-2.png _(seller)_
42. pass — attach staging-check-item-3.png _(seller)_
43. pass — the category’s three photos are attached _(seller)_
44. pass — and the platform no longer asks for more _(seller)_
45. pass — screenshot CT-S2-item-details _(buyer)_
46. pass — click button:Continue _(seller)_
47. pass — the delivery stage _(seller)_
48. pass — fill label:Delivery partner _(seller)_
49. pass — fill label:Delivery charge (₦) _(seller)_
50. pass — promise when it will be delivered _(seller)_
51. skip — fill label:Name for this address _(seller)_

- not on the screen on this run

52. skip — fill label:Recipient name _(seller)_

- not on the screen on this run

53. skip — fill label:Recipient phone _(seller)_

- not on the screen on this run

54. skip — fill label:Street address _(seller)_

- not on the screen on this run

55. skip — choose “Lagos” _(seller)_

- not on the screen on this run

56. skip — choose “Ikeja” _(seller)_

- not on the screen on this run

57. skip — click button:Save address _(seller)_

- not on the screen on this run

58. pass — do not see “We couldn’t save that address” _(seller)_
59. pass — where it ships from is chosen _(seller)_
60. pass — click button:Review _(seller)_
61. pass — the seller’s review stage _(seller)_
62. pass — screenshot CT-S2-review _(buyer)_
63. pass — click button:Confirm & send to buyer _(seller)_
64. pass — the specification reached the buyer _(seller)_
65. pass — back to the buyer’s trades _(buyer)_
66. pass — open the trade the seller answered _(buyer)_
67. pass — the buyer is asked to accept the completed terms _(buyer)_
68. pass — and told the seller has filled them in _(buyer)_
69. pass — the platform is clear that accepting is not paying _(buyer)_
70. pass — screenshot CT-B7-review-and-accept _(buyer)_
71. pass — click button:Accept & continue to payment _(buyer)_
72. pass — accepting took the buyer to the payment (V1) _(buyer)_
73. pass — see “Trade reference” _(buyer)_
74. pass — see “Item price” _(buyer)_
75. pass — see “Buyer Protection Fee” _(buyer)_
76. pass — see “Total to pay” _(buyer)_
77. pass — see “Choose how to pay” _(buyer)_
78. pass — and what the money is for is stated before it is asked for _(buyer)_
79. pass — the trade really is payable _(buyer)_
80. pass — do not see “This trade has no agreed amount to pay yet.” _(buyer)_
81. pass — screenshot V1-fund-and-protect _(buyer)_
82. pass — choose to pay by card _(buyer)_
83. pass — click button:Continue to payment _(buyer)_
84. pass — see “Review Payment” _(buyer)_
85. pass — see “Review the amount and funding method before leaving Komtru for payment processing.” _(buyer)_
86. pass — the method the buyer chose is carried through _(buyer)_
87. pass — and the platform does not promise what the provider has not said _(buyer)_
88. pass — do not see “A trade cannot be funded until the seller has completed identity verification.” _(buyer)_
89. pass — do not see “We couldn’t start the payment. Try again.” _(buyer)_
90. pass — screenshot V2-review-payment _(buyer)_
91. pass — ask the platform for a checkout _(buyer)_
92. FAIL — pay with the provider’s test card _(buyer)_

- the payment provider’s checkout never opened. The screen says: A trade cannot be funded until the seller has completed identity verification.

## Money

The deployment was asked for a checkout and **refused to issue one**, so no payment key exists for this run and nothing could be paid. It answered:

> 403 — The seller is not identity-verified yet: A trade cannot be funded until the seller has completed identity verification.

## What this run found

- No trade on staging can be funded by anybody the harness can be, and the reason is not Paystack. Design §6.3 refuses funding until the SELLER is identity-verified, and both consumer personas sit at CONTACT_VERIFIED, so the platform answers the buyer’s “Confirm & pay” with “A trade cannot be funded until the seller has completed identity verification.” before it issues a checkout at all.
- The seller cannot lift that themselves through any screen this harness can drive. VF1 grants level 2 only for a verified NIN or BVN AND a passed liveness check, and the liveness step is the Youverify browser SDK opening a real camera — there is no file input on it, deliberately. Staging HAS a liveness provider configured (the session endpoint answers “Verify your NIN or BVN first”, not “unavailable”), so the missing piece is a face in front of a camera, which is not something a walk can supply.
- A buyer is told the seller is not verified only after filling in a whole proposal, waiting for the seller to specify the item, accepting the terms and pressing Confirm & pay. Nothing on the way says the trade cannot be funded, although the platform knew the seller’s level before the proposal was ever sent.

## What a user sees

Step 92 — pay with the provider’s test card — did not happen: the payment provider’s checkout never opened. The screen says: A trade cannot be funded until the seller has completed identity verification..

A buyer picked a seller, described what they wanted, waited for that seller to confirm the item and the delivery,
read the agreement, accepted it, chose to pay by card, read the total — ₦50,000 plus a ₦750 Buyer Protection Fee —
and pressed **Confirm & pay**. Nothing opened. A red line appeared under the button saying _“A trade cannot be
funded until the seller has completed identity verification.”_ There is nothing on that screen for the buyer to do
about it, and nothing earlier in the flow ever warned them.

**Two separate things are true about that, and they must not be run together.**

1. **The refusal itself is right.** Design §6.3 makes a seller's identity verification a condition of funding so
   that a payout only ever goes to somebody the platform has identified, and Q12 asked whether to relax that for
   casual sellers and was answered _"yes, to protect payouts"_. So this is the platform working as designed, and
   **the record is not evidence that F-024 is broken.** Everything F-024's own screens are responsible for works:
   V1 and V2 draw the platform's own item price, protection fee and total, the method choice carries through, and
   the app asks for a checkout at the right moment. What is unproven is the leg after that — the provider's
   checkout and the move to “Your funds are protected” — which no run has reached.
2. **Where it is said is wrong, and that is the product finding.** The platform knew the seller's verification
   level before the buyer ever sent the request. Instead it let both people fill in a whole agreement — the buyer
   a proposal, the seller a specification and three photographs of the item — and refused at the last press, in a
   sentence about somebody else, with no way forward. A buyer in this position cannot tell whether to wait, to
   contact the seller, or to give up; the seller is not told anything at all.

**What stands between this record and a pass** is not code in this harness: it is a seller persona the platform
treats as identity-verified. That needs the provisioner (seal a passed liveness check, or pin the level and say so
in the registry row), which needs shell access to the staging host and an owner's decision — see _Money_ and _An
identity-verified persona_ in [staging-check.md](../../runbooks/staging-check.md).

## Screenshots

- `docs/staging-check/F-024/01-F-024-request-sent.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-024/02-CT-S2-item-details.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-024/03-CT-S2-review.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-024/04-CT-B7-review-and-accept.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-024/05-V1-fund-and-protect.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-024/06-V2-review-payment.png` (not committed; re-run to regenerate)
- `docs/staging-check/F-024/07-failure.png` (not committed; re-run to regenerate)
