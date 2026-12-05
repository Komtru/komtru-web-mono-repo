# F-061 — Log an arrival, inspect and hold an item in custody

- **Result:** **PASS**
- **Ran:** 2026-12-05T11:27:27.694Z
- **App:** http://localhost:3001 (target `app`) against http://localhost:7813
- **Persona:** buyer — @stagingcheckbuyer, staging-check-buyer@komtru.invalid
- **Also signed in:** merchant — @stagingcheckmerchant, staging-check-merchant@komtru.invalid, on http://localhost:3001
- **Also signed in:** parkagent — @localcheckparkagent, local-check-parkagent@komtru.invalid, on http://localhost:3004
- **Commit:** `dd63973e`
- **Side effects:**
  - Money: pays a real checkout against staging’s Paystack keys. The harness refuses to open one unless the deployment answered with a TEST key (`payments.ts`), and the only card details a walk may type are the provider’s own documented test card — but read that guard before running this, because it is the only thing between this walk and a card being charged.
  - Writes: one trade, carried from a buyer’s request to an accepted agreement and then funded. Every row is permanent on staging, and a funded trade cannot be unfunded through any screen.
  - Writes: a delivery address on the seller persona, the first time this runs, because the seller cannot say where the item ships from without one. Kept, like the buyer’s.
  - Writes: three placeholder photos against the trade as the seller’s proof of the item. The category asks for three; the fixtures are obviously not photographs of anything.
  - Leaves behind: the trade itself, in whatever state the run reached. This walk deliberately has NO clean-up. A clean-up could only find the trade again as “the newest row in the buyer’s list”, and clean-up steps run even after one of them has failed — so a guard that said “only cancel an unfunded trade” would not stop the cancel that follows it. Cancelling a trade the walk did not create is worse than leaving one it did.
  - Messages: a proposal notice, a revised-terms notice, an acceptance notice and a funding notice between staging-check-buyer@komtru.invalid and staging-check-seller@komtru.invalid, both registry personas on a reserved TLD that resolves nowhere. Staging sends real email.
  - Local only: every row is in this laptop’s Postgres and every email is in sandbox. The money is Paystack’s own test mode, which the guard in payments.ts refuses to proceed without.
  - Writes: a second delivery address on the buyer and a second ships-from address on the seller, both in Aba — Park is offered only when both cities are served, and the personas’ standing addresses are the Lagos ones F-024 made. An address is never deleted (a trade snapshots it), so every run leaves one more.
  - Writes: a Park parcel against the funded trade, with a drop-off PIN and a pickup PIN, and the custody events the hub logs on it. None of it can be undone through any screen.
  - Writes: a custody photo on the parcel, through the real park evidence route — and the file itself leaves this laptop: media goes to a live Cloudinary trade-asset account, not to local disk (see the findings).
  - Leaves the parcel FROZEN (EXCEPTION) and the trade on a PARK_EXCEPTION hold, with a custody case open for TrustOps. That is the state this walk exists to prove and it is deliberate; the trade cannot be released, cancelled or completed afterwards from any consumer screen.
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

A Park agent takes a real parcel into custody and freezes it. The walk makes the parcel the only way one can be made: it funds a trade (the whole of F-024, both addresses in Aba so §7.8 serves it), and the seller sends it through a Park hub on X2 and is given a drop-off PIN. Then, as the agent at :3004 — U1, the hub dashboard, naming the hub and its code on every screen and listing the parcel under Arriving as "Expecting drop-off"; U2, the arrival, logged by TYPING the trade code (the camera fallback a browser can drive) and the seller’s own PIN, which the server validates before anything moves; the parcel screen with its PIN states and the append-only custody timeline; and U3, the inspection, with a photo really uploaded through the custody evidence route and a DAMAGED seal. The server answers with a hold, so U6 is drawn — "Damage logged", the parcel locked at the hub, escrow protected either way — the dashboard files it under Exceptions, and the BUYER is told on their own delivery screen that the parcel is on hold while Komtru looks into it. Every one of those states is the server’s: the app counts nothing and decides nothing.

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
117. pass — widen the window — below 768px this app has no Park option at all (see the findings) _(merchant)_
118. pass — click link:Ship this order _(merchant)_
119. pass — X2, the ship workspace _(merchant)_
120. pass — Park is available for this trade, so the platform asks which way _(merchant)_
121. pass — see “Through a Park hub — the buyer collects it with a PIN, and Komtru holds the custody trail” _(merchant)_
122. pass — choose Park _(merchant)_
123. pass — see “Which hub will the buyer collect from?” _(merchant)_
124. pass — the hub serving the delivery city is offered, by name and address _(merchant)_
125. pass — and §7.8 did not refuse the city _(merchant)_
126. pass — screenshot X2-choose-a-hub _(merchant)_
127. pass — pick the hub _(merchant)_
128. pass — click button:Use this hub _(merchant)_
129. pass — the parcel exists _(merchant)_
130. pass — and the platform does not call it shipped, because the seller still has it _(merchant)_
131. pass — see “Your drop-off PIN” _(merchant)_
132. pass — see “Only give this to the agent, in person, at the hub — never over the phone.” _(merchant)_
133. pass — the seller reads their drop-off PIN, which is what they hand over at the counter _(merchant)_
134. pass — screenshot X2-drop-off-pin _(merchant)_
135. pass — the agent opens the hub dashboard (U1) _(parkagent)_
136. pass — every screen names the hub the agent is claiming custody at _(parkagent)_
137. pass — with its code _(parkagent)_
138. pass — and the duty they hold there _(parkagent)_
139. pass — the four groups, in the order the epic fixes _(parkagent)_
140. pass — see “Awaiting pickup” _(parkagent)_
141. pass — see “Exceptions” _(parkagent)_
142. pass — see “Handover log” _(parkagent)_
143. pass — the parcel the seller set up is already expected here _(parkagent)_
144. pass — in the state the platform gives it _(parkagent)_
145. pass — so Arriving is not empty _(parkagent)_
146. pass — screenshot U1-hub-dashboard _(parkagent)_
147. pass — click link:Log an arriving parcel _(parkagent)_
148. pass — U2 _(parkagent)_
149. pass — the screen offers both, and this walk takes the manual one _(parkagent)_
150. pass — type the trade code the seller gave at the counter _(parkagent)_
151. pass — the app recognises it as a parcel this hub is expecting, and asks for the PIN _(parkagent)_
152. pass — the PIN the seller read off their own screen _(parkagent)_
153. pass — screenshot U2-log-arrival _(parkagent)_
154. pass — click button:Confirm arrival _(parkagent)_
155. pass — and the screen says so only because Komtru answered, not because the tap happened _(parkagent)_
156. pass — see “Next, check the seal and take a photo before anyone can collect it.” _(parkagent)_
157. pass — one hub, both ends: this receipt is also the arrival the buyer is waiting for _(parkagent)_
158. pass — screenshot U2-arrival-recorded _(parkagent)_
159. pass — click link:Back to the hub dashboard _(parkagent)_
160. pass — the parcel has moved out of Arriving and into the hub’s hands _(parkagent)_
161. pass — so Awaiting pickup is not empty either _(parkagent)_
162. pass — open the parcel _(parkagent)_
163. pass — the parcel is this run’s trade _(parkagent)_
164. pass — see “Drop-off PIN” _(parkagent)_
165. pass — the seller’s PIN was spent on the arrival _(parkagent)_
166. pass — see “Pickup PIN” _(parkagent)_
167. pass — and the buyer’s has not been tried — the screen never shows either number _(parkagent)_
168. pass — see “Custody timeline” _(parkagent)_
169. pass — the arrival is on the record, with the server’s own time _(parkagent)_
170. pass — do not see “Nothing has been logged on this parcel yet.” _(parkagent)_
171. pass — screenshot U2-parcel-and-custody-timeline _(parkagent)_
172. pass — start the inspection (U3) _(parkagent)_
173. pass — see “Package seal condition” _(parkagent)_
174. pass — the three seal states _(parkagent)_
175. pass — see “Damaged — dented or torn packaging” _(parkagent)_
176. pass — see “Tampered — resealed or opened” _(parkagent)_
177. pass — the box is dented, so the agent says so _(parkagent)_
178. pass — and is warned what that will mean before saving it _(parkagent)_
179. pass — see “Photo of parcel on arrival” _(parkagent)_
180. pass — the timestamped baseline photo, through the real custody evidence route _(parkagent)_
181. pass — the upload finished and the platform confirmed the file _(parkagent)_
182. pass — do not see “Photo not uploaded” _(parkagent)_
183. pass — fill label:Note (optional) _(parkagent)_
184. pass — screenshot U3-inspection _(parkagent)_
185. pass — click button:Save inspection _(parkagent)_
186. pass — U6 — and it is the SERVER that put the parcel on hold, not the tap _(parkagent)_
187. pass — see “is on hold — neither released to the buyer nor returned to the seller until TrustOps” _(parkagent)_
188. pass — with the instruction that matters at a counter _(parkagent)_
189. pass — see “until you see it marked “Cleared for pickup” here” _(parkagent)_
190. pass — and what happens to the money _(parkagent)_
191. pass — screenshot U6-damage-logged _(parkagent)_
192. pass — click link:Back to Hub Dashboard _(parkagent)_
193. pass — the dashboard files it under Exceptions _(parkagent)_
194. pass — do not see “No parcel is on hold.” _(parkagent)_
195. pass — screenshot U1-exceptions _(parkagent)_
196. pass — the buyer opens the trade whose parcel is frozen _(buyer)_
197. pass — what can be done with it now _(buyer)_
198. pass — the trade really did ship, on the agent’s receipt _(buyer)_
199. pass — follow the parcel _(buyer)_
200. pass — see “Custody timeline” _(buyer)_
201. pass — click link:Delivery details _(buyer)_
202. pass — AB2 — the buyer collects this one from a hub _(buyer)_
203. pass — named, with its address and its code _(buyer)_
204. pass — see “H-LOC-13D” _(buyer)_
205. pass — and the buyer is told their parcel is frozen, in their own words _(buyer)_
206. pass — screenshot AB2-parcel-on-hold _(buyer)_

## Money

The local backend issued a checkout, and its Paystack public key is a **test**-mode key.

## What this run found

- DEFECT — the app’s own by-code route answers 500. `/trades/<code>` is where `/scan` pushes (SP-M20, F-031) and where every shared Trade Code link lands, and it throws before it renders: “Attempted to call typedCode() from the server but typedCode is on the client”, from `app/(app)/trades/[code]/page.tsx:23` — the page is a server component and `typedCode` is exported from `TradeByCode.tsx`, which carries `use client`. Driven on 2026-12-05: `GET /trades/KMT-3488965-NG 500 in 3353ms`, digest 3389097262, and the browser showed “This page didn’t load”. Nothing in these walks depends on it any more — they carry the trade’s id instead — but a buyer who scans a code, or taps a link a seller shared, gets an error screen.
- DEFECT — a seller can lose the race against the platform’s own upload. `POST /v1/files/:id/finalize` answers 202 and the worker finishes about a second and a half later; `ProofCapture` returns as soon as the 202 lands, the screen says “3 of 3”, and `POST /v1/trades/:id/counter` then refuses the send with 422 “Some proof files cannot be used — Proof must be your own finished uploads, not used anywhere else.” Measured on 2026-12-05: upload-url 11:43:53.43, finalize 202 at 11:43:54.63, counter 422 at 11:43:55.78, and the third file’s `finalized_at` 11:43:56.08 — it lost by 0.3s. Four runs in a row. A person filling in a delivery address takes longer than that, so this is a fast-client defect rather than one a hand test will find, and the sentence it shows blames the seller for the platform’s own queue. The walk waits six seconds there; the wait is recorded in the steps and hides nothing.
- The staging F-024 walk proves CT-S2’s send with a NEGATIVE alone — “We couldn’t send that” is absent — and that negative is satisfied by a button still reading “Sending…”. That is how the 422 above went unnoticed: the walk passed the send and failed twenty steps later on the buyer’s screen, which is the wrong place to look. The local walk adds two positives after it — the seller lands on “Request sent”, and the Trade Code on that screen is this run’s, which is also the only proof the seller filled in the right trade.
- GAP — on a phone, a seller cannot send through a Park hub at all. `shipHref` returns `/trade/:id/dispatch` and nothing in the app links to `/trade/:id/ship`; `DispatchRoute` draws the self-arranged dispatch step below 768px and the ship workspace at or above it, and the ship workspace is the only place the Park branch exists. The consumer app is drawn mobile-first at 390px. The walk widens the window to 834px with a `viewport` step, which is exactly what a seller would have to do, and says so here rather than running at tablet width throughout and letting the gap disappear.
- NARROWING (already known, confirmed) — X2 sends only a destination hub, so a Park trade is a one-hub journey: the parcel is logged in at the SOURCE hub and stays `AT_SOURCE_HUB` until it is released. `PARCEL_WORDS` in `delivery/Pickup.tsx` has an `AT_DESTINATION_HUB` line — “At the collection hub, ready for you” — that no app-driven trade can reach, and F-061’s destination-receipt leg is unreachable from the app for the same reason. What the buyer actually reads is “In the hub’s custody”, which is what these walks assert.
- A local check is not as local as the phrase suggests: FILE UPLOADS leave the machine. `files.storage_accounts` holds five live Cloudinary accounts and development uses them, so every proof photo and every custody photo in these walks is in a real Cloudinary trade-asset pool, signed with the credentials in `apps/backend-api/.env`. It is also the one dependency in these walks that is not on this laptop, and it duly failed twice on 2026-12-05: three `upload-url` tickets came back 201, the PUTs to Cloudinary never completed, the rows stayed `upload_state = PENDING`, and the walk reported the symptom the screen showed — the photo count never reaching “3 of 3”. A re-run passed with nothing changed. Worth knowing before a local-check failure is read as a defect.
- NOT A DEFECT, worth knowing — F-082’s own fixture takes the registry seller out of service for the rest of the day. `pnpm local-check:sell-day` fills that seller’s ₦2,000,000 day with real trades on purpose and deliberately does not cancel them, so every later walk that needs the SAME seller to sell is refused with “Without merchant status you can sell up to ₦2,000,000 a day, and you have ₦0 left today.” It bit here on 2026-12-05, and `sellingTodayMinor` counts a Lagos day, so a sell-day run after 23:00 UTC spends tomorrow’s allowance. Both Park walks therefore buy from the `merchant` persona, whose MERCHANT capability is ACTIVE and uncapped. Note what that rests on: LOCAL.md records that capability as WRITTEN, not decided — so these records prove the Park custody chain and say nothing whatever about a merchant’s exemption from the limit, which is F-082’s to prove.
- NOT PROVEN by this run: the destination-hub leg (a parcel received at a second hub), because X2 cannot make one; anything TrustOps does with the custody case the hold opens, which is a console journey and not this walk’s; and that a frozen parcel refuses a release, which would need the release screen to be driven against it.

## Screenshots

- `docs/local-check/F-061/01-F-024-request-sent.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/02-CT-S2-item-details.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/03-CT-S2-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/04-CT-S2-after-send.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/05-CT-B7-review-and-accept.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/06-V1-fund-and-protect.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/07-V2-review-payment.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/08-V3-funds-protected.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/09-X2-choose-a-hub.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/10-X2-drop-off-pin.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/11-U1-hub-dashboard.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/12-U2-log-arrival.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/13-U2-arrival-recorded.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/14-U2-parcel-and-custody-timeline.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/15-U3-inspection.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/16-U6-damage-logged.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/17-U1-exceptions.png` (not committed; re-run to regenerate)
- `docs/local-check/F-061/18-AB2-parcel-on-hold.png` (not committed; re-run to regenerate)
