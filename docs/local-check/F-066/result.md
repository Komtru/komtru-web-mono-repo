# F-066 — Ship a funded trade through a logistics company, end to end

- **Result:** **PASS**
- **Ran:** 2026-12-08T10:20:50.036Z
- **App:** http://localhost:3011 (target `app`) against http://localhost:7813
- **Persona:** buyer — @stagingcheckbuyer, komtru-buyer-aiw865hc6xack3keyz7nm8us@mailinator.com
- **Also signed in:** seller — @stagingcheckseller, komtru-seller-dxe7ym3gwkgzm3yab5i3aqyv@mailinator.com, on http://localhost:3011
- **Also signed in:** logistics — @stagingcheckcourier, komtru-logistics-iaaq67k2z45egmhcupziewhk@mailinator.com, on http://localhost:3003
- **Commit:** `84b78230`
- **Side effects:**
  - Money: pays a real checkout against staging’s Paystack keys. The harness refuses to open one unless the deployment answered with a TEST key (`payments.ts`), and the only card details a walk may type are the provider’s own documented test card — but read that guard before running this, because it is the only thing between this walk and a card being charged.
  - Writes: one trade, carried from a buyer’s request to an accepted agreement and then funded. Every row is permanent on staging, and a funded trade cannot be unfunded through any screen.
  - Writes: a delivery address on the seller persona, the first time this runs, because the seller cannot say where the item ships from without one. Kept, like the buyer’s.
  - Writes: three placeholder photos against the trade as the seller’s proof of the item. The category asks for three; the fixtures are obviously not photographs of anything.
  - Leaves behind: the trade itself, in whatever state the run reached. This walk deliberately has NO clean-up. A clean-up could only find the trade again as “the newest row in the buyer’s list”, and clean-up steps run even after one of them has failed — so a guard that said “only cancel an unfunded trade” would not stop the cancel that follows it. Cancelling a trade the walk did not create is worse than leaving one it did.
  - Messages: a proposal notice, a revised-terms notice, an acceptance notice and a funding notice between the buyer’s and the seller’s Mailinator inboxes, which belong to no person. Staging sends real email.
  - Local only: every row is in this laptop’s Postgres and every email is in sandbox. The money is Paystack’s own test mode, which the guard in payments.ts refuses to proceed without.
  - Writes: one logistics package on "Staging Check Logistics", carried to DELIVERED, with its status-event log and two contact-reveal audit rows. The trade it belongs to ends in INSPECTION with its clock running.
  - The funded trade is left in INSPECTION and is not accepted or disputed, so it times out on its own like every other trade a walk leaves behind.
  - Nothing is sent to a real courier: the company, its operator and the portal are all on this laptop.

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

A seller ships a funded trade through a named logistics company, that company carries it in their own portal from REQUESTED to DELIVERED, and the delivery opens the buyer’s inspection window — the whole of F-066 in one run, on a trade this run paid for. The seller picks the company out of the platform’s own list and is told the carriage fee is not Komtru’s (m2 §11); the ask parks the trade at AWAITING_SHIPMENT and the screen is explicit that nothing has shipped. On the portal the package is worked a stage at a time, and the TWO REFUSALS are driven rather than described: a rejection with no reason and a shipment with no tracking number are both stopped. The DISCLOSURE is the assertion this walk exists for, because the feature’s own progress note says the courier is never told where to go, and that stopped being true on 2026-12-05. The same detail screen is asserted twice, two steps apart: the buyer’s street is ABSENT while the job is only requested and PRESENT once it is accepted, while a phone number is on neither — it is asked for by name, at the one stage it belongs to, and the screen says the platform records the asking. The last three steps are what make it a feature rather than a pipeline. `deliverPackage` only PUBLISHES; the trades module’s subscriber is what moves anything. Because PARTNER_PORTAL is a trusted source and the trade was SHIPPED, §6.2 sends it straight to INSPECTION — so the buyer finds the window already open and is NEVER asked to confirm receipt, which the walk asserts as an absence as well as a presence. It does NOT prove: a rejection actually being SENT and the seller reading it (the walk refuses an empty one, then accepts the job, because a rejected package is terminal and the run needs a live one); the PLATFORM’s own guards on those two fields, as opposed to the screen’s; a second company competing for the same trade; a 404 for another company’s package (no second company on this stack has a member to sign in as); or anything about a real courier, who on this laptop is a persona pressing buttons.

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
11. pass — add an address in a city Park serves _(buyer)_
12. pass — fill label:Name for this address _(buyer)_
13. pass — fill label:Recipient name _(buyer)_
14. pass — fill label:Recipient phone _(buyer)_
15. pass — fill label:Street address _(buyer)_
16. pass — choose “Abia” _(buyer)_
17. pass — Aba — the one city a Park hub serves on this stack _(buyer)_
18. pass — click button:Save address _(buyer)_
19. pass — the platform kept it _(buyer)_
20. pass — and it is the chosen one, so this trade is a trade Park can carry _(buyer)_
21. pass — the address was accepted _(buyer)_
22. pass — the saved address is now the chosen one _(buyer)_
23. pass — click button:Continue _(buyer)_
24. pass — see “Trade terms” _(buyer)_
25. pass — click button:Review _(buyer)_
26. pass — see “Before you send” _(buyer)_
27. pass — click button:Send Trade proposal _(buyer)_
28. pass — the request reached the seller (CT-B5) _(buyer)_
29. pass — the buyer reads the trade code off CT-B5, which is how everyone else will name this trade _(buyer)_
30. pass — screenshot F-024-request-sent _(buyer)_
31. pass — the seller opens the app _(seller)_
32. pass — switch to the selling side, where their sales are _(seller)_
33. pass — open the trades they are selling _(seller)_
34. pass — the new request is in their list _(seller)_
35. pass — open the request _(seller)_
36. pass — see “Trade Request” _(seller)_
37. pass — the details are the seller’s to fill in _(seller)_
38. pass — click link:Complete the details _(seller)_
39. pass — see “Item Details” _(seller)_
40. pass — and the platform says what they are for _(seller)_
41. pass — fill label:Brand _(seller)_
42. pass — fill label:Size _(seller)_
43. pass — state the condition _(seller)_
44. pass — attach the first photo of the item _(seller)_
45. pass — attach staging-check-item-2.png _(seller)_
46. pass — attach staging-check-item-3.png _(seller)_
47. pass — the category’s three photos are attached _(seller)_
48. pass — let the uploads the platform accepted actually finish (see the findings) _(seller)_
49. pass — and the platform no longer asks for more _(seller)_
50. pass — screenshot CT-S2-item-details _(seller)_
51. pass — click button:Continue _(seller)_
52. pass — the delivery stage _(seller)_
53. pass — fill label:Delivery partner _(seller)_
54. pass — fill label:Delivery charge (₦) _(seller)_
55. pass — promise when it will be delivered _(seller)_
56. pass — add an address in a city Park serves _(seller)_
57. pass — fill label:Name for this address _(seller)_
58. pass — fill label:Recipient name _(seller)_
59. pass — fill label:Recipient phone _(seller)_
60. pass — fill label:Street address _(seller)_
61. pass — choose “Abia” _(seller)_
62. pass — Aba — the one city a Park hub serves on this stack _(seller)_
63. pass — click button:Save address _(seller)_
64. pass — the platform kept it _(seller)_
65. pass — and it is the chosen one, so this trade is a trade Park can carry _(seller)_
66. pass — do not see “We couldn’t save that address” _(seller)_
67. pass — where it ships from is chosen _(seller)_
68. pass — click button:Review _(seller)_
69. pass — the seller’s review stage _(seller)_
70. pass — screenshot CT-S2-review _(seller)_
71. pass — click button:Confirm & send to buyer _(seller)_
72. pass — the specification reached the buyer _(seller)_
73. pass — the platform accepted it and said so _(seller)_
74. pass — and the trade they completed is the one this run made _(seller)_
75. pass — screenshot CT-S2-after-send _(seller)_
76. pass — back to the buyer’s trades _(buyer)_
77. pass — open the trade the seller answered _(buyer)_
78. pass — the buyer is asked to accept the completed terms _(buyer)_
79. pass — and told the seller has filled them in _(buyer)_
80. pass — the platform is clear that accepting is not paying _(buyer)_
81. pass — screenshot CT-B7-review-and-accept _(buyer)_
82. pass — click button:Accept & continue to payment _(buyer)_
83. pass — accepting took the buyer to the payment (V1) _(buyer)_
84. pass — see “Trade reference” _(buyer)_
85. pass — see “Item price” _(buyer)_
86. pass — see “Buyer Protection Fee” _(buyer)_
87. pass — see “Total to pay” _(buyer)_
88. pass — see “Choose how to pay” _(buyer)_
89. pass — and what the money is for is stated before it is asked for _(buyer)_
90. pass — the trade really is payable _(buyer)_
91. pass — do not see “This trade has no agreed amount to pay yet.” _(buyer)_
92. pass — screenshot V1-fund-and-protect _(buyer)_
93. pass — choose to pay by card _(buyer)_
94. pass — click button:Continue to payment _(buyer)_
95. pass — see “Review Payment” _(buyer)_
96. pass — see “Review the amount and funding method before leaving Komtru for payment processing.” _(buyer)_
97. pass — the method the buyer chose is carried through _(buyer)_
98. pass — and the platform does not promise what the provider has not said _(buyer)_
99. pass — do not see “A trade cannot be funded until the seller has completed identity verification.” _(buyer)_
100. pass — do not see “We couldn’t start the payment. Try again.” _(buyer)_
101. pass — screenshot V2-review-payment _(buyer)_
102. pass — ask the platform for a checkout _(buyer)_
103. pass — pay with the provider’s test card _(buyer)_
104. pass — V3 — the provider confirmed and the money is in escrow _(buyer)_
105. pass — and the platform says so in the buyer’s own money _(buyer)_
106. pass — the payment state the platform records for the trade _(buyer)_
107. pass — confirmed by the provider, not assumed by the app _(buyer)_
108. pass — and not AB4 (straight apostrophe, as shipped) _(buyer)_
109. pass — screenshot V3-funds-protected _(buyer)_
110. pass — remember which trade this run paid for, so every later screen is about that one _(buyer)_
111. pass — the seller opens the app _(seller)_
112. pass — switch to the selling side _(seller)_
113. pass — open the trades they are selling _(seller)_
114. pass — the funded trade is waiting on the seller — which is itself proof the money arrived _(seller)_
115. pass — open the trade this run funded _(seller)_
116. pass — the funds are protected and it is their move _(seller)_
117. pass — widen the window — below 768px this app offers no ship chooser at all (see the findings) _(seller)_
118. pass — click link:Ship this order _(seller)_
119. pass — X2, the ship workspace _(seller)_
120. pass — the platform asks which way _(seller)_
121. pass — the company is offered BY NAME, out of the platform’s own list of enabled companies _(seller)_
122. pass — and the row says what choosing it means _(seller)_
123. pass — screenshot F-066-X2-choose-a-company _(seller)_
124. pass — choose the company _(seller)_
125. pass — X3 — and nothing has been sent yet _(seller)_
126. pass — the carriage fee is outside escrow (m2 §11), and the screen says so before the seller commits _(seller)_
127. pass — screenshot F-066-X3-ask-a-courier _(seller)_
128. pass — the press that puts a real request on a real company’s board _(seller)_
129. pass — the ask went through, and the trade is now parked at AWAITING_SHIPMENT _(seller)_
130. pass — and the platform does NOT call it shipped, because nobody has collected anything _(seller)_
131. pass — the self-arranged screen’s words are absent — this is the company branch _(seller)_
132. pass — screenshot F-066-X3-awaiting-courier _(seller)_
133. pass — the courier opens their board _(logistics)_
134. pass — see “What your company has been asked to carry” _(logistics)_
135. pass — this run’s trade is on it — the seller’s ask reached a different company’s portal _(logistics)_
136. pass — the board says where the job runs between, which is what a company needs to decide to take it _(logistics)_
137. pass — and NOT the buyer’s street — a board that carried one would hand the whole roster a home address _(logistics)_
138. pass — nor anybody’s number _(logistics)_
139. pass — screenshot F-066-board-requested _(logistics)_
140. pass — open the package _(logistics)_
141. pass — the screen says what it is withholding and when it stops, rather than drawing a blank _(logistics)_
142. pass — at both ends of the journey _(logistics)_
143. pass — and the address really is not there _(logistics)_
144. pass — screenshot F-066-package-requested _(logistics)_
145. pass — start refusing the job _(logistics)_
146. pass — the field says who the reason is for _(logistics)_
147. pass — try to send it with nothing written _(logistics)_
148. pass — refused before the request went _(logistics)_
149. pass — and the package is still REQUESTED — both choices stand _(logistics)_
150. pass — the courier is taking the job after all _(logistics)_
151. pass — take the job _(logistics)_
152. pass — and what the platform will show changes with the job, in its own words _(logistics)_
153. pass — the buyer’s address, which was withheld on this same screen one step ago _(logistics)_
154. pass — and the seller’s, so the courier knows where to collect from _(logistics)_
155. pass — the holding line is gone _(logistics)_
156. pass — but still NO phone number at rest — that is asked for, one step at a time _(logistics)_
157. pass — screenshot F-066-package-accepted _(logistics)_
158. pass — the screen warns that asking is recorded, before it is asked _(logistics)_
159. pass — ask for the number for THIS step _(logistics)_
160. pass — see “Call before you collect” _(logistics)_
161. pass — the seller’s, revealed one step at a time _(logistics)_
162. pass — screenshot F-066-pickup-contact _(logistics)_
163. pass — the courier has it _(logistics)_
164. pass — see “Picked up” _(logistics)_
165. pass — click button:Mark packaged _(logistics)_
166. pass — see “Packaged” _(logistics)_
167. pass — try to ship it with no tracking number _(logistics)_
168. pass — refused before the request went _(logistics)_
169. pass — fill label:Tracking number _(logistics)_
170. pass — click button:Mark shipped _(logistics)_
171. pass — the platform kept the number, and the detail reads it back off the platform _(logistics)_
172. pass — screenshot F-066-package-shipped _(logistics)_
173. pass — the delivery step’s number, which this screen did not offer one stage ago _(logistics)_
174. pass — see “Call before you deliver” _(logistics)_
175. pass — the buyer’s _(logistics)_
176. pass — the buyer has it _(logistics)_
177. pass — see “This package is delivered, which is the end of it — nothing else can be recorded against it.” _(logistics)_
178. pass — and the line offers nothing further _(logistics)_
179. pass — screenshot F-066-package-delivered _(logistics)_
180. pass — let the outbox carry `logistics.package.delivered` to the trades module’s subscriber _(buyer)_
181. pass — back to the phone the buyer actually holds _(buyer)_
182. pass — the buyer opens the trade the courier just delivered _(buyer)_
183. pass — the inspection window is OPEN — the courier’s delivery moved the trade, with nothing typed by the buyer _(buyer)_
184. pass — and the three things the buyer may now do _(buyer)_
185. pass — the buyer was never asked to confirm receipt, because a trusted partner had already said it arrived _(buyer)_
186. pass — and it is no longer in transit _(buyer)_
187. pass — screenshot F-066-buyer-inspection-open _(buyer)_
188. pass — and the seller opens the same trade _(seller)_
189. pass — there is nothing left for the seller to dispatch — the company did it _(seller)_
190. pass — screenshot F-066-seller-after-delivery _(seller)_

## Money

The local backend issued a checkout, and its Paystack public key is a **test**-mode key.

## What this run found

- The feature map’s F-066 note is OUT OF DATE in the one place it matters. It says the courier payload carries “no address, no item, no party’s name or contact”, so “the pipeline is complete and the courier is never told where to go”. The owner decided the disclosure that same day and `34cf0d4e` shipped it; this walk drives both halves of it. The note should be corrected rather than carried, because it currently reads as an open blocker on a feature that does not have one.
- `deliverySignal.service.ts` still opens with `SEAM(T-087): logistics.package.delivered is not published by anything yet. When that module lands it subscribes to its own event in its module’s start()`. It has, and it does — `logistics/module.ts` subscribes and calls `applyDeliverySignalIn`. The comment is stale in a way that would tell the next reader the courier path is unfinished. One line to fix.
- HARNESS, fixed in this branch: `--app` moved only the PRIMARY actor, so a multi-actor consumer walk ran on TWO BUILDS at once. This walk is the seller’s with the buyer as primary, so the buyer funded on the overridden port while the seller — who does the whole of F-066 — stayed pinned to 3001, which on this laptop is ANOTHER WORKTREE’S app, three days stale and without the ship chooser. The walk failed on "the company is offered by name" and the failure screenshot showed a chooser with the company genuinely absent, which reads exactly like a product defect; the API was returning it the whole time, confirmed by curl and by driving the same screen by hand. `run.ts` now moves every actor standing on the walk’s own app and still leaves the portal, the console and the Park app on theirs. Worth knowing generally: a screenshot of the wrong build is indistinguishable from a bug.
- HARNESS, fixed in this branch: the walks had filled the buyer’s address book. `abaAddress` adds a NEW address at both ends on every Park or logistics run and nothing ever took them away, so `stagingcheckbuyer` reached MAX_ADDRESSES_PER_USER (20 live) and the next save was refused with "Archive one of your 20 addresses before adding another". `seed-local.mjs` now archives the walk-made labels — archiving, not deleting, because the cap counts only live rows and a trade’s terms carry their own snapshot. 35 were archived on the first run of it. This was blocking F-061 and F-062 too.
- A FALSE GUARD in the shared funding walk, and the same shape as the three the run log already lists. `expectNoText: "We couldn’t save that address"` PASSED on the run where the address was refused, because the platform’s refusal is "Archive one of your 20 addresses before adding another" — a different sentence. The walk then failed two steps later on a symptom, and the record pointed at the wrong thing until the screenshot was read. A guard written against one spelling of one refusal is not a guard against the refusal. It is in `walks.ts` (F-024) and so is left alone here: correcting a staging walk is a claim about a deployed screen, and no local run may make it.
- A seller cannot choose a logistics company on a phone, for the same structural reason Park cannot be chosen on one: `shipHref` returns `/trade/:id/dispatch`, nothing links to `/trade/:id/ship`, and the chooser is only drawn at or above 768px. This walk widens the window to reach it. On an app whose sellers are on phones that is the whole feature being unreachable, and it is now the second feature this one defect hides.

## Screenshots

- `docs/local-check/F-066/01-F-024-request-sent.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/02-CT-S2-item-details.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/03-CT-S2-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/04-CT-S2-after-send.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/05-CT-B7-review-and-accept.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/06-V1-fund-and-protect.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/07-V2-review-payment.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/08-V3-funds-protected.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/09-F-066-X2-choose-a-company.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/10-F-066-X3-ask-a-courier.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/11-F-066-X3-awaiting-courier.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/12-F-066-board-requested.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/13-F-066-package-requested.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/14-F-066-package-accepted.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/15-F-066-pickup-contact.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/16-F-066-package-shipped.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/17-F-066-package-delivered.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/18-F-066-buyer-inspection-open.png` (not committed; re-run to regenerate)
- `docs/local-check/F-066/19-F-066-seller-after-delivery.png` (not committed; re-run to regenerate)
