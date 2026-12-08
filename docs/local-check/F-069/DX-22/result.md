# F-069/DX-22 — Park pickup on a desktop (DX-22)

- **Result:** **PASS**
- **Ran:** 2026-12-08T18:44:21.982Z
- **App:** http://localhost:3001 (target `app`) against http://localhost:7813
- **Persona:** buyer — @stagingcheckbuyer, komtru-buyer-aiw865hc6xack3keyz7nm8us@mailinator.com
- **Also signed in:** merchant — @stagingcheckmerchant, komtru-merchant-zej3sd54f26idxmtic4ic227@mailinator.com, on http://localhost:3001
- **Also signed in:** parkagent — @localcheckparkagent, komtru-parkagent-skadhxz93jez2a5fxajp25kf@mailinator.com, on http://localhost:3004
- **Commit:** `efc5c059`
- **Side effects:**
  - Money: pays a real checkout against staging’s Paystack keys. The harness refuses to open one unless the deployment answered with a TEST key (`payments.ts`), and the only card details a walk may type are the provider’s own documented test card — but read that guard before running this, because it is the only thing between this walk and a card being charged.
  - Writes: one trade, carried from a buyer’s request to an accepted agreement and then funded. Every row is permanent on staging, and a funded trade cannot be unfunded through any screen.
  - Writes: a delivery address on the seller persona, the first time this runs, because the seller cannot say where the item ships from without one. Kept, like the buyer’s.
  - Writes: three placeholder photos against the trade as the seller’s proof of the item. The category asks for three; the fixtures are obviously not photographs of anything.
  - Leaves behind: the trade itself, in whatever state the run reached. This walk deliberately has NO clean-up. A clean-up could only find the trade again as “the newest row in the buyer’s list”, and clean-up steps run even after one of them has failed — so a guard that said “only cancel an unfunded trade” would not stop the cancel that follows it. Cancelling a trade the walk did not create is worse than leaving one it did.
  - Messages: a proposal notice, a revised-terms notice, an acceptance notice and a funding notice between the buyer’s and the seller’s Mailinator inboxes, which belong to no person. Staging sends real email.
  - Local only: every row is in this laptop’s Postgres and every email is in sandbox. The money is Paystack’s own test mode, which the guard in payments.ts refuses to proceed without.
  - Writes: a second delivery address on the buyer and a second ships-from address on the seller, both in Aba — Park is offered only when both cities are served, and the personas’ standing addresses are the Lagos ones F-024 made. An address is never deleted (a trade snapshots it), so every run leaves one more.
  - Writes: a Park parcel against the funded trade, with a drop-off PIN and a pickup PIN, and the custody events the hub logs on it. None of it can be undone through any screen.
  - Writes: a custody photo — to a live Cloudinary account, not to this laptop (see the findings) — and two failed PIN attempts and a release on the parcel. The failed attempts are permanent on its timeline, which is the point of them.
  - Leaves the trade in INSPECTION with the money still held: the release is a delivery signal, and accepting the item would pay the seller, which this walk is not about.
  - Local only — with one exception: every row is in this laptop’s Postgres and every email is in Mailpit, but every uploaded photo is in a real Cloudinary account.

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

The buyer’s Park pickup screen has a layout for a 1280px desktop, on a real parcel. It is F-062’s journey up to AB2: a trade is funded, sent through the hub, logged in and inspected INTACT, and the buyer opens their delivery details. On a phone “Before you collect” is not on the screen; widened to 1280px the PIN and the hub are in one column and the checks and where the parcel is are in the next, then the window is narrowed again and the panel goes. It does NOT hand the parcel over (F-062’s record proves that), it is not a pixel check against the reference, and it does not draw the reference’s “inspection starts 12 hours after arrival” because that is not the platform’s rule.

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
31. pass — the seller opens the app _(merchant)_
32. pass — switch to the selling side, where their sales are _(merchant)_
33. pass — open the trades they are selling _(merchant)_
34. pass — the new request is in their list _(merchant)_
35. pass — open the request _(merchant)_
36. pass — see “Trade Request” _(merchant)_
37. pass — the details are the seller’s to fill in _(merchant)_
38. pass — click link:Complete the details _(merchant)_
39. pass — see “Item Details” _(merchant)_
40. pass — and the platform says what they are for _(merchant)_
41. pass — fill label:Brand _(merchant)_
42. pass — fill label:Size _(merchant)_
43. pass — state the condition _(merchant)_
44. pass — attach the first photo of the item _(merchant)_
45. pass — attach staging-check-item-2.png _(merchant)_
46. pass — attach staging-check-item-3.png _(merchant)_
47. pass — the category’s three photos are attached _(merchant)_
48. pass — let the uploads the platform accepted actually finish (see the findings) _(merchant)_
49. pass — and the platform no longer asks for more _(merchant)_
50. pass — screenshot CT-S2-item-details _(merchant)_
51. pass — click button:Continue _(merchant)_
52. pass — the delivery stage _(merchant)_
53. pass — fill label:Delivery partner _(merchant)_
54. pass — fill label:Delivery charge (₦) _(merchant)_
55. pass — promise when it will be delivered _(merchant)_
56. pass — add an address in a city Park serves _(merchant)_
57. pass — fill label:Name for this address _(merchant)_
58. pass — fill label:Recipient name _(merchant)_
59. pass — fill label:Recipient phone _(merchant)_
60. pass — fill label:Street address _(merchant)_
61. pass — choose “Abia” _(merchant)_
62. pass — Aba — the one city a Park hub serves on this stack _(merchant)_
63. pass — click button:Save address _(merchant)_
64. pass — the platform kept it _(merchant)_
65. pass — and it is the chosen one, so this trade is a trade Park can carry _(merchant)_
66. pass — do not see “We couldn’t save that address” _(merchant)_
67. pass — where it ships from is chosen _(merchant)_
68. pass — click button:Review _(merchant)_
69. pass — the seller’s review stage _(merchant)_
70. pass — screenshot CT-S2-review _(merchant)_
71. pass — click button:Confirm & send to buyer _(merchant)_
72. pass — the specification reached the buyer _(merchant)_
73. pass — the platform accepted it and said so _(merchant)_
74. pass — and the trade they completed is the one this run made _(merchant)_
75. pass — screenshot CT-S2-after-send _(merchant)_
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
111. pass — the seller opens the app _(merchant)_
112. pass — switch to the selling side _(merchant)_
113. pass — open the trades they are selling _(merchant)_
114. pass — the funded trade is waiting on the seller — which is itself proof the money arrived _(merchant)_
115. pass — open the trade this run funded _(merchant)_
116. pass — and the seller is told the funds are protected _(merchant)_
117. pass — on a 390px phone, and no wider — the window is never touched in this walk _(merchant)_
118. pass — X2, the ship workspace _(merchant)_
119. pass — Park is available for this trade, so the platform asks which way _(merchant)_
120. pass — see “Through a Park hub — the buyer collects it with a PIN, and Komtru holds the custody trail” _(merchant)_
121. pass — choose Park _(merchant)_
122. pass — see “Which hub will the buyer collect from?” _(merchant)_
123. pass — the hub serving the delivery city is offered, by name and address _(merchant)_
124. pass — and §7.8 did not refuse the city _(merchant)_
125. pass — screenshot X2-choose-a-hub _(merchant)_
126. pass — pick the hub _(merchant)_
127. pass — click button:Use this hub _(merchant)_
128. pass — the parcel exists _(merchant)_
129. pass — and the platform does not call it shipped, because the seller still has it _(merchant)_
130. pass — see “Your drop-off PIN” _(merchant)_
131. pass — see “Only give this to the agent, in person, at the hub — never over the phone.” _(merchant)_
132. pass — the seller reads their drop-off PIN, which is what they hand over at the counter _(merchant)_
133. pass — screenshot X2-drop-off-pin _(merchant)_
134. pass — the agent opens the hub dashboard (U1) _(parkagent)_
135. pass — every screen names the hub the agent is claiming custody at _(parkagent)_
136. pass — with its code _(parkagent)_
137. pass — and the duty they hold there _(parkagent)_
138. pass — the four groups, in the order the epic fixes _(parkagent)_
139. pass — see “Awaiting pickup” _(parkagent)_
140. pass — see “Exceptions” _(parkagent)_
141. pass — see “Handover log” _(parkagent)_
142. pass — the parcel the seller set up is already expected here _(parkagent)_
143. pass — in the state the platform gives it _(parkagent)_
144. pass — so Arriving is not empty _(parkagent)_
145. pass — screenshot U1-hub-dashboard _(parkagent)_
146. pass — click link:Log an arriving parcel _(parkagent)_
147. pass — U2 _(parkagent)_
148. pass — the screen offers both, and this walk takes the manual one _(parkagent)_
149. pass — type the trade code the seller gave at the counter _(parkagent)_
150. pass — the app recognises it as a parcel this hub is expecting, and asks for the PIN _(parkagent)_
151. pass — the PIN the seller read off their own screen _(parkagent)_
152. pass — screenshot U2-log-arrival _(parkagent)_
153. pass — click button:Confirm arrival _(parkagent)_
154. pass — and the screen says so only because Komtru answered, not because the tap happened _(parkagent)_
155. pass — see “Next, check the seal and take a photo before anyone can collect it.” _(parkagent)_
156. pass — one hub, both ends: this receipt is also the arrival the buyer is waiting for _(parkagent)_
157. pass — screenshot U2-arrival-recorded _(parkagent)_
158. pass — click link:Back to the hub dashboard _(parkagent)_
159. pass — the parcel has moved out of Arriving and into the hub’s hands _(parkagent)_
160. pass — so Awaiting pickup is not empty either _(parkagent)_
161. pass — open the parcel _(parkagent)_
162. pass — the parcel is this run’s trade _(parkagent)_
163. pass — see “Drop-off PIN” _(parkagent)_
164. pass — the seller’s PIN was spent on the arrival _(parkagent)_
165. pass — see “Pickup PIN” _(parkagent)_
166. pass — and the buyer’s has not been tried — the screen never shows either number _(parkagent)_
167. pass — see “Custody timeline” _(parkagent)_
168. pass — the arrival is on the record, with the server’s own time _(parkagent)_
169. pass — do not see “Nothing has been logged on this parcel yet.” _(parkagent)_
170. pass — screenshot U2-parcel-and-custody-timeline _(parkagent)_
171. pass — inspect it (U3) _(parkagent)_
172. pass — see “Package seal condition” _(parkagent)_
173. pass — and the agent is told what the photo is for _(parkagent)_
174. pass — the baseline photo, through the real custody evidence route _(parkagent)_
175. pass — the platform confirmed the file _(parkagent)_
176. pass — do not see “Photo not uploaded” _(parkagent)_
177. pass — screenshot U3-inspection-intact _(parkagent)_
178. pass — save it with the seal intact _(parkagent)_
179. pass — see “Inspection saved” _(parkagent)_
180. pass — the parcel may now be collected _(parkagent)_
181. pass — and nothing was put on hold _(parkagent)_
182. pass — screenshot U3-ready-for-pickup _(parkagent)_
183. pass — the buyer opens their trade _(buyer)_
184. pass — click link:Actions _(buyer)_
185. pass — follow the parcel _(buyer)_
186. pass — click link:Delivery details _(buyer)_
187. pass — AB2 _(buyer)_
188. pass — and the buyer is told what the PIN is for _(buyer)_
189. pass — see “Your pickup PIN” _(buyer)_
190. pass — and warned where not to give it _(buyer)_
191. pass — the parcel is at the hub, in the buyer’s own words _(buyer)_
192. pass — and the inspection cleared it, so they are told to come for it _(buyer)_
193. pass — the buyer reads their PIN, to give the agent at the counter _(buyer)_
194. pass — screenshot AB2-pickup-pin _(buyer)_
195. pass — DX-22 — on a phone there is no “Before you collect” panel, the same words the desktop asserts _(buyer)_
196. pass — the buyer widens the window to 1280px _(buyer)_
197. pass — DX-22 — still the buyer’s own PIN _(buyer)_
198. pass — DX-22 — the checks the reference draws beside it _(buyer)_
199. pass — DX-22 — the pickup screen is not a phone column on a desktop _(buyer)_
200. pass — DX-22 — the PIN and the hub in one column, the checks and where the parcel is in the next _(buyer)_
201. pass — DX-22 — and the hub is in the first column, not above the checks _(buyer)_
202. pass — DX-22 — and the reference’s inspection clock is not drawn: the window opens at the handover, not at arrival _(buyer)_
203. pass — screenshot F-069-DX-22-park-pickup _(buyer)_
204. pass — the same screen, narrowed to 390px _(buyer)_
205. pass — DX-22 — still the PIN _(buyer)_
206. pass — DX-22 — and the panel is gone again, so it was the width that drew it _(buyer)_

## Money

The local backend issued a checkout, and its Paystack public key is a **test**-mode key.

## What this run found

- DX-22 was recorded as not built because F-062 did not exist. F-062 is Done (232/232 on 2026-12-05) and the screen already read the hub, the PIN and the parcel’s state; what it lacked was a layout. It now uses `Frame`’s second column from a tablet up and is unchanged on a phone.
- The reference’s “Before you collect” items are advice, not data: the platform records no seal check on the buyer’s side, so they are three reminders and nothing ticks. The reference’s “Ready since” and “Hold period” rows are not drawn: the parcel read carries neither.
- NARROWING (already known, confirmed) — X2 sends only a destination hub, so a Park trade is a one-hub journey: the parcel is logged in at the SOURCE hub and stays `AT_SOURCE_HUB` until it is released. `PARCEL_WORDS` in `delivery/Pickup.tsx` has an `AT_DESTINATION_HUB` line — “At the collection hub, ready for you” — that no app-driven trade can reach, and F-061’s destination-receipt leg is unreachable from the app for the same reason. What the buyer actually reads is “In the hub’s custody”, which is what these walks assert.

## Screenshots

- `docs/local-check/F-069/DX-22/01-F-024-request-sent.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/02-CT-S2-item-details.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/03-CT-S2-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/04-CT-S2-after-send.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/05-CT-B7-review-and-accept.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/06-V1-fund-and-protect.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/07-V2-review-payment.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/08-V3-funds-protected.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/09-X2-choose-a-hub.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/10-X2-drop-off-pin.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/11-U1-hub-dashboard.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/12-U2-log-arrival.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/13-U2-arrival-recorded.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/14-U2-parcel-and-custody-timeline.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/15-U3-inspection-intact.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/16-U3-ready-for-pickup.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/17-AB2-pickup-pin.png` (not committed; re-run to regenerate)
- `docs/local-check/F-069/DX-22/18-F-069-DX-22-park-pickup.png` (not committed; re-run to regenerate)
