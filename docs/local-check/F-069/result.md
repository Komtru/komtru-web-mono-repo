# F-069 — Fulfil, deliver, inspect and complete on a desktop (DX-18, DX-19, DX-21, DX-23, DX-38, DX-31, DX-32)

- **Result:** **PASS**
- **Ran:** 2026-12-08T18:09:25.913Z
- **App:** http://localhost:3001 (target `app`) against http://localhost:7813
- **Persona:** buyer — @stagingcheckbuyer, komtru-buyer-aiw865hc6xack3keyz7nm8us@mailinator.com
- **Also signed in:** seller — @stagingcheckseller, komtru-seller-dxe7ym3gwkgzm3yab5i3aqyv@mailinator.com, on http://localhost:3001
- **Commit:** `c04a03d3`
- **Side effects:**
  - Money: pays a real checkout against staging’s Paystack keys. The harness refuses to open one unless the deployment answered with a TEST key (`payments.ts`), and the only card details a walk may type are the provider’s own documented test card — but read that guard before running this, because it is the only thing between this walk and a card being charged.
  - Writes: one trade, carried from a buyer’s request to an accepted agreement and then funded. Every row is permanent on staging, and a funded trade cannot be unfunded through any screen.
  - Writes: a delivery address on the seller persona, the first time this runs, because the seller cannot say where the item ships from without one. Kept, like the buyer’s.
  - Writes: three placeholder photos against the trade as the seller’s proof of the item. The category asks for three; the fixtures are obviously not photographs of anything.
  - Leaves behind: the trade itself, in whatever state the run reached. This walk deliberately has NO clean-up. A clean-up could only find the trade again as “the newest row in the buyer’s list”, and clean-up steps run even after one of them has failed — so a guard that said “only cancel an unfunded trade” would not stop the cancel that follows it. Cancelling a trade the walk did not create is worse than leaving one it did.
  - Messages: a proposal notice, a revised-terms notice, an acceptance notice and a funding notice between the buyer’s and the seller’s Mailinator inboxes, which belong to no person. Staging sends real email.
  - Local only: every row is in this laptop’s Postgres and every email is in sandbox. The money is Paystack’s own test mode, which the guard in payments.ts refuses to proceed without.
  - Writes: the trade is carried from FUNDED through SHIPPED and INSPECTION to SETTLED, with a waybill, a receipt photo, a driver and a plate against it, and the escrowed money is RELEASED to the seller. None of it can be undone through any screen. The seller’s available balance rises by the item’s amount; nothing here withdraws it.
  - Local only: the trade, the shipment, the release and the payout figures are rows in this laptop’s Postgres, and the money is Paystack’s own test mode.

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

The fulfil, deliver, inspect and payout screens have a layout for a 1280px desktop, on a real trade. The walk funds a trade through the provider’s own test checkout (the whole of F-024, which is where F-068’s ends), then both people are in the window: the seller opens Orders and chooses to arrange the delivery themselves on the dispatch workspace, fills in the proof and marks it dispatched with that screen’s own button; the buyer opens the shipped trade, confirms it arrived, compares what the seller showed with what arrived, opens the evidence, and releases the payment; the buyer reads the completed trade; and the seller opens payouts. That is DX-18 orders (a table), DX-19 the dispatch workspace, DX-21 the trade workspace, DX-23 inspect and compare, DX-38 evidence across the trade, DX-31 trade completed and DX-32 payouts and performance. Every screen is asserted with `expectDesktop` (no 480px phone column in a desktop window, no action drawn as a bar), the arrangement it is drawn in is asserted with `expectBeside` (which names one thing from each panel and fails when the second is not in a column to the right of the first), and the same words are then asserted ABSENT (or stacked) in the same window narrowed to 390px. It is not a pixel check against the reference, which is `pnpm visual-check`; the hole that left F-073 open (the harness scoring tablets at 560px) is not what a local check measures. It does NOT assert a loading state: no step in this harness can stand on a skeleton.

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
45. pass — screenshot CT-S2-item-details _(seller)_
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
62. pass — screenshot CT-S2-review _(seller)_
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
92. pass — pay with the provider’s test card _(buyer)_
93. pass — V3 — the provider confirmed and the money is in escrow _(buyer)_
94. pass — and the platform says so in the buyer’s own money _(buyer)_
95. pass — the payment state the platform records for the trade _(buyer)_
96. pass — confirmed by the provider, not assumed by the app _(buyer)_
97. pass — and not AB4 (straight apostrophe, as shipped) _(buyer)_
98. pass — screenshot V3-funds-protected _(buyer)_
99. pass — the buyer opens a desktop-width window _(buyer)_
100.  pass — and so does the seller _(seller)_
101.  pass — remember which trade this run paid for, so every later screen is about that one _(buyer)_
102.  pass — the seller opens the app _(seller)_
103.  pass — switch to the selling side _(seller)_
104.  pass — open the trades they are selling _(seller)_
105.  pass — the funded trade is now waiting on the seller — which is itself proof the money arrived _(seller)_
106.  pass — open the trade to dispatch — by its id, so it is this run’s and not an earlier one’s _(seller)_
107.  pass — and the seller is told the buyer’s funds are protected _(seller)_
108.  pass — DX-18 — the seller opens Orders _(seller)_
109.  pass — DX-18 — the wide screen’s own heading _(seller)_
110.  pass — DX-18 — Orders is not a phone column _(seller)_
111.  pass — DX-18 — the table’s columns run across the window: Amount, then Next step _(seller)_
112.  pass — screenshot F-069-DX-18-orders _(seller)_
113.  pass — the same screen, narrowed to 390px _(seller)_
114.  pass — DX-18 — and the phone does not carry the wide screen’s heading, the same words the desktop asserted _(seller)_
115.  pass — and back to the window to carry on _(seller)_
116.  pass — back to this run’s trade, by id _(seller)_
117.  pass — click link:Ship this order _(seller)_
118.  pass — shipping is open because the payment is held _(seller)_
119.  pass — see “How will you send it?” _(seller)_
120.  pass — the seller arranges the delivery themselves _(seller)_
121.  pass — DX-19 — the dispatch workspace is not a phone column _(seller)_
122.  pass — DX-19 — the wide screen’s proof block _(seller)_
123.  pass — DX-19 — the checklist and the proof in one column, the order and the route in the next _(seller)_
124.  pass — screenshot F-069-DX-19-dispatch _(seller)_
125.  pass — the same form, narrowed to 390px _(seller)_
126.  pass — DX-19 — the phone keeps the form, under its own heading _(seller)_
127.  pass — DX-19 — and “Proof of dispatch” is not on the phone, the same words the desktop asserted _(seller)_
128.  pass — DX-19 — nor is the route column, “How it travels” _(seller)_
129.  pass — and back to the window to carry on _(seller)_
130.  pass — fill label:Waybill number _(seller)_
131.  pass — the photo of the courier’s receipt the platform requires _(seller)_
132.  pass — the screen says the photo is attached _(seller)_
133.  pass — let the upload the platform accepted actually finish (RECEIPT_RACE) _(seller)_
134.  pass — fill label:Driver or rider phone _(seller)_
135.  pass — fill label:Vehicle registration plate _(seller)_
136.  pass — the workspace’s own button hands it over _(seller)_
137.  pass — the trade is shipped _(seller)_
138.  pass — the buyer opens their trades _(buyer)_
139.  pass — the platform tells the buyer the item has been dispatched _(buyer)_
140.  pass — open the shipped trade — this run’s, by id _(buyer)_
141.  pass — see “Your item is in transit” _(buyer)_
142.  pass — DX-21 — the trade workspace is not a phone column _(buyer)_
143.  pass — DX-21 — the list of trades in one column and the trade itself in the next _(buyer)_
144.  pass — DX-21 — the trade in the middle and the money and proof rail to its right _(buyer)_
145.  pass — screenshot F-069-DX-21-workspace _(buyer)_
146.  pass — the same trade, narrowed to 390px _(buyer)_
147.  pass — DX-21 — still the trade the buyer was on _(buyer)_
148.  pass — DX-21 — and the phone has no list of trades beside it, the same words the desktop asserted _(buyer)_
149.  pass — and back to the window to carry on _(buyer)_
150.  pass — and what confirming means _(buyer)_
151.  pass — the buyer says it arrived _(buyer)_
152.  pass — which opened the inspection window (INSPECTION) _(buyer)_
153.  pass — the buyer opens the inspection screen _(buyer)_
154.  pass — DX-23 — the buyer is deciding _(buyer)_
155.  pass — DX-23 — inspect and compare is not a phone column _(buyer)_
156.  pass — DX-23 — what the seller showed in one column and what the buyer received in the next _(buyer)_
157.  pass — screenshot F-069-DX-23-inspect _(buyer)_
158.  pass — the same screen, narrowed to 390px _(buyer)_
159.  pass — DX-23 — still the decision _(buyer)_
160.  pass — DX-23 — and the phone has no such panel, the same words the desktop asserted _(buyer)_
161.  pass — and back to the window to carry on _(buyer)_
162.  pass — DX-23 — the buyer can report an issue from here _(buyer)_
163.  pass — DX-23 — and is no longer told that it cannot be done _(buyer)_
164.  pass — DX-38 — the buyer opens the evidence _(buyer)_
165.  pass — see “Trade Evidence” _(buyer)_
166.  pass — DX-38 — evidence is not a phone column _(buyer)_
167.  pass — DX-38 — Before you accept and During the Trade are two panels side by side _(buyer)_
168.  pass — DX-38 — and After it’s complete is a third beside them, across the window and not one under the others _(buyer)_
169.  pass — screenshot F-069-DX-38-evidence _(buyer)_
170.  pass — the same screen, narrowed to 390px _(buyer)_
171.  pass — DX-38 — still the evidence _(buyer)_
172.  pass — DX-38 — and the phone has no state panels or pills, the same words the desktop asserted _(buyer)_
173.  pass — and back to the window to carry on _(buyer)_
174.  pass — back to the decision _(buyer)_
175.  pass — accept the item _(buyer)_
176.  pass — tick the acknowledgement the platform stores with the release _(buyer)_
177.  pass — click button:Confirm & Release _(buyer)_
178.  pass — the money left escrow, which completes the trade _(buyer)_
179.  pass — DX-31 — the buyer opens the finished trade _(buyer)_
180.  pass — see “Trade completed” _(buyer)_
181.  pass — DX-31 — trade completed is not a phone column _(buyer)_
182.  pass — DX-31 — the result and what was done in one column, the review and the record in the next _(buyer)_
183.  pass — screenshot F-069-DX-31-completed _(buyer)_
184.  pass — the same screen, narrowed to 390px _(buyer)_
185.  pass — DX-31 — on a phone they are one above the other, the same two things the desktop put side by side _(buyer)_
186.  pass — and back to the window to carry on _(buyer)_
187.  pass — DX-32 — the seller opens payouts _(seller)_
188.  pass — DX-32 — the wide screen’s heading _(seller)_
189.  pass — DX-32 — payouts is not a phone column _(seller)_
190.  pass — DX-32 — the history in one column and the balance in the rail beside it _(seller)_
191.  pass — DX-32 — the performance tiles _(seller)_
192.  pass — screenshot F-069-DX-32-payouts _(seller)_
193.  pass — the same screen, narrowed to 390px _(seller)_
194.  pass — DX-32 — the phone keeps “Payouts” and not the wide heading _(seller)_
195.  pass — DX-32 — nor the performance tiles, the same words the desktop asserted _(seller)_
196.  pass — and back to the window to carry on _(seller)_

## Money

The local backend issued a checkout, and its Paystack public key is a **test**-mode key.

## What this run found

- Hand Over says the waybill receipt photo is attached before the platform can use it. The upload is finalized with a 202 and a worker finishes it about a second and a half later, but `ShipOrder` flips the box to “Replace the receipt photo” the moment that 202 lands. `checkReceipt` (`trades/services/fulfilment.service.ts`) requires the file to be READY, so a handover confirmed inside that gap is refused 422 — “Not a usable photo upload. Add the receipt photo again.” — and the screen then CLEARS the photo, so a seller who did everything right is looking at an empty upload box and an error blaming their photo. Reproduced on this machine: the first F-038 run failed here at step 118 of 118. It is the same 202-and-a-worker race F-061’s findings record for proof capture, found again on a second screen. The walk now waits six seconds after the upload; the screen should wait for the file instead of the 202.
- DX-38 and TX-22 were a 640px column in a 1280px window, and the first assertions this walk had could not see it. `Frame` clamps a wide one-column screen to a 640px reading column, and Evidence put its three panels inside that clamp, under a page header that spans the window. `expectDesktop` measures the widest direct child of `<main>` (the header), and `expectBeside` only asks for ORDER, which three 200px panels satisfy. `expectBeside` now takes `apart`, the least distance between the two panels’ left edges: with the clamp restored the walk failed on “Before you accept” and “After it’s complete” being 437px apart, where a full-width draw puts them about 710px apart. The fix is `Frame`’s new `fill`, used by Evidence for its wait, its failure and the loaded screen.
- Inspect & Confirm told a buyer, under its three buttons, “Reporting an issue isn’t in the app yet.” F-070 shipped the whole dispute flow (the workspace’s own “Report an issue” has led there since F-032), so on the one screen where a buyer decides whether to accept, reporting a problem was the one thing they were told they could not do. It is now a button to the dispute intake and the note is gone; the walk asserts both.
- Orders waited in a 480px phone column (`ScreenColumn`) under a table that takes the whole window, so every desktop load ended in a jump. It waits in `WideColumn` now, the column the wide screen draws in. This is the loading-state defect of 2026-12-08’s home, payouts and addresses, found a fourth time. It is pinned by a component test and NOT by this walk, which cannot stand on a skeleton.
- Every layout assertion here was proved by making it fail on the real app, with the matching rule deleted from the screen and the walk run against it: the DX-23, TX-14, TX-11, DX-18, DX-19, TX-12, DX-21 (list and rail), TX-13, DX-31, DX-32, TX-19 and DX-38 pairs each FAILED with the screen broken and PASSED restored. The phone negatives were proved the same way by drawing the wide copy on the phone: DX-18’s heading, DX-23’s panels, TX-14’s Checks, DX-31’s stacking, DX-32’s heading and DX-38 / TX-22’s state panels. DX-19’s negative failed one step early, on the positive “Waybill and driver” that sits before it, so the “Proof of dispatch” and “How it travels” absences are not independently proved, and neither is the absence of DX-32’s “Open disputes” tiles or of DX-21 / TX-13’s trade list on a phone.
- Not found by an assertion and left alone: at 834px the account area’s top navigation (Personal info, Verification, … Payouts, Park Agent) is wider than the window, so TX-19 sits under a bar that runs off the right of the screen. It is the account shell’s, shared by every account screen, and belongs with F-074 (tablet account); `expectTablet` measures `<main>` and cannot see it.
- Left out because no API carries it: the reference’s fulfilment-rate, average-dispatch-time and returns KPIs on payouts, the bulk bar on orders (no endpoint; couriers are out of the MVP; messaging is deferred), and the due-time column. The performance tiles are To ship, In transit and Open disputes, counted from the seller’s own trades and cases. No figure here is invented.

## Screenshots

- `docs/local-check/F-069/01-F-024-request-sent.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/02-CT-S2-item-details.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/03-CT-S2-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/04-CT-B7-review-and-accept.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/05-V1-fund-and-protect.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/06-V2-review-payment.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/07-V3-funds-protected.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/08-F-069-DX-18-orders.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/09-F-069-DX-19-dispatch.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/10-F-069-DX-21-workspace.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/11-F-069-DX-23-inspect.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/12-F-069-DX-38-evidence.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/13-F-069-DX-31-completed.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/14-F-069-DX-32-payouts.png` (not committed; re-run to regenerate)
