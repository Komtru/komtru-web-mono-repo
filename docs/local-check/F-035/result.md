# F-035 — Decide a dispute in TrustOps (OP-20–OP-22)

- **Result:** **PASS**
- **Ran:** 2026-12-07T14:10:31.198Z
- **App:** http://localhost:3011 (target `app`) against http://localhost:7813
- **Persona:** buyer — @stagingcheckbuyer, komtru-buyer-aiw865hc6xack3keyz7nm8us@mailinator.com
- **Also signed in:** seller — @stagingcheckseller, komtru-seller-dxe7ym3gwkgzm3yab5i3aqyv@mailinator.com, on http://localhost:3001
- **Also signed in:** trustops — @stagingcheckstaff, komtru-trustops-j42s2t6mig6usmw2zc57dtgi@mailinator.com, on http://localhost:3002
- **Commit:** `699bdbfc`
- **Side effects:**
  - Money: pays a real checkout against staging’s Paystack keys. The harness refuses to open one unless the deployment answered with a TEST key (`payments.ts`), and the only card details a walk may type are the provider’s own documented test card — but read that guard before running this, because it is the only thing between this walk and a card being charged.
  - Writes: one trade, carried from a buyer’s request to an accepted agreement and then funded. Every row is permanent on staging, and a funded trade cannot be unfunded through any screen.
  - Writes: a delivery address on the seller persona, the first time this runs, because the seller cannot say where the item ships from without one. Kept, like the buyer’s.
  - Writes: three placeholder photos against the trade as the seller’s proof of the item. The category asks for three; the fixtures are obviously not photographs of anything.
  - Leaves behind: the trade itself, in whatever state the run reached. This walk deliberately has NO clean-up. A clean-up could only find the trade again as “the newest row in the buyer’s list”, and clean-up steps run even after one of them has failed — so a guard that said “only cancel an unfunded trade” would not stop the cancel that follows it. Cancelling a trade the walk did not create is worse than leaving one it did.
  - Messages: a proposal notice, a revised-terms notice, an acceptance notice and a funding notice between the buyer’s and the seller’s Mailinator inboxes, which belong to no person. Staging sends real email.
  - Local only: every row is in this laptop’s Postgres and every email is in sandbox. The money is Paystack’s own test mode, which the guard in payments.ts refuses to proceed without.
  - Writes, and NONE of it can be undone through any screen: a real dispute on a real funded trade, and a real decision on it. A decision settles escrow in its own transaction (a DISPUTE_SPLIT journal, a buyer refund row and RESOLVE_DISPUTE on the trade), and the platform offers no way back.
  - Money: the full item amount is refunded to the buyer out of escrow. Paystack’s test mode, on this laptop.
  - Moves two clocks on THIS run’s dispute and nothing else: the mediation and evidence deadlines are set a minute into the past so the platform’s own sweeps can act on them. See `clock.ts` — the case, the transitions and the decision are all the platform’s.
  - Messages: decision notices to both parties, and a staff audit entry naming the TrustOps persona.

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

A dispute on a trade whose money is really held reaches a TrustOps reviewer and is decided, and the decision moves the money — FEATURE_MAP’s wording of Done for F-035. The walk funds a trade (the whole of F-024), ships it, receives it, and the buyer reports an issue from the inspection window, which is one of the three trade states §M3 allows a dispute to be opened from. It then proves the thing that made this feature uncheckable: the case is NOT in the reviewer’s queue while the parties still have C13’s window to settle it, and IS in it once both that window and M3 D2’s evidence window have closed. The reviewer then records a full refund to the buyer behind the console’s own “a human decides, always” divider, and the console reports what the money did. It does NOT prove the appeal track (AC6, OP-21’s overturn), which the platform refuses with a 409 pending the owner, and it does not prove a decision taken on evidence either party submitted — no evidence is filed in this run.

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
121.  pass — screenshot F-035-handover-confirmed _(seller)_
122.  pass — the buyer opens their trades _(buyer)_
123.  pass — the platform tells the buyer the item has been dispatched _(buyer)_
124.  pass — open the shipped trade — this run’s, by id _(buyer)_
125.  pass — see “Your item is in transit” _(buyer)_
126.  pass — and what confirming means _(buyer)_
127.  pass — the buyer says it arrived _(buyer)_
128.  pass — which opened the inspection window (INSPECTION) _(buyer)_
129.  pass — and the three things the buyer may now do _(buyer)_
130.  pass — screenshot F-035-inspection-open _(buyer)_
131.  pass — the buyer opens Report an Issue on this run’s trade _(buyer)_
132.  pass — see “Report an Issue” _(buyer)_
133.  pass — the screen states the money is held before it asks what went wrong — which is the thing a dispute is about _(buyer)_
134.  pass — pick a reason; nothing is pre-selected on purpose _(buyer)_
135.  pass — fill label:Tell us what happened _(buyer)_
136.  pass — screenshot F-035-report-an-issue _(buyer)_
137.  pass — click button:Continue to issue review _(buyer)_
138.  pass — the platform repeats the report back as a case _(buyer)_
139.  pass — remember the case code, so the console is asked about THIS dispute and not a leftover _(buyer)_
140.  pass — screenshot F-035-DI-01-issue-review _(buyer)_
141.  pass — click link:See where the case stands _(buyer)_
142.  pass — C13: the case opens in MEDIATION, not in a reviewer’s queue _(buyer)_
143.  pass — and the financial state is stated on the case, not only on the trade _(buyer)_
144.  pass — screenshot F-035-C8-case-mediation _(buyer)_
145.  pass — a dispute reviewer opens the queue (TrustOps · 07) _(trustops)_
146.  pass — see “Disputes” _(trustops)_
147.  pass — see “Disputes and appeals that need a decision, oldest first, with the money held on each.” _(trustops)_
148.  pass — and this case is NOT there — it is still the parties’ own to settle. This is the assertion the clocks have to move. _(trustops)_
149.  pass — screenshot F-035-queue-before _(trustops)_
150.  pass — the 48 hours the parties had to settle it between themselves run out, and the platform’s own sweep sends the case to evidence _(buyer)_
151.  pass — the buyer looks again _(buyer)_
152.  pass — the stage the platform moved the case to is the stage the buyer is shown _(buyer)_
153.  pass — screenshot F-035-C8-case-evidence _(buyer)_
154.  pass — the evidence window closes, which is the event the console’s empty state names _(buyer)_
155.  pass — the reviewer opens the queue again _(trustops)_
156.  pass — and the case is now waiting for a decision — the same code, in a queue that was without it _(trustops)_
157.  pass — screenshot F-035-queue-after _(trustops)_
158.  pass — open this case, by its code _(trustops)_
159.  pass — OP-20–OP-22: the decision panel is offered _(trustops)_
160.  pass — under the console’s standing promise that no decision here is automatic _(trustops)_
161.  pass — and the rule the reviewer is deciding under, cited on the panel itself _(trustops)_
162.  pass — and what the press will do _(trustops)_
163.  pass — see “Either side may appeal once” _(trustops)_
164.  pass — screenshot F-035-OP-20-decision-panel _(trustops)_
165.  pass — D4’s first outcome — the whole item amount goes back _(trustops)_
166.  pass — fill label:Reason (saved to the case record) _(trustops)_
167.  pass — screenshot F-035-OP-20-decision-made _(trustops)_
168.  pass — click button:Record decision _(trustops)_
169.  pass — the decision settled escrow in the same transaction, and the console says what moved _(trustops)_
170.  pass — see “To the buyer” _(trustops)_
171.  pass — see “To the seller” _(trustops)_
172.  pass — screenshot F-035-OP-22-money-settled _(trustops)_
173.  pass — the buyer opens the case _(buyer)_
174.  pass — the same case _(buyer)_
175.  pass — screenshot F-035-buyer-outcome _(buyer)_
176.  pass — and so does the seller _(seller)_
177.  pass — see “{{CASE}}” _(seller)_
178.  pass — screenshot F-035-seller-outcome _(seller)_

## Money

The local backend issued a checkout, and its Paystack public key is a **test**-mode key.

## What this run found

- THE DECISION ROUTE WAS DEAD, AND THIS WALK IS WHAT FOUND IT. `POST /admin/disputes/:id/decide` declared `adminAction: { reason: 'REQUIRED' }`, which makes the mount look for a justification in `body.reason`, `query.reason` or `X-Admin-Reason`. The console sends none of those — it sends `rationale`, the field the reviewer actually types — and `decideBody` is a `z.strictObject` that would have REFUSED a `reason` member if anyone had added one. So there was no request any client could construct that the route would accept: every decision came back 400 "A reason is required", with the form cleared and the case still waiting. The whole of F-035 — the one thing the feature is — had never worked in any environment. Nothing caught it because the two halves live in different files and the integration tests call the service rather than going through the mount. FIXED by naming the field (`adminAction.member: 'rationale'`), so the reviewer’s own words reach the admin action log instead of a second box asking the same question. GUARDED by a new boot invariant: a route that demands a reason its body cannot carry now refuses to start the process, and the API was restarted against all 25 such routes to confirm this was the only one.
- Hand Over says the waybill receipt photo is attached before the platform can use it. The upload is finalized with a 202 and a worker finishes it about a second and a half later, but `ShipOrder` flips the box to “Replace the receipt photo” the moment that 202 lands. `checkReceipt` (`trades/services/fulfilment.service.ts`) requires the file to be READY, so a handover confirmed inside that gap is refused 422 — “Not a usable photo upload. Add the receipt photo again.” — and the screen then CLEARS the photo, so a seller who did everything right is looking at an empty upload box and an error blaming their photo. Reproduced on this machine: the first F-038 run failed here at step 118 of 118. It is the same 202-and-a-worker race F-061’s findings record for proof capture, found again on a second screen. The walk now waits six seconds after the upload; the screen should wait for the file instead of the 202.

## Screenshots

- `docs/local-check/F-035/01-F-024-request-sent.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/02-CT-S2-item-details.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/03-CT-S2-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/04-CT-B7-review-and-accept.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/05-V1-fund-and-protect.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/06-V2-review-payment.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/07-V3-funds-protected.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/08-F-035-handover-confirmed.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/09-F-035-inspection-open.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/10-F-035-report-an-issue.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/11-F-035-DI-01-issue-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/12-F-035-C8-case-mediation.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/13-F-035-queue-before.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/14-F-035-C8-case-evidence.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/15-F-035-queue-after.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/16-F-035-OP-20-decision-panel.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/17-F-035-OP-20-decision-made.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/18-F-035-OP-22-money-settled.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/19-F-035-buyer-outcome.png` (not committed; re-run to regenerate)
- `docs/local-check/F-035/20-F-035-seller-outcome.png` (not committed; re-run to regenerate)

## Why port 3011, and what the two clocks did

`web-app-ui` was served on **3011** rather than 3001 because another worktree (`park-check`) holds
3001 and could not be stopped. That port is now allowlisted properly in `targets.ts`
(`LOCAL_ALTERNATE_PORTS`) instead of being hand-edited per run, which is what F-016's run had to do.
The TrustOps console is this checkout's own build on 3002 and the partner portal on 3003; both are
`next build` + `next start`, which watches no files and so has none of `next dev`'s EMFILE ceiling
(see [local-check.md](../../runbooks/local-check.md)).

**The passage of time is the only thing this run simulated.** A dispute reaches a reviewer only
after C13's mediation window and M3 D2's evidence window have both closed, and the shortest the two
can be configured to is about twenty-five hours — which is why this feature had never been walked
anywhere and why the console's queue was always empty. The walk sets this one dispute's deadlines a
minute into the past and then asks the **real worker** to run the **real sweep**, by putting one
occurrence on the `scheduler.cron` queue the scheduler already listens on. Everything else is the
platform's: the buyer opened the dispute through the intake screen, the platform computed the
deadlines, `sweepMediationDeadlines` and `sweepEvidenceDeadlines` decided the case could move, the
platform's own guarded transitions moved it, and a reviewer decided it in the console.

The clocks are load-bearing in the assertions, not decorative: the console is shown that this
case's code is **not** in the queue first, and that the same code **is** in it after. A walk that
only looked at the end state would pass against a sweep that never ran.

**Verified in the database afterwards**, not just on screen: the case is `DECIDED`, the decision log
holds `REFUND_BUYER_FULL` with 5 000 000 kobo to the buyer and 0 to the seller, the trade is
`RESOLVED_REFUNDED`, and `admin.admin_action_log` carries one `ADMIN_DISPUTES_DECIDE_SET` row whose
reason is the reviewer's own words.
