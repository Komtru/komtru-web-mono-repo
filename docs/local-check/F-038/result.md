# F-038 — Leave a review, and answer one (AC5, SR1, SR2)

- **Result:** **PASS**
- **Ran:** 2026-12-07T12:15:25.951Z
- **App:** http://localhost:3011 (target `app`) against http://localhost:7813
- **Persona:** buyer — @stagingcheckbuyer, komtru-buyer-aiw865hc6xack3keyz7nm8us@mailinator.com
- **Also signed in:** seller — @stagingcheckseller, komtru-seller-dxe7ym3gwkgzm3yab5i3aqyv@mailinator.com, on http://localhost:3011
- **Commit:** `72290089`
- **Side effects:**
  - Money: pays a real checkout against staging’s Paystack keys. The harness refuses to open one unless the deployment answered with a TEST key (`payments.ts`), and the only card details a walk may type are the provider’s own documented test card — but read that guard before running this, because it is the only thing between this walk and a card being charged.
  - Writes: one trade, carried from a buyer’s request to an accepted agreement and then funded. Every row is permanent on staging, and a funded trade cannot be unfunded through any screen.
  - Writes: a delivery address on the seller persona, the first time this runs, because the seller cannot say where the item ships from without one. Kept, like the buyer’s.
  - Writes: three placeholder photos against the trade as the seller’s proof of the item. The category asks for three; the fixtures are obviously not photographs of anything.
  - Leaves behind: the trade itself, in whatever state the run reached. This walk deliberately has NO clean-up. A clean-up could only find the trade again as “the newest row in the buyer’s list”, and clean-up steps run even after one of them has failed — so a guard that said “only cancel an unfunded trade” would not stop the cancel that follows it. Cancelling a trade the walk did not create is worse than leaving one it did.
  - Messages: a proposal notice, a revised-terms notice, an acceptance notice and a funding notice between the buyer’s and the seller’s Mailinator inboxes, which belong to no person. Staging sends real email.
  - Local only: every row is in this laptop’s Postgres and every email is in sandbox. The money is Paystack’s own test mode, which the guard in payments.ts refuses to proceed without.
  - Writes, and most of it cannot be undone through any screen: the trade is carried all the way to COMPLETED and the escrowed money is RELEASED to the seller, which is the one step in this harness that moves money out of escrow on purpose. Both ratings and the seller’s response are permanent — the platform allows each exactly once and offers no edit — and both ratings are now on the counterparty’s Trust Passport.
  - Local only: the trade, the release, both ratings and the response are rows in this laptop’s Postgres, and the money is Paystack’s own test mode.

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

A buyer who has just completed a trade is asked to rate the seller, can do it from the trade itself, and the seller can answer — FEATURE_MAP’s own wording of Done for F-038. The walk funds a trade (the whole of F-024), the seller hands it over, the buyer confirms arrival and then RELEASES the payment behind Z5’s acknowledgement, which is what completes the trade and is the only honest way to obtain a `canRate` of true. The platform then asks, unprompted, on the buyer’s notifications — `trades.rating.invited`, IN_APP and never email. DX-31 offers the review, AC5 posts it with five stars and a comment, and the offer is GONE when the same screen is opened again, because `reviewInvite()` draws from the server’s answer and the server now says no. The seller is then offered the two things they are owed: a rating of the buyer (SR1’s other side) and SR2, one public response, which carries the buyer’s own words on it. It does NOT prove the three deviations parked in the run log — the five-star control against a reference that draws three buckets, SR1’s absent “what went well” tags, and the reference’s “can’t be edited after 24 hours” promise that no route in the platform can keep.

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
99. pass — remember which trade this run paid for, so every later screen is about that one _(buyer)_
100.  pass — the seller opens the app _(seller)_
101.  pass — switch to the selling side _(seller)_
102.  pass — open the trades they are selling _(seller)_
103.  pass — the funded trade is now waiting on the seller — which is itself proof the money arrived _(seller)_
104.  pass — open the trade to dispatch — by its id, so it is this run’s and not an earlier one’s _(seller)_
105.  pass — and the seller is told the buyer’s funds are protected _(seller)_
106.  pass — click link:Ship this order _(seller)_
107.  pass — see “Ready to Dispatch” _(seller)_
108.  pass — dispatch is open because the payment really is held, not because a screen said so _(seller)_
109.  pass — do not see “Dispatch locked” _(seller)_
110.  pass — click link:Add waybill details _(seller)_
111.  pass — see “Hand Over” _(seller)_
112.  pass — fill label:Waybill number _(seller)_
113.  pass — the photo of the courier’s receipt the platform requires _(seller)_
114.  pass — the screen says the photo is attached _(seller)_
115.  pass — let the upload the platform accepted actually finish (see the findings) _(seller)_
116.  pass — fill label:Driver or rider phone _(seller)_
117.  pass — fill label:Vehicle registration plate _(seller)_
118.  pass — click label:The courier has collected the parcel _(seller)_
119.  pass — click button:Confirm handover _(seller)_
120.  pass — the trade is shipped _(seller)_
121.  pass — screenshot F-038-handover-confirmed _(seller)_
122.  pass — the buyer opens their trades _(buyer)_
123.  pass — the platform tells the buyer the item has been dispatched _(buyer)_
124.  pass — open the shipped trade — this run’s, by id _(buyer)_
125.  pass — see “Your item is in transit” _(buyer)_
126.  pass — and what confirming means _(buyer)_
127.  pass — the buyer says it arrived _(buyer)_
128.  pass — which opened the inspection window (INSPECTION) _(buyer)_
129.  pass — and the three things the buyer may now do _(buyer)_
130.  pass — screenshot F-038-inspection-open _(buyer)_
131.  pass — the buyer opens the inspection screen _(buyer)_
132.  pass — see “Inspect & Confirm” _(buyer)_
133.  pass — and is told what confirming does before being offered it _(buyer)_
134.  pass — accept the item _(buyer)_
135.  pass — Z5 asks again, naming the seller it is about to pay _(buyer)_
136.  pass — and says so in the sheet, not only on the screen behind it _(buyer)_
137.  pass — the acknowledgement the platform stores with the release _(buyer)_
138.  pass — screenshot F-038-release-acknowledgement _(buyer)_
139.  pass — tick it — nothing is sent until it is ticked _(buyer)_
140.  pass — click button:Confirm & Release _(buyer)_
141.  pass — the money left escrow, which is what completes the trade _(buyer)_
142.  pass — see “The item is confirmed. Komtru is paying the seller from the funds it held.” _(buyer)_
143.  pass — do not see “We couldn’t release the payment. Nothing was sent. Try again.” _(buyer)_
144.  pass — screenshot F-038-payment-released _(buyer)_
145.  pass — the buyer opens their notifications (SP-M24) _(buyer)_
146.  pass — the platform told the buyer the trade finished, unprompted _(buyer)_
147.  pass — and asked for the review — the invitation, not a button the buyer went looking for _(buyer)_
148.  pass — screenshot F-038-invited-on-alerts _(buyer)_
149.  pass — the Trade Completed screen the notification links to _(buyer)_
150.  pass — see “Trade completed” _(buyer)_
151.  pass — see “Your completed trade has been added to your record.” _(buyer)_
152.  pass — DX-31 offers the review, drawn from the server’s own canRate _(buyer)_
153.  pass — wait for link:Leave a review _(buyer)_
154.  pass — screenshot F-038-dx31-offer _(buyer)_
155.  pass — click link:Leave a review _(buyer)_
156.  pass — see “Leave a Review” _(buyer)_
157.  pass — the screen names the trade it is about, so it cannot be a rating floating free of one _(buyer)_
158.  pass — see “How did this go?” _(buyer)_
159.  pass — see “Anyone reading their Trust Passport can see this.” _(buyer)_
160.  pass — and the one-shot rule is stated before the press, not after it _(buyer)_
161.  pass — click radio:5 out of 5 stars _(buyer)_
162.  pass — fill label:Tell other buyers what happened (optional) _(buyer)_
163.  pass — screenshot F-038-ac5-filled _(buyer)_
164.  pass — click button:Submit review _(buyer)_
165.  pass — AC5 — the review is in _(buyer)_
166.  pass — do not see “We couldn’t post that. Try again.” _(buyer)_
167.  pass — do not see “Your review is already in. Each side rates a trade once.” _(buyer)_
168.  pass — screenshot F-038-review-posted _(buyer)_
169.  pass — open /trade/{{TRADE_ID}}/completed _(buyer)_
170.  pass — the same screen as before _(buyer)_
171.  pass — and the offer is gone, because the server now answers canRate: false _(buyer)_
172.  pass — screenshot F-038-offer-spent _(buyer)_
173.  pass — the seller opens the finished trade _(seller)_
174.  pass — see “Trade completed” _(seller)_
175.  pass — the seller is asked for their own rating, in their own words _(seller)_
176.  pass — click link:Rate this buyer _(seller)_
177.  pass — see “Rate This Buyer” _(seller)_
178.  pass — and told what it is for _(seller)_
179.  pass — click radio:5 out of 5 stars _(seller)_
180.  pass — fill label:Anything else? (optional) _(seller)_
181.  pass — click button:Submit rating _(seller)_
182.  pass — see “Rating posted” _(seller)_
183.  pass — screenshot F-038-seller-rated-buyer _(seller)_
184.  pass — open /trade/{{TRADE_ID}}/completed _(seller)_
185.  pass — the seller is offered the response, and told it is one _(seller)_
186.  pass — click link:Respond to the review _(seller)_
187.  pass — see “Respond to Review” _(seller)_
188.  pass — the buyer’s words reached the seller — the review is a real row, not a screen state _(seller)_
189.  pass — fill label:Your public response _(seller)_
190.  pass — screenshot F-038-sr2-filled _(seller)_
191.  pass — click button:Post response _(seller)_
192.  pass — see “Response posted” _(seller)_
193.  pass — do not see “We couldn’t post your response. Try again.” _(seller)_
194.  pass — do not see “Your response is already posted. A review gets one response.” _(seller)_
195.  pass — screenshot F-038-response-posted _(seller)_

## Money

The local backend issued a checkout, and its Paystack public key is a **test**-mode key.

## What this run found

- Hand Over says the waybill receipt photo is attached before the platform can use it. The upload is finalized with a 202 and a worker finishes it about a second and a half later, but `ShipOrder` flips the box to “Replace the receipt photo” the moment that 202 lands. `checkReceipt` (`trades/services/fulfilment.service.ts`) requires the file to be READY, so a handover confirmed inside that gap is refused 422 — “Not a usable photo upload. Add the receipt photo again.” — and the screen then CLEARS the photo, so a seller who did everything right is looking at an empty upload box and an error blaming their photo. Reproduced on this machine: the first F-038 run failed here at step 118 of 118. It is the same 202-and-a-worker race F-061’s findings record for proof capture, found again on a second screen. The walk now waits six seconds after the upload; the screen should wait for the file instead of the 202.

## Why port 3011, and not the 3001 the harness names

Two Next dev servers belonging to a DIFFERENT worktree (`.claude/worktrees/park-check`) held 3001 and
3004 for the whole of this run and could not be stopped, so this checkout's `web-app-ui` was served on
3011 instead, with `NEXT_PUBLIC_KOMTRU_APP_URL` pointed at itself and `ALLOWED_ORIGINS` widened by that
one loopback origin. `LOCAL_TARGETS` was edited to match for the run and restored afterwards — the
committed allowlist still says 3001, and still refuses every production host by name.

The port is the only thing that differed. The app, the API, the worker, the database and the personas
were this checkout's, and nothing about what the walk asserts depends on which loopback port served it.
It is recorded here because the record says 3011 and a reader should not have to guess why.

## Screenshots

- `docs/local-check/F-038/01-F-024-request-sent.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/02-CT-S2-item-details.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/03-CT-S2-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/04-CT-B7-review-and-accept.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/05-V1-fund-and-protect.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/06-V2-review-payment.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/07-V3-funds-protected.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/08-F-038-handover-confirmed.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/09-F-038-inspection-open.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/10-F-038-release-acknowledgement.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/11-F-038-payment-released.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/12-F-038-invited-on-alerts.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/13-F-038-dx31-offer.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/14-F-038-ac5-filled.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/15-F-038-review-posted.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/16-F-038-offer-spent.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/17-F-038-seller-rated-buyer.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/18-F-038-sr2-filled.png` (not committed; re-run to regenerate)
- `docs/local-check/F-038/19-F-038-response-posted.png` (not committed; re-run to regenerate)
