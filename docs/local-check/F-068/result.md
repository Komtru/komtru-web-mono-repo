# F-068 — Propose, agree and fund a trade on a desktop (DX-10, DX-10B, DX-12, DX-14, DX-15, DX-17)

- **Result:** **PASS**
- **Ran:** 2026-12-08T17:21:55.864Z
- **App:** http://localhost:3001 (target `app`) against http://localhost:7813
- **Persona:** buyer — @stagingcheckbuyer, komtru-buyer-aiw865hc6xack3keyz7nm8us@mailinator.com
- **Also signed in:** seller — @stagingcheckseller, komtru-seller-dxe7ym3gwkgzm3yab5i3aqyv@mailinator.com, on http://localhost:3001
- **Commit:** `838b6eb7`
- **Side effects:**
  - Money: pays a real checkout against staging’s Paystack keys. The harness refuses to open one unless the deployment answered with a TEST key (`payments.ts`), and the only card details a walk may type are the provider’s own documented test card — but read that guard before running this, because it is the only thing between this walk and a card being charged.
  - Writes: one trade, carried from a buyer’s request to an accepted agreement and then funded. Every row is permanent on staging, and a funded trade cannot be unfunded through any screen.
  - Writes: a delivery address on the seller persona, the first time this runs, because the seller cannot say where the item ships from without one. Kept, like the buyer’s.
  - Writes: three placeholder photos against the trade as the seller’s proof of the item. The category asks for three; the fixtures are obviously not photographs of anything.
  - Leaves behind: the trade itself, in whatever state the run reached. This walk deliberately has NO clean-up. A clean-up could only find the trade again as “the newest row in the buyer’s list”, and clean-up steps run even after one of them has failed — so a guard that said “only cancel an unfunded trade” would not stop the cancel that follows it. Cancelling a trade the walk did not create is worse than leaving one it did.
  - Messages: a proposal notice, a revised-terms notice, an acceptance notice and a funding notice between the buyer’s and the seller’s Mailinator inboxes, which belong to no person. Staging sends real email.
  - Local only: every row is in this laptop’s Postgres and every email is in sandbox. The money is Paystack’s own test mode, which the guard in payments.ts refuses to proceed without.

## This ran on a local stack, not on a deployment

Every process in this run was on one laptop: the API and the BullMQ worker from this worktree, the Next
dev servers, and the Docker Postgres and Redis of `pnpm infra:up`. The accounts it signed in as were
created by `tools/staging-check/scripts/seed-local.mjs` in that local database, and the KYC provider is
the deterministic `FAKE` adapter that development defaults to (`TRUST_KYC_PROVIDER`), not a real one.

**What that proves:** the platform’s own code — this commit’s backend, this commit’s screens, the real
migrations, the real jobs and the real money guard — carries a real user through this flow end to end, and
every gate on the way was satisfied rather than removed.

**What it does not prove:** that the DEPLOYED apps do, on the deployed database, against the deployed
providers. A staging record under `docs/staging-check/` is the only thing that says that, and this file is
deliberately not one. Anything that depends on a real provider (a real NIN against the national record, a
real liveness camera, a real courier) is out of this run’s reach by construction.

## What a pass means

The propose-and-fund screens have a layout for a 1280px desktop, on a real trade. Both people are in a desktop window from the first step and the journey is F-024’s: a buyer asks a seller for an item (DX-10), the seller reviews the request (DX-12) and completes it (DX-10B), the buyer reads the completed terms (DX-11) and proposes a lower price instead of accepting, the seller reads the counter-proposal comparison (DX-13, drawn from the platform’s own terms-versions route) and offers the original price back, the buyer accepts, the agreed trade is opened before it is paid for (DX-14) and then funded through the provider’s own test checkout (DX-15), ending on the protected screen (DX-17). Every screen is asserted with `expectDesktop` (no 480px phone column in a desktop window, no action drawn as a bar), and the frames the reference draws in columns are asserted with `expectBeside`, which names one thing from each panel and fails when the second is not in a column to the right of the first. Each of those pairs is then asserted STACKED at 390px, the same two things, so the arrangement is shown to be something the width bought and the assertion is shown to be able to fail on the real screen. DX-10’s preview is asserted present at 1280px and absent at 390px, the same words. It does NOT reach DX-16 (“Verifying your payment”): that state lasts until the provider confirms, which is seconds, so a walk cannot stand on it; it is covered by a component test only. It is not a pixel check against the reference, which is `pnpm visual-check`.

## Steps

1. pass — the buyer is on a desktop _(buyer)_
2. pass — and so is the seller _(seller)_
3. pass — start a trade as the buyer _(buyer)_
4. pass — see “Tell us what you’re buying” _(buyer)_
5. pass — DX-10 — the first stage is not a phone column on a desktop _(buyer)_
6. pass — name the seller by their handle _(buyer)_
7. pass — leave the field, which runs the lookup _(buyer)_
8. pass — the seller was found on staging _(buyer)_
9. pass — fill label:What are you buying? _(buyer)_
10. pass — fill label:Agreed price _(buyer)_
11. pass — the trade standard was matched _(buyer)_
12. pass — click button:Continue _(buyer)_
13. pass — see “Item & delivery” _(buyer)_
14. pass — DX-10 — item and delivery, the stage the reference draws _(buyer)_
15. pass — with the contract so far beside it _(buyer)_
16. pass — DX-10 — the stage in one column and the contract so far in the next, not one under the other _(buyer)_
17. pass — screenshot F-068-DX-10-item-and-delivery _(buyer)_
18. pass — the same stage, narrowed to 390px _(buyer)_
19. pass — it is still the stage the buyer was on _(buyer)_
20. pass — and the contract preview’s “Updates as you type” is NOT on the phone — the same words the desktop asserted _(buyer)_
21. pass — and back to the desktop to carry on _(buyer)_
22. skip — fill label:Name for this address _(buyer)_

- not on the screen on this run

23. skip — fill label:Recipient name _(buyer)_

- not on the screen on this run

24. skip — fill label:Recipient phone _(buyer)_

- not on the screen on this run

25. skip — fill label:Street address _(buyer)_

- not on the screen on this run

26. skip — choose “Lagos” _(buyer)_

- not on the screen on this run

27. skip — choose “Ikeja” _(buyer)_

- not on the screen on this run

28. skip — click button:Save address _(buyer)_

- not on the screen on this run

29. pass — the address was accepted _(buyer)_
30. pass — the saved address is now the chosen one _(buyer)_
31. pass — click button:Continue _(buyer)_
32. pass — see “Trade terms” _(buyer)_
33. pass — click button:Review _(buyer)_
34. pass — see “Before you send” _(buyer)_
35. pass — click button:Send Trade proposal _(buyer)_
36. pass — the request reached the seller (CT-B5) _(buyer)_
37. pass — screenshot F-024-request-sent _(buyer)_
38. pass — the seller opens the app _(seller)_
39. pass — switch to the selling side, where their sales are _(seller)_
40. pass — open the trades they are selling _(seller)_
41. pass — the new request is in their list _(seller)_
42. pass — open the request _(seller)_
43. pass — see “Trade Request” _(seller)_
44. pass — DX-12 — the seller reviews the request on a desktop _(seller)_
45. pass — DX-12 — the offer in one column and the seller’s response in the next _(seller)_
46. pass — screenshot F-068-DX-12-request-review _(seller)_
47. pass — the seller’s window, narrowed to 390px _(seller)_
48. pass — and on a phone the response is under the offer — the same two things the desktop put side by side _(seller)_
49. pass — and back to the desktop to carry on _(seller)_
50. pass — the details are the seller’s to fill in _(seller)_
51. pass — click link:Complete the details _(seller)_
52. pass — see “Item Details” _(seller)_
53. pass — DX-10B — the seller completes the trade on a desktop _(seller)_
54. pass — screenshot F-068-DX-10B-complete _(seller)_
55. pass — and the platform says what they are for _(seller)_
56. pass — fill label:Brand _(seller)_
57. pass — fill label:Size _(seller)_
58. pass — state the condition _(seller)_
59. pass — attach the first photo of the item _(seller)_
60. pass — attach staging-check-item-2.png _(seller)_
61. pass — attach staging-check-item-3.png _(seller)_
62. pass — the category’s three photos are attached _(seller)_
63. pass — and the platform no longer asks for more _(seller)_
64. pass — screenshot CT-S2-item-details _(seller)_
65. pass — click button:Continue _(seller)_
66. pass — the delivery stage _(seller)_
67. pass — fill label:Delivery partner _(seller)_
68. pass — fill label:Delivery charge (₦) _(seller)_
69. pass — promise when it will be delivered _(seller)_
70. skip — fill label:Name for this address _(seller)_

- not on the screen on this run

71. skip — fill label:Recipient name _(seller)_

- not on the screen on this run

72. skip — fill label:Recipient phone _(seller)_

- not on the screen on this run

73. skip — fill label:Street address _(seller)_

- not on the screen on this run

74. skip — choose “Lagos” _(seller)_

- not on the screen on this run

75. skip — choose “Ikeja” _(seller)_

- not on the screen on this run

76. skip — click button:Save address _(seller)_

- not on the screen on this run

77. pass — do not see “We couldn’t save that address” _(seller)_
78. pass — where it ships from is chosen _(seller)_
79. pass — click button:Review _(seller)_
80. pass — the seller’s review stage _(seller)_
81. pass — screenshot CT-S2-review _(seller)_
82. pass — click button:Confirm & send to buyer _(seller)_
83. pass — the specification reached the buyer _(seller)_
84. pass — back to the buyer’s trades _(buyer)_
85. pass — open the trade the seller answered _(buyer)_
86. pass — the buyer is asked to accept the completed terms _(buyer)_
87. pass — DX-11 — the buyer’s acceptance of the completed terms _(buyer)_
88. pass — DX-11 — the terms in one column and the decision in the next _(buyer)_
89. pass — screenshot F-068-DX-11-review-and-accept _(buyer)_
90. pass — the same screen, narrowed to 390px _(buyer)_
91. pass — DX-11 — on a phone they are one above the other, the same two things the desktop put side by side _(buyer)_
92. pass — and back to the desktop to carry on _(buyer)_
93. pass — remember which trade this run created _(buyer)_
94. pass — the buyer would rather propose a change than accept _(buyer)_
95. pass — see “Propose a Change” _(buyer)_
96. pass — DX-13 — the buyer’s change form uses the window _(buyer)_
97. pass — DX-13 — the terms being changed in one column and what changes in the next _(buyer)_
98. pass — ask for ₦48,000 instead of ₦50,000 _(buyer)_
99. pass — see “Send counter-proposal” _(buyer)_
100.  pass — screenshot F-068-DX-13-propose-a-change _(buyer)_
101.  pass — click button:Send counter-proposal _(buyer)_
102.  pass — the counter went to the seller _(buyer)_
103.  pass — the buyer’s “request sent” wait is not a phone column on a desktop either _(buyer)_
104.  pass — the seller opens the trade the buyer countered _(seller)_
105.  pass — DX-13 — the comparison, from the platform’s own version list _(seller)_
106.  pass — DX-13 — the counter-proposal comparison uses the window _(seller)_
107.  pass — DX-13 — what the seller asked and what they would be accepting, in two columns _(seller)_
108.  pass — the buyer’s counter, in the platform’s own money _(seller)_
109.  pass — screenshot F-068-DX-13-counter-comparison _(seller)_
110.  pass — the seller’s window, narrowed to 390px _(seller)_
111.  pass — and on a phone the three panels are stacked — the same two the desktop put side by side _(seller)_
112.  pass — and back to the desktop to carry on _(seller)_
113.  pass — click link:Propose a change _(seller)_
114.  pass — see “Propose a Change” _(seller)_
115.  pass — DX-13 — the seller’s change form uses the window _(seller)_
116.  pass — offer ₦50,000 back _(seller)_
117.  pass — click button:Send counter-proposal _(seller)_
118.  pass — the seller’s counter went back to the buyer _(seller)_
119.  pass — the buyer opens the trade again _(buyer)_
120.  pass — the buyer is asked to accept the seller’s answer _(buyer)_
121.  pass — at the price the trade began with _(buyer)_
122.  pass — and told the seller has filled them in _(buyer)_
123.  pass — the platform is clear that accepting is not paying _(buyer)_
124.  pass — screenshot CT-B7-review-and-accept _(buyer)_
125.  pass — click button:Accept & continue to payment _(buyer)_
126.  pass — accepting took the buyer to the payment (V1) _(buyer)_
127.  pass — DX-15 — Fund & Protect, the methods and the order summary _(buyer)_
128.  pass — and the order summary the reference draws beside the methods _(buyer)_
129.  pass — DX-15 — the methods in one column and the order summary in the next, which was a 200px squeeze once _(buyer)_
130.  pass — screenshot F-068-DX-15-fund-and-protect _(buyer)_
131.  pass — the same screen, narrowed to 390px _(buyer)_
132.  pass — DX-15 — on a phone they are one above the other, the same two things the desktop put side by side _(buyer)_
133.  pass — and back to the desktop to carry on _(buyer)_
134.  pass — see “Trade reference” _(buyer)_
135.  pass — see “Item price” _(buyer)_
136.  pass — see “Buyer Protection Fee” _(buyer)_
137.  pass — see “Total to pay” _(buyer)_
138.  pass — see “Choose how to pay” _(buyer)_
139.  pass — and what the money is for is stated before it is asked for _(buyer)_
140.  pass — the trade really is payable _(buyer)_
141.  pass — do not see “This trade has no agreed amount to pay yet.” _(buyer)_
142.  pass — screenshot V1-fund-and-protect _(buyer)_
143.  pass — DX-14 — the agreed trade, before it is paid for _(buyer)_
144.  pass — see “Agreed terms” _(buyer)_
145.  pass — DX-14 — terms agreed is not a phone column on a desktop _(buyer)_
146.  pass — DX-14 — the agreement in one column and the next step beside it _(buyer)_
147.  pass — screenshot F-068-DX-14-terms-agreed _(buyer)_
148.  pass — the same screen, narrowed to 390px _(buyer)_
149.  pass — DX-14 — on a phone they are one above the other, the same two things the desktop put side by side _(buyer)_
150.  pass — and back to the desktop to carry on _(buyer)_
151.  pass — back to the payment _(buyer)_
152.  pass — see “Choose how to pay” _(buyer)_
153.  pass — choose to pay by card _(buyer)_
154.  pass — click button:Continue to payment _(buyer)_
155.  pass — see “Review Payment” _(buyer)_
156.  pass — see “Review the amount and funding method before leaving Komtru for payment processing.” _(buyer)_
157.  pass — the method the buyer chose is carried through _(buyer)_
158.  pass — and the platform does not promise what the provider has not said _(buyer)_
159.  pass — do not see “A trade cannot be funded until the seller has completed identity verification.” _(buyer)_
160.  pass — do not see “We couldn’t start the payment. Try again.” _(buyer)_
161.  pass — screenshot V2-review-payment _(buyer)_
162.  pass — ask the platform for a checkout _(buyer)_
163.  pass — pay with the provider’s test card _(buyer)_
164.  pass — V3 — the provider confirmed and the money is in escrow _(buyer)_
165.  pass — and the platform says so in the buyer’s own money _(buyer)_
166.  pass — the payment state the platform records for the trade _(buyer)_
167.  pass — confirmed by the provider, not assumed by the app _(buyer)_
168.  pass — and not AB4 (straight apostrophe, as shipped) _(buyer)_
169.  pass — screenshot V3-funds-protected _(buyer)_
170.  pass — DX-17 — funds protected uses the window _(buyer)_
171.  pass — DX-17 — the protected money in one column and what happens next in the next _(buyer)_
172.  pass — screenshot F-068-DX-17-funds-protected _(buyer)_
173.  pass — the same screen, narrowed to 390px _(buyer)_
174.  pass — DX-17 — on a phone they are one above the other, the same two things the desktop put side by side _(buyer)_
175.  pass — and back to the desktop to carry on _(buyer)_

## Money

The local backend issued a checkout, and its Paystack public key is a **test**-mode key.

## What this run found

- The first run passed 126 of 126 and proved less than it read. `expectDesktop` measures the widest block under `<main>`, so a frame whose “rail” sits UNDER its stage passes it; nothing in the harness could see two panels side by side. `expectBeside` was added for that, with a `stacked` form for the phone, and every pair here has both.
- The assertion was made to fail on the real screen before it was trusted. With the decision column’s grid rule removed from `ProposeWorkspace` (so the seller’s response fell under the offer), this walk failed at DX-12 on `expectBeside`: “What the buyer asked for” (x 204–1256) is not in a column to the left of “What you confirm becomes the accepted specification” (from x 243). `expectDesktop` on the step before it PASSED on that broken frame, because a stacked frame is still wide. The change was reverted and the walk re-run.
- The recorded blockers were stale. DX-13’s O2 route, `GET /trades/:id/terms/versions`, has existed since 2026-12-05 (201ecf4f) and DX-13 has been the reference’s three-panel comparison since the same afternoon (e44c7774, which also drew DX-14, DX-16 and DX-17). FEATURE_MAP’s F-068 notes were written before either and never updated. What was never done was prove any of it on a real trade, which this walk does.
- The one real defect found: after a buyer sent a request, or a counter-proposal, the “Request sent” screen (`WaitingOnThem`) was a 480px phone column in a 1100px window, which the walk’s second run failed on. It now uses `ProposeWorkspace`, with the Trade Code and the way out beside the status; a phone stacks them in the order it always did. It is the screen every proposal ends on, so it was in the middle of the journey this feature is.
- Not asserted, and why. DX-16 is transient (see above). `ClaimInvitation` (the invited person’s first screen) is still a phone column; it is reached by an invitation, which this journey never sends, and it belongs to the invitation feature rather than to propose, agree and fund.

## Screenshots

- `docs/local-check/F-068/01-F-068-DX-10-item-and-delivery.png` (not committed; re-run to regenerate)
- `docs/local-check/F-068/02-F-024-request-sent.png` (not committed; re-run to regenerate)
- `docs/local-check/F-068/03-F-068-DX-12-request-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-068/04-F-068-DX-10B-complete.png` (not committed; re-run to regenerate)
- `docs/local-check/F-068/05-CT-S2-item-details.png` (not committed; re-run to regenerate)
- `docs/local-check/F-068/06-CT-S2-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-068/07-F-068-DX-11-review-and-accept.png` (not committed; re-run to regenerate)
- `docs/local-check/F-068/08-F-068-DX-13-propose-a-change.png` (not committed; re-run to regenerate)
- `docs/local-check/F-068/09-F-068-DX-13-counter-comparison.png` (not committed; re-run to regenerate)
- `docs/local-check/F-068/10-CT-B7-review-and-accept.png` (not committed; re-run to regenerate)
- `docs/local-check/F-068/11-F-068-DX-15-fund-and-protect.png` (not committed; re-run to regenerate)
- `docs/local-check/F-068/12-V1-fund-and-protect.png` (not committed; re-run to regenerate)
- `docs/local-check/F-068/13-F-068-DX-14-terms-agreed.png` (not committed; re-run to regenerate)
- `docs/local-check/F-068/14-V2-review-payment.png` (not committed; re-run to regenerate)
- `docs/local-check/F-068/15-V3-funds-protected.png` (not committed; re-run to regenerate)
- `docs/local-check/F-068/16-F-068-DX-17-funds-protected.png` (not committed; re-run to regenerate)
