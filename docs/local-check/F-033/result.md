# F-033 — The return track — return agreed, send it back, return incoming, refund (RX-01, RX-02, RX-05, RX-07)

- **Result:** **PASS**
- **Ran:** 2026-12-13T09:24:36.177Z
- **App:** http://localhost:3001 (target `app`) against http://localhost:7813
- **Persona:** buyer — @stagingcheckbuyer, komtru-buyer-aiw865hc6xack3keyz7nm8us@mailinator.com
- **Also signed in:** seller — @stagingcheckseller, komtru-seller-dxe7ym3gwkgzm3yab5i3aqyv@mailinator.com, on http://localhost:3001
- **Commit:** `7577e7b8`
- **Side effects:**
  - Money: pays a real checkout against staging’s Paystack keys. The harness refuses to open one unless the deployment answered with a TEST key (`payments.ts`), and the only card details a walk may type are the provider’s own documented test card — but read that guard before running this, because it is the only thing between this walk and a card being charged.
  - Writes: one trade, carried from a buyer’s request to an accepted agreement and then funded. Every row is permanent on staging, and a funded trade cannot be unfunded through any screen.
  - Writes: a delivery address on the seller persona, the first time this runs, because the seller cannot say where the item ships from without one. Kept, like the buyer’s.
  - Writes: three placeholder photos against the trade as the seller’s proof of the item. The category asks for three; the fixtures are obviously not photographs of anything.
  - Leaves behind: the trade itself, in whatever state the run reached. This walk deliberately has NO clean-up. A clean-up could only find the trade again as “the newest row in the buyer’s list”, and clean-up steps run even after one of them has failed — so a guard that said “only cancel an unfunded trade” would not stop the cancel that follows it. Cancelling a trade the walk did not create is worse than leaving one it did.
  - Messages: a proposal notice, a revised-terms notice, an acceptance notice and a funding notice between the buyer’s and the seller’s Mailinator inboxes, which belong to no person. Staging sends real email.
  - Local only: every row is in this laptop’s Postgres and every email is in sandbox. The money is Paystack’s own test mode, which the guard in payments.ts refuses to proceed without.
  - Writes, and NONE of it can be undone through any screen: a real dispute on a real funded trade, a real settlement offer from the buyer, and the seller’s acceptance of it. Accepting resolves the case in its own transaction (a MEDIATED decision row with the agreed note, a DISPUTE_SPLIT journal, a buyer refund row and RESOLVE_DISPUTE on the trade), and the platform offers no way back.
  - Money: the full item amount is refunded to the buyer out of escrow, and the refund is really sent to Paystack’s test mode on this laptop. No clock is moved — a mediated agreement needs none.
  - Messages: resolution notices to both parties. No staff is involved and no audit entry names one.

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

F-033’s screens are right about a REAL return on a real funded trade. The walk funds a trade (the whole of F-024), ships it, receives it, and the buyer reports an issue from the inspection window and offers “Full refund with return” on Y1 — which is every step towards a return that a user of this product can take. It then shows the buyer’s RX-01 over the platform’s own decision and its own refund row, the buyer’s RX-02 with both shipping methods honestly unavailable, the SELLER’s RX-05 at the very same address (the side of the trade picks the screen, never the URL), RX-07 over the refund row the ledger wrote, and two of the tracked-return addresses answering honestly instead of drawing a return Komtru does not run. Every screen is checked against Q10 as the owner ruled it on 2026-12-13: the money moved at agreement, there is no return window, and no seller check pauses anything. IT DOES NOT PROVE THAT A USER CAN AGREE A RETURN, and must never be read as if it did. No screen in any app can accept a settlement offer, so the acceptance is sent through the platform’s own route from the seller’s own signed-in page — the missing button, and nothing else about the return is faked. See the findings. IT DOES NOT PROVE RX-07’S “Refund released” HERO either, and the step was not weakened to make it pass. Paystack’s test mode leaves a refund `pending` for twenty minutes or more on this stack — 21, 21 and 43 minutes on the three dispute refunds this laptop made before today — so the ledger row is still PROCESSING while the walk is standing on the screen. What the walk asserts instead is the half that matters more: with the row PROCESSING the screen says “Refund on its way” and does NOT say released, which is exactly where the reference goes wrong. The released wording is pinned by `return-track.test.tsx`, which is a unit test and not a user. It does not prove the appeal track on a mediated outcome either, and it reads no email.

## How many steps, and which of them are evidence

**208 steps, 0 failures.** 194 were performed or asserted; 14 were `optional` controls that were
legitimately not on the screen on this run — every one of them a field of the new-delivery-address
form, which the picker replaces with the saved address the buyer already has. The harness refuses
`optional` on an assertion (`performAll` in `walk.ts`), so none of the fourteen is a claim that was
let through.

What makes the state honest rather than arranged:

- The seller really is `IDENTITY_VERIFIED`, and the platform decided it — a NIN and a selfie
  submitted to its own endpoints and granted `PROVIDER_AUTO` in its own `verification_level_changes`
  ledger. §6.3 was satisfied, not removed, which is the only reason the trade could be funded.
- The trade was funded through Paystack's own test checkout, with `guardFunding` refusing anything
  that is not a `pk_test_` key before the app could hand it over.
- The dispute, the settlement offer, the MEDIATED decision and its agreed note, the escrow
  settlement, the refund row and every event on them were produced by the platform's own code in its
  own transaction. Nothing in this run wrote a row to make a refusal go away, and no guard was
  switched off or stubbed.
- **The one exception is named, and it is not a fixture.** See the first finding: the seller's
  acceptance of the offer was sent through the platform's own route from the seller's own signed-in
  page, because no screen in any app can send it. That is a missing BUTTON, faked; everything
  downstream of it is the platform's.

## What this run does not prove

- **That a user can reach a return at all.** This is the headline, not a footnote. The buyer can
  offer one on Y1 and this walk watched that offer land; nobody can accept it, because
  `useRespondToSettlement` has no call site in any app and nothing reads `dispute.proposals`. The
  walk asserted that on the seller's own screen (steps 148–153) before going round it. **F-033's
  screens are correct and unreachable**, and this record may not be read as saying otherwise.
- **RX-07's "Refund released" hero.** Paystack's test mode leaves a refund `pending` for twenty
  minutes or more on this stack — 21, 21 and 43 minutes on the three dispute refunds this laptop
  made before today, and the refunds from this morning's runs were still `pending` forty minutes
  after they were requested. The ledger row was therefore PROCESSING while the walk stood on the
  screen, and the step was **not weakened to make it pass**: it asserts what the row really says and
  that the screen does NOT say released (steps 186–188), which is the half the reference gets wrong.
  The released wording is pinned by `apps/web-app-ui/test/return-track.test.tsx`, which is a unit
  test and not a user.
- **RX-03, RX-08, RX-09, RX-18 and RX-19.** Only RX-06 and RX-04 were opened, plus a step that is
  not a step. The other five are the same component and the same table of words, covered by the unit
  test; no user walked them here.
- **The return screens at a tablet or a desktop width.** This whole walk ran at 390px. F-070's record
  already says DX-27 and DX-28 were out of its reach because its case had no return; they are still
  out of reach of a record, and this one does not close that.
- **The appeal on a mediated return.** RX-01 offers "File an appeal" and this run never pressed it.
- **Any email.** A local run reads none: `MAILJET_SANDBOX=true`, so the platform validated the
  resolution notices and delivered nothing. The in-app telling is what was checked.
- **The deployment**, as every local record says above.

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
122.  pass — screenshot F-033-handover-confirmed _(seller)_
123.  pass — the buyer opens their trades _(buyer)_
124.  pass — the platform tells the buyer the item has been dispatched _(buyer)_
125.  pass — open the shipped trade — this run’s, by id _(buyer)_
126.  pass — see “Your item is in transit” _(buyer)_
127.  pass — and what confirming means _(buyer)_
128.  pass — the buyer says it arrived _(buyer)_
129.  pass — which opened the inspection window (INSPECTION) _(buyer)_
130.  pass — and the three things the buyer may now do _(buyer)_
131.  pass — screenshot F-033-inspection-open _(buyer)_
132.  pass — the buyer opens Report an Issue on this run’s trade _(buyer)_
133.  pass — see “Report an Issue” _(buyer)_
134.  pass — the reason a return is the natural outcome of _(buyer)_
135.  pass — fill label:Tell us what happened _(buyer)_
136.  pass — click button:Continue to issue review _(buyer)_
137.  pass — the platform repeats the report back as a case _(buyer)_
138.  pass — remember the case code, so every later screen is asked about THIS case _(buyer)_
139.  pass — screenshot F-033-case-opened _(buyer)_
140.  pass — the buyer opens Y1, where the outcome is offered _(buyer)_
141.  pass — see “Compare what was promised vs. what arrived” _(buyer)_
142.  pass — Y1 offers the outcome picker while the case is still the parties’ own (MEDIATION) _(buyer)_
143.  pass — the reference’s Track A outcome, and the only one on this screen the platform can carry _(buyer)_
144.  pass — in their own words, which Y1 appends AFTER the frozen note _(buyer)_
145.  pass — screenshot F-033-Y1-offer-the-return _(buyer)_
146.  pass — click button:Submit for mediation _(buyer)_
147.  pass — the offer was accepted by the platform and the buyer is put back on their case _(buyer)_
148.  pass — the seller opens the case the buyer has just made an offer on _(seller)_
149.  pass — the same case _(seller)_
150.  pass — the platform still says the case is waiting on the parties _(seller)_
151.  pass — and the offer is NOT on the seller’s screen — nothing in the app reads `dispute.proposals` _(seller)_
152.  pass — nor the agreed words it carries, so there is nothing here to accept or decline _(seller)_
153.  pass — screenshot F-033-the-offer-the-seller-never-sees _(seller)_
154.  pass — the seller accepts the offer through the platform’s own route, because no screen can (see the findings) _(seller)_
155.  pass — the buyer looks at the case again _(buyer)_
156.  pass — RX-01 — H1 is replaced by the return banner, because the platform recorded a return _(buyer)_
157.  pass — and the money rule Q10 actually sets, said to the buyer in the banner _(buyer)_
158.  pass — NOT the reference’s Track A, which holds the escrow until the seller confirms the item is back _(buyer)_
159.  pass — and the refund the platform really issued is not in trouble _(buyer)_
160.  pass — the first step names the parties’ own agreement, not a reviewer’s decision (MEDIATED) _(buyer)_
161.  pass — the return the platform actually has: a step, independent of the refund _(buyer)_
162.  pass — said on the case itself, which is the whole of what Komtru does about the parcel _(buyer)_
163.  pass — and the rail quotes what the two of them agreed, in the buyer’s own words _(buyer)_
164.  pass — screenshot F-033-RX-01-return-agreed _(buyer)_
165.  pass — the way RX-01 offers into the return _(buyer)_
166.  pass — RX-02’s own address, on this run’s trade _(buyer)_
167.  pass — RX-02 — the buyer’s half _(buyer)_
168.  pass — the method choice the reference draws _(buyer)_
169.  pass — the first method, offered and honestly refused rather than drawn as if it worked _(buyer)_
170.  pass — and the second _(buyer)_
171.  pass — no Return Code, because there is no return record for one to belong to _(buyer)_
172.  pass — and the same money rule, on the screen where a buyer would expect the opposite _(buyer)_
173.  pass — screenshot F-033-RX-02-send-it-back _(buyer)_
174.  pass — the seller opens the very same address the buyer is standing on _(seller)_
175.  pass — the same path the buyer is on, to the character _(seller)_
176.  pass — RX-05, not RX-02 _(seller)_
177.  pass — and the buyer’s method choice is not on it — the side of the trade picked the screen _(seller)_
178.  pass — the seller is told the same thing about the money as the buyer _(seller)_
179.  pass — why it is coming back, from the case the platform holds _(seller)_
180.  pass — and what was agreed, in the words the buyer typed _(seller)_
181.  pass — no held payout, because nothing on this platform holds one pending a return _(seller)_
182.  pass — and no 48-hour check that would release or pause a refund already issued _(seller)_
183.  pass — screenshot F-033-RX-05-return-incoming _(seller)_
184.  pass — RX-07, the refund RX-02 links to _(buyer)_
185.  pass — the platform really did issue a refund row when the two of them agreed _(buyer)_
186.  pass — and the screen says where that row actually is — PROCESSING, still at the provider _(buyer)_
187.  pass — to the method the buyer paid with, and with no arrival time the platform has not promised _(buyer)_
188.  pass — NOT released, because the ledger has not said so — the word the reference gives away too early _(buyer)_
189.  pass — and it was not the seller confirming the return that started it, as the reference says _(buyer)_
190.  pass — the ledger’s own lines, which is where every figure on this screen comes from _(buyer)_
191.  pass — including Q4’s fee rule, which is why the refund is larger than the decision’s share _(buyer)_
192.  pass — screenshot F-033-RX-07-refund _(buyer)_
193.  pass — the seller tries the buyer’s refund screen _(seller)_
194.  pass — and is told whose it is instead of being shown it _(seller)_
195.  pass — RX-06, the seller’s check of the returned item, which the reference makes the refund wait on _(seller)_
196.  pass — the address answers, under the step’s own name _(seller)_
197.  pass — see “Not available yet” _(seller)_
198.  pass — and says what it would have been for, rather than drawing a check nothing performs _(seller)_
199.  pass — with the reason it is not here: the money rule this platform runs _(seller)_
200.  pass — screenshot F-033-RX-06-not-available _(seller)_
201.  pass — RX-04, following the parcel back _(buyer)_
202.  pass — see “Return in Transit” _(buyer)_
203.  pass — see “Komtru doesn’t track returns yet.” _(buyer)_
204.  pass — and the way back it offers _(buyer)_
205.  pass — lands on RX-02, the return there really is _(buyer)_
206.  pass — and a step that is not a step at all _(buyer)_
207.  pass — answered as a dead link, not as a return _(buyer)_
208.  pass — screenshot F-033-a-step-that-does-not-exist _(buyer)_

## Money

The local backend issued a checkout, and its Paystack public key is a **test**-mode key.

## What this run found

- A RETURN CANNOT BE REACHED BY ANY USER OF ANY APP, AND THIS WALK IS WHAT ESTABLISHES IT. A return is not a money outcome: Q10 records it as the agreed NOTE on a full refund, and the only code anywhere that writes that note is `respondToMediation`, when one party ACCEPTS the other’s settlement offer. A reviewer’s decision cannot produce one — `review.service.ts` hard-codes `agreedNote: null` — so mediation is the only door. The buyer can OFFER it: Y1 draws “Full refund with return” and calls `useProposeSettlement`, and this walk watches that offer reach the platform. Nobody can answer it. `useRespondToSettlement` has ZERO call sites in any app, nothing in `web-app-ui` reads `dispute.proposals`, and this run confirms the consequence on the screen: after the buyer offers the return, the SELLER’s own case screen says “Awaiting a response” and carries no trace of the offer, no amount, no accept and no decline. So every screen F-033 ships — RX-01, RX-02, RX-05, RX-07 — is correct and unreachable, and the 48h mediation window C13 gives the parties can only ever time out. The walk gets past it with the `agree` step, which sends the request the missing button would send from the seller’s own signed-in page (`mediation.ts`). NOTHING ELSE IS FAKED, and nothing in this record may be read as “a user agreed a return”. The screen that would is the fix; it is F-034’s Track C and the same missing flow F-035’s record names as DX-29.
- Hand Over says the waybill receipt photo is attached before the platform can use it. The upload is finalized with a 202 and a worker finishes it about a second and a half later, but `ShipOrder` flips the box to “Replace the receipt photo” the moment that 202 lands. `checkReceipt` (`trades/services/fulfilment.service.ts`) requires the file to be READY, so a handover confirmed inside that gap is refused 422 — “Not a usable photo upload. Add the receipt photo again.” — and the screen then CLEARS the photo, so a seller who did everything right is looking at an empty upload box and an error blaming their photo. Reproduced on this machine: the first F-038 run failed here at step 118 of 118. It is the same 202-and-a-worker race F-061’s findings record for proof capture, found again on a second screen. The walk now waits six seconds after the upload; the screen should wait for the file instead of the 202.

## Screenshots

- `docs/local-check/F-033/01-F-024-request-sent.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/02-CT-S2-item-details.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/03-CT-S2-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/04-CT-B7-review-and-accept.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/05-V1-fund-and-protect.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/06-V2-review-payment.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/07-V3-funds-protected.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/08-F-033-handover-confirmed.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/09-F-033-inspection-open.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/10-F-033-case-opened.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/11-F-033-Y1-offer-the-return.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/12-F-033-the-offer-the-seller-never-sees.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/13-F-033-RX-01-return-agreed.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/14-F-033-RX-02-send-it-back.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/15-F-033-RX-05-return-incoming.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/16-F-033-RX-07-refund.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/17-F-033-RX-06-not-available.png` (not committed; re-run to regenerate)
- `docs/local-check/F-033/18-F-033-a-step-that-does-not-exist.png` (not committed; re-run to regenerate)
