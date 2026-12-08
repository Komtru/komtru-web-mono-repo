# F-072 — Propose, agree and fund a trade, and log in, on a tablet (TX-07, TX-07B, TX-08, TX-09, TX-10, TX-01)

- **Result:** **PASS**
- **Ran:** 2026-12-08T14:45:49.423Z
- **App:** http://localhost:3001 (target `app`) against http://localhost:7813
- **Persona:** buyer — @stagingcheckbuyer, komtru-buyer-aiw865hc6xack3keyz7nm8us@mailinator.com
- **Also signed in:** seller — @stagingcheckseller, komtru-seller-dxe7ym3gwkgzm3yab5i3aqyv@mailinator.com, on http://localhost:3001
- **Commit:** `86af8526`
- **Side effects:**
  - Money: pays a real checkout against staging’s Paystack keys. The harness refuses to open one unless the deployment answered with a TEST key (`payments.ts`), and the only card details a walk may type are the provider’s own documented test card — but read that guard before running this, because it is the only thing between this walk and a card being charged.
  - Writes: one trade, carried from a buyer’s request to an accepted agreement and then funded. Every row is permanent on staging, and a funded trade cannot be unfunded through any screen.
  - Writes: a delivery address on the seller persona, the first time this runs, because the seller cannot say where the item ships from without one. Kept, like the buyer’s.
  - Writes: three placeholder photos against the trade as the seller’s proof of the item. The category asks for three; the fixtures are obviously not photographs of anything.
  - Leaves behind: the trade itself, in whatever state the run reached. This walk deliberately has NO clean-up. A clean-up could only find the trade again as “the newest row in the buyer’s list”, and clean-up steps run even after one of them has failed — so a guard that said “only cancel an unfunded trade” would not stop the cancel that follows it. Cancelling a trade the walk did not create is worse than leaving one it did.
  - Messages: a proposal notice, a revised-terms notice, an acceptance notice and a funding notice between the buyer’s and the seller’s Mailinator inboxes, which belong to no person. Staging sends real email.
  - Local only: every row is in this laptop’s Postgres and every email is in sandbox. The money is Paystack’s own test mode, which the guard in payments.ts refuses to proceed without.
  - Ends by signing the buyer out of this walk’s own browser session. Nothing else is changed.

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

The propose-and-fund screens have a layout for a tablet, on a real trade. Both people are in an 834px window from the first step and the walk is F-024’s, so a buyer asks a seller for an item (TX-07), the seller reviews the request (TX-08) and completes it (TX-07B), the buyer accepts, the agreed trade is opened before it is paid for (TX-09) and then funded through the provider’s own test checkout (TX-10). Each of the five is asserted with `expectTablet`, which fails both ways a phone screen fails on a tablet: an action painted as a bar across the window, and the 480px phone column left in the middle of it. TX-07’s contract preview (“Updates as you type”) is asserted present at 834px and, on the same stage narrowed to 390px, ABSENT, the same words, because it is `hidden md:block` and so sits in the phone’s DOM. TX-01 is then asserted by signing out: the headline and the Trade Code entry under the card at 834px, and neither on a phone. It does NOT see whether two panels are side by side (`expectTablet` measures the widest block under `<main>`, not the columns in it), does not prove the sticky pay bar, and is not a pixel check against the reference; that is `pnpm visual-check`, which still compares tablet screens at 560px.

## Steps

1. pass — the buyer is on a tablet _(buyer)_
2. pass — and so is the seller _(seller)_
3. pass — start a trade as the buyer _(buyer)_
4. pass — see “Tell us what you’re buying” _(buyer)_
5. pass — TX-07 — the first stage is not a phone column on a tablet _(buyer)_
6. pass — name the seller by their handle _(buyer)_
7. pass — leave the field, which runs the lookup _(buyer)_
8. pass — the seller was found on staging _(buyer)_
9. pass — fill label:What are you buying? _(buyer)_
10. pass — fill label:Agreed price _(buyer)_
11. pass — the trade standard was matched _(buyer)_
12. pass — click button:Continue _(buyer)_
13. pass — see “Item & delivery” _(buyer)_
14. pass — TX-07 — item and delivery, the stage the reference draws _(buyer)_
15. pass — with the contract so far beside it _(buyer)_
16. pass — screenshot F-072-TX-07-item-and-delivery _(buyer)_
17. pass — the same stage, narrowed to 390px _(buyer)_
18. pass — it is still the stage the buyer was on _(buyer)_
19. pass — and the contract preview’s “Updates as you type” is NOT on the phone — the same words the tablet asserted _(buyer)_
20. pass — and back to the tablet to carry on _(buyer)_
21. skip — fill label:Name for this address _(buyer)_

- not on the screen on this run

22. skip — fill label:Recipient name _(buyer)_

- not on the screen on this run

23. skip — fill label:Recipient phone _(buyer)_

- not on the screen on this run

24. skip — fill label:Street address _(buyer)_

- not on the screen on this run

25. skip — choose “Lagos” _(buyer)_

- not on the screen on this run

26. skip — choose “Ikeja” _(buyer)_

- not on the screen on this run

27. skip — click button:Save address _(buyer)_

- not on the screen on this run

28. pass — the address was accepted _(buyer)_
29. pass — the saved address is now the chosen one _(buyer)_
30. pass — click button:Continue _(buyer)_
31. pass — see “Trade terms” _(buyer)_
32. pass — click button:Review _(buyer)_
33. pass — see “Before you send” _(buyer)_
34. pass — click button:Send Trade proposal _(buyer)_
35. pass — the request reached the seller (CT-B5) _(buyer)_
36. pass — screenshot F-024-request-sent _(buyer)_
37. pass — the seller opens the app _(seller)_
38. pass — switch to the selling side, where their sales are _(seller)_
39. pass — open the trades they are selling _(seller)_
40. pass — the new request is in their list _(seller)_
41. pass — open the request _(seller)_
42. pass — see “Trade Request” _(seller)_
43. pass — TX-08 — the seller reviews the request on a tablet _(seller)_
44. pass — screenshot F-072-TX-08-request-review _(seller)_
45. pass — the details are the seller’s to fill in _(seller)_
46. pass — click link:Complete the details _(seller)_
47. pass — see “Item Details” _(seller)_
48. pass — TX-07B — the seller completes the trade on a tablet _(seller)_
49. pass — screenshot F-072-TX-07B-complete _(seller)_
50. pass — and the platform says what they are for _(seller)_
51. pass — fill label:Brand _(seller)_
52. pass — fill label:Size _(seller)_
53. pass — state the condition _(seller)_
54. pass — attach the first photo of the item _(seller)_
55. pass — attach staging-check-item-2.png _(seller)_
56. pass — attach staging-check-item-3.png _(seller)_
57. pass — the category’s three photos are attached _(seller)_
58. pass — and the platform no longer asks for more _(seller)_
59. pass — screenshot CT-S2-item-details _(seller)_
60. pass — click button:Continue _(seller)_
61. pass — the delivery stage _(seller)_
62. pass — fill label:Delivery partner _(seller)_
63. pass — fill label:Delivery charge (₦) _(seller)_
64. pass — promise when it will be delivered _(seller)_
65. skip — fill label:Name for this address _(seller)_

- not on the screen on this run

66. skip — fill label:Recipient name _(seller)_

- not on the screen on this run

67. skip — fill label:Recipient phone _(seller)_

- not on the screen on this run

68. skip — fill label:Street address _(seller)_

- not on the screen on this run

69. skip — choose “Lagos” _(seller)_

- not on the screen on this run

70. skip — choose “Ikeja” _(seller)_

- not on the screen on this run

71. skip — click button:Save address _(seller)_

- not on the screen on this run

72. pass — do not see “We couldn’t save that address” _(seller)_
73. pass — where it ships from is chosen _(seller)_
74. pass — click button:Review _(seller)_
75. pass — the seller’s review stage _(seller)_
76. pass — screenshot CT-S2-review _(seller)_
77. pass — click button:Confirm & send to buyer _(seller)_
78. pass — the specification reached the buyer _(seller)_
79. pass — back to the buyer’s trades _(buyer)_
80. pass — open the trade the seller answered _(buyer)_
81. pass — the buyer is asked to accept the completed terms _(buyer)_
82. pass — the buyer’s acceptance of the completed terms (CT-B7) _(buyer)_
83. pass — and told the seller has filled them in _(buyer)_
84. pass — the platform is clear that accepting is not paying _(buyer)_
85. pass — screenshot CT-B7-review-and-accept _(buyer)_
86. pass — click button:Accept & continue to payment _(buyer)_
87. pass — accepting took the buyer to the payment (V1) _(buyer)_
88. pass — TX-10 — Fund & Protect, the methods and the order summary _(buyer)_
89. pass — and the order summary the reference draws beside the methods _(buyer)_
90. pass — screenshot F-072-TX-10-fund-and-protect _(buyer)_
91. pass — see “Trade reference” _(buyer)_
92. pass — see “Item price” _(buyer)_
93. pass — see “Buyer Protection Fee” _(buyer)_
94. pass — see “Total to pay” _(buyer)_
95. pass — see “Choose how to pay” _(buyer)_
96. pass — and what the money is for is stated before it is asked for _(buyer)_
97. pass — the trade really is payable _(buyer)_
98. pass — do not see “This trade has no agreed amount to pay yet.” _(buyer)_
99. pass — screenshot V1-fund-and-protect _(buyer)_
100.  pass — remember which trade this run created _(buyer)_
101.  pass — TX-09 — the agreed trade, before it is paid for _(buyer)_
102.  pass — see “Agreed terms” _(buyer)_
103.  pass — TX-09 — terms agreed is not a phone column on a tablet _(buyer)_
104.  pass — screenshot F-072-TX-09-terms-agreed _(buyer)_
105.  pass — back to the payment _(buyer)_
106.  pass — see “Choose how to pay” _(buyer)_
107.  pass — choose to pay by card _(buyer)_
108.  pass — click button:Continue to payment _(buyer)_
109.  pass — see “Review Payment” _(buyer)_
110.  pass — see “Review the amount and funding method before leaving Komtru for payment processing.” _(buyer)_
111.  pass — the method the buyer chose is carried through _(buyer)_
112.  pass — and the platform does not promise what the provider has not said _(buyer)_
113.  pass — do not see “A trade cannot be funded until the seller has completed identity verification.” _(buyer)_
114.  pass — do not see “We couldn’t start the payment. Try again.” _(buyer)_
115.  pass — screenshot V2-review-payment _(buyer)_
116.  pass — ask the platform for a checkout _(buyer)_
117.  pass — pay with the provider’s test card _(buyer)_
118.  pass — V3 — the provider confirmed and the money is in escrow _(buyer)_
119.  pass — and the platform says so in the buyer’s own money _(buyer)_
120.  pass — the payment state the platform records for the trade _(buyer)_
121.  pass — confirmed by the provider, not assumed by the app _(buyer)_
122.  pass — and not AB4 (straight apostrophe, as shipped) _(buyer)_
123.  pass — screenshot V3-funds-protected _(buyer)_
124.  pass — TX-01 — back to 390px, and sign out to see the log in screen _(buyer)_
125.  pass — open /account _(buyer)_
126.  pass — click button:Sign out _(buyer)_
127.  pass — let the sign-out finish its own redirect _(buyer)_
128.  pass — the log in screen, on a phone _(buyer)_
129.  pass — see “Log in” _(buyer)_
130.  pass — a phone has no Trade Code line under the form (it is drawn from a tablet up) _(buyer)_
131.  pass — and no headline over it _(buyer)_
132.  pass — a tablet — TX-01 _(buyer)_
133.  pass — open /login _(buyer)_
134.  pass — TX-01 — the headline over the centred card _(buyer)_
135.  pass — and the Trade Code entry one tap away, which the reference draws _(buyer)_
136.  pass — screenshot F-072-TX-01-login-tablet _(buyer)_
137.  pass — a desktop — DX-01, the same screen _(buyer)_
138.  pass — open /login _(buyer)_
139.  pass — DX-01 — the brand story beside the form _(buyer)_
140.  pass — screenshot F-072-DX-01-login-desktop _(buyer)_

## Money

The local backend issued a checkout, and its Paystack public key is a **test**-mode key.

## What this run found

- The first run of this walk failed at two screens, which is what it was written to find. The seller’s request review (`SellerRequest`) and the buyer’s acceptance of the completed terms (`ReviewAccept`) were both `ScreenColumn`: a 480px phone column in the middle of an 834px window, merged on 2026-11-22 with the rest of the propose batch and asserted by nothing. Both now use `ProposeWorkspace`, the frame `AnswerProposal` already used, with the decision beside what is being decided; a phone stacks them in the order it always did.
- TX-08’s drawing (“Accept proposal / Counter-proposal / Decline”) is the screen a proposal opens, `AnswerProposal`. This journey never reaches it: the buyer’s start screens only send REQUESTS, whose details the seller supplies, so the seller meets `SellerRequest` instead. TX-08 is asserted here on `SellerRequest`, the seller’s review in the journey a person can actually take; `AnswerProposal` (a counter-proposal received) is not walked and is still asserted by nothing at any width.
- “Contract so far” and “Order summary” are `aria-label`s on the preview column, not text, so `expectText` cannot see them and a first draft of this walk timed out waiting for them. The assertions use words the column actually draws. The preview exists on stages 2 and 3 only, so the phone half of its pair narrows the SAME window at stage 2 rather than opening a fresh page.

## Screenshots

- `docs/local-check/F-072/01-F-072-TX-07-item-and-delivery.png` (not committed; re-run to regenerate)
- `docs/local-check/F-072/02-F-024-request-sent.png` (not committed; re-run to regenerate)
- `docs/local-check/F-072/03-F-072-TX-08-request-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-072/04-F-072-TX-07B-complete.png` (not committed; re-run to regenerate)
- `docs/local-check/F-072/05-CT-S2-item-details.png` (not committed; re-run to regenerate)
- `docs/local-check/F-072/06-CT-S2-review.png` (not committed; re-run to regenerate)
- `docs/local-check/F-072/07-CT-B7-review-and-accept.png` (not committed; re-run to regenerate)
- `docs/local-check/F-072/08-F-072-TX-10-fund-and-protect.png` (not committed; re-run to regenerate)
- `docs/local-check/F-072/09-V1-fund-and-protect.png` (not committed; re-run to regenerate)
- `docs/local-check/F-072/10-F-072-TX-09-terms-agreed.png` (not committed; re-run to regenerate)
- `docs/local-check/F-072/11-V2-review-payment.png` (not committed; re-run to regenerate)
- `docs/local-check/F-072/12-V3-funds-protected.png` (not committed; re-run to regenerate)
- `docs/local-check/F-072/13-F-072-TX-01-login-tablet.png` (not committed; re-run to regenerate)
- `docs/local-check/F-072/14-F-072-DX-01-login-desktop.png` (not committed; re-run to regenerate)
