# F-031 — Lifecycle exceptions: the inspection extension (IE-03)

- **Result:** **PASS**
- **Ran:** 2026-12-08T12:13:29.829Z
- **App:** http://localhost:3011 (target `app`) against http://localhost:7813
- **Persona:** buyer — @stagingcheckbuyer, komtru-buyer-aiw865hc6xack3keyz7nm8us@mailinator.com
- **Also signed in:** seller — @stagingcheckseller, komtru-seller-dxe7ym3gwkgzm3yab5i3aqyv@mailinator.com, on http://localhost:3011
- **Commit:** `7b898ce1`
- **Side effects:**
  - Money: pays a real checkout against staging’s Paystack keys. The harness refuses to open one unless the deployment answered with a TEST key (`payments.ts`), and the only card details a walk may type are the provider’s own documented test card — but read that guard before running this, because it is the only thing between this walk and a card being charged.
  - Writes: one trade, carried from a buyer’s request to an accepted agreement and then funded. Every row is permanent on staging, and a funded trade cannot be unfunded through any screen.
  - Writes: a delivery address on the seller persona, the first time this runs, because the seller cannot say where the item ships from without one. Kept, like the buyer’s.
  - Writes: three placeholder photos against the trade as the seller’s proof of the item. The category asks for three; the fixtures are obviously not photographs of anything.
  - Leaves behind: the trade itself, in whatever state the run reached. This walk deliberately has NO clean-up. A clean-up could only find the trade again as “the newest row in the buyer’s list”, and clean-up steps run even after one of them has failed — so a guard that said “only cancel an unfunded trade” would not stop the cancel that follows it. Cancelling a trade the walk did not create is worse than leaving one it did.
  - Messages: a proposal notice, a revised-terms notice, an acceptance notice and a funding notice between the buyer’s and the seller’s Mailinator inboxes, which belong to no person. Staging sends real email.
  - Local only: every row is in this laptop’s Postgres and every email is in sandbox. The money is Paystack’s own test mode, which the guard in payments.ts refuses to proceed without.
  - Writes: the trade is carried past funding into SHIPPED and then INSPECTION, with a waybill, a receipt photo and an inspection extension against it. None of it can be undone through any screen, and the trade is left in INSPECTION with the money still held — deliberately, because releasing it would pay the seller and this walk is not about that.
  - Local only: the trade, the shipment and the extension are rows in this laptop’s Postgres.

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

The half of F-031 that no deployed run can reach: a buyer who has really paid can ask for more time to inspect, and the seller can grant it. The walk funds a trade (the whole of F-024), the seller hands it over with a waybill, a receipt photo, a driver and a plate, the buyer confirms it arrived — which is what opens the inspection window — and then asks for 12 hours more on Inspect & Confirm. The platform records the ask without moving the deadline, tells the buyer the window stays as it is until the seller answers, puts the request in front of the seller with the original window, the requested window and the buyer’s reason, and once the seller approves it the buyer’s window reads as extended and the ask is spent. This walk does NOT prove WD-01, SP-M20 to SP-M22 or SP-M24 — those are the staging walk’s, and its record is the one that speaks for them.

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
107.  pass — shipping is open because the payment really is held, not because a screen said so _(seller)_
108.  pass — do not see “Dispatch locked” _(seller)_
109.  pass — the chooser, on a 390px phone — it used to take a 768px window to see this at all _(seller)_
110.  pass — this walk is the self-arranged path, so say so rather than being dropped into it _(seller)_
111.  pass — X2, which is a mobile web screen and is reachable from a phone again _(seller)_
112.  pass — see “Hand Over” _(seller)_
113.  pass — fill label:Waybill number _(seller)_
114.  pass — the photo of the courier’s receipt the platform requires _(seller)_
115.  pass — the screen says the photo is attached _(seller)_
116.  pass — let the upload the platform accepted actually finish (see the findings) _(seller)_
117.  pass — fill label:Driver or rider phone _(seller)_
118.  pass — fill label:Vehicle registration plate _(seller)_
119.  pass — click label:The courier has collected the parcel _(seller)_
120.  pass — click button:Confirm handover _(seller)_
121.  pass — the trade is shipped _(seller)_
122.  pass — screenshot IE-03-handover-confirmed _(seller)_
123.  pass — the buyer opens their trades _(buyer)_
124.  pass — the platform tells the buyer the item has been dispatched _(buyer)_
125.  pass — open the shipped trade — this run’s, by id _(buyer)_
126.  pass — see “Your item is in transit” _(buyer)_
127.  pass — and what confirming means _(buyer)_
128.  pass — the buyer says it arrived _(buyer)_
129.  pass — which opened the inspection window (INSPECTION) _(buyer)_
130.  pass — and the three things the buyer may now do _(buyer)_
131.  pass — screenshot IE-03-inspection-open _(buyer)_
132.  pass — click link:Inspect & confirm _(buyer)_
133.  pass — see “Inspect & Confirm” _(buyer)_
134.  pass — the window the extension is about has a deadline _(buyer)_
135.  pass — click button:Ask for more time _(buyer)_
136.  pass — the sheet states the window before it offers to change it _(buyer)_
137.  pass — and says plainly that this is not the buyer’s to decide _(buyer)_
138.  pass — see “Your funds stay protected either way.” _(buyer)_
139.  pass — see “How much more time?” _(buyer)_
140.  pass — ask for the smallest extension the platform offers _(buyer)_
141.  pass — fill label:Why do you need more time? (optional) _(buyer)_
142.  pass — screenshot IE-03-ask-for-more-time _(buyer)_
143.  pass — click button:Send request _(buyer)_
144.  pass — IE-03 — the request is recorded _(buyer)_
145.  pass — and the platform does not pretend the window has already moved _(buyer)_
146.  pass — do not see “We couldn’t send the request. Try again.” _(buyer)_
147.  pass — screenshot IE-03-extension-pending _(buyer)_
148.  pass — the seller’s trades again _(seller)_
149.  pass — the platform tells the seller their answer is needed _(seller)_
150.  pass — open it — this run’s trade, by id _(seller)_
151.  pass — see “The buyer asked for more inspection time. Your answer is needed.” _(seller)_
152.  pass — click link:Answer the request _(seller)_
153.  pass — see “The buyer wants more time” _(seller)_
154.  pass — beside the window it would change _(seller)_
155.  pass — see “Requested window” _(seller)_
156.  pass — the buyer’s reason reached the seller _(seller)_
157.  pass — and the seller is told what the decision does and does not change _(seller)_
158.  pass — screenshot IE-03-seller-decides _(seller)_
159.  pass — click radio:Approve extension _(seller)_
160.  pass — click button:Record decision _(seller)_
161.  pass — the seller’s half is recorded _(seller)_
162.  pass — screenshot IE-03-extension-agreed-seller _(seller)_
163.  pass — open /trades _(buyer)_
164.  pass — the trade is still the buyer’s to inspect _(buyer)_
165.  pass — open it — this run’s trade, by id _(buyer)_
166.  pass — click link:Inspect & confirm _(buyer)_
167.  pass — IE-03 end to end _(buyer)_
168.  pass — see “The seller agreed, so your inspection window is longer. The new end time is above.” _(buyer)_
169.  pass — and the window itself now says so _(buyer)_
170.  pass — the ask is spent — it can be made once _(buyer)_
171.  pass — screenshot IE-03-extension-agreed-buyer _(buyer)_

## Money

The local backend issued a checkout, and its Paystack public key is a **test**-mode key.

## What this run found

- Hand Over says the waybill receipt photo is attached before the platform can use it. The upload is finalized with a 202 and a worker finishes it about a second and a half later, but `ShipOrder` flips the box to “Replace the receipt photo” the moment that 202 lands. `checkReceipt` (`trades/services/fulfilment.service.ts`) requires the file to be READY, so a handover confirmed inside that gap is refused 422 — “Not a usable photo upload. Add the receipt photo again.” — and the screen then CLEARS the photo, so a seller who did everything right is looking at an empty upload box and an error blaming their photo. Reproduced on this machine: the first F-038 run failed here at step 118 of 118. It is the same 202-and-a-worker race F-061’s findings record for proof capture, found again on a second screen. The walk now waits six seconds after the upload; the screen should wait for the file instead of the 202.

## Screenshots

- `docs/local-check/F-031/01-F-024-request-sent.png` (not committed; re-run to regenerate)
- `docs/local-check/F-031/02-CT-S2-item-details.png` (not committed; re-run to regenerate)
- `docs/local-check/F-031/03-CT-S2-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-031/04-CT-B7-review-and-accept.png` (not committed; re-run to regenerate)
- `docs/local-check/F-031/05-V1-fund-and-protect.png` (not committed; re-run to regenerate)
- `docs/local-check/F-031/06-V2-review-payment.png` (not committed; re-run to regenerate)
- `docs/local-check/F-031/07-V3-funds-protected.png` (not committed; re-run to regenerate)
- `docs/local-check/F-031/08-IE-03-handover-confirmed.png` (not committed; re-run to regenerate)
- `docs/local-check/F-031/09-IE-03-inspection-open.png` (not committed; re-run to regenerate)
- `docs/local-check/F-031/10-IE-03-ask-for-more-time.png` (not committed; re-run to regenerate)
- `docs/local-check/F-031/11-IE-03-extension-pending.png` (not committed; re-run to regenerate)
- `docs/local-check/F-031/12-IE-03-seller-decides.png` (not committed; re-run to regenerate)
- `docs/local-check/F-031/13-IE-03-extension-agreed-seller.png` (not committed; re-run to regenerate)
- `docs/local-check/F-031/14-IE-03-extension-agreed-buyer.png` (not committed; re-run to regenerate)
