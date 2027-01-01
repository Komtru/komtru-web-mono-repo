# Build manager run log

Append-only. Each build-manager run adds one entry at the bottom, following
[`MANAGER.md`](MANAGER.md) step 5. The manager reads the last few entries to estimate ticket
cost and to find work to resume.

## Waiting on the owner

### Parked 2027-01-01 — F-036: does a tracked Park return exist at all?

**F-036 cannot be built as drawn, and the feature map's "no new backend of its own" is wrong.**
An attempt on 2027-01-01 stopped before writing any code. RX-16 logs a return against a 6-digit
**Return Code** the buyer presents plus a case ref; RX-20 releases the sealed return only when the
agent's typed waybill matches the courier's waybill for that return; RX-21 draws a return custody
record. None of that exists: a grep over `apps/backend-api/src`, `packages/api-client/src` and
`packages/shared-types/src` finds no return parcel, no Return Code, no dispute-to-parcel link and
no waybill-matched release. `park_parcels` rows are created only by a trade's ship step
(`park/services/parcel.service.ts`), `logParkArrival` takes a trade code and the seller's drop-off
PIN, and `releaseParkParcel` takes the buyer's pickup PIN.

**This follows from the owner's own 2026-12-13 ruling, not from a gap in it.** Q10's default
stands: return shipping is self-arranged, there is no return window, and a return is the agreed
_note_ on a full refund. That ruling already recorded the consequence — F-036 "has no money gate to
serve and is now a tracking feature or nothing." F-036's 2026-11-19 MVP status predates it.

**The decision needed:**

1. **Build the tracking feature.** It needs its own backend before any screen: a `dispute_returns`
   schema and awaiting-return state, a Return Code, a return parcel kind in `park_parcels`, a
   waybill-matched release, and buyer receipt notifications. That is a migration and a backend
   ticket, so F-036 is neither unblocked nor UI-only, and it is not a one-session feature.
2. **Descope it.** Mark T-201 and RX-16, RX-17, RX-20 and RX-21 not applicable, as RX-18 and RX-19
   already are under F-033, and drop F-036 from the MVP cut.

Until this is answered F-036 should not be counted toward MVP progress, and its `Backend scope`
line in `FEATURE_MAP.md` needs correcting either way.

### Answered by the owner, 2026-12-15

**The console's sign-in page is where an admin finishes setting up. The emailed link is a
shortcut, not a requirement.** Add someone as an admin, and they go to `staging-ops.komtru.com`,
sign in, and are walked through whatever is left before the console opens.

The obstacle was real and deliberate. A STAFF sign-in from someone with no live role or no second
factor is `REJECTED` in the same words as a wrong password (`login.service.ts`, §17: nobody may
learn from a sign-in which accounts are hardened). That is still true and was not touched. What
changed is what the console does with the refusal: it retries the same credentials as a CONSUMER
sign-in — the scope acceptance and enrolment need anyway — and if that account has an invitation
outstanding, the setup steps run on the sign-in page itself.

This discloses nothing new. The retry happens only after a password is proved, and a proved
password already opens a consumer session at the consumer app without the console's help. An
account with nothing outstanding has its session released and hears exactly what a wrong password
hears.

**One backend rule had to move with it.** Accepting an invitation required the emailed token, so a
freshly added admin could not start from a sign-in at all. `invitationForUser` now finds the
invitation by the signed-in account's own verified primary email when no token is given. That is
consistent with the rule written at the top of `staff-invitation.service.ts` — _the token is not
the credential; the verified inbox is_ — and acceptance still needs a fresh OTP delivered to that
address. The token stays optional, so links already sent keep working.

**The admin who asks for a dual-approval role grant may sign it themselves.** The two-person rule
had a chicken and egg inside it: the three roles that need a second approver — `SUPER_ADMIN`,
`FINANCE_ADMIN`, `COMPLIANCE_OFFICER` — are the roles that would _supply_ that second approver, so
a platform with one admin could never grow a second one. Staging had sat in exactly that state.

The owner ruled self-approval on, **in production as well as staging**, rather than a staging-only
flag: a flag that relaxes a money-adjacent rule in one environment and not the other is a rule
nobody can reason about, and the bootstrap is no easier in production than it is here.

**Scope: role grants only.** `approvalSatisfies` governs every two-step admin action; a new
`SELF_APPROVABLE` set in `identity/domain/rbac/sod.ts` holds `role.grant` and nothing else. An MFA
reset, a PII reveal and an impersonation still take two people, in the domain and in the database.

**What does not move:** nobody signs off a grant or an action aimed at themselves, and nobody grants
a role to themselves. `admin_role_self_approval`, `admin_action_self_approval` and
`admin_role_no_self_grant` all stand.

The rule lived in four places, not two. Besides `validateRoleGrant` and `approvalSatisfies`, two
`CHECK` constraints from migration 0008 enforced it: migration 0066 drops
`admin_role_distinct_approver` outright and narrows `admin_action_distinct_approver` to exempt
`ROLE_GRANT`, so every other action keeps its database-level backstop. The console's own mirror of
the rule (`approveBlock`) was relaxed the same way, or the button would have stayed disabled over a
platform that would now have allowed the press.

**A staff role may be granted before the grantee has a second factor.** `insertAssignment` carried
a refusal marked _"Owner decision pending: a staff member with no second factor must not exist"_,
and `acceptStaffInvitation` mirrored it so the invitation path would fail early. Both are gone.

The block contradicted the platform design it cited. D2 C4 says granting an admin role to a user
without MFA puts them in **forced setup**; it never said refuse the grant. The owner asked for the
console's onboarding flow to stop demanding a second factor up front, and ruled the removal should
reach every grant path — the Team & access grant screen and the break-glass bootstrap included —
rather than carrying a flag that exempts onboarding alone.

**What holds the line instead:** `login.service.ts`. A role-holder with no second factor is refused
a STAFF session outright, indistinguishably from a wrong password, and enrols through the `/me`
routes on a consumer session before coming back. The role can exist before the factor does; the
console cannot open until both do. `staff-login.int.test.ts` is the regression test for that and
was deliberately left untouched.

Six backend tests pinned the old rule and were inverted; the onboarding flow now reuses a second
factor the account already has instead of walking the person through a second authenticator app,
and recovery codes do not count as one, matching `isSecondFactor`.

### Answered by the owner, 2026-12-13

**F-033, the return track — Q10's default stands.** All five questions parked on 2026-11-29 are
closed by one ruling: **the refund moves at agreement, not after the seller confirms the item is
back.** Return shipping stays self-arranged, there is no return window and no lapse state, the
seller cannot report a problem with the returned item to pause anything, and a TrustOps reviewer
decides money outcomes only — never "return and full refund" as an outcome of its own.

The consequence is that the reference's Track A is not what Komtru runs, and the screens already
merged in `6dce66e3` are the right ones: RX-01, RX-02, RX-05 and RX-07 are built against the real
decision and refund, and RX-03, RX-04, RX-06, RX-08, RX-09, RX-18 and RX-19 stay as the honest
"not available, and here is why" answers in `ReturnNotTracked.tsx`, because each one draws a
custody fact or a money gate this ruling says the platform does not have. **Nothing further is to
be built for F-033**; what remains is the local end-to-end walk that proves the four built screens,
after which F-033 is Done.

This also settles the shape of two features downstream. **F-036** (return custody at a Park hub)
has no money gate to serve and is now a tracking feature or nothing. **F-070's DX-29** is
unaffected: the settlement-negotiation gap is a missing flow over routes that already exist
(`useRespondToSettlement` has no call sites), not a Q10 question, and it stays with F-034.

### Found 2026-12-13, needs a ticket — the return track has no door

**F-033's local walk passes 208/208 and proves that no user of any Komtru app can reach a return.**
Not a screen bug: every return screen is correct. A return is the agreed _note_ on a full refund
(Q10), and the only code that writes that note is `respondToMediation` when one party **accepts**
the other's settlement offer (`mediation.service.ts:181`). A reviewer's decision cannot produce one
— `review.service.ts:224` hard-codes `agreedNote: null`. So mediation is the only door, and it has
no handle on the inside: **`useRespondToSettlement` has zero call sites in any app**, and nothing in
`web-app-ui` reads `dispute.proposals`. The buyer can make the offer and the seller never sees it —
walk steps 148–153 assert the seller's own case screen showing "Awaiting a response" with no amount,
no accept and no decline. C13's 48h mediation window can therefore only ever time out.

This is the same gap F-035's record and F-070's DX-29 note both name, now shown to cost a whole
feature. **It belongs to F-034** (resolution execution: replacement and mutual settlement), which
makes F-034 the highest-leverage feature remaining: it unblocks F-033's reachability, F-036 and
F-070's DX-29 together. No owner decision is needed — the routes exist and the rule is settled.

### Answered by the owner, 2026-12-05

Eight decisions, taken together. Each supersedes the parked question of the same name below.

1. **The delivery charge is SHOWN but NOT held in escrow.** The seller's quoted charge appears on the
   checkout labelled as paid to the seller separately and not protected, so the reference's line exists
   and the buyer is told the truth, but escrow still holds item price + buyer protection fee only. No
   `fees.yaml` entry, no column, no change to the funded total or the fee snapshot. This is a display and
   copy change. It answers the same question raised under F-018, F-028 and F-068.

2. **A courier sees a working set, and only once it has ACCEPTED the package.** On accept: the pickup
   address, the delivery address, a short item description, and each party's FIRST NAME. Phone numbers are
   revealed only at the pickup and the delivery step, not on the board. Before accept a company sees the
   city and the item size and nothing else. This unblocks F-066, which is otherwise complete and unusable.

3. **Inspection windows move into config, and the site follows the config.** A standard window plus named
   per-category overrides live in a config file the way fees do; the database default reads from it; and the
   marketing site, `HOME_FAQ` and the Help page are generated from the same source so they cannot drift
   again. The site's published figures — 48h standard, 24h for the named categories — are confirmed as
   intended. Until this lands the public site states a promise the platform does not encode.

4. **A funding deadline exists, and it is 24 hours.** Set when terms are agreed, shown as a countdown, and
   swept: an unfunded trade past its deadline becomes `EXPIRED` and both parties are told. Closes open gap
   **O1**. Needs `trades.funding_deadline_at`, so it takes migration slot `0063`, and no other branch may
   carry a migration while it is in flight.

5. **The default logistics company cannot be disabled or renamed from the console.** `PATCH
/admin/logistics/companies/:id` refuses with a 409 when the target is the `isDefault` company. Park is
   pinned first on every seller's ship step, so one operator with `logistics.manage` could otherwise take
   Komtru's own hub network out of the product in a single click, with no reason recorded and no second
   approver.

6. **The rating scale stays five stars; the REFERENCE changes, not the platform.** Three buckets would need
   an invented mapping, and a “Mixed” stored as 3 would read back as three-of-five beside other people's
   genuine 4s — quietly changing what every existing rating means. Closes the first of F-038's three
   deviations.

7. **Build the two-hub Park journey now.** A Park trade is not restricted to one hub: the ship step gains an
   origin hub and a parcel moves source hub → in transit → destination hub, which is the journey F-061's
   receipt leg and the parcel state machine were already built for. This makes
   `AT_DESTINATION_HUB` reachable instead of dead, and makes cross-city Park — the point of a motor-park
   network — real. It is new feature work, not a fix.

8. **The payment provider is given the payer's own email address.** **Correction recorded on the day: this
   is ALREADY what the platform does** — `charge.service.ts:200` reads `buyerEmail(db, input.userId)` and
   sends the signed-in buyer's own address, and it refuses to charge an account that has none. There is no
   placeholder anywhere in the live path. The question was only ever about TEST personas, whose
   `@komtru.invalid` addresses Paystack rejects outright (`.example` and `.test` too, confirmed by curl).
   So: a test persona that must pay carries an address that genuinely belongs to its account, rather than a
   per-call override that diverges from it. **Consequence to keep in view:** staging sends real email
   (`MAILJET_SANDBOX=false`), so any deliverable address on a staging persona will really be emailed, and
   `assertSafeRecipient` must be widened deliberately rather than by accident.

- **Paystack refuses `@komtru.invalid` as a payer address, so no staging run can ever fund a trade until the buyer persona's address changes.** Confirmed by curl: `.invalid`, `.example` and `.test` are all rejected as "not a valid email". The local walk pays as `staging-check-buyer@example.com` through a new `localEmail` on the persona; the staging registry was left untouched, because changing it touches the "nobody real is messaged" rule that `assertSafeRecipient` enforces. `example.com` is IANA-reserved and reaches nobody, so it is probably the right answer — but it is a change to a safety rule and therefore yours.

- **F-038, three deviations from the reference, none of them guessable.** The feature is built and reachable; these are design calls.
  - **The rating control is five stars; the reference draws Positive / Mixed / Negative.** T-102 stores a `smallint` constrained 1-5, the rate endpoint takes `stars`, and F-016's shipped Trust Passport already draws stars from live data. Three buttons would have to invent a mapping, and a "Mixed" stored as 3 would read back as three-of-five beside other people's genuine 4s. Shipped as the reference's segmented row with words under the stars (Bad/Poor/Mixed/Good/Great). **Recommendation: the reference changes, not the scale** — changing the scale now would rewrite what existing ratings mean. Both the reviewer and I reached this independently.
  - **SR1's "What specifically went well?" tags are not built.** There is no column and no contract field for them, and T-127 says build no backend. Folding them into the free-text comment would put words in the seller's mouth. Say if they should exist, and they become a schema change.
  - **The reference promises "can't be edited after 24 hours"; the platform has no edit route at all**, for a rating or a response, and a grace period is a rule nobody has set. The screens say honestly that a posted review cannot be changed. This one is the reference being wrong rather than the build.
- **Should the rating invitation also be emailed?** It ships in-app and push only, following `tradeCatalogue.ts`'s rule that email is for where money moved or a clock is about to run — and with `MAILJET_SANDBOX=false`, an email on every completed trade felt like your call rather than a side effect. It is one block of copy if you want it.

- **An identity-verified seller persona. This is now the single highest-leverage unblock on the board: it gates F-024, F-031's IE-03, F-082's per-day limit, F-083's sell-side filter and F-035's whole `stage` half.** Funding is refused until the seller is `IDENTITY_VERIFIED` (design §6.3; Q12 answered "yes, to protect payouts"), and the provisioner pins every persona at `CONTACT_VERIFIED`. **Relaxing the rule is not on the table — it is already your settled answer.** So the fixture has to meet the gate instead: level 2 needs a verified NIN or BVN _and_ a passed liveness check. The NIN half is drivable on staging; the liveness half is not, because VF1's selfie step is the Youverify browser SDK opening a real camera with **no file input, deliberately** (F-045), and staging has a real liveness provider configured. The ask is therefore to seal a passed liveness onto the seller persona, or pin its `verification_level` outright, and declare it in the registry row — the same bargain the provisioner already makes about passwords and handles, but about **money** this time, which is why it is yours. It also needs shell access to the staging host, which was refused in this session and which I have not worked around.
- **Should F-024 still read `Done`?** My recommendation is no. Nobody has ever funded a trade on a deployed Komtru, no provider checkout has ever been issued, and for a money feature "unproven" is the material fact. Against that: the walk shows no defect, the refusal it hit is correct behaviour, and downgrading moves the headline from 33 to 32. The status vocabulary has no "staging check failed" value — adding one is a deliberate edit to a test-guarded list (`scripts/test/progress-tickets.test.ts`) — so I left `Done` in place with the full finding recorded against it rather than make that call unilaterally.
- **Should the platform warn before two people author an agreement it cannot fund?** It knows the seller's verification level at proposal time, yet the refusal arrives at the buyer's last press, phrased about somebody else, with no way forward. Should the buyer be told earlier, and should the seller be told anything at all?

- **F-066: what may a third-party courier be shown of a buyer and a seller? This is the one question that decides whether the feature is usable in the real world.** A package carries the trade code, the company, the stage and the timestamps — **no address, no item, and no party's name or contact.** m2 §5b lists the endpoints and says nothing about their payload, and inventing one would hand a partner's whole roster the home addresses of people who never agreed to that. So the pipeline is built, tested and shippable, and **a courier still cannot work a package from the portal, because it is never told where to go.** The answer is a payload decision (which fields, to whom, and whether a pickup address appears only after the company accepts), and it is a schema change on both sides once made.
- **Should the console be able to disable Park?** Park is the one `isDefault: true` logistics company and the ship step pins it first (design §7.1). `PATCH /admin/logistics/companies/:id` has no `isDefault` guard, so one operator with `logistics.manage` can take Komtru's own hub network off every seller's ship step in a click, with no reason recorded and no second approver. Shipped as the backend allows, with an advisory naming what Park is. Should the backend refuse it, should it need a second person, or is one click right?
- **Should a company rename or a disable record a human reason?** `updateLogisticsCompany`'s body is `z.strictObject({name?, status?})`, so neither reaches the Trust Trail with a reason — unlike every other TrustOps lifecycle action (suspend a hub, decide an application). No reason box was drawn, because a field the platform silently drops is worse than none.

- **F-062: is same-city Park the intended MVP, or should a Park trade be able to cross cities?** The ship step accepts an optional origin hub, waybill, carrier, driver phone and plate, and the backend stores and tests all of them — but X2 sends only `destinationHubId`, so every Park trade the product can create is a **one-hub journey**: the seller carries the item to the collection hub themselves. That leaves `IN_TRANSIT`, the dispatch step and the entire destination-receipt leg F-061 built unreachable from the app, and a Lagos seller shipping to a Jos buyer would have to travel to Jos. The UI Living Master draws no two-hub X2, so this is a design gap rather than an oversight, and the backend is already waiting for it. Not a money rule and nothing is blocked: F-063 can proceed either way.

- **F-060, two staging-check questions that together decide whether Park onboarding can ever be proven end to end.** The applicant half passes 61/61 on staging; the TrustOps half cannot be reached at all.
  - **May the staging-check staff persona hold `PARK_OPERATIONS`?** The console gates Park reads on `park.view` and every decision on `park.manage`, and both are held only by `SUPER_ADMIN`, `OPERATIONS_ADMIN` and `PARK_OPERATIONS` (verified in `identity/domain/rbac/catalog.ts`). The persona holds `DISPUTE_REVIEWER` and `FRAUD_ANALYST`, so OP-07 draws "Park applications are not part of your role". The grant is one line in `tools/staging-check/src/personas.ts` plus a re-run of the provisioner on the staging host, and the role carries `requiresDualApproval: false`, so a fixture grant breaks no dual-control rule. Granting it widens what a staging-check session could do on the console if that password ever leaked; refusing it means F-060, F-061 and the rest of the Park chain can never have their staff half proven by a walk.
  - **May a persona be raised to `IDENTITY_VERIFIED` as a fixture?** Even with the role, activation is refused: `unresolvedChecks` pushes an `IDENTITY` check while `users.verification_level` is below 2, and the provisioner pins every persona at `CONTACT_VERIFIED` (1). The honest alternative is a real NIN/BVN plus a selfie against the national record, which no fixture can fake and no walk can drive. Writing level 2 straight into the row would make the check assert a verification that never happened — which is why this is yours and not mine.
  - **Neither was done in this run**, and no persona or allowlist was touched: `personas.ts` and `targets.ts` are byte-identical to before the merge. The agent that found this was refused shell access to the staging host by the permission classifier and did not work around it.

- **F-061, two Park custody questions. Neither is a money rule; neither blocks F-062.**
  - **May a park agent be told who will collect the parcel, and in what form?** T-171's acceptance criterion says "the arrival leg shows who will collect", and it is **not met**. It is not a technical blocker — the buyer is reachable through a port with no schema change — but three things are undecided. There is no "collector" in the schema at all, so treating the buyer as the collector is an assumption about the handover rule. Nothing authorises disclosing KYC-derived names to a `LOGISTICS` session, and it is undefined whether this would be a full name, a first name or a masked phone. Most of all, **a name beside a PIN prompt changes what the handover runs on**: the PIN is the authorisation, and an agent who reads "Chidi Okeke" on screen may hand over to whoever says they are Chidi. Shipped showing nothing, with the PIN as the only authority. Say if the screen should name them.
  - **Which permission flag should filing a custody incident (PA10) require?** The design names none. Shipped so that **any** agent with an active assignment at the hub may file one, on the reasoning that a receive-only agent who finds a crushed box must not be unable to say so, and that blocking a report loses evidence. Putting it behind `can_inspect` is a one-line change in `FLAGS_FOR_ACTION`.

- **Inspection windows are published on the marketing site but encoded nowhere** (new 2026-11-19, from the web-site phase-2 build). The twelve public pages were ported from `Komtru website v4.2.html`, and the reference states per-category inspection times as fact: **Electronics 48 hours (up to 72), Fashion & Luxury 24 hours (up to 48)**; the clock starts on delivery, or **12 hours after arrival at a motor park**; a buyer and seller have **48 hours** to settle a reported problem directly. Nothing was guessed — these are the reference's own numbers, shipped verbatim per the "ship the documented default" rule.
  - **But no config encodes them.** `docs/specs/module-07-trade-management.md:206` has `inspection_window_hours integer NOT NULL DEFAULT 72, -- default; M17 may override per category`, and `config/fees.yaml` carries no inspection table at all. So komtru.com will publish category windows the product cannot currently honour, and 72h is the only value the schema knows.
  - **Corroborating split inside our own copy:** `src/site/faq.ts` (`HOME_FAQ`) and the Help page answer the same question — "How long do I have to check the item?" — differently. The home answer ends "and you can ask for more"; the Help answer names the 72/48 caps. Both are now live on the site.
  - **Question for the owner:** are 48h/24h the intended M17 per-category overrides, and should they move into a config file the way fees did? Until that is answered the site states a policy the backend does not implement. **Not a deploy blocker for staging; it is one for komtru.com.**

- **The seller model, as the owner settled it on 2026-11-19.** Stated here once because it now shapes several features, and three separate agents built against the wrong version of it today. **Fold this into `FEATURE_MAP.md` and the module specs at the next merge** — this log is where it was captured, not where it belongs.
  - **Every account is both a buyer and a seller.** There is no "become a seller" step, and no screen may offer one. The create-a-trade form must let the creator say whether they are the buyer or the seller in that trade (backend already supports it; see the F-040 entry).
  - **Merchant status is earned** by verifying CAC and the rest of the business documents, through Account › Verification › Merchant verification.
  - **Merchant status unlocks exactly two things:**
    1. **Trades above the per-trade cap.** The cap is per trade. A trade worth more than the cap requires the _seller_ to hold merchant status, so a buyer creating an over-cap trade against an unverified seller is blocked. Cap value and its home: see the F-040 entry.
    2. **Listing products for discovery.** Only merchants may list. Everyone else transacts one trade at a time, party to party, with no catalogue.
  - **Consequence for F-041 (List items and manage stock, deferred 2026-11-15):** merchant status is a hard precondition, not a soft one. Its `Actor: merchant` line already implied this; it is now an invariant to enforce, and the discovery surfaces (F-015, F-016) must only ever show merchant listings. Nothing is mis-built today — no listings table or module exists yet, so there is nothing currently ungated.

- **F-032, two defects found after merging, both by actually running the thing.** Neither was visible to 22 component tests, an axe pass, or a green CI.
  - **ANSWERED 2026-11-20 by the owner:** withdrawal resumes inspection with the time it had left (new `WITHDRAW_DISPUTE`, `DISPUTED → INSPECTION`, deadline = now + (old deadline − dispute opened)); a dispute opened from `SHIPPED` or `UNCONFIRMED_DELIVERY` returns the trade to that status. Needs a migration, sequenced after F-065's `0057`. The question as first asked:
  - **BLOCKING, money — a withdrawn dispute strands the trade in `DISPUTED` for ever.** `withdrawDispute` closes the case (`moveCase` plus an audit row) and never touches the trade, and `trades/domain/stateMachine.ts` has no exit from `DISPUTED` except `RESOLVE_DISPUTE → RESOLVED_REFUNDED | RESOLVED_RELEASED`. So after a withdrawal the trade can never settle, never complete, and never be disputed again, with the money still held. The integration test `allows a second dispute once the first is closed` asserts the behaviour we presumably want and is **skipped** with this reason in the file; un-skip it once decided. **What should withdrawing a dispute do to the trade — return it to `INSPECTION` (a new `WITHDRAW_DISPUTE` transition), resume the inspection window where it left off, or is withdrawal simply not allowed once a case is open?** Not guessed: it decides where held money goes.
  - **FIXED — all five dispute routes crashed in a real browser.** Each page is a server component that passed `render={(disputeId) => …}` into `WithDispute`, which is `'use client'`; React cannot serialise a function across that boundary, so `issue`, `dispute/status`, `dispute/evidence`, `dispute/withdraw` and `appeal` all threw "Functions cannot be passed directly to Client Components" before rendering anything. The whole user-facing half of F-032 was dead on arrival. Fixed on `f-032-rsc-fix` by replacing the function prop with a serialisable `screen` discriminant and a `CASE_SCREENS` map inside the client module; pages keep their `metadata` export. Verified in a real browser: Y1 and CWT-S15 now render content (10.11% and 9.80% against the reference), and the earlier scores of 12.27% and 12.49% are void because they were measured against the error card. A grep confirmed no other page in any app passes a function across that boundary.
  - **Note on the two voided scores:** a deviation percentage means nothing without knowing what was on the page. Both were recorded in good faith against a screen that had crashed.

- **F-032 report an issue and open a dispute** (on branch `f-032-disputes`, not merged; plan `2026-11-19-f-032-disputes.md`). Both layers built in one cycle: backend complete, 12 of 15 screens, 13 commits, migrations `0054_disputes_schema` and `0055_disputes_triggers` with `migration:safety` clean (56 migrations, 216 invariants, 0 errors). **Three money questions, the first one blocking:**
  - **ANSWERED 2026-11-19 — commission comes from the seller.** When a dispute splits an item, the platform's commission is taken out of the **seller's** share, not the buyer's and not pro rata. So `assertSplitSums`' three shares resolve as: buyer's awarded amount is paid whole from escrow, and commission is deducted from what remains to the seller. F-033 and F-034 are unblocked. The question was: M3 D4 says the two decision amounts sum to the escrowed total, the ledger's `assertSplitSums` wants three shares, and T-070 says no fee rule is decided in the ledger. F-032 stored and emitted M3's two amounts without guessing, which was right; the executing feature now has its rule.
  - **new:** does `total_escrow_minor` mean the item only, or the item plus the buyer-protection fee? M3 says "total escrowed amount"; the ledger holds them as two liabilities and settles against the **item**. The item is snapshotted and the column comment says so. Confirm.
  - **new:** reviewer exclusion ships **inert**. T-080 requires excluding reviewers who share a device or payout instrument with a party; identity and the ledger expose no such signal. The rule is written and fully tested in `domain/assignment.ts`, but the adapter returns empty lists. Shipping a written-but-dead conflict-of-interest rule should be a knowing decision, not a discovery.
  - **new, needs a product call:** CWT-S16, CWT-S17 and CWT-S18 ship as **honest placeholders**, not screens. They are per-item dispute views; a trade is one item, the orders module is not built and `orderId` is always null, so every number they would draw ("Item 2 / 2", "Confirmed · released" per item) is a financial claim nothing can back. Each says multi-item orders are not in the app yet and offers the whole-trade report instead. Agree, or build them against F-080?
  - **new:** four different reason vocabularies exist across C7, DI-01, CWT-S14 and CWT-S17. DI-01's was made canonical. Two of its options ("Arrived damaged", "Not as described") file under one category because M3 has no damage category.
  - **new:** Seller-8's reference nudge copy was **not** shipped as written — "Buyers who receive a clear, evidence-backed response within a few hours are far more likely to accept a reshipment" is an unbacked statistical claim. T-197 shows this class of copy being rewritten before.
  - **note, not a question:** `noDisputes` in `trades/services/inspectionPorts.ts` now reads real cases, so inspection and auto-release correctly stop for an open dispute. Three invariants are enforced in Postgres rather than a service: one active case per trade, one open mediation offer per party, and a BEFORE INSERT trigger refusing decisions that do not sum to escrow.
  - **still owed:** `pnpm visual-check` not run (needs a canned platform stand-in that does not exist in the repo); deviation records written at `docs/ui-review/T-120/README.md` and `T-196/README.md` with the pixel pass marked "Not yet assessed" rather than invented. 19 integration tests written and confirmed skipped, unexecuted by instruction.
  - **merge watch:** `packages/ui-kit` gains `TextArea` (+57 lines, purely additive, nothing existing modified) because the reference draws `.m-textarea` on five F-032 screens and ui-kit had no multiline control. Workspace files touched: `states/Ending.tsx`, `workspace-state.ts`, `workspace-copy.ts` — check against `f-068-f-072-propose-fund`, which modified `TradeScreen.tsx` next door.

- **F-040 seller certification UI, T-121** (on branch `f-040-seller-onboarding`, not merged; plan `2026-11-19-f-040-seller-onboarding.md`). All 7 frontend screens built (SO1–SO5, M2, BVR1), 11 commits, whole-repo turbo 40/40 and prettier clean, every screen suite ending in an axe check. Two things stop it being Done, and three need a decision:
  - **ANSWERED 2026-11-19, and it re-scopes the feature. There is no such thing as "becoming a seller."** Every account is already both buyer and seller. What a verified business gains is **merchant** status, earned by verifying CAC and the rest; an unverified default seller can sell but is **capped on how much they can transact** until they become a merchant. Consequences:
    - The entry point is the **Verifications tab of the account** (M2, already built) — not a new Account row, not a Shop tab, and not a "Become a Seller" call to action anywhere.
    - SO1–SO5's framing and copy are wrong as built. They are the **merchant verification** flow, not a seller signup. SO5's "your shop is live" and the "Become a Seller" headings need rewriting to match.
    - **New work this implies, not in F-040:** (a) a transaction cap on unverified sellers, lifted by merchant status — a money rule, see the open question below; (b) the create-a-trade form needs a control letting the creator choose whether they are the **seller or the buyer** in that trade, which today it assumes.
    - **(b) is frontend-only — the backend already supports it, checked 2026-11-19.** `createProposal` in `apps/backend-api/src/modules/trades/services/proposal.service.ts` already takes `input.role` of `'BUYER' | 'SELLER'`, writes `initiatorRole`, and assigns `buyerUserId` or `sellerUserId` from it, with a `refuseMerchantBuyer` guard on the buyer path. The UI is what assumes: `apps/web-app-ui/src/trade/create/BuyerStart.tsx:209` hardcodes `role: 'BUYER'` at creation. (`CompleteRequest.tsx` sends `'SELLER'`, but that is the seller _completing_ a buyer's request, not initiating one.) So this is a create-flow UI ticket, not a backend one. **Do it after `f-068-f-072-propose-fund` merges** — that branch reworked the same create screens and would conflict.
    - **ANSWERED 2026-11-19 — the cap is PER TRADE.** To service a trade worth more than the cap you must hold merchant status. A buyer creating a trade naming an unverified seller, for an amount over the cap, is **blocked** — so the check is on the seller's merchant status at proposal time, on both creation paths, not only when the seller initiates. The owner asked for the value to live somewhere easily updatable, anticipating a TrustOps tool for managing caps and limits.
    - **Where it belongs, checked 2026-11-19: the existing `config` settings table, not `config/fees.yaml`.** `apps/backend-api/src/modules/config/domain/settings.ts` is a typed, bounded, runtime-editable settings store (`SEED_SETTINGS`, `validateSettingValue`, INTEGER with inclusive `min`/`max`), and it already has a `trades` namespace holding exactly this shape of value (`payment_deadline_hours`, `delivery_deadline_days`). `fees.yaml` is the wrong home: it is versioned-and-deployed by design, and a cap is a limit, not a price.
    - **The TrustOps tool the owner anticipates already has its backend.** `config/http/admin.routes.ts` exposes `GET/PUT /admin/config/settings/:namespace` under STAFF scope with `config.view` and `config.manage` already in the RBAC catalogue (T-037), plus a change log. Managing caps and limits needs a _screen_, not a new service.
    - **Naming trap for whoever implements it.** `looksLikeFee()` in that same file deliberately refuses any setting whose name reads as a fee, commission or cut, to stop a fee being typed into an admin screen and bypassing §6.5. It matches the substring `kobo`, so a key like `..._kobo` would be **rejected at seed time**. Name it with the `_minor` suffix the rest of the codebase uses, e.g. `trades.unverified_seller_max_trade_amount_minor`. A cap is not a fee and otherwise passes the guard cleanly.
    - **Sequencing:** enforcement belongs in `createProposal` (`trades/services/proposal.service.ts`), which already knows `input.role` and both party ids. Do it after `f-032-disputes` merges — that branch also touches the trades module.
  - **REFRAMED 2026-11-19 to match the owner's model** (3 further commits, `0257fb5a`, `bcee4848`, `6eb68e61`). "Become a Seller" is gone from every screen. Routes moved from `/sell/*` and `/shop/verification` to `/account/verification/merchant/*` — neither old path had ever shipped, so no redirects were needed. The entry point is now Account › Verification › "Merchant verification", with a path in from every state: not started, draft (resumes at the first unfinished step), changes requested (each change links to its step), rejected (BVR1 → SO3, a fresh draft since REJECTED is terminal), approved (→ SO5). SO5 is "You're a verified merchant", not "your shop is live". **This closes the no-entry-point blocker.** `rules.ts` turned out to be keyed on application status rather than on any "is a seller" flag, so the wrong model lived almost entirely in copy — only the BVR1 "Trade as an individual seller / Unaffected" row encoded it structurally. The reference's wording was overridden in six places, each recorded in `docs/ui-review/T-121/*.md`.
  - **Doc drift the orchestrator must fix at merge:** `docs/tickets/13-web-app-ui.md` T-121 and the `#### F-040` entry in `FEATURE_MAP.md` still say "Become a Seller (SO1–SO5)" and name the old routes, and the plan `2026-11-19-f-040-seller-onboarding.md` still shows `/sell/*`. The agent correctly left all three alone rather than editing shared ticket docs from a branch.
  - **new:** the reframed copy states that a default seller's transacted amount is limited until the business is verified, **without a figure**, since the cap is answered (per trade) but its value is not. Confirm the wording before the cap ships.
  - **new:** while an application is in review the backend 409s on every edit, so M2 offers only "Contact support". Should there be a read-only view of what was submitted?
  - **new:** is the Verifications-list row the right entry, or should M2 _be_ the Verifications tab itself?
  - **new, cosmetic:** the step counter still reads "n / 5" as the reference draws it, though the flow is four steps plus an outcome.
  - **blocking the epic 13 bar — the visual check did not run.** Every route sits behind a sealed session and the data-backed screens need the platform API, which needs the backend infra this agent was told not to start. Deviation lists exist at `docs/ui-review/T-121/*.md`, each marked "visual check not run"; pixel comparison and heat maps are outstanding. Same gap as F-068/F-072 this round.
  - **still open: the bank name-match.** T-055's criterion remains unmet, so no match runs at submit. SO4 keeps the reference banner "Must match your verified name…" verbatim, but nothing checks it; the resolved account name is shown so the seller can see it themselves. Needs the sign-off the T-055 note in `docs/tickets/06-merchant-search.md` asks for.
  - **new:** confirm the reference deviations are acceptable. The backend requires fields the reference does not draw (registered address, state, city on SO1; status report or memorandum and director ID on SO3 — submit 422s without them), the SO1 phone field is undrawn because the application has no phone to save it to, CAC is mandatory with "Skip for now" removed, and SO3/SO4's primary actions are renamed because submit needs the payout account first.
  - **new:** rejection is terminal on the backend, so BVR1's "Resubmit CAC details" starts a fresh application and the seller re-uploads every document. Is that the intended cost of a rejection?
  - **new:** no route guard on SO1–SO3 once an application is in review or approved; the backend 409s on a save. Redirect, or leave it?
  - **merge watch:** one shared line, `export * from './merchant.js';` in `packages/api-client/src/react/index.ts`. Nothing else outside `src/sell`.

- **F-068 / F-072 desktop and tablet propose, agree and fund** (on branch `f-068-f-072-propose-fund`, not merged; plan `2026-11-19-f-068-f-072-propose-fund.md`). Built as one responsive pass because the screen index pairs DX-10/TX-07, DX-10B/TX-07B and DX-15/TX-10 as the same screen at two widths. 8 of 20 screens built, none visually checked. Three backend gaps block specific screens:
  - **O2 again, found independently.** DX-13's "Your proposal" column cannot be drawn because superseded terms versions' amounts and specs are on no route. This is the same gap F-023 logged as O2 — a second feature has now hit it. A `GET /trades/:id/terms/versions` would close both.
  - **new:** DX-12's "Buyer evidence" panel needs the counterparty's completed-trade count, fulfilment rate and disputes. `TradeView` carries only display name and handle. Should it carry counterparty trust facts, and is showing them to the other party the right call?
  - **new:** a proposal has no linked listing, so DX-12's "Your listing" comparison column has nothing to compare against. Does a proposal need a listing reference?
  - **new:** the reference copy differs from the shipped mobile copy in several places ("Review and send to buyer", "Accept proposal — confirm these terms as written", the stage names). The agent kept the mobile copy so existing suites stayed green. A copy pass against the reference needs the owner's call on which wins.
  - **not done, not blocked:** DX-13, DX-14/TX-09, DX-16, DX-17, TX-01, TX-05, TX-06. DX-14/TX-09 was left because `AwaitingFundingBody` sits in `src/trade/workspace`, owned by the parallel F-032 agent this round. TX-06's seller profile lives in `app/passport`, outside the feature's area.
  - **merge watch:** `src/trade/TradeScreen.tsx` wraps `AnswerProposal` in `ProposeWorkspace`; check it against the F-032 branch with `git merge-tree` before merging either.

- **F-044 account basics and system states** (merged 2026-11-17; plan `2026-11-17-f-044-account-basics.md`). Reviewed with no must-fix items. Four questions, none blocking; the reviewer's answer to each was "not yet, and that is fine", because each needs backend that does not exist:
  - **new:** should the backend add a minimum client version and emit 426 with problem code `UPGRADE_REQUIRED`? **SP-M15 is built and wired but can never fire until it does**, and is labelled NOT LIVE in `docs/ui-review/T-204/SP-M15.md`.
  - **new:** should there be a real incident feed behind SP-M14 (message, cause, affected trades)? Today it only reports whether the platform answered. Build one only when ops will publish incident text.
  - **new:** SP-M17 and SP-M19 offer no "Contact support" to a signed-out person, which needs SP-M06 / T-129. Recovery and the account's support reference are offered where they can be.
  - **new:** should Statements add "Trades and payments" or a PDF? Both need backend first — there is no route listing a buyer's payments, and no server-side statement service. CSV over payouts and refunds for now.
  - **tracked follow-ups, not blocking:** the 503 strip flaps when unrelated queries succeed; SP-M16 misses a cold return with a lapsed cookie (middleware cannot tell expired from never-signed-in, though it could tell "cookie present but unreadable"); an inactive saved city blocks unrelated edits to that address; `/status` shows loading rather than the offline hero if the device drops after load; the trade action screens keep their own 404 panel instead of SP-M19.
  - **note:** commit `f405a97` is titled `docs(ui-review)` but carries the `SystemHero` code change. Not rewritten, recorded here.

- **F-045 phone-number change** (merged 2026-11-17; plan `2026-11-17-f-045-account-security.md`). SP-M05 had no backend, so the owner asked for one and F-045 grew a three-step change-number flow. Two opus security reviews reproduced three real defects against a live database; all are fixed and re-verified. Decisions taken and still open:
  - **answered:** starting a change requires step-up, satisfied by **any** active factor (the owner declined "strongest factor", so an account holding TOTP can still move its number with an SMS code).
  - **answered:** SMS second factors are **revoked, not moved**, on a change; if that leaves no second factor the backup-code sheet is revoked too.
  - **answered:** the chained-alarm redirect is closed with a **15-minute cooldown** after a completed change, not by pinning the notice to the retired row id. The reviewer called the pinned id the architecturally correct fix; the cooldown was chosen as cheaper and needs no migration. If back-to-back changes ever become a legitimate need, this is the thing to revisit.
  - **declined:** revoking other sessions on a number change, which `password.service.ts` already does for a password change. Logged deliberately so it is not read as an oversight.
  - **new:** no middleware redirects a suspended or locked account to AS1/AS2, so those screens are reachable only by link. Should a feature add the redirect?
  - **new:** there is no UI to add an SMS second factor once TOTP is on (`useEnrolSms`/`useActivateSms` exist and are unused). Accepted scope cut — should a feature add it?
  - **new:** `/me` returns no phone number and no password-changed date, so SP-M05 cannot prefill the current number and SP-M04 has no Password row. Should `/me` carry them?

- **F-023 / F-028 / F-029 workspace screens** (all merged 2026-11-13; plans `2026-11-13-f-023-workspace-terms.md`, `-f-028-workspace-delivery.md`, `-f-029-proof-media.md`). Built by a second session alongside the manager's own F-037 run. Four questions, none blocking; every gap is drawn as a documented deviation:
  - **new:** **no party-facing call attaches an uploaded file to a trade or case by event category.** `/files/upload-url` and finalize exist but link nothing to a trade, and the `cases.ts` endpoints are STAFF-scoped. So F-028's CWT-S13 evidence submit is a seam ("Not in the app yet", no picker), and S12's Delivery and Inspection groups read "No files recorded". A reviewer confirmed the gap independently. Should a backend ticket add that call, plus a media-list read by event? **Answered 2026-11-17: yes, and shipped the same day.** The owner's shape is upload first through the existing Cloudinary-backed files endpoint (`/files/upload-url` → direct upload → `/files/:id/finalize`), then attach the resulting file to the evidence. `POST /trades/:id/evidence` and `GET /trades/:id/evidence` now do that over the append-only `trade_evidence_media` table (migration 0051), with the counterparty grant inside the attach transaction. **F-028 is Done.** Three further owner answers taken in the same pass: dispatch is seller-only and inspection buyer-only (deviates from the reference's "Both"); issue evidence attaches to the trade, and a later case link must use a new link table, never an UPDATE; a finished trade stays closed to new evidence. Video was dropped from CWT-S13 because `ALLOWED_CONTENT_TYPES` has no video type — widening it is its own feature.
  - **new:** **no funding deadline on the trade.** `tradeViewSchema` carries no expiry, the `trades` table has no `funding_deadline_at`, and nothing sweeps `PENDING_PAYMENT` to `EXPIRED` (the only `EXPIRE` caller returns early unless the status is PENDING_COUNTERPARTY). So F-023's TW-01 draws no countdown and no "six hours" copy, and **EX-01 is built, tested and unreachable** — every EXPIRED trade has `acceptedAt === null`, so `TradeScreen` always takes the `Closed` branch. Should a feature add the deadline and the sweep? (O1)
  - **new:** **no versions read.** `trade_terms_versions` holds `versionNumber`, `proposedByUserId` and `itemAmountMinor`, but every read is single-row by `currentTermsVersionId` and no route lists them. CWT-S02 now draws who proposed each version and when, from `GET /trades/:id/activity`; **earlier versions' amounts stay hidden.** Should a `GET /trades/:id/versions` exist? (O2)
  - **new:** **should the buyer see the seller's proof media before the item ships?** This is an access-control decision, so nothing was changed. The buyer **already holds the file grants** — `grantProofToBuyer` runs after send and counter, not only on acceptance — but no read lists the file ids: `TradeView` carries only `proofMediaCount`, and `getInspection` returns `sellerProof.media` empty until `EVIDENCE_VISIBLE`, which starts at SHIPPED. So F-029's PM-5 shows a count and an explanation instead of the media. Either expose the ids on `TradeView` or relax the gate for the buyer; the component renders them as soon as a read exists.
  - **answered from the docs, not asked:** no wallet payment method on CWT-S03 — F-025 is deferred and Q3's default is a disabled flag with no wallet ledger.
  - **defaults taken:** F-028 renders the self-arranged delivery path only (Park/F-062 deferred), its S08 checklist is advisory rather than a gate, and F-029's PM-1–PM-4 are steps inside the send/accept/counter flows rather than routes, because the platform attaches proof only at those points.
- **F-037 viewer seam defaults** (merged 2026-11-13; listed in `docs/superpowers/plans/2026-11-13-f-037-viewer-seam.md`):
  - **new:** "has sold" means being the seller on a COMPLETED, SETTLED or RESOLVED_RELEASED trade. Funded, in-flight and refunded sales do not count. Is that the right line?
  - **new:** the viewer's facts are only as fresh as the last token refresh. A seller whose first sale has just completed sees Payouts after the next refresh, not at once. Is that acceptable?
  - **new:** `certifiedMerchant` is now real, so a certified merchant's shell is locked to Sell (design §6.3). `parkAgent` stays `none` until T-091.
- **F-030 / T-066 / T-075 refund and cancellation defaults** (on branch `f-030-cancel-refund`, not merged; listed in `docs/superpowers/plans/2026-11-11-f-030-refunds-backend.md`):
  - **new:** the reference screen's 12-hour auto-approve of a cancellation request is in no spec, so it is not built. Should it be?
  - **new:** "Contest" is a plain decline, with no TrustOps hold. A declined request cannot be asked again.
  - **new, safe defaults:** a failed refund returns the money to escrow, with no automatic or admin retry yet. A refund call that fails or gets no answer is never re-sent; after 1 hour with no webhook it goes to review, and one still pending after 7 days goes to review. If the trade's fee terms say the fee is not refundable, the fee is booked as revenue when the refund is decided. A hold blocks cancel and refund. The platform absorbs Paystack's refund processing fee.
- **F-030 refunds backend, review-fix questions** (merged 2026-11-12):
  - **new:** a hold placed after a refund is decided keeps the refund unsent until the hold is lifted (safest default). Should a fraud or compliance hold block a refund that is already decided?
  - **new:** a trade with a requested refund whose books don't match its snapshot is retried every 5 minutes and logs an error each time. Should it back off, or open a case (T-076)?
  - **new:** how should a failed refund be recovered: a new refund against the same charge, or a manual payout to the buyer? (deferred to T-076)
  - **new:** T-074's release has no re-drive after a hold is lifted. The fix covered refunds only.
- **F-019 / T-193 seller-starts defaults** (merged 2026-11-12; listed in `docs/superpowers/plans/2026-11-12-f-019-seller-starts.md`): no listings exist, so the seller types the item name and price. The buyer's address on file is not shown on CT-S1. The delivery charge and partner work as in F-018. Park is "Coming soon" for the buyer.
- **F-018 / T-192 create-a-trade defaults** (merged 2026-11-11; listed in `docs/superpowers/plans/2026-11-11-f-018-create-trade.md`):
  - **new:** a buyer's request stores required item fields as "Seller to confirm" until the seller completes it. Funding and accept are blocked while any remain. Should the platform accept a proposal with the item spec left open?
  - **new:** the delivery charge is held in the item spec, shown as "paid to the seller outside Komtru protection", and is not in the funded total or the fee snapshot. Should it be?
  - **new:** there is no delivery-partner catalogue, so the seller types the partner and the charge. Which partners are approved, and at what cost?
  - **new:** the item category is found by keyword match, with a picker as the fallback. Should the platform detect it?
  - E2E is waived for T-192 because the repo has no end-to-end harness (F-076).

- **F-013 / T-112 onboarding defaults** (merged 2026-11-11; listed in `docs/superpowers/plans/2026-11-11-f-013-onboarding.md`):
  - **new:** the backend sends push through FCM, but the repo has no Firebase web config, SDK or messaging worker. OB4 asks for browser permission and registers no device until a web token source is added. Should a feature add Firebase web push?
  - **new, defaults:** returning users on a new device do not see the walkthrough; Skip on OB1–OB3 also skips the notification ask; there is no replay link in Account; OB5 greets by the first name typed at sign-up (no profile read exists).
- **F-037 / T-124 payouts UI** (merged to `main` 2026-11-11; listed in `docs/superpowers/plans/2026-11-11-f-037-payouts-ui.md`):
  - **new:** the Payouts row in Account shows only when `viewer.hasSold` is true, but `resolveViewer` still returns the anonymous viewer, so nothing links to `/account/payouts` yet. The UI is now merged (2026-11-11), but F-037 stays `Backend done, UI outstanding` until this is answered. Should a feature fill the viewer seam before F-037 counts as Done? **Answered 2026-11-12: yes.** Fill the viewer seam (`resolveViewer` returns the signed-in viewer, including `hasSold`) as the closing work of F-037, which is in-flight work: resume it first. F-037 is Done once a seller can reach `/account/payouts` from Account.
  - **new:** should PR1 offer "Download receipt (PDF)"? It needs a backend route, which does not exist yet.
  - **new:** AB5 makes no arrival-time promise (the reference's "within 2 hours, always within 24" was dropped). Should it promise one, and from what source?
- **F-037 / T-073 payout defaults** (merged to `main` 2026-11-11; listed in `docs/superpowers/plans/2026-11-11-f-037-payouts-backend.md`):
  - **new:** T-051 says a fuzzy name match "is not a pass", but decision 3 accepts it for a payout account. Decision 3 was kept. Should a fuzzy match hold the account for a person instead?
  - **new, safe defaults:** a payout to an account no longer verified, or one under a hold, is returned to the balance before any send. A transfer still not final after 24h goes to NEEDS_REVIEW. A mismatched verify (reference, amount, currency or transfer code) goes to NEEDS_REVIEW and nothing posts. A succeeded payout later verified as failed is only logged. A failed sweep payout keeps that day's sweep key, so its money goes out on the next due sweep. Payouts are NGN only;
  - the payout fee is credited to `PLATFORM_FEE_REVENUE`;
  - a failed payout returns the payout fee too;
  - the name-match rule for casual (non-business) sellers is open, because T-051 only matches business names;
  - an instant payout whose balance no longer covers it is skipped, never partially paid;
  - the scheduled sweep runs at 09:00 Lagos time;
  - there is no minimum or maximum payout;
  - a hold found just before the transfer goes out cancels the payout.
- **F-027 defaults** (merged 2026-11-11):
  - BEI1 asks for more inspection time during inspection, as the backend built it, not with the proposal as the reference draws it. The choices are 12 h, 24 h or one more window.
  - BEI2 has accept and decline only, with no counter.
  - The Z5 release amount is the item amount.
  - The DE1 date is a datetime field, capped by the platform.
  - DE3 has no refund button, because the platform refunds on its own (F-030).
- **F-026 defaults** (merged 2026-11-11): Seller-3's optional courier/tracking/photo form is replaced by X2's four required fields (waybill, receipt photo, driver phone, plate), because the backend requires them; AC8 reuses `TradeRow`; `/orders` now shows AC8 in place of the DX-18 placeholder (T-209 may revisit).
- **T-049 trade-standard seed values** (placeholders): a 48h inspection window and 7-day delivery
  for both categories. Electronics requires 4 photos plus a video; Fashion 3 photos and no video.
  A buyer may extend the window by up to 48h more, configurable up to 336h.
- **T-038 staff invitations:**
  - Only a SUPER_ADMIN may invite.
  - The invite token is shown once and has to be sent by hand until a notification template
    exists. Should T-038 add email delivery?
  - "Binds on verification" is record-only: the invitee still needs MFA and an explicit accept.
- **T-048 configuration defaults** (listed in `docs/superpowers/plans/2026-11-06-t-048-config.md`):
  - `trades.payment_deadline_hours = 24`;
  - `trades.delivery_deadline_days = 7`;
  - `config.manage` is SUPER_ADMIN only, so OPERATIONS_ADMIN can read settings but not change them.
- **T-037 access-control defaults.** Each was applied deny-by-default and listed under "Owner
  decisions pending" in `docs/superpowers/plans/2026-11-06-t-037-rbac-staff-admin.md`:
  - the holders of the risk, park, cases, config, compliance, analytics, growth and moderation
    permissions;
  - `moderation.act` removed from SUPPORT_LEAD;
  - `trade.dispute_escalate` removed from DISPUTE_REVIEWER;
  - `payout.retry` and `reconciliation.resolve` made two-person;
  - staff without an MFA factor cannot be granted a role;
  - an MFA reset needs an evidence reference, such as a ticket or call id;
  - only a SUPER_ADMIN may act on another staff member;
  - every refund is two-step until a "large refund" threshold is set;
  - the two initial SUPER_ADMINs are created with `pnpm db:bootstrap-super-admins`.
- ~~Mobile Buy/Sell switch (T-191).~~ Answered 2026-11-06: use the same Buy/Sell switch as desktop,
  in the mobile header, not Y2's role list.
- **Q16, the T-046 city seed.** It is merged with a default list: 37 states and 129 cities (the 37 capitals plus 92 commercial
  cities) in `apps/backend-api/src/modules/geo/seed/nigeria-locations.seed.ts`. Review the list. Staff can also add,
  rename or deactivate cities later through `/admin/geo`. `geo.manage` is held by SUPER_ADMIN and OPERATIONS_ADMIN.
- **T-061 proposal-flow defaults** (merged 2026-11-07; listed in `docs/superpowers/plans/2026-11-07-t-061-proposal-flow.md`):
  - seller proof media is stored as `PRIVATE_CASE` files with the buyer granted access, because files has
    no trade-proof category;
  - a proof file is accepted only if it is unused elsewhere, and a trade holds at most 20 proof files;
  - the buyer's proof access is revoked when a trade is declined, cancelled or expires unfunded;
  - either party may cancel before funding, and the initiator may cancel before the counterparty binds;
  - a certified merchant who asks to be the BUYER is refused (403 `MERCHANT_CANNOT_BUY`), not silently
    switched to SELLER.
- **T-072 funding: blocks merge.** Where does the buyer protection fee sit between funding and release? The AC
  says "fee liability", but the chart of accounts has no fee-liability account. Default built: a second credit
  line on the trade's escrow liability account (isolated in `fundingJournalLines`). A separate account needs a
  new enum value and a migration that rewrites account keys. The branch `t-072-funding` is reviewed, fixed and
  green, waiting on this answer. Other money defaults in `docs/superpowers/plans/2026-11-07-t-072-funding.md`:
  - under-, over- or reversed payment, or money on a closed attempt or a trade no longer awaiting payment, is
    held in full for manual review (no auto-refund);
  - reference `fund-<uuid>`; a buyer with no email gets 422;
  - a checkout Paystack never saw can be replaced after 30 minutes, a declined card after 10, an abandoned
    one at once; at most 10 attempts per trade, 1 minute apart;
  - whether attempt expiry should tie to `trades.payment_deadline_hours` (a trade-side deadline job);
  - stock reservation (T-056) consumes `ledger.payment.escrow_funded`.
- **T-041 avatar defaults** (merged 2026-11-09; listed in `docs/superpowers/plans/2026-11-09-t-041-avatars.md`):
  - replacing or removing an avatar tombstones the old file; provider images are JPEG, PNG or WebP only, checked
    by magic bytes, at most 5 MiB, https only; 10 writes a minute per user and IP;
  - **party-lookup timing:** a party card for a user with an avatar costs 1–2 more queries than a miss, because
    signing reads the file record. That is a small "has an avatar" timing signal under §17. Is it acceptable, or
    should files get a purely local signer for PUBLIC files?
  - provider import returns SKIPPED until T-034 wires `fetchImage` and `ingest`. The contract they must pass is
    in `apps/backend-api/test/support/fetch-image-contract.ts`.
- **T-052 KYC review defaults** (not merged; the branch still needs its fixer; listed in
  `docs/superpowers/plans/2026-11-09-t-052-kyc-review-queue.md` on `t-052-kyc-review-queue`):
  - clearing a duplicate flag needs a dual-approved `VERIFICATION_OVERRIDE`; confirming needs only
    `duplicate_flag.resolve`. A release drops the first account to level 1 (NIN/BVN) or level 2 (CAC);
  - a level override grants only level 2 or 3, never 4, and revokes to level 1 at the lowest;
  - the repeated-rejection event fires when a user's rejections in a rolling 30 days, across all types, reach
    exactly 2;
  - approving a FUZZY bank match approves the request but doesn't grant level 3;
  - duplicate cases are HIGH priority, all others NORMAL.
- **T-029 infra isolation: needs a go-ahead to edit `docker-compose.yml`.** The last open flake is
  Postgres connection exhaustion (12 parallel test databases × PgBouncer pool 20 against
  `max_connections` 100). The proposed fix: Postgres `max_connections=300`; PgBouncer
  `DEFAULT_POOL_SIZE: 10`, `MAX_DB_CONNECTIONS: 15`, `SERVER_LOGIN_RETRY: 0`. It's a shared-resource
  file, so the manager won't change it without your go-ahead. The worktree `t-029-infra-isolation`
  has no unmerged commits.
- **T-107 case defaults** (merged 2026-11-07; all 16 are in `docs/superpowers/plans/2026-11-07-t-107-cases.md`):
  - **Which roles may own and decide cases?** Today only `cases.manage` holders can: SUPER_ADMIN,
    OPERATIONS_ADMIN and PARK_OPERATIONS. COMPLIANCE_OFFICER, FRAUD_ANALYST and KYC_ANALYST can only
    view cases, so an escalation that needs an expert decision can't reach an expert.
  - SLA hours: DISPUTE 48, KYB 72, MERCHANT_APPLICATION 72, IDENTITY 24, FRAUD 24, CUSTODY 48,
    PAYMENT_EXCEPTION 24, TRADE_PROPOSAL 24, PARK_HUB_APPLICATION 120. "At risk" means the last 25% of the
    window, or past it. The clock keeps running while a case awaits evidence.
  - Any manager may reassign a case to themselves; a reason is required. Only the case's owner may decide it.
  - The policy citation is free text until a policy registry exists.
- **T-039 account-lifecycle defaults** (merged 2026-11-07; all 18 are in
  `docs/superpowers/plans/2026-11-07-t-039-account-lifecycle.md`). The ones most worth a look:
  - Suspended, locked and closed users have no session, so the AS1/AS2 notice comes back in the login 403
    (notice key, support reference, abilities; never the staff reason). It has no `openTrades` count.
    Does AS2 need it?
  - Any non-terminal trade blocks closing. Self-close is allowed from ACTIVE, PENDING_VERIFICATION and
    RESTRICTED. Is a staff-assisted close or erasure needed for SUSPENDED and LOCKED accounts?
  - Every recovery request needs a human reviewer (threshold 0), and the reviewer reuses `user.reinstate`.
    Approval only unlocks and signs out. The public route takes no evidence uploads.
  - Erasure closes the account at once. Anonymisation isn't scheduled; T-104 must call it.
  - Lock is system-only, and anonymising a staff member is refused.
- **T-141 work-queue defaults** (merged 2026-11-07; listed in `docs/superpowers/plans/2026-11-07-t-141-work-queue.md`):
  - the orient screens are tabs under `/queue`, not top-level routes;
  - the case-type-to-area mapping, and the P1 "flagged" and "cleared today" definitions;
  - Trade 360 finds a trade's cases by `subjectType` TRADE with the trade reference as `subjectId`;
  - staff can only reassign a case to themselves until a roster read exists;
  - queues refresh by polling every 60 s.
  - Backend gaps it exposed: `GET /admin/me`, a staff roster, queue aggregates, a staff trade read model and an
    alert inbox. No module calls `registerCase` yet, so the queues stay empty against a real backend.
- Q1 (hosting and the GitHub remote) still blocks T-005 and the T-183 push.
- Q3 (wallet) still blocks T-131.
- ~~Disputes in the MVP?~~ Answered 2026-11-06: yes. T-120, T-196, T-199, T-200 and the new T-221 are in the MVP.

- **F-051 identity review console** (merged 2026-11-10; details in `docs/superpowers/plans/2026-11-10-f-051-identity-review.md`):
  - Which role should hold `verification.override`, so it can approve duplicate-flag clearances? The console offers
    "Approve this clearance" to any holder, and the backend enforces it.
  - Should the KYC decide route have a "request more information" outcome? Today it takes only approve or reject,
    so analysts ask for evidence on the universal case instead.
- **F-024 escrow funding** (merged 2026-11-10; details in `docs/superpowers/plans/2026-11-10-f-024-fund-escrow.md`):
  - Money that lands on a cancelled, expired, unknown or amount-mismatched trade is not refunded. It publishes
    `trades.funding.review_required` and writes an internal activity row, but nothing consumes the event yet.
    Should it open a case automatically, and should T-076 reconciliation own it?
  - The reference has no drawing for a payment under review. It is built as a plain "We're checking this payment"
    screen. Should design draw it?
  - Should the trade view return the Buyer Protection Fee rate, so V1 can print "(1.5%)" as drawn? Today it shows
    only the amount.

- **F-068, four questions from the desktop propose-and-fund build (2026-12-05). One is a money rule; none was guessed.**
  - **Does the amount a buyer funds include a delivery charge?** The reference's own create wizard has the seller
    set one (DX-10B: "Delivery charge ₦2,500 — you set this. The buyer sees it before accepting") and totals it into
    "Total due on funding ₦461,280.00", and DX-15's order summary shows "Delivery ₦3,500" above "Total to protect".
    **`config/fees.yaml` has no delivery charge**, the trade read carries no delivery amount, and the payment
    intent charges item price + buyer protection fee only. Shipped the documented default — item + protection fee,
    no delivery line — because inventing a charge the platform never collects would misstate what is protected.
    If delivery belongs in escrow it is a fees-config entry, a column and a change to the funded amount, and it is
    yours to say.
  - **The platform has no funding deadline (open gap O1), so DX-14 cannot draw the reference's countdown.** The
    reference titles the panel "Fund within 6 hours" and ticks down "Funding window · 05:58:12 remaining". A trade
    has no `funding_deadline_at` and nothing sweeps `PENDING_PAYMENT` to `EXPIRED`. The panel ships as "Your next
    step" with no clock. Either the deadline becomes real (a column, a worker sweep, a notification) or the
    reference drops the countdown; drawing one over a rule nobody enforces is the worse of the three.
  - **Where should a counter-proposal be answered?** The reference puts DX-13 at `/requests/90428/counter`; it ships
    at `/trade/:id`, where a party already lands when it is their turn. A second URL for one decision is a second
    place to keep in step. Say if the reference's route is wanted.
  - **Two screens need reads the API does not have, and both are the seller's view of a buyer's offer (DX-12).**
    The reference compares the offer against the seller's own listing, and shows the buyer's reputation (identity,
    completed trades, fulfilment rate, disputes). Nothing joins a trade to the listing it came from, and there is
    no counterparty-reputation read. Both are backend features, not drawings; neither was faked.

- **F-063 and F-054, six questions from the Park hub-tools and TrustOps team-access build (2026-12-08). Two are money rules; none was guessed.**
  - **Does a Park parcel keep the cash handling fee it was created under, or read the schedule live?** The
    documents and the code disagree. `config/fees.yaml` says "Park parcels already created keep the fees they
    were snapshotted under" and `docs/runbooks/fees.md` says a change "affects new trades and new Park parcels
    only" — but **`park_parcels` has no such column, `snapshotParkCashFee` has no caller outside tests, and the
    fee is read live from the schedule on every request.** Nothing was rewritten: both files now carry a note
    saying what is true as built, and the rule stays yours. If parcels should snapshot, it is a column, a
    migration and a writer.
  - **Should one tap in a hub stock count put a buyer's and seller's money on hold?** Marking a parcel "I can't
    find it" on SP-M45 raises a custody exception, and `tradeLink.ts` turns that into a `PARK_EXCEPTION` hold
    that stops the trade's auto-release and payout. That is live today. The note now names the count and the hub
    so TrustOps can tell it from a real incident, but the behaviour was left alone because freezing funds from a
    tally is yours to decide, not ours.
  - **Should a hub stock count be recorded server-side?** There is no table, service or route for one. The count
    lives in the phone's storage and the screen says so plainly — which means **the reference's "Komtru sees it
    at once" is not met and cannot be until a migration exists.** This is the one thing standing between F-063
    and Done.
  - **Should a Park agent set hours, "open now" and closures?** SP-M31 ships read-only. The only writer of
    `operating_state` sets `'OPEN'` at activation, and there is no agent-side patch route. Today hub state is
    TrustOps-only; say if that should change.
  - **A role-grant approver cannot see which role they are approving.** `approvalListResponse` carries no
    payload, so OP-25 shows a truncated user id and the requester's free text. The second approver in a
    two-person rule is approving a description, not a grant. A backend gap in T-103; needs `roleCode` on the
    list item.
  - **The TrustOps console has no tier model, no staff roster and no access review, and T-150 assumes all three.**
    Verified route by route: nothing lists who holds a role, a person's roles, or last-active time — the
    permission `role.view` exists but no route uses it. OP-32 ships as an honest "not available" screen. Either
    these become backend features or T-150 and the reference drop them.

## 2026-11-06 13:45 WAT — setup (interactive session, not a manager run)

- Plan: Pro. Usage at setup: 5h 58%, week 32%.
- Found uncommitted work on `main`, last touched 2026-10-15: T-028 social login, T-037 RBAC,
  avatars and the T-051 schema. Saved it unverified to branch `wip/main-uncommitted-2026-10-15`
  (commit f5bc7c4) so `main` is clean for the manager.
- Two worktrees were already open: `t-029-infra-isolation`, which is clean, and
  `t-051-business-verification`, with three commits plus uncommitted edits.
- The owner supplied UI Living Master v2. It was added as
  `docs/design-reference/Komtru — UI Living Master v2.html`, with its screen inventory in
  `screens-v2.tsv`. T-190 was created to remap it, and every undone UI ticket now depends on it.
- Ticket costs: none measured yet. The manager uses the defaults (5h 45%, week 8%) until three
  tickets have been logged.
- Next: T-190 (no infra needed) and T-051 (resume the worktree).

## 2026-11-06 16:12 WAT — T-190 run (interactive, outside the schedule)

- Used the end of a 5-hour window that was about to reset unspent.
- Usage at start: 5h 62%, week 32%. At end: 5h 71%, week 34%.
- Capacity: 1. Ticket: T-190, merged. One Sonnet implementer; no separate reviewer for this
  docs-only ticket. The manager checked it instead: `screen_index_v2.py --check` passes,
  `tickets:index` finds 166 tickets with no cycles, and the screen-index and visual-check tests
  and prettier are green.
- Ticket costs: T-190 5h-cost=9 week-cost=2. This is a planning ticket, so it is cheaper than a
  code ticket.
- Results:
  - All 437 v2 screens are mapped.
  - 30 new tickets, T-191 to T-220: 15 MVP, 15 deferred.
  - The MVP is now 37 of 102, and the total build 37 of 166.
- Follow-ups noted by the implementer:
  - visual-check still points at v1 and needs a v2 mode before v2 UI tickets attach visual checks.
  - The v2 mobile tab bar is unchecked; T-191 covers it.
- Next: T-051 (resume the worktree), T-029, T-037, T-072.

## 2026-11-06 16:30 WAT — T-051 and T-191 in parallel (interactive, outside the schedule)

- Usage at start: 5h 73%, week 34%. At end: 5h 91%, week 36%.
- Capacity: 2, both Sonnet. They passed the parallel rules: different modules, and only T-051
  has a migration.
- **T-051: merged.**
  - Resumed the existing worktree and merged main into it.
  - The review found 3 must-fixes, all fixed: the officer match trusted a typed name, social-proof
    index races, and a missing socket event. The fix pass also covered 5 should-fixes: the bank
    match is now keyed on an account-number HMAC, and the submission guards have tests.
  - Verified on the branch: 267/267 trust and verification tests with infrastructure, migration
    safety clean (32 migrations), typecheck and lint clean.
  - Verified names are now stored on NIN/BVN verification rows. That is within M6 D1, which
    forbids storing raw NIN/BVN numbers, not names.
  - Change for T-073: `readBankNameMatch(store, hasher, …)` now takes the hasher.
- **T-191: saved after review.**
  - Implemented: 100 web-app-ui tests and 845 ui-kit tests pass.
  - The review found 3 must-fixes and 9 should-fixes, written to `docs/ui-review/T-191/REVIEW.md`
    on branch `t-191-v2-shell-rework`.
  - The fix pass was not started, because the 5-hour window passed 88%.
- Ticket costs, for the two together including both reviews and the T-051 fix: 5h-cost=18
  week-cost=2. Per ticket that is about 9 and 1.
- Next: the T-191 fix pass. Resume the worktree; a fresh Sonnet fixer works from REVIEW.md.
  Then T-037, which should reuse the `wip/main-uncommitted-2026-10-15` RBAC work, and T-072.

## 2026-11-06 17:30–18:40 WAT — T-191 fix and T-037 in parallel (interactive, outside the schedule)

- Usage at start: 5h 0% (fresh window), week 36%. At end: 5h 48%, week 43%.
- **T-191: merged.** A fresh Sonnet fixer handled all 12 review items, including the owner's
  mobile Buy/Sell ruling, and created T-222 for the tab-bar re-base (MVP). Verified: ui-kit
  850/850 and web-app-ui 115/115 tests; lint, types and prettier clean.
- **T-037: merged.**
  - The Sonnet implementer took the RBAC catalogue from the wip branch. The catalogue has 14
    roles, 70 permissions and 212 grants. The ticket also brought MFA-only staff login and admin
    endpoints with two-person approvals.
  - Because this is access control, the review ran on **Opus**. It found 5 must-fixes and 9
    should-fixes, all fixed. The must-fixes were: self-reinstate, an approval not bound to its
    payload, missing DENIED audit rows, grants permanent by default, and no cap on SUPER_ADMIN
    holders.
  - Verified: 2,499 identity and trust tests with infrastructure; migration safety clean; lint
    and types clean on the branch and on main, after rebuilding the packages' `dist`.
- Ticket costs:
  - T-191 fix: about 5h 6, week 1.
  - T-037 (build, Opus review, fix): about 5h 40, week 6. This is the first measured
    security-heavy ticket.
- `wip/main-uncommitted-2026-10-15`: its T-037 and T-051 parts are now superseded. It still
  holds T-028 social login and the avatar work, so keep it until those tickets are done.
- Next: T-072 (funding a trade; money, so an Opus implementer) or T-038 (staff invitations, now
  unblocked by T-037).

## 2026-11-06 18:28 WAT — skipped: locked (lock from 2026-11-06T17:17:53Z; 5h 62%, week 44%)

## 2026-11-06 18:40–19:40 WAT — T-048 and T-222 in parallel (interactive, outside the schedule)

- Usage at start: 5h 48%, week 43%. At end: 5h 68%, week 45%.
- Pairing:
  - T-038 and T-048 could not run together, because both add migrations.
  - T-072 (money, Opus throughout) was held for a fresh window.
  - So the run paired T-048 (critical path) with T-222 (UI, no migration).
- **T-222: merged.**
  - The tab bar is re-based on v2's `.komtru-mobile-nav`.
  - The manager corrected the ticket text: v2's final cascade renders 9.5px labels, not 10px.
  - The manager reviewed the diff itself instead of running a reviewer agent; it is a small UI
    change.
  - Verified: ui-kit 850/850; lint and types clean.
- **T-048: merged.**
  - Config module: settings, flags, an append-only change log, a cached typed accessor and admin
    endpoints. Migrations 0032 and 0033.
  - The Sonnet review found 3 must-fixes and 6 should-fixes, all fixed. The must-fixes:
    - the fee guard missed concatenated words such as `platformfee`;
    - the DENIED audit row was unproven;
    - the event subscribers were untested.
  - Verified after merging main: 1,615 config and identity tests with infrastructure; migration
    safety 34/0 errors; lint and types clean. Main typechecks after the merge.
  - The §6 content proxies wait for M10, M11 and M13.
- Ticket costs:
  - T-222 (build plus one fix): about 5h 4, week 0.5.
  - T-048 (build, review, fix): about 5h 16, week 2.
- Next: T-072 funding (Opus) in a fresh window. Then T-038 staff invitations, T-049 trade
  standards (critical path, now unblocked by T-048), and T-039.

## 2026-11-06 19:40–21:10 WAT — T-049 and T-038 in parallel (interactive, outside the schedule)

- Usage at start: 5h 68%, week 45%. At end: 5h 85%, week 47%.
- Migration sequencing: T-049 owned the run's migration (0034). T-038 built everything except its
  table migration and stopped at "ready for migration", so the two could not collide.
- **T-049: merged.**
  - Trade standards with immutable versions, ETag-cached current reads, and the BEI1 rule (lengthen
    only, capped). Migration 0034.
  - The review found no must-fix; 7 should-fix items were fixed, including error responses being
    publicly cached and a stale "current" read.
  - Verified after merging main: 119/119 config tests; migrations 35/0 errors; lint and types clean.
- **T-038: saved before its migration.** Branch `t-038-staff-invitations`; the ticket's status line
  lists the 4 remaining steps.
  - The 5-hour window was at 85%, so the manager did not start the migration and integration-test
    phase.
- **Also fixed on main:** the CI PgBouncer settings now match docker compose. b61667c had changed
  only compose, which failed `ci-workflows.test.ts`. All 263 repo tests pass.
- Ticket costs:
  - T-049 (build, review, fix): about 5h 11, week 1.5.
  - T-038 so far: about 5h 5.
- Next: finish T-038 (resume the worktree), then T-072 funding (Opus, in a fresh window), then
  T-039 and T-046.

## 2026-11-06 21:30 WAT — skipped: budget (5h 89%, week 48%)

- Capacity 0: the 5-hour window (89%, resets 22:20 WAT) leaves no room for a ticket cycle.
- In-flight, not a cheap tail, so not resumed: `t-038-staff-invitations` (migration and
  integration tests left) and `t-029-infra-isolation`.
- Next: finish T-038 from its worktree, then T-072 funding (Opus), then T-039 and T-046.

## 2026-11-06 23:02 WAT — run summary (interactive, owner picked T-038 + T-046)

- Usage at start: 5h 9%, week 49%. At end: 5h 36%, week 53%.
- Capacity: 2. Tickets: T-038 (merged), T-046 (merged).
  - T-038 added migration 0035. Review: 0 must-fix, 7 should-fix items, all fixed, including
    acceptance OTPs bound to the invitation, a partial unique index on pending invites, and an
    active-inviter check.
  - T-046 waited for T-038 to merge, then added migrations 0036 and 0037 (geo catalog, no-delete
    trigger). Review: 1 must-fix (the decision sweep missed requests made during a decision, so
    their notifications were lost) and 6 should-fix items, all fixed.
- Ticket costs, for the two together: 5h-cost=27 week-cost=4, so about 14 and 2 each.
- Next: T-072 funding (opus) in a fresh window, or T-107 and T-039. The lock is released, so
  the 00:07 scheduled run can start.

## 2026-11-07 00:08 WAT — run summary (interactive, owner asked for two cheap non-funding tickets)

- Usage at start: 5h 36%, week 53%. At end: 5h 73%, week 58%.
- Capacity: 2. Tickets: T-042 (merged), T-140 (merged).
  - T-042 added migration 0038 `identity_addresses`, with a no-delete trigger. Review: 0
    must-fix, 6 should-fix items fixed. Geo is now injected as a `CityLookup` port, and
    `anonymiseUserAddresses` is ready for T-039.
  - T-140: the operations-app Next.js console, staff sign-in plus MFA, invitation acceptance,
    and a sidebar filtered by permission. No migration. Review: 4 must-fix items, all fixed:
    the invitation flow told users to turn MFA off, the sign-in proxy was open, the consumer
    session was never revoked, and the auth POSTs had no CSRF check. 2 should-fix items also
    fixed.
- Ticket costs, together: 5h-cost=37 week-cost=5. T-140 cost most, because of its security fix
  round.
- Follow-ups T-140 needs from the backend:
  - `GET /admin/me`, for roles and permissions. The sidebar stays empty until it exists.
  - Staff-scoped MFA routes.
  - The auth rate limiter moved to Redis.
  - Setting `TRUST_PROXY_HOPS` at deploy time.
- Next: T-072 funding (opus) needs a fresh window. It is not worth starting at 73%. T-107 and
  T-039 are next for a fresh window too.

## 2026-11-07 00:13 WAT — run summary

- Usage at start: 5h 73%, week 58%. At end: 5h 85%, week 59%.
- Capacity: 1 (`est` 14: 73+14 ≤ 90, but 73+28 > 90). Tickets: T-061 (saved at implement).
  - T-061 proposal flow, on the critical path. Sonnet implementer: 5 commits on
    `t-061-proposal-flow`, migration 0039 (`trade_proof_media`, nullable terms addresses).
    Backend unit tests 3047/3047 and trades infra tests 289/289 pass, and format and migration
    safety are clean. Not reviewed: the window was at 85% after implementation, too close to
    the 88% stop for a review and fix round plus the run close.
  - Not resumed: `t-029-infra-isolation`. Its branch has no commits beyond an old `main`, and
    it needs 20 full infra-suite runs, so it is not a cheap tail.
- Ticket costs: T-061 implement only, 5h-cost=12 week-cost=1.
- Next: T-061 review, then fix and merge, in a fresh window. The reviewer should check that
  `trades.payment_deadline_hours` (T-048) is not yet applied at acceptance. Then T-072 funding
  (opus), T-107 and T-039.

## 2026-11-07 03:13 WAT — skipped: budget (5h 87%, week 59%)

- Capacity 0: `est` 14, and 87+14 > 90. The 5-hour window resets at 03:20 WAT.
- In-flight, not a cheap tail, so not resumed: `t-061-proposal-flow` (review, fix and merge
  left) and `t-029-infra-isolation`.
- Next: T-061 review, fix and merge, then T-072 funding (opus), T-107 and T-039.

## 2026-11-07 06:16 WAT — run summary

- Usage at start: 5h 1%, week 60%. At end: 5h 56%, week 67%.
- Capacity: 2 (`est` 14). Tickets: T-061 (merged), T-072 (saved at fix, awaiting the owner's fee decision).
  - T-061: Sonnet review gave 2 must-fix items (proof access was never granted on claim or on a send
    retry) and 8 should-fix items. A fresh Sonnet fixer fixed all 10, including concurrency tests and an
    "at least one address" check in migration 0039. Merged; 3048 backend tests green on `main`, and
    migration safety is clean.
  - T-072 (Opus): it first stopped, as told, because `payment_attempts` and `payment_provider_webhooks` did
    not exist. After T-061 merged it took migration 0040 and built initiate, confirm and status, the
    Paystack webhook, and the verify job. Sonnet review: 4 must-fix items (the Inline amount could drift
    from the attempt, confirm and restart raced the settle, a buyer could be locked out, and review events
    were duplicated) and 6 should-fix items, all fixed. 3121 unit and 359 ledger infra tests green. Not
    merged: the fee-liability placement is a money rule for the owner.
- Ticket costs: T-061 (review+fix) 5h-cost=21 week-cost=2; T-072 5h-cost=34 week-cost=5.
- Not resumed: `t-029-infra-isolation` (cross-cutting, so it can't run alongside other work, and it's not a
  cheap tail).
- Next: merge T-072 once the owner answers the fee question (rebase onto `main`, re-run checks). Otherwise
  T-107 and T-039, or T-029 on its own.

## 2026-11-07 10:57 WAT — run summary

- Usage at start: 5h 56%, week 67%. At end: 5h 74%, week 69%.
- Capacity: 1. `est` 19 (median of the last 5 completed tickets), and 56 + 2×19 > 90. Tickets: T-107 (merged).
  - T-107: Sonnet implemented `src/modules/cases/**` with migrations 0040 and 0041. Sonnet review gave 2
    must-fix items (a cursor of the wrong shape silently restarted at page 1, and expert roles can never
    own or decide a case) and 7 should-fix items. The fixer fixed all 9; the role question went to the
    owner, with the RBAC catalogue unchanged. The first full run on `main` failed 3 identity MFA tests on
    timeouts, which is the known T-029 load flake. Those files passed on their own, and a second full run
    was green: 244 files, 4478 tests. Migration safety reports 0 errors.
- Ticket costs: T-107 5h-cost=18 week-cost=2.
- Not resumed: `t-072-funding` (waiting on the fee question) and `t-029-infra-isolation` (waiting on the
  docker-compose go-ahead; it has no unmerged commits).
- Note for T-072: T-107 took migrations 0040 and 0041. The T-072 merge must renumber its migration to 0042.
- Next: T-039 (account lifecycle). T-072 once the fee question is answered; T-029 once the compose change is
  approved.

## 2026-11-07 13:03 WAT — run summary

- Usage at start: 5h 1%, week 69%. At end: 5h 45%, week 75%.
- Capacity: 2 (`est` 19: 1 + 2×19 ≤ 90; week 69 + 2 ≤ 85). Tickets: T-141 (merged), T-039 (merged).
  - T-141 (Sonnet, operations-app and api-client, no migration): the work queue, universal case page,
    Trade 360 cases view and the mobile proposal check-in. Sonnet review: 2 must-fix items (a footnote
    promised "both parties are told", and every failure showed the same retry text) and 8 should-fix items,
    all fixed. 151 operations-app and 159 api-client tests are green on `main`. `main` first failed because
    its `node_modules` lacked the operations-app dependencies; `pnpm install` fixed that.
  - T-039 (Sonnet, identity, no migration): the status machine, close guard, recovery with human review,
    export and erasure events, and §15 anonymisation. Sonnet review: 4 must-fix items (close raced trade
    creation, so trade creation now takes `FOR SHARE` on the party rows; the suspension notice couldn't be
    reached; anonymisation left PII behind; the recovery receipt revealed whether an account exists) and 9
    should-fix items, all fixed. Two full infra-on runs on `main` each failed one different
    test (`verification.int`, then `processes.int`). Both files pass on their own and T-039 touched
    neither, so this is the known T-029 load flake. 4547 of 4548 tests passed.
- Subagents could not change directory into the manager's `t-0xx` worktrees and committed on their own
  `worktree-agent-*` branches instead. The manager fast-forwarded the ticket branches from those branches.
- Ticket costs, together: 5h-cost=44 week-cost=6, so about 22 and 3 each.
- Not resumed: `t-072-funding` (waiting on the fee question) and `t-029-infra-isolation` (waiting on the
  docker-compose go-ahead).
- Next: T-052 (KYC review queue; trust module, now that T-107 is in). T-072 once the fee question is
  answered; T-029 once the compose change is approved.

## 2026-11-09 13:13 WAT — run summary

- Usage at start: 5h 1%, week 76%. At end: 5h 59%, week 84%.
- The stale lock from 2026-11-07 12:12Z (older than 4 hours) was replaced.
- Capacity: 2 (`est` 22, `est_week` 3: 1 + 2×22 ≤ 90; 76 + 2×3 ≤ 85). T-052 was the only unblocked Ready MVP
  ticket; T-041 (identity, no migration) ran alongside it. Tickets: T-041 (merged), T-052 (saved at review).
  - T-041 (Sonnet): `POST`/`DELETE /me/avatar`, signed URLs at read time, and a provider-import path behind
    ports. Sonnet review: 1 must-fix item (party cards never got `avatarUrl`; `enrich` is now wired, with
    decoy signing on a miss) and 9 should-fix items (the swap race, `onlyIfNone` under the lock, orphan cleanup,
    magic-byte sniffing, the `fetchImage` SSRF contract for T-034, concurrency tests), all fixed. On `main`
    with infra: backend-api 256 files and 4613 tests, shared-types 192, api-client 161, all green; format is clean.
  - T-052 (Sonnet): migration 0042 `trust.duplicate_identity_flags`, the `/admin/kyc` queue, duplicate flags,
    dual-approved overrides and the repeated-rejection event. 4585 infra tests green on the branch. Sonnet review: 3 must-fix
    items (a racy 30-day counter; a duplicate with a null `firstUserId` gets a case but no flag, so it can be
    decided through the plain queue; missing concurrency and approval-replay tests) and 8 should-fix items. The
    fixer was not started: weekly usage was 83% with the T-041 fix still running, and the fix phase would have
    reached the 85% reserve. The review items are in the plan on the branch (commit `eb584f1`).
- Ticket costs, together: 5h-cost=58 week-cost=8, about 29 and 4 each. Both implementers ran with
  infra tests on the shared Postgres; they collided on `komtru_test_*` names until T-052 set
  `KOMTRU_TEST_DB_PREFIX`. Tell parallel implementers to set distinct prefixes.
- Not touched: `t-072-funding` (fee question), `t-029-infra-isolation` (compose go-ahead), and a new
  `t-111-entry-auth` worktree this run did not create (the owner's or another session's).
- `main` has uncommitted owner work (populate-frontend-env scripts, package.json, turbo.json, README); it was
  left untouched and not committed.
- Next: resume T-052 with a fixer (on `t-052-kyc-review-queue`), then merge it. The weekly limit resets
  2026-11-10 15:00 WAT; until then the 85% reserve leaves no room for a ticket cycle.

## 2026-11-09 17:5x WAT — run summary (interactive, owner directed)

- Usage: not measured. `get_usage` was unavailable in this session, so the budget gate in MANAGER.md
  step 0 could not run. The owner directed the work, and the weekly reserve is theirs to spend.
- Committed the owner's uncommitted work on `main` as five commits: the `POSTGRES_CA_CERT` bundle for
  Postgres TLS (`platform/postgres-ssl.ts`, used by the pool, migrator, seeder and bootstrap script),
  the backend env generator setting this monorepo's own topology instead of inheriting the old
  stack's ports and origins, `pnpm env:apps` for the four frontend `.env.local` files, turbo `dev`
  and `dev:worker` tasks behind `pnpm dev`, and the README and runbook for all of it. Verified first:
  293 repo tests, 5 new postgres-ssl tests, `format:check`, forced lint and typecheck on backend-api.
- Tickets: T-052 (merged), T-072 (merged).
  - T-052 (Sonnet fixer): all 11 review items fixed in one commit. The 30-day repeated-rejection
    counter now takes `pg_advisory_xact_lock(hashtext('trust:rejections:'||userId))` before counting,
    proven by removing the lock and watching the new concurrency test fail with 0 events. A case whose
    fact says `duplicateIdentity` but carries no flag is refused 409 instead of being decidable through
    the plain queue without dual approval. `consumeApproval` runs first in the CLEARED branch; an
    escalation can no longer be resolved by its escalator; erasure scrubs flag hashes through a new
    `identity.account.anonymised` subscriber. On `main`: 3141 unit tests, format clean, migration
    safety 43 migrations / 115 invariants / 0 errors.
  - T-072 (Opus): the owner settled decision 1 — the buyer protection fee gets its own account.
    `BUYER_PROTECTION_FEE_LIABILITY`, credit-normal, scoped by trade. Funding posts three lines, so
    the trade's escrow liability balance is exactly the refundable item money and no service has to
    subtract the T-047 snapshot. Two real defects found in the obvious migration: `ALTER TYPE … ADD
VALUE` cannot work here at all (drizzle runs every pending migration in one transaction and a new
    label is unusable in the transaction that adds it, so splitting across files does not help) —
    `0044` rebuilds the type instead; and `drizzle-kit generate` silently drops
    `ledger_accounts_key_unique` with the generated column, which would have left `ON CONFLICT
(account_key)` with no arbiter and let two codepaths create separate accounts for one trade's
    money without the balance invariant noticing. Branch verification: 264 files, 4824 tests, 0
    failures; migration safety 45 migrations / 128 invariants / 0 errors, including the `forward`
    check applying main-with-T-052 then 0043 and 0044 on top.
- Migration numbering cost this branch two renumbers: it was cut before T-107, and T-052 took 0042
  while T-072 was in flight. Final: T-052 `0042_trust_duplicate_flags`, T-072 `0043_ledger_payments`
  and `0044_ledger_fee_liability_account`. A renumber is never a `git mv` — `journal-complete`
  contiguity, `snapshot-chain` prevId and `journal-order` timestamps all have to move with it, and
  the snapshots must be regenerated rather than renamed.
- Verification gap, stated plainly: lint, typecheck and the 3218-test unit run are green on `main`
  after both merges, and `migration:safety` is clean, but the full `KOMTRU_INFRA_TESTS=1` suite was
  run on each branch, not on merged `main` — the owner stopped that run for time. Both merges were
  conflict-free in source (only journal, snapshot and lock bookkeeping conflicted), so the risk is
  low, but a full infra run on `main` is the first thing the next run should do.
- Cleanup: removed all four worktrees and deleted eleven branches — nine already merged into `main`
  (`t-029-infra-isolation` a862157, `t-038-staff-invitations` 9b35ee7, `t-041-avatars` c02142b,
  `t-042-saved-addresses` a0bbedb, `t-046-location-catalog` 151a605, `t-061-proposal-flow` f0b8e8d,
  `t-107-cases` 1c9a4ed, `t-111-email-otp-fallback` b7cbd57, `t-140-console-scaffold` 7f5abf8), plus
  `wip/main-uncommitted-2026-10-15` f5bc7c4 (all four of its tickets are Done, the condition
  MANAGER.md set for deleting it) and the two merged ticket branches. Those SHAs are here so anything
  needed is recoverable from the reflog. MANAGER.md lost its two stale reconcile bullets. No stashes,
  nothing prunable, clean tree.
- T-029 was never in-flight: its worktree was empty and its branch already an ancestor of `main`. Its
  status line is accurate — the namespacing and `eventually` diagnostic are merged, and the remainder
  is still blocked on the owner's docker-compose go-ahead (12 parallel test databases at pool size 20
  ask for up to 240 connections against `max_connections` 100, surfacing as a misleading
  `password authentication failed`).
- Open for the owner: the T-052 items (the resolution rule for a flag-less duplicate; whether "senior"
  should stay SUPER_ADMIN/COMPLIANCE_OFFICER when `duplicate_flag.resolve` is granted only to
  KYC_ANALYST; and that T-039 anonymisation still does not scrub `nin_verifications`/`bvn_verifications`
  hashes, which wants its own ticket), and the T-029 compose change.
- Next: a full infra run on `main`, then T-029 once the compose change is approved. T-072 unblocked
  T-064, T-073, T-074 and T-075, so the ledger critical path is open.

## 2026-11-09 18:13 WAT — run summary

- Usage at start: 5h 11%, week 91%. At end: 5h 11%, week 91%.
- Capacity: 0. skipped: budget (5h 11%, week 91%). Weekly usage is past the 85% owner reserve;
  it resets 2026-11-10 14:59 WAT. No in-flight worktrees or ticket branches to resume.
- Tickets: none.
- Next: once the weekly window resets, a full `KOMTRU_INFRA_TESTS=1` run on `main` (still owed from
  the T-052/T-072 merges), then the ledger critical path T-064, T-073, T-074, T-075.

## 2026-11-09 21:13 WAT — run summary

- Usage at start: 5h 12%, week 91%. At end: 5h 12%, week 91%.
- Capacity: 0. skipped: budget (5h 12%, week 91%). Weekly usage is past the 85% owner reserve;
  it resets 2026-11-10 14:59 WAT.
- Features: none started or resumed. Two worktrees exist, `f-017-propose` (UI layer, 6 commits, uncommitted
  visual-check edits) and `f-022-workspace` (backend realtime and notifications, migration 0047). Both had
  commits within the last few minutes, so another session is working on them now, and this run left them alone.
- Next: after the weekly reset, if those sessions are no longer active, review and merge F-017 and F-022
  (they are in different apps/modules, and only F-022 adds a migration). Then the full `KOMTRU_INFRA_TESTS=1`
  run on `main` that is still owed.

## 2026-11-10 22:27 WAT — run summary

- Usage at start: 5h 1%, week 0%. At end: 5h 68%, week 10%.
- Capacity: 2 (est 22, est_week 3). Features: F-051 (merged, Done), F-024 (merged, Done). Both were
  **Backend done, UI outstanding**. They ran in parallel in separate apps; neither added a migration.
- F-051 (sonnet): OP-05 queue and flags, plus the OP-06 verification case in operations-app. The review found
  the console unusable against the real API, because `GET /admin/me` did not exist. The fixer added it to the
  backend identity module (no migration) and a clearance-approval panel for `verification.override` holders who
  don't own the case, because self-approval is refused. Review: 9 items fixed.
- F-024 (opus, money): V1/V2/V3/AB3/AB4 in web-app-ui, plus a backend gap closed: no code moved a paid trade
  from PENDING_PAYMENT to FUNDED. `fundTrade` now subscribes to `ledger.payment.escrow_funded`. It is idempotent
  and checks the amount, and late or mismatched money goes to review, never auto-refunded. Review: 13 items fixed.
  Paystack Inline is untested against a real Paystack account.
- Verification: package build, then lint, typecheck and test for backend-api, api-client, web-app-ui, ui-kit,
  shared-types and operations-app (22/22) on each branch and again on `main` after each merge. Format check clean.
  The fixers ran `KOMTRU_INFRA_TESTS=1` on their branches. The manager's runs on `main` were the default suite,
  so the full infra run on `main` is still owed.
- Feature costs, together: 5h-cost=67 week-cost=10, so about 34 and 5 each. F-024 cost the most (opus).
- Next: the remaining **Backend done, UI outstanding** features, F-026 (seller fulfilment) and F-027 (deliver,
  inspect, release), both in web-app-ui, so run one at a time or pair one with a console or backend feature.
  F-044 and F-045 wait on their dependencies. Also the full `KOMTRU_INFRA_TESTS=1` run on `main`.

## 2026-11-11 00:23 WAT — run summary

- skipped: budget (5h 83%, week 12%). est≈29 (median of recent feature costs), so 5h + est > 90.
- Capacity: 0. No in-flight worktrees or branches to resume.
- Next: unchanged. F-026 or F-027 (Backend done, UI outstanding, both web-app-ui, one at a time), and the full
  `KOMTRU_INFRA_TESTS=1` run on `main`. The 5-hour window resets at 02:29 WAT.

## 2026-11-11 07:36 WAT — skipped: locked (lock from 2026-11-11T04:31:58Z; 5h 47%, week 18%; F-026 worktree committed at 07:02 WAT)

## 2026-11-11 08:20 WAT — run summary

- Usage at start: 5h 1%, week 12%. At end: 5h 85%, week 23%.
- Capacity: 2 (est 34, est_week 5: 1 + 2×34 ≤ 90; 12 + 2×5 ≤ 85). Every Ready MVP feature's UI is in web-app-ui, so the
  second slot ran the **backend layer only** of F-037 (ledger module, the only migration in flight) beside F-026 (web-app-ui).
  Features: F-026 (merged, Done), F-037 (backend layer saved at implement, plan steps 1–4 of ~8).
- F-026 (sonnet): ship screen (Seller-3/X2 self-arranged with waybill, receipt photo, driver phone and plate,
  client-validated to the backend rules), X1 dispatch lock worded by status, Report delivery on the shipped state, and AC8
  Active Orders on `/orders`. Seller-2/W1–W3/BR1/SD1 were already built by F-017. MI3 and the Park/courier branches are left
  out for MVP. Review: 2 must-fix and 7 should-fix items, all fixed. On `main`: package build, lint, typecheck and test for
  web-app-ui (531) and api-client (254) are green, and the format check is clean. Visual check is in `docs/ui-review/T-123/`
  (its shots predate the fixes). The fixer noted `MyTrades.tsx` has the same failed-later-page bug as ActiveOrders had.
- F-037 (opus, money): migration `0048_ledger_payouts`, payout posting rules, the sweep calendar, a frozen payout fee, and
  Paystack transfer verification behind a port. 505 ledger and db tests are green and `migration:safety` is clean. It was
  stopped at 85% of the 5-hour window, before review. The branch is clean, with nothing unverified.
- Feature costs, together: 5h-cost=84 week-cost=11. F-037 (opus, implement only) cost the most.
- Next: resume F-037 on `f-037-payouts` at plan step 5 (services with concurrency tests), then review, fix and merge. Its
  migration 0048 is in flight, so pair it only with a migration-free feature, for example F-027 (deliver, inspect, release;
  Backend done, UI outstanding, web-app-ui). Still owed: the full `KOMTRU_INFRA_TESTS=1` run on `main`.

## 2026-11-11 09:13 WAT — skipped: budget (5h 90%, week 24%)

- Capacity: 0. 5h used (90%) + est≈29 > 90. Window resets at 10:30 WAT. In-flight F-037 (`f-037-payouts`, plan step 5)
  is not a cheap tail, so nothing was resumed.
- Next: resume F-037 at plan step 5, then review, fix and merge; pair only with a migration-free feature such as F-027.

## 2026-11-11 12:13 WAT — run summary

- Usage at start: 5h 1%, week 24%. At end: 5h 55%, week 31%.
- Capacity: 2 (est 34, est_week 5: 1 + 2×34 ≤ 90; 24 + 5 ≤ 85). In-flight F-037 (backend, migration 0048) ran in parallel
  with F-027 (web-app-ui, no migration), with test prefixes `komtru_f037` and `komtru_f027`. Features: F-027 (merged, Done),
  F-037 (backend layer merged, T-124 UI outstanding).
- F-027 (sonnet): UI only, over T-065/T-074. Customer-4/Z4 Inspect & Confirm at `/trade/[id]/inspect`, Z5 release behind an
  acknowledgement, BEI1/BEI2 inspection extension, AB1 self-arranged logistics and confirm delivery, DE1–DE3 delivery extension,
  and new api-client hooks. AB2/Park and MI4/multi-item are deferred. The visual check is in `docs/ui-review/T-118/`. Also fixed:
  bottom sheets sat under the tab bar (`OverTabBar`). Review: 1 must-fix and 7 should-fix items, all fixed. The fixes added a
  double-submit guard and a ticking clock. T-118 is "Done for MVP scope".
- F-037 backend (opus, money): plan steps 5–9. Services under a per-user lock (a concurrency test proves no double-spend),
  dispatch and account-verify jobs, `transfer.*` webhooks with the outcome decided only by provider verify, auto-immediate
  payout on release, the 09:00 Lagos sweep, the 5-minute safety sweep, the `/me/payout-accounts` and `/me/payouts` routes,
  api-client and shared-types. Review: 3 must-fix and 9 should-fix items, all fixed. The main one: holds and the account
  state were not re-checked before a resend. Also fixed: a platform bug in which the idempotency gate failed (500) on bigint
  bodies; it is now hashed safely. Migration 0048 gained two indexes before merge.
- Verification: the F-027 branch and `main` ran package build, then lint, typecheck and test for web-app-ui (579) and
  api-client (262), plus the format check. The F-037 fixer ran the full backend-api suite with `KOMTRU_INFRA_TESTS=1` (5408).
  On `main` after both merges, the manager ran the whole-repo `turbo run lint typecheck test --force` (37/37 tasks, default
  suite), the format check, and `migration:safety` (49 migrations, 0 errors).
- Feature costs, together: 5h-cost=54 week-cost=7, about 27 and 3–4 each. F-037 (opus) cost most.
- Next: F-037's T-124 Seller Payouts UI (web-app-ui; Backend done, UI outstanding). Pair it with a non-web-app-ui feature, or
  with F-044/F-045 only if those touch different areas. F-044 and F-045 are also Backend done, UI outstanding. The full
  `KOMTRU_INFRA_TESTS=1` run on `main` is still owed by the manager.

## 2026-11-11 15:47 WAT — run summary

- Usage at start: 5h 58%, week 32%. At end: 5h 88%, week 36%.
- Capacity: 1 (est 29, est_week 4: 58 + 29 ≤ 90, 58 + 2×29 > 90). Features: F-037 UI layer (T-124), saved at fix, before merge.
- F-037 UI (opus, money): Seller-6, AB5, AB6, WF1, PR1 under `/account/payouts/...` in web-app-ui, plus api-client payout hooks.
  No backend change, no migration. Visual check in `docs/ui-review/T-124/` (deviations accepted). Review: 2 must-fix
  (withdraw dropped its idempotency key after an ambiguous 408/409/5xx failure, risking a double payout; a failed
  background refetch unmounted the form and lost the key) and 8 should-fix items, all fixed. Fixer verification: package
  build, lint, typecheck and test for web-app-ui (618) and api-client (276), format check, all green.
- Stopped at 88% of the 5-hour window before the merge phase. The branch is clean, 17 commits, nothing unverified.
- Feature costs: F-037 UI (implement+review+fix) 5h-cost=30 week-cost=4.
- Next: merge F-037 UI: package build, `turbo run lint typecheck test --force` in the worktree and on `main`, format check,
  then merge and set the statuses. Whether F-037 is `Done` depends on the viewer-seam owner question (no link to the
  screens yet). F-044 and F-045 remain Backend done, UI outstanding. The full `KOMTRU_INFRA_TESTS=1` run on `main` is still owed.

## 2026-11-11 18:13 WAT — run summary

- Usage at start: 5h 1%, week 36%. At end: 5h 14%, week 38%.
- Capacity: 2 (est 34, est_week 5: 1 + 2×34 ≤ 90; 36 + 5 ≤ 85). In-flight F-037 UI used the first slot. Features: F-037 UI
  (merged; feature stays Backend done, UI outstanding on the viewer-seam question), F-013 (merged, Done).
- F-037 UI (T-124): the manager ran the merge checks. In the worktree: package build, then lint, typecheck and test for
  web-app-ui (618) and api-client (276), and the format check. After merging, on `main`: whole-repo
  `turbo run lint typecheck test --force` (37/37) and the format check. T-124 is Done. The feature is not Done, because no
  user can reach `/account/payouts` until `resolveViewer` reports `hasSold`.
- F-013 (sonnet): OB1–OB5 under `/welcome/*`, reached only by a new sign-up (E3 verify passes `next=/welcome`). The walkthrough
  is remembered per device and redirects once done. OB4 asks for browser push permission. It would register through the new
  api-client `registerDevice` (`POST /me/devices`), but there is no web token source yet (owner question). OB5 has the
  Trade Code entry. No backend change, no migration. Visual check `docs/ui-review/T-112/` passed (≤2% differing pixels).
  Review: no must-fix, 9 should-fix items. 8 were fixed (focus handling, gate flash, deep-link OB5, first-name PII cleanup,
  Safari permission, Sentry capture, fingerprint fallback, tests). `next/link` was declined, per the T-110 plain-anchor
  pattern. On the branch, web-app-ui (666) and api-client (278) are green. On `main`, `turbo` is 37/37 and the format check is clean.
- Feature costs: F-037 UI merge 5h-cost=2 week-cost=0; F-013 (implement+review+fix) 5h-cost=11 week-cost=2.
- Next: Ready MVP features in journey order: F-018 (create a trade, buyer starts), then F-023, F-028, F-029 and F-030.
  F-044 and F-045 wait on F-046 (and F-030), so they are not Ready yet. F-037 waits on the viewer seam (owner). The full
  `KOMTRU_INFRA_TESTS=1` run on `main` is still owed.

## 2026-11-11 21:47 WAT — run summary

- Usage at start: 5h 15%, week 38%. At end: 5h 85%, week 47%.
- Capacity: 2 (est 27, est_week 4: 15 + 2×27 ≤ 90; 38 + 4 ≤ 85). No in-flight work. F-018 (web-app-ui, no migration) ran in
  parallel with the F-030 backend layer (backend-api, migration 0049), with test prefixes `komtru_f018` and `komtru_f030`.
  Features: F-018 (merged, Done), F-030 (backend layer saved at review, before fix).
- F-018 (sonnet): CT-B1–CT-B10, CT-B2P, CT-B8P in `src/trade/create/`, with `/trade/new` in Buy mode and `/trade/[id]/complete`.
  No backend or api-client change. Review: 4 must-fix (Park submit dead end, double-submit, funding not blocked for a spec still
  holding "Seller to confirm", axe gaps) and 8 should-fix items. All were fixed except `next/link`, declined per T-110.
  E2E is waived because there is no harness. The visual check in `docs/ui-review/T-192/` reports 3.3–6.6% differing pixels
  with the shell masked. The difference is copy and data, not layout, and the deviation was accepted. Checks in the worktree
  and again on `main`: package build, then lint, typecheck and test for web-app-ui (735) and api-client (278), plus the format check.
- F-030 backend (opus, money): T-075 refunds and T-066 post-funding cancellation, migration `0049_refunds_cancellations`,
  routes, and the shared-types and api-client hooks. Implementer: backend 5478 tests (infra on), api-client 287, shared-types 199, migration
  safety clean. Review: 1 must-fix (an approved cancellation can be stranded by a hold, with nothing to re-drive it) and 7
  should-fix items, recorded in the T-066, T-075 and F-030 status lines. Stopped at 85% of the 5-hour window, because an opus
  fix phase would have crossed 88%. The branch is clean and committed (10 commits). Nothing is merged.
- Feature costs, together: 5h-cost=70 week-cost=9. F-018 (implement+review+fix+merge) was about 25, and F-030 (implement+review) about 45.
- Next: resume F-030. Resume its implementer as fixer, or start a fresh opus fixer with the review items from the status lines.
  Then merge (full backend suite with `KOMTRU_INFRA_TESTS=1`, migration safety), then the T-119 UI layer. After that, F-023,
  F-028 and F-029 in journey order. F-037, F-044 and F-045 remain Backend done, UI outstanding. The full
  `KOMTRU_INFRA_TESTS=1` run on `main` is still owed.

## 2026-11-12 09:14 WAT — skipped: locked (lock from 2026-11-12T05:57:00Z; 5h 51%, week 68%; active run merged F-019 at 09:03 WAT and committed at 09:10 WAT)

## 2026-11-12 09:30 WAT — run summary

- Usage at start: 5h 1%, week 61%. At end: 5h 53%, week 68%.
- Found a stale lock from 01:24 WAT. That run never logged. It started the F-019 UI and the F-030 fix phase, spent about
  14% of the week (47→61), and died without closing. Its work was on the branches, so nothing was lost.
- Capacity: 2 (est 25, est_week 4: 1 + 2×25 ≤ 90; 61 + 4 ≤ 85). Both slots went to the in-flight work. F-019 is web-app-ui with
  no migration. F-030 is backend-api with migration 0049. Test prefixes were `komtru_f019` and `komtru_f030`.
  Features: F-019 (merged, Done), F-030 backend layer (merged; the feature is Backend done, UI outstanding).
- F-019 (sonnet): CT-S1–CT-S5, CT-S2F, CT-S6, CT-S7. A fresh implementer finished the visual check (`docs/ui-review/T-193/`; CT-S5
  is 19.9% off because of a 60px offset with no stage rail, and the rest is 9.8–11.7%, mostly shell and content) and the verification.
  Review: 2 must-fix (a stale category spec sent after a Back and title edit; the proof uploader losing its attachments on Back
  while their ids were still sent) and 6 should-fix items. All were fixed. web-app-ui 778, api-client 278. E2E is waived (no harness).
- F-030 backend (opus fixer): the must-fix is fixed. The re-drive sweep now re-decides an approved refund that a hold stranded.
  Should-fix items 2, 3, 4, 5, 7 and 8 are fixed. Item 6, failed-refund recovery, is deferred to T-076. The fixer also fixed an
  api-client typecheck that was already broken on the branch.
- Merge checks:
  - In each worktree: package build, then lint, typecheck and test, the format check, and migration safety (0 errors).
  - On `main`: the whole-repo `turbo run lint typecheck test --force` with `KOMTRU_INFRA_TESTS=1` gave 36/37. Only the
    backend-api test task failed, under load. Re-run alone it passed (313 files, 5498 tests), so the full infra run on `main`
    that was owed is now done. migration:safety on `main` has the expected "baseline is this commit" warning.
- Feature costs, together: 5h-cost=52 week-cost=7. That covers F-019 (finish, review, fix, merge) and F-030 (fix, merge).
- Next: the F-030 UI layer (T-119), then F-023, F-028 and F-029 in journey order. F-037, F-044 and F-045 remain Backend done,
  UI outstanding. Watch backend-api for flaky tests under turbo load.

## 2026-11-13 13:00 WAT — run summary

- Usage at start: 5h 4%, week 69%. At end: 5h 25%, week 71%.
- Capacity: 1 (est about 30, est_week 4). The only other candidate, the F-030 UI (T-119), is also web-app-ui, so the two could not run in parallel.
- Features: F-037 (merged, Done).
- F-037 viewer seam (opus, because the feature absorbs T-073 and the work is session security). This closes the owner's 2026-11-12 yes.
  - Backend: new route `GET /me/viewer` in trades, returning `{hasSold, certifiedMerchant}`, CONSUMER only, at 60 per minute per user and IP.
  - Session hint: app-kit's auth route seals those facts into the HMAC-signed `komtru_session` hint on sign-in and refresh, through a `describeSession` option.
  - `resolveViewer` opens the hint, falling back to anonymous.
  - No migration. Test prefix `komtru_f037`, Redis db 3.
- Review:
  - 1 must-fix: the viewer read did not forward `x-forwarded-for`, so the IP rate limit keyed every user on the web server.
  - 5 should-fix items:
    - keep the facts on a failed refresh read, for the same subject only (a digest of `sub`);
    - skip the read for non-CONSUMER sessions;
    - add tests for the STAFF 403 and the 429;
    - fix a timeout listener leak;
    - make `seal` strict.
  - All were fixed.
- Merge checks:
  - In the worktree: package build, then lint and typecheck for the five touched packages, and the format check. The fixer's full suites passed: backend-api 5513, web-app-ui 790, app-kit 280, api-client 290, shared-types 203.
  - On `main`: package build, then turbo lint, typecheck and test with infra on, across the touched packages and the apps that consume app-kit, gave 27/28. Only backend-api test failed: 1 failure, the `relay.int.test.ts` "waits for an older uncommitted transaction" timing test, at 4.6s under load. It passed 3 out of 3 times alone. The merge touched no platform/events code.
  - format:check is clean.
- Feature costs: F-037 seam (implement+review+fix+merge) 5h-cost=21 week-cost=2.
- Next: the F-030 UI layer (T-119), then F-023, F-028 and F-029 in journey order. F-030, F-044 and F-045 remain Backend done, UI outstanding. The relay test is flaky under turbo load and is a candidate for F-005.
- **Concurrent work:** during this run, while this run's lock was held, another session merged F-028 (`5cf0239`, `946904d`) into `main`. It also left worktrees `f-023-workspace-terms` and `f-029-proof-media` in flight. F-028 was already on `main` when this run did its post-merge checks, so those checks covered it. The next run should resume F-023 and F-029 as in-flight work before starting F-030 UI. It should also find out why that session did not honour `.claude/manager.lock`.

## 2026-11-13 15:45 WAT — run summary (second session, alongside the manager's F-037 run)

- Run by a second Claude session at the owner's request ("take up a few more tickets in sub agents"), concurrently with the scheduled manager run that held the lock from 12:04Z. **The lock was not taken and `docs/manager/` was not written to while that run was live.** Features were chosen to miss F-037 and F-030 entirely.
- Capacity: 3, on a separate account's budget, so the Pro gates in MANAGER.md step 0 did not bind. Features: F-023 (merged, Done), F-028 (merged, UI complete except CWT-S13), F-029 (merged, Done).
- All three are frontend-only MVP features whose backends were already merged, none adds a migration, and each ran in its own worktree with its own `KOMTRU_TEST_DB_PREFIX`.
- **F-028 (T-195, sonnet):** CWT-S08–S13 in `src/trade/delivery/`. Review: 1 must-fix, 6 should-fix, all fixed. The must-fix was a **regression in shipped F-026 work** — repointing `shipHref` to the new `/dispatch` stranded the seller's "Report delivery", which lived only on the old `/ship` page. Merged first, at 5cf0239.
- **F-023 (T-194, sonnet; reviewed on opus because it modified the live escrow payment flow):** 12 screens, with TW-03 and CWT-S03–S07 redrawn in place in F-024's `FundTrade.tsx` plus a new CWT-S04 review step. Review: **2 money must-fixes**, 9 should-fix, all fixed. (1) CWT-S07 had promoted "Try payment again" — a server-side abandon-and-remint — to the primary action on the screen a delayed bank transfer lands on, inviting a double payment. (2) CWT-S06 asserted held funds and a pending payout unconditionally, on a screen reachable for SETTLED and RESOLVED_REFUNDED. The transaction machinery was correctly left alone and no payment assertion was weakened.
- **F-029 (T-197, sonnet):** PM-1–PM-8 in `src/trade/proof/`. Review: 3 must-fix, 9 should-fix, all fixed. **It collided with F-028 on `/trade/[id]/evidence`:** both added the route, and resolving in F-029's favour would have compiled on each branch and broken `main`, because F-028's `delivery/Evidence.tsx` imports a `ProofTile` that F-029 deleted. Resolved by keeping F-028's page as the host for F-029's PM-6 layout.
- **Machine load is the real cause of the "backend-api is flaky under turbo load" note.** With two sessions testing at once the whole-repo run on `main` failed twice with _different_ suites down (backend-api, then app-kit), both on 5-second timeouts, at load average 82 with 62 node processes. Each suite passed alone and `--concurrency=2` gave 37/37. Check `uptime` before debugging a whole-repo failure.
- Verification on `main` after each merge: packages build, then `turbo run lint typecheck test --force --concurrency=2` **37/37**, and `pnpm format:check` clean. Infra tests were not run (the other session was using the shared Postgres and Redis).
- Feature costs: not comparable to the manager's 5h/week percentages — a different account and plan. Subagent token spend was roughly 1.7M across three implementers, three reviewers and three fix passes.
- Next: F-031 (T-198) is the newly Ready MVP feature. F-030's UI (T-119) is still outstanding and was deliberately left to the manager. F-037, F-044 and F-045 remain the Backend-done-UI-outstanding group; F-044 and F-045 still wait on F-046.

## 2026-11-20 16:30 WAT — run summary (interactive, at the owner's request)

- Usage at start: 5h 16%, week 33%. At end: 5h 87%, week 42%. Stopped at the 88% checkpoint; the window resets 19:50 WAT.
- The scheduled `komtru-build-manager` task is **disabled** (last run 2026-11-13); this run was started by hand.
- Capacity: 2. F-032 close-out (web-app-ui, no migration) and F-065 (backend logistics + identity, logistics-ops, migration 0057).
- **F-032 (sonnet):** visual check run on all 12 built screens (5.8–15.1%, mostly the 28px shell offset). Fixed: Seller-8 unreachable (new `/trade/[id]/dispute/respond`), item card titled with the trade code, H1 "awaiting" on a decided case. Review: 2 must-fix (stale ui-review banners/tables), 5 should-fix, all fixed. The money one: Seller-8 and Y1 offered "replacement" as `RELEASE_SELLER_FULL` on an unenforced promise; hidden on both, since replacement is F-034's. Merged `b955d312`, pushed; CI green. Still **not Done**: the withdrawal fix.
- **Owner answers (2026-11-20):** withdrawal resumes inspection with the time left; a dispute opened from `SHIPPED`/`UNCONFIRMED_DELIVERY` returns the trade to that status; F-032 is Done without the evidence uploader. The withdrawal needs a migration (`trade_action` enum value + re-emitted `trade.is_valid_transition`, and the `state-machine-sql` parity test must read the newest redefinition), so it follows F-065's 0057.
- **F-065 (opus):** both layers built, 9 commits, on `f-065-logistics-companies`, **unreviewed**. The orchestrator ran the logistics integration tests: 1 failure, `FOR UPDATE OF` a schema-qualified name in `materialiseInvitations`, fixed (`374a7879`), now 50/50. Its eight open questions are in the agent report below and need the owner:
  - pending invitees with no account get no notification (notify addresses only users);
  - invitation lifetime 7 days, copied from staff invitations, no sweep;
  - `LAST_ADMIN` counts only ACTIVE admins;
  - Park members can use the portal team endpoints on the backend (only the frontend redirects them);
  - a disabled company's members can still sign in;
  - inviting someone ACTIVE elsewhere is allowed until they activate;
  - `DELETE /logistics/invitations/:id` added (not in the spec);
  - a duplicate pending invitation returns a generic `409 CONFLICT`.
  - Outstanding regardless: the logistics-ops Vercel project and DNS.
- Feature costs: F-032 close-out (visual check, review, two fix rounds, merge) and the F-065 build together 5h-cost=71 week-cost=9. F-065 alone was most of it (an opus build of ~500k subagent tokens).
- Next: review F-065 on opus, fix, merge, then the F-032 withdrawal (opus, migration 0058), which makes F-032 Done.

## 2026-11-28 23:30 WAT — run summary (interactive, at the owner's request)

- Started by hand ("all three in parallel": F-032, F-040, F-065). At most two agents ran at once, per `parallel-work.md`.
- **F-032, Done.** The withdrawal branch `f-032-withdrawal` (built 2026-11-21 and never merged) was reviewed on opus. No must-fix. Two should-fixes were fixed: an `UNCONFIRMED_DELIVERY` return with no grace clock is now refused instead of stranding escrow, and a clock a sweep cancelled mid-dispute is now found. Merged in `9f44db69` with migration `0058_dispute_withdrawal`, and `migration:safety` was clean. CI was green on `aa2b66cc` (repo, web-app-ui, backend-api, including the formerly skipped int test), and the staging backend deployed `aa2b66cc` from `staging`.
  - **Owner, to confirm:** the branch also resumes the `SHIPPED` delivery deadline and the `UNCONFIRMED_DELIVERY` grace clock on the same time-left rule. The ruling named only the status.
  - **Owner, to decide:** do trades stranded in `DISPUTED` by withdrawals on staging before this fix need a one-off repair?
- **F-040, built and visually checked, not Done.** All seven screens were scored through the stand-in (5.6–15.0%). The real deviations fixed were SO2's two columns, SO3's compact upload boxes, and plain CAC and account-number inputs. Merged in `aa2b66cc`. It is still blocked on the T-055 bank name-match sign-off and the open F-040 questions above.
  - **New owner questions:**
    - SO2's lead sentence hard-codes 48h/24h while the tiles show the published standards.
    - The shared `ScreenHeader` has no top bar or circled back control, which causes most of the SO1–SO4 diff.
    - M2, SO5 and BVR1 show buyer tabs where the reference draws seller tabs.
- **F-065, owner answers (2026-11-28):**
  - invitees with no account are sent an SMS or email sign-up link;
  - members of a disabled company may sign in **read-only**;
  - Park members are refused on the portal team endpoints, enforced on the backend;
  - the other five questions stay as built.
  - Built on `f-065-owner-answers` (migration `0059_notify_address_recipients`, which lets notify address a non-user through `logistics.invitation:<id>`). A review is in progress; it is not merged.
  - **New owner questions:**
    - a per-address or per-company cap on invitation messages (re-inviting repeatedly sends a message each time);
    - staging sends real SMS and email, so a staging invite messages a real person;
    - staff can still onboard or invite into a disabled company.
- **F-065 hosting.** The owner chose a new project and moving the domain. Vercel project `komtru-logistics-ops` was created from the monorepo: root `apps/logistics-ops`, production branch `staging`, Node 22.x. It has the staging API, socket and app URLs and a fresh session secret. Its first build is Ready.
  - **Still to do:**
    - move `staging-logistics.komtru.com` off the old `web-logistics-ops` project (old repo `Komtru/web-logistics-ops`). The move was not done here;
    - add `https://staging-logistics.komtru.com` to `ALLOWED_ORIGINS` and `SOCKET_CORS_ORIGINS` in `/srv/komtru/.env.backend` on the staging host. Its CORS preflight is refused today.
- Next: merge the reviewed F-065 follow-up, finish the hosting, then a staging check of the portal to close F-065. F-016, F-033 and F-035 are now unblocked by F-032.
- **Later the same night:**
  - The F-065 owner-answers branch was reviewed on opus. One must-fix: the invitation sign-up link was hard-coded to production; it now uses the new optional `NOTIFY_APP_URL`, falling back to production's app. Two should-fixes were fixed: operators now get the specific 403 codes, and 0059 gained a `NOT VALID` one-recipient CHECK.
  - Merged in `08e751c1`. CI's first run failed only because the new Park tests assumed the 0057 seed row, which every test truncates. Re-seeded in `d438a1c7`; CI was then green and staging deployed `d438a1c7`.
  - **Staging trade links pointed at production.** `APP_ORIGIN` was hard-coded in `trades/infrastructure/notifications.ts`, and both `shareUrl` and every trade notification used it. They now read `NOTIFY_APP_URL` (`cdb40547`); CI is green and it is deployed.
  - On the staging host, `/srv/komtru/.env.backend` now sets `NOTIFY_APP_URL=https://staging.komtru.com` and adds `https://staging-logistics.komtru.com` to `ALLOWED_ORIGINS` and `SOCKET_CORS_ORIGINS`. Backup: `.env.backend.bak-20261128`. Production leaves `NOTIFY_APP_URL` unset.
  - **Still open for F-065:**
    - move the domain to `komtru-logistics-ops`; the owner is doing this;
    - a staging check of the portal;
    - the console has no screen for onboarding a logistics company (admin API only).
  - **New owner questions:** should a pending invitation to a now-disabled company still send its message, and still become a membership?

## 2026-11-29 — batch 1: F-016 and F-035 merged to staging

- **F-016** merged (`87c17b2d`, migration 0060, invariants and lock recorded in `dc513545`); CI green on all three workflows. Built, awaiting staging check.
- **F-035** merged (`741af062`, no migration); CI pending at the time of writing. Built, awaiting staging check.
- **Not yet done:** batch 2 (F-052, F-033) and batch 3 (F-031) were not started — the session hit its usage limit. Backend deploy log not yet checked for "fetching staging" on these merges.
- **Owner questions — F-016 (reputation):**
  1. Decay: the feature map says "decay"; M12 defines none and none shipped. What is the rule?
  2. Cancellations: CANCELLED_REFUNDED currently counts against **both** parties, which floors a buyer whose seller could not fulfil. Who is at fault, and do pre-funding cancels, declines and expiries count? Decide before staging data accrues.
  3. Dispute fault is attributed only on a full outcome (full refund faults the seller, full release faults the buyer); partial and mediated outcomes fault no one. Confirm.
  4. M12's v1 coefficients cap a perfect record at 80. Intended, or retune?
  5. Should a block end open negotiations, and should the blocked person still see the blocker in party lookup?
  6. Public rater names: "first name + last initial" to strangers, or handle only?
- **Owner questions — F-035 (dispute decisions, money):**
  1. Appeal overturn after money has moved (M3 §6 executes at decision; seller may already be paid). No reversal rule exists; OVERTURN is refused with a 409. Alternative: hold execution until the case is CLOSED.
  2. A seller share smaller than the frozen commission is refused (moot at Q14's 0%). Full refund takes no commission — confirm.
  3. Every partial resolves the trade as RESOLVED_REFUNDED; should the console also offer RELEASE_SELLER_PARTIAL?
  4. Parties are not notified of a decision. Wanted for MVP?
  5. A failed dispute refund has no retry path (same gap as T-075).
  6. Non-money: a lead must reassign an abandoned case before another reviewer can decide it. Agree?

## 2026-11-29 — batch 1 follow-up, batch 2 and batch 3

- **CI fix after F-035:** the escrow-released consumer contract test still expected two fields after F-035 added `outcome`; fixed in `5d78a50e`. CI green; the backend deploy log reads "fetching staging" and deployed `5d78a50e` (F-016 and F-035 live on the staging backend).
- **F-033** merged (`6dce66e3`), CI green. Partly built; stays Not started (see FEATURE_MAP).
- **F-052** merged (`ca80f53b`, migration 0061, `migration:safety` clean).
- **F-031** merged (`a3bbb00e`).
- **Owner questions — F-033 (return track, money):**
  1. On a refund with return, does the refund move at agreement or after the seller confirms the item is back? [Default, built: at agreement, per Q10 and F-035.]
  2. Who pays return shipping, and is any fee kept? [Self-arranged; Q4 refunds the protection fee on a full refund.]
  3. Is there a return window, and what happens when it lapses (RX-09)? [None.]
  4. Can the seller report a problem with the returned item and pause anything (RX-06/RX-08)? [No; the money has moved; one appeal only.]
  5. Should a TrustOps reviewer be able to decide "return and full refund"? [No; reviewers decide money outcomes only.]
- **Owner questions — F-052 (risk):**
  1. "Above a limit, a second person": the limit is undocumented. Shipped 24 hours (`risk.single_reviewer_max_hold_hours`); a freeze or indefinite restriction always needs a second approver (D1).
  2. Only VELOCITY_PAYMENT_DECLINE (3 declines in 60 min → 24h payout hold) is seeded, the one rule M13 documents. Thresholds for cancellation velocity, proposal velocity, shared device and session reuse are needed before those signals restrict anyone; until then they are recorded and staff open reviews by hand.
  3. Risk score weights are all 1 (internal only). Confirm or supply weights.
  4. A BLOCK watchlist hit freezes until the entry's end date; maximum entry life 365 days. Confirm.
  5. Should data and legal requests live on OP-44 once M15 exists?
- **Owner questions — F-031:**
  1. IE-03: may the seller add a note when accepting or declining an inspection extension? (Needs a backend field.)
  2. SP-M22: can a delivery address change after funding? If so, who confirms, who pays any courier difference, and until when? [Not changeable from the app.]
  3. SP-M24: a "needs a response" flag, a link to the trade, and a mark-all-read route?
  4. SP-M21: platform search and outcome filters for trade history? [Client-side over loaded pages.]
  5. WD-01: a distinct "withdrawn" status, or the existing CANCELLED with no agreement? [Existing CANCELLED.]

## 2026-12-03 — the staging check becomes a thing, and F-060 Park onboarding

Started by hand ("what can we do next?"), then the owner chose clearing the staging checks and, mid-run,
asked for the harness and the Park chain in parallel. Two implementers, then two reviewers on F-060.

- **The staging check now exists.** Nothing in the repo defined it, which is why six features had been
  sitting at `Built, awaiting staging check` with no way out. New `tools/staging-check/` drives the real
  `staging.komtru.com` with Playwright: an allowlist refuses `komtru.com`/`api.komtru.com` in code (not in
  a doc), https is required, and personas live on `komtru.invalid` with drama-range numbers. 38 tests,
  merged in `67e4cb36`. Runbook: `docs/runbooks/staging-check.md`.
- **F-016 walked and passed, 24/24 steps**, against backend `ca80f53b` (`docs/staging-check/F-016/result.md`).
  **It is still not Done**, and the walk is what found the reason: a passport resolves by username or
  storefront slug, the backend has `PUT /me/username`, and **no screen in `web-app-ui` sets one**. All nine
  staging accounts have `username = NULL`, so before the harness provisioned personas no passport on staging
  could be opened at all, and no real seller can get a passport URL today. New status value
  `Built, staging check passed` (vocabulary widened in `scripts/test/progress-tickets.test.ts`).
  - **Owner, to decide:** where the username screen belongs — inside F-016, or F-046 account settings.
- **Two docs were wrong, both corrected.** `MAILJET_SANDBOX=false` on the staging host with
  `NOTIFY_SMS_DRY_RUN=true` and `NOTIFY_PUSH_DRY_RUN=true`; the deploy runbook claimed all three were pinned
  `true`. And `staging-logistics.komtru.com` is live (307 to its own `/sign-in`), so F-065's DNS move is done.
- **A CI flake worth fixing, not yet fixed.** `test/modules/identity/http/staff.support.ts:139` activates TOTP
  with a code signed at `totpStep(now) - 1`. `verifyTotp` accepts ±1 step, so a rollover between signing and
  verifying puts the code two steps back and the activation answers 422. It failed `backend-api` on
  `67e4cb36` and is unrelated to that commit. **Signing at the current step is not the fix**: `verifyTotp`
  stores the matched step as a replay floor and requires `step > floor`, which is exactly why activation
  signs one step back — activate on the current step and the next login's code is refused. The fix has to
  remove the race instead: wait for the boundary when the current step is nearly spent before generating, or
  retry the activation once. Same pattern in `mfa.routes.int.test.ts:149`,
  `mfa-login.service.int.test.ts:52` and `login.mfa-enumeration.int.test.ts:124`. Not fixed here.
- **F-060 Park hub onboarding built**, branch `f-060-park-onboarding`, migration `0062_park_schema`,
  `migration:safety` clean (63 migrations, 290 invariants). All 11 screens exist: PH1–PH6, PA7, PA8 in
  `web-app-ui`, OP-07–OP-09 in `operations-app`, and `park-agent-app` stood up as a Next host with LOGISTICS
  sign-in. Not merged at the time of writing — the review found a dead end for users and a custody-rights
  hole, and the fixer is working.
  - Backend review: **no must-fix**. Authorization, the locked-row state machine, the migration's recorded
    invariants and the no-money claim (design C23) all held up under checking.
  - Being fixed: PA8's "Fix <field>" looping back to a screen that will not render the form (only name and
    documents were ever fixable); PH2–PH5 not checking the phase; PH1 missing the city-request flow T-130
    requires; `park-agent-app`'s workflow missing its `env:` block; `changePrimaryAgent` granting release
    rights without the identity ≥ 2 gate activation enforces; `assignApplication` returning a hard-coded
    status; duplicate-hub whitespace normalisation disagreeing with its index; a TrustOps-registered draft
    being editable and submittable from the applicant routes; the api-client missing the registration
    endpoints; and `T-091 (done)` overstating what was built.
  - **Owner questions — F-060:**
    1. `review_due_at` defaults to 180 days after activation. Right?
    2. When the primary agent changes, the old primary is demoted to least privilege. Confirm?
    3. Members of other courier companies are blocked from becoming Park agents. Confirm?
    4. Should staff be able to type a NIN or BVN for an agent? Today identity verification is the agent's own
       account level.
    5. Do you want the per-right checklist at approval in OP-08, or does TrustOps adjust rights on the hub
       afterwards? (Approval currently grants receive, inspect, release and add-staff.)
    6. Is a video slot wanted on PH3? It needs upload support for video.
    7. A TrustOps-registered draft is shared with the agent today. Default taken: refuse the applicant routes
       while it is `TRUSTOPS_REGISTERED` and `DRAFT`. Confirm, or let the agent co-edit it.
    8. Is sharing `park.view` for KYC document access intended? Merchant uses a dedicated
       `merchant.application.view`.
  - **Owner task:** create the Vercel project and DNS for `park.komtru.com`, with
    `NEXT_PUBLIC_KOMTRU_APP_URL`, `NEXT_PUBLIC_KOMTRU_API_URL` and `KOMTRU_SESSION_SECRET`.
  - **Parked, not fixed here:** the generic `POST /cases/:id/decisions` can strand a park application (case
    DECIDED, application stuck, no recovery transition) — inherited from the merchant pattern, needs its own
    change.
- **Next:** merge F-060 once the fixer is green, then its staging check. The remaining four walks (F-031,
  F-035, F-052, F-065) are stubbed but unimplemented, and every one of them writes, so they need two browser
  contexts and a decision about side effects on a staging that mails real people. A walk that follows an
  emailed link also needs a persona with a real inbox, which `komtru.invalid` cannot be.

### 2026-12-03, later — F-060 merged, CI green, and the Park app's hosting

- **F-060 merged** in `7c0c5e33` after two reviewers and a fix round (all 10 items). Migration `0062`,
  `migration:safety` clean, park backend suite 105/105 re-run by the manager. CI went green on `8618d39e`
  across all seven workflows.
  - **One real bug CI caught that review did not:** the new `park-agent-app` build job set
    `NEXT_PUBLIC_KOMTRU_LOGISTICS_URL`, which `turbo.json`'s `build` task did not declare, so turbo stripped
    it before the build. Next inlines public variables at build time, so a deployed build would have sent
    non-Park logistics members nowhere. `test/ci-workflows.test.ts` asserts the correspondence and failed.
    Fixed in `8618d39e`.
- **Worktrees cleaned.** All 19 under `.claude/worktrees/` were fully merged into `staging`; removed, 21 GB
  freed, all 28 branches kept. Uncommitted F-070 work (the delivery `Frame`'s sticky second column for DX-24
  and DX-25) was committed to `f-070-desktop-issues` first, in `1970fc21` — unreviewed, unmerged.
  Stale worktrees had been making local `vitest` runs scan up to 18 copies of every test file.
- **Park app hosting, partly done (owner asked for staging and prod).** Two Vercel projects created with the
  CLI under team `komtru`:
  | Project                  | Domain                    | Branch it should build |
  | ------------------------ | ------------------------- | ---------------------- |
  | `komtru-park-agent`      | `staging-park.komtru.com` | `staging`              |
  | `komtru-park-agent-prod` | `park.komtru.com`         | `main`                 |
  - Done: both domains attached and verified, GitHub repo connected, and all five environment variables set
    on Production and Preview (app, API, socket and logistics URLs, plus a distinct generated
    `KOMTRU_SESSION_SECRET` per project, held only in Vercel).
  - **DNS for the owner at qservers:** `CNAME staging-park → 32ee5a25effb328a.vercel-dns-017.com.` and
    `CNAME park → a3032884e953179c.vercel-dns-017.com.` Same per-domain-CNAME pattern the other subdomains
    already use.
  - **Still wrong, and the CLI cannot set it** (no command exists for these; they need the dashboard or the
    REST API): both projects read Root Directory `.`, Node 26.x, Framework `Other`, default build and install
    commands, and Production Branch `main`. They must match `komtru-logistics-ops`: root
    `apps/park-agent-app`, Node 22.x, Next.js, build `cd ../.. && pnpm exec turbo run build
--filter=@komtru/park-agent-app`, install `cd ../.. && pnpm install --frozen-lockfile`, output `.next`;
    and `komtru-park-agent` needs Production Branch `staging`.
  - **Until then both projects are connected to the repo and will build on pushes**, producing failing or
    empty deployments. Disconnecting git on both is one CLI command each if the noise matters.

## 2026-12-04 — F-052 proved on staging, and F-035 proved impossible in one run

Picked up the half of the staging checks that was left: F-035 and F-052, the two that need a staff
session on the TrustOps console.

- **The blocker I had recorded for both was wrong.** It said "no staff persona on staging — a staff
  account is created by invitation, not by the provisioner". The persona already exists: `trustops`
  signs in to `staging-ops.komtru.com` through the real two-step form, with a TOTP seed the
  provisioner sealed onto the account and the narrow roles `DISPUTE_REVIEWER` and `FRAUD_ANALYST`.
  Deny-by-default is visibly real — the same session is refused `/identity/flags` with "This section
  is not part of your role".

- **F-052 passes, 75/75 steps**, across two apps at once (`docs/staging-check/F-052/result.md`). A
  reviewer opens a review on a named person, takes the case, pauses their trading for 24 hours, and
  the buyer's completed proposal is then refused on Send. The clean-up lifts the hold, sends the same
  proposal successfully on the retry, withdraws the trade and clears the case. Status moved to
  `Built, staging check passed`. **Not Done:** the review is opened by hand, not by a rule firing;
  only one rule is seeded; a FULL_FREEZE needs a second approver the harness does not have; OP-44 and
  OP-45 are untouched.

- **F-035 cannot be checked in one run, and this is now written down properly.** A dispute reaches
  the console queue only when its evidence window closes. Funding is possible — staging holds
  Paystack **test** keys, so a checkout can be driven with a test card — but
  `disputes.evidence_window_days` is an INTEGER with `min: 1` and `evidenceDeadline` takes whole
  days, so the shortest window the platform can be configured to is **24 hours**. Proving F-035 needs
  a two-phase check (a `stage` run that funds and disputes, a `decide` run a day later), which is a
  harness change rather than a walk. Writing the dispute straight into the database would make the
  check a lie about the thing it checks. **Owner's call whether the two-phase check is worth
  building.**

- **Five findings against F-052**, all in the record, the first two worth the owner's attention:
  - A paused buyer is told only "Please contact support and we will help." The platform refuses with
    two sentences — what happened, then who to ask — and the review screen draws the second alone.
  - Nothing warns them until the last button. They name the seller, describe the item, agree a price,
    choose a delivery address and read the terms, and are refused on "Send Trade proposal". The
    screen's existing "You can't buy on this account right now" banner is about merchant capability
    (`allowedRoles`) and never consults a restriction.
  - A fraud analyst cannot look anybody up. Opening a review needs the person's `KMT-U-…` typed in,
    and no consumer screen shows it; the console's People section is a different role and Trades is
    not built.
  - The risk console never shows a person's name, only `username ?? publicId`.
  - "The case is cleared." is unreachable: clearing ends the case, which replaces the panel that
    banner lives in.

- **Four harness faults, each of which failed a walk against a correct screen.** Worth recording
  because the first one produced a _false pass_, which is the failure mode that matters:
  - A click waited out its timeout on a button that had already done what was asked — console
    buttons rename themselves while busy ("Record decision" → "Recording…"), so the locator stops
    matching mid-press. It is forgiven now, but only for a control the harness saw first. The version
    that forgave any unfindable target reported **"lift the trade hold — pass" for a run that never
    applied one**.
  - A press aimed at a radio hit the one-pixel `sr-only` input under the card it is drawn as.
  - `expectNoText` sampled once, so a restriction lifted a moment earlier read as still in force.
  - A failing second factor threw out of `signIn` instead of being reported as a sentence.

- **Housekeeping.** The provisioner now prints each persona's `KMT-U-…` reference and the registry
  carries it (no screen shows it, so a walk naming somebody to staff has no other way to learn it);
  findings are printed in the record on a pass as well as a failure; `docs/runbooks/staging-check.md`
  was rewritten where it still described the F-016-only world; `apps/CLAUDE.md` now says the Park
  agent app is deployed.

Progress unchanged at **MVP 33/66 (50%), Total 33/84 (39%)** — a staging check produces evidence,
not a Done feature.

## 2026-12-04 — F-061 Park custody, interactive run

- Owner directed the Park chain (F-061 → F-062 → F-063) ahead of the desktop/tablet queue.
- **F-061 merged** as `chore(merge): merge F-061 park custody arrivals, inspection and incidents`. Both layers in one cycle: T-092 backend, T-170–T-172 frontend. No migration; F-060's schema already carried the custody tables.
- Roles: one opus implementer (T-092, security-sensitive — PIN generation, hashing, attempt caps), one sonnet implementer (the app), one sonnet reviewer, both implementers resumed as fixers.
- **Five defects the tests did not catch, each found by a different means.** Worth recording because the pattern repeats: (1) a damaged or tampered seal was logged and then the parcel moved on anyway, with no hold on the trade — found by the reviewer reading criteria against code; (2) the arrival route authorised _after_ it looked up, letting any logistics session probe which 5–8 digit trade codes have live parcels — reviewer; (3) the custody timeline had no deterministic order, because two rows written in one transaction share `now()` — found by the orchestrator actually running the suites the implementer could not; (4) `livePin` handed rows containing `pin_hash` and `pin_enc` to the agent surface, saved only by a controller projection — implementer, during the fix round; (5) **a park agent could never finalize a custody photo**, because the repo's only finalize route is `CONSUMER` scope against a strict-equality check, so every inspection would have 422'd — found by the frontend agent trying to use the API, and invisible to every backend test because they stub that port.
- **The lesson for the next cycle: a stubbed port agrees with itself.** Three of the five above were only visible from outside the module that owned them. The integration suites the implementer wrote but could not run had 7 of 44 failing on first execution, including the replay test the "a double release is impossible" claim rested on.
- Next: F-062 (T-093 trade integration, T-173 safe handover). T-093 must match two F-061 decisions — a null `origin_hub_id` means one hub at both ends, and `park.parcel.received` now carries `finalHub`, which is what tells T-094 when to send the buyer the cash-fee notice. Then F-063. The park chain's staging check needs a provisioned park-agent persona and a real device for the barcode scanner.

## 2026-12-04 — owner decision: the end-of-trade review joins the MVP

- **F-038 "Leave a review" is in the MVP as of today**, by the owner, and `T-127` moves from
  `MVP.md`'s deferred list to a new `### Reviews at the end of a trade (1, added 2026-12-04 by the
owner)` section. MVP features go 66 → 67; the headline reads **MVP 33/67 (49%)** on the same 33
  done, which is the arithmetic of widening the cut, not a regression.
- **There is no survey in the plan and never was** — the owner asked for "the survey/review step"
  and the only end-of-trade feedback artefact anywhere in the tickets or the screen index is the
  star rating, its comment, and the rated party's one public response. If a satisfaction survey is
  wanted it is a new feature, not this one.
- **The engine was never the gap.** T-102 shipped `POST /trades/:id/rate` behind a configurable
  rating window and a pure `checkRatable`, `POST /ratings/:id/respond`, and the passport reads —
  and F-016's staging check passed with a buyer reading a seller's reviews. What is missing is
  everything that makes it a step: the three screens, the `api-client` bindings for the two write
  endpoints, and a prompt, because no notify template mentions a rating and so nobody is ever
  asked. That last one is the whole of the owner's "make sure it's reachable".
- F-038's note now carries an explicit done-bar — a buyer who has just completed a trade is asked
  to rate the seller and can do it from the trade itself — and cites **F-037** as the precedent to
  avoid: both layers built and merged, and the feature still not Done because no user could reach
  the screens.
- **Not started, and deliberately not started yet.** Two agents are already running (the staging
  check and F-062), and `parallel-work.md` records that three parallel tickets ran the budget out.
  F-038 takes the next free slot.

## 2026-12-04 — four staging checks in parallel with the F-062 build

- Merged `staging-check-dec04`: **F-060 61/61, F-084 35/35, F-083 31/31, F-082 26/26**, all against the
  deployed apps. F-082, F-083 and F-084 advance to `Built, staging check passed`; **F-060 deliberately
  does not**, because only the applicant half was reachable — the two questions above are what the rest
  waits on. The bars do not move: none of those statuses counts as done.
- **F-035 was dropped from this run on purpose.** Its walk is already written as a stub, blocked because
  `disputes.evidence_window_days` is an integer with a minimum of 1, so the shortest window the platform
  can be configured to is 24 hours and a decidable dispute cannot be produced inside a single run. That
  needs a two-phase harness — a `stage` run that funds and disputes, a `decide` run a day later — which
  is a harness change, not a walk.
- **Three defects the walks found on the real deployment**, none of which a local test would have seen:
  a link or bookmark straight to `/shop` draws Sell's dashboard under Buy's navigation, because the mode
  is a cookie the switch writes (F-083); PH1's "Motor park" is free text, so the duplicate-hub guard is
  only as good as two agents' spelling of the same terminal (F-060); and "Not now" on the verification
  card is stored per device, so the same person is asked again on their phone (F-084, intended, but it
  reads like a bug).
- **A harness defect worth recording, because it made a check capable of lying.** The consumer app draws
  its navigation and account list once per window size and hides all but one, so "Park Agent" matched
  three elements at 390px with the first two hidden — which timed a walk out on a row the screenshot
  plainly showed, and, far worse, meant an `expectNoText` could be satisfied by a permanently hidden
  duplicate while a visible copy sat on screen. Every step now targets the first _visible_ match.
- New `upload` step, so a walk can satisfy a mandatory photo gate. Its guard refuses anything but a bare
  file name in `tools/staging-check/fixtures/`: a deployed app would just as happily accept a real
  passport scan from Downloads or an SSH key, and the walk would read the same either way.
- Eight walks now exist. Verified by the orchestrator rather than taken on report: 91 package tests pass,
  the RBAC holders and the missing withdraw route were read in the source, and `targets.ts` and
  `personas.ts` were confirmed unchanged by the merge.

## 2026-12-04 — F-062 safe handover at the hub, interactive run

- **F-062 merged**, both layers in one cycle, built alongside the four staging checks; two agents at a
  time, never three. One implementer (resumed as its own fixer, so it kept its context) and one opus
  reviewer. No migration, so `0063` is still free.
- **The review earned its cost three times over.** Its first finding was a money defect the codebase had
  predicted in capital letters: `ledger/infrastructure/postgres/tradeRelease.ts` carries a CONTRACT that
  whoever writes a `trade_hold` must lock the trade `FOR UPDATE` in the same transaction, and ends
  "Nothing writes this table yet, which is the only reason the gap is theoretical today; it stops being
  theoretical the day it does." F-062 is the day it does, and the hold went in on a plain read — so a
  release posted at the same instant could settle to the seller **and** hold the trade. The sibling
  handler ten lines above took the lock; the pattern was known and not applied where it guards money.
  **No test anywhere would have gone red.** Both writers now lock first, and two concurrent-transaction
  tests prove it.
- Second: a `PARK_EXCEPTION` hold had **no exit in the product at all** — `clearException` had zero
  callers and zero tests, so an agent reporting a crushed box would have frozen escrow with no payout,
  no cancellation, and the overdue sweep waiting forever. Fixed with a STAFF route borrowed from T-095,
  which keeps the screen with T-095.
- **The defect neither the implementer nor the reviewer found, and what caught it.** Four subscriber
  names carried two dots; the bus's name rule allows one and throws inside `start()`. The park module
  would have **crashed every API and worker process at boot** — i.e. taken the staging backend down on
  deploy. It surfaced only when the fixer ran whole directories rather than its own files, because
  exactly one suite boots a real server. A test now starts the module against a real `createEventBus`.
  **Third cycle running, the escaped defect was at a boundary a stub hides** (F-061: a route scope no
  backend test crossed; F-062: a process that never actually booted). The lesson is holding: run the
  thing, not the unit.
- Also fixed: a C23 assertion that regexed `/fee/i` over JSON full of random UUIDs and failed about one
  run in twenty (`fee` is three valid hex characters); coverage never invalidated by an agent event,
  which T-093 requires and whose own test passed only by hand-calling the invalidator; a red route-label
  test that would have failed the workflow on push; queue head-of-line blocking on a locked PIN; two
  unpaginated reads; and an ageing sweep that opened HIGH-priority cases against hubs for parcels no
  seller had dropped off yet.
- History kept as ten commits rather than squashed: the tip is green, `--no-ff` preserves the branch as
  a unit, and rebasing a branch that touches the escrow hold paths to make two intermediate commits
  bisect-clean is risk without payoff.
- Verified by the orchestrator rather than taken on report: the bus name rule and the four renamed
  subscribers, `lockTrade` as the first statement of both hold writers, the staff clear route's scope
  and permission, no migration, no `trades → park` import, and the suites re-run here — **73 files,
  1036 tests** across park and trades against the real database.

## 2026-12-04 — the staging check learns to fund, and finds it cannot

- Merged `staging-check-funding`. The capability is built and tested (117/117 in the package); the new
  `F-024` walk reaches **91 of 92 steps** and then the platform refuses, correctly, because the seller
  persona is not identity-verified. **Nothing was paid and no checkout was ever opened.**
- **The money guard is code, not an observation.** `tools/staging-check/src/payments.ts` holds
  `assertTestPaymentKey` (a live key and "not a key at all" are separate refusals, mirroring
  `targets.ts`'s production-vs-unknown split), the provider's documented test card named once, and
  `guardFunding`, which **intercepts** the key-issuing response rather than listening for it — a
  `page.on('response')` listener fires in the same tick as the app's own `onSuccess`, and "we noticed
  afterwards" is not a guard. A refused key is answered with the platform's own body and an unusable
  key rather than an aborted request, so the app never shows a lie about a dropped connection.
- Keys were confirmed test-mode without any value being read or printed (`grep -c` on the prefix, which
  emits a count and nothing else); an earlier attempt that would have printed eight characters was
  refused by the permission classifier, correctly. Verified here too: the one key-shaped string in the
  diff is a synthetic fixture in a test and does not appear in `docs/specs/backend-apis.env`.
- **Two harness defects found on the way, one of them serious.** A negative assertion could pass _before
  the answer arrived_: three `expectNoText` steps after "Confirm & pay" all passed against a screen the
  failure screenshot plainly showed carrying the refusal, because "no match yet" read as "not there".
  That is the second time in one day a staging-check step could pass while the thing it denied was on
  screen — after the hidden-duplicate trap. Both are now in the troubleshooting table. The other: the
  record said "never asked for a checkout" about a request answered 403, conflating a platform decline
  with a harness key refusal — opposite facts, only one of which is an emergency.
- **Left on staging, deliberately un-cleaned:** two inert `PENDING_PAYMENT` trades (`KMT-5198425-NG`,
  `KMT-8979383-NG`), one delivery address on the seller persona, six placeholder item photos, and four
  notification emails per run between `komtru.invalid` addresses. The walk has no clean-up by design,
  argued in its `sideEffects`: clean-up steps run even after a failure, so a guard saying "only cancel
  an unfunded trade" would not stop the cancel after it, and cancelling a trade the walk did not create
  is worse than leaving one it did.
- **The one piece of good news:** F-035's `stage` half is now a short walk rather than a design problem
  — F-024's steps plus dispatch, delivery and "Report an issue", all of which exist. Only the 24-hour
  evidence window remains a shape problem. Its `blockedBy` is corrected; it used to claim "funding is
  possible", which is now known to be false.
- The Paystack-iframe half of the new `pay` step has **never been exercised**, because no run has
  reached it. The code, the runbook and the record all say so. The first run that gets that far is the
  thing that proves it.

## 2026-12-04 — F-038 leave a review, built the day it entered the MVP

- The owner brought F-038 into the MVP and asked that it be **reachable**; built end to end and merged in
  one cycle alongside the funding work. Implementer, opus reviewer, implementer resumed as its own fixer.
  No migration. One backend route added, `GET /trades/:id/rating`, because the entry point could not
  otherwise be drawn without computing the rating window on the device.
- **The gap really was the asking.** Nothing in the platform had ever invited a review; there was no
  notify template mentioning a rating. There is now, on trade completion, deep-linked to the form.
- **The must-fix is the most instructive defect of the day.** A double-submit was answered "The terms
  changed while you were looking" — `problemMessage` maps every CONFLICT to that — instead of "You have
  already rated this trade". The implementer had reported this one _fixed_, as a bonus find. It was not:
  the switch to `platformWords` only helps when the problem carries a `detail`, and both 409s passed
  their sentence as the `title`. **And the test that proved it fixed was built on a response shape the
  API cannot produce** — the server's title in the `detail` slot — so nothing would ever have gone red.
  The reviewer proved it rather than inferring it, by feeding `platformWords` a correctly-shaped problem
  and watching the wrong sentence come out.
- **The lesson sharpens the one from the last three cycles.** F-061: a route scope no backend test
  crossed. F-062: a subscriber name that crashed the process at boot. F-038: a _mock that was wrong_,
  not merely permissive. A fixture is a claim about what the other side sends, and nobody was checking
  that claim. Worth a convention: a fixture for a platform refusal should be built from the shape
  `platform/errors.ts` actually writes, and a test asserting "we show the platform's words" is only
  evidence if its fixture could have come off the wire.
- Also caught before it shipped, F-061's shape exactly: the new route's `CONSUMER` scope was right but
  unasserted, so flipping it to `PUBLIC` would have handed the other party's name and comment to anyone
  holding a trade uuid with the whole backend suite still green.
- Verified by the orchestrator rather than taken on report: `format.ts` untouched on the branch,
  `platformWords`' condition, both 409 call sites before and after, the corrected fixture, the added
  scope assertion, and the suites re-run here — **64 reputation tests** with infra on, **140 files and
  1915 tests** in web-app-ui.

## 2026-12-04 — owner ruling: the local walk replaces the staging check as the bar for Done

- **The owner replaced the staging check with the local end-to-end walk as the requirement for `Done`**, and
  granted permission to seed whatever users the walks need, generate their tokens, and drive a real local stack
  with Playwright. New runbook: `docs/runbooks/local-check.md`. `docs/runbooks/staging-check.md` is re-scoped in
  place as a **release gate** — it still answers the one question a local check never can, but it no longer
  holds a feature back.
- **Why it had to change.** Thirteen features were built, merged and unprovable at once, and almost none for a
  reason in the code. Staging's personas cannot be put into the states the product gates on: §6.3 refuses to
  fund a trade until the seller is `IDENTITY_VERIFIED`, the provisioner pins every persona at
  `CONTACT_VERIFIED`, and level 2 needs a passed liveness check behind a camera with deliberately no file
  input. The `merchant` persona was never provisioned, nobody exists half-verified, and the Park console needs
  `PARK_OPERATIONS` the staff persona does not hold. Every fix needed a remote shell plus an owner's blessing.
  The gate had stopped being a proof and become a queue.
- **Status vocabulary renamed with it**, in `FEATURE_MAP.md` and in the guarded list in
  `scripts/test/progress-tickets.test.ts`: `Built, awaiting staging check` → **`Built, awaiting check`** (6
  features), `Built, staging check passed` → **`Built, check passed`** (7). Only the `- **Status:**` bullets
  were touched; prose in progress notes and every entry in this log keeps the words it was written with,
  because they were true then.
- **What I flagged to the owner and they can still overrule:** a local check cannot see a red pipeline that
  never shipped the build, a host serving the wrong branch, an env var that differs in production, or DNS
  pointing at the wrong project — this repo has been bitten by all four, including today, when F-061's backend
  sat undeployed for hours behind a red shard. That is exactly why the staging check was kept rather than
  deleted.
- **Not applied to any feature yet.** The rule changed; no feature moves to `Done` until its local walk has
  actually run and passed. The harness is being built now.

## 2026-12-05 — the local check lands, and three features reach Done

- **A trade has been funded.** F-024 passes **98/98** locally against the real API, the real worker and
  local Postgres: the provider's own test checkout opens and the trade ends on "Funds protected —
  ₦50,750 is now held in escrow". Nobody had ever done this anywhere, on any deployment, in the life of
  the project. The §6.3 gate was **satisfied, not removed** — the seeder never writes
  `verification_level`; it submits a NIN, uploads a selfie through M20, submits the liveness check and
  polls until the worker decides, and `trust.verification_level_changes` records `1 → 2, GRANT,
PROVIDER_AUTO`. I verified that by reading the seeder rather than taking the claim.
- **Five walks, five passes**: F-024 98/98, F-031 167/167, F-082 33/33, F-083 24/24, F-084 32/32.
  **F-082, F-083 and F-084 move to `Done`** — every gap their records named is now closed. **F-031 does
  not**: the walk closed IE-03, the largest of its three gaps, but SP-M22 is still a placeholder because
  no rule allows a delivery address to change after funding, and expiry has not been observed anywhere.
  **MVP 33/67 → 36/67 (49% → 54%).** First movement in the number since this session began.
- The seeder prints a **WRITTEN / DECIDED** split per persona and the records quote it: identity level 2
  is DECIDED by the platform; merchant capability, the Park hub and agent, and the account rows are
  WRITTEN, and no record claims anything about an application it did not drive. That distinction is the
  whole integrity of a local check and it is worth keeping as a convention.
- **F-082's per-day cap needed machinery, not a number.** The day is committed by sending nine real
  trades through the platform's own routes, reading `sellLimit` off the preview before each and leaving
  ₦100,000 deliberately. The walk then proves the refusal at **₦200,000 — exactly the per-trade cap** —
  so only the day can be refusing it. It never writes a total, and must be re-run each Lagos day.
- **A third false guard in two days.** The staging F-024 walk's three post-payment assertions had never
  executed anywhere, and two are wrong: `Your funds are protected` is V1's promise, not V3's heading, so
  the step either fails on the screen that proves the feature or passes on the screen before the money
  moved; and `Verifying your payment` is a state the platform is allowed to skip. Corrected in the local
  walk only; correcting a staging walk is a claim about a deployed screen nobody has looked at. The
  pattern so far: the hidden-duplicate match, the assertion that passed before the answer arrived, the
  fixture shaped as the API cannot send, and now an assertion satisfied by the wrong screen. **Every one
  of them was a check that passed while the thing it denied was true.**
- **Retraction, 2026-12-05.** The entry above originally named a FOURTH wrong step and called it the
  sharpest of the lot: the AB4 `expectNoText` guard, whose apostrophe `’` differs from the `'` the app
  ships, "so that guard could never have fired, in any run, ever." **That was wrong, and it was wrong
  when it was written.** `textMatcher` has collapsed `['‘’ʼ]` into a character class since
  `600a8f7f` (2026-12-03), and `expectNoText` goes through `textMatcher` — the comment above it says it
  must, for exactly this reason. The guard matches the shipped glyph and is armed. Verified by running
  the matcher against the screen's own string. The three real false guards stand; this was not a fourth.
  Worth keeping as its own lesson: a finding about a harness is as capable of being false as a finding
  about the product, and this one was asserted without running the matcher it accused.
- Safety held: `targets.test.ts` unchanged and passing (141 tests). `targets.ts` carries two allowlists
  and never their union; production hosts are refused by name, first, in both environments; a local URL
  must also be on a loopback hostname; the seeder refuses unless both the database and the API are on
  loopback. Video recorded to a git-ignored directory, never committed.
- The local stack is left running: API 7813, worker, web-app-ui 3001, operations-app 3002.
  `park-agent-app` (3004) was never started, so no Park walk has run locally yet — that is the next one,
  and it is what F-060, F-061 and F-062 are waiting for.

## 2026-12-08 — F-066 walked end to end, and the harness was proving the wrong build

- **A trade has been carried by a courier.** `pnpm local-check --feature F-066 --app http://localhost:3011`
  passes **190/190**. A seller picks **Staging Check Logistics** off the platform's own list of enabled
  companies; the company works the package in its own portal from `REQUESTED` to `DELIVERED`; and the
  delivery opens the buyer's inspection window with nothing typed by the buyer. Confirmed in the database
  rather than taken off the screen: the package is `DELIVERED` with its tracking number against a trade in
  `INSPECTION`. `deliverPackage` only **publishes** — `applyDeliverySignalIn` is the only thing that moves a
  trade — so the far end is the only honest place to prove it, and `PARTNER_PORTAL` being a trusted source
  (§6.2) is why the buyer is never asked to confirm receipt. The walk asserts that absence too.
- **F-066 is `Built, check passed`, NOT `Done`, and the reason is the phone.** A seller on a phone cannot
  choose a logistics company at all. `shipHref` returns `/trade/:id/dispatch`, nothing links to
  `/trade/:id/ship`, and `DispatchRoute` draws the self-arranged step below 768px and the ship workspace at
  or above it. Verified by hand at 390px: "Ready to Dispatch", the handover checklist, **zero radios, no
  company named anywhere**. The walk widens to 834px because that is what a seller would have to do. This is
  the same single defect the Park walks recorded and it now hides a second feature; it wants its own ticket
  and it is small — an entry point to the chooser from the phone dispatch step. **MVP stays 44/67.**
- **The feature's own note was out of date and read as a blocker.** It said the courier payload carries "no
  address, no item, no party's name or contact", so "the courier is never told where to go". The owner
  decided the disclosure on 2026-12-05 and `34cf0d4e` shipped it the same day; the note predates it. The walk
  now drives both halves on one screen two steps apart — the buyer's street absent while the job is only
  requested, present the moment it is accepted, and a phone number on neither, asked for by name at the one
  stage it belongs to.

### Three harness defects, all of which made the product look broken

- **`--app` moved only the primary actor, so a walk ran on TWO BUILDS at once.** F-066 is the seller's
  feature with the buyer as primary, so the buyer funded on the overridden port while the seller stayed
  pinned to 3001 — which on this laptop is **another worktree's app**, three days stale and without the ship
  chooser. The walk failed on "the company is offered by name" and the failure screenshot showed a chooser
  with the company genuinely missing. It cost four runs and a direct `curl` of the API to disbelieve the
  screenshot. `run.ts` now moves every actor standing on the walk's own app and still leaves the portal, the
  console and the Park app on theirs. **A screenshot of the wrong build is indistinguishable from a bug**,
  and `LOCAL_ALTERNATE_PORTS` in `targets.ts` only closed half of this trap: naming the port is no use if
  only one actor is sent to it.
- **The walks had filled the buyer's address book.** `abaAddress` adds a new address at both ends on every
  Park or logistics run and nothing ever removed them, so `stagingcheckbuyer` reached
  `MAX_ADDRESSES_PER_USER` and the next save was refused with "Archive one of your 20 addresses before adding
  another". `seed-local.mjs` now archives the walk-made labels — **archiving, not deleting**, because the cap
  counts only live rows and a trade's terms carry their own snapshot, so no past trade is touched. 35 rows on
  the first run of it. This had been blocking F-061 and F-062 re-runs too, silently.
- **A fourth false guard, same shape as the three already listed here.**
  `expectNoText: "We couldn't save that address"` PASSED on the run where the address was refused, because
  the platform's refusal is a different sentence. The walk then failed two steps later on a symptom and the
  record pointed at the wrong thing until the screenshot was read. A guard written against one spelling of
  one refusal is not a guard against the refusal. It lives in `walks.ts` (F-024) and is **left alone**:
  correcting a staging walk is a claim about a deployed screen, and no local run may make it.
- Also stale and worth one line to fix: `deliverySignal.service.ts` still opens with
  `SEAM(T-087): logistics.package.delivered is not published by anything yet`. It is — `logistics/module.ts`
  subscribes and calls `applyDeliverySignalIn`. As written it tells the next reader the courier path is
  unfinished.

## 2026-12-08 — F-040 walked end to end, and Paystack will not make a recipient

F-040 now has a local end-to-end record: **79/79, twice, with a full fixture reset between the two
runs** (`docs/local-check/F-040/result.md`). An account that had never applied walked SO1–SO4, a
reviewer holding KYC_ANALYST found it in the real queue, took the case and approved it with a reason
and a cited policy, and the applicant's own SO5 then said "You're a verified merchant". Checked in
Postgres independently of the screens: APPROVED, four events in order (DRAFT → SUBMITTED → IN_REVIEW
→ APPROVED, the last two by STAFF and carrying the reason and the policy), three documents, one
badge, MERCHANT ACTIVE. It is the first time anything in this repository has driven a merchant
APPLICATION rather than writing its end state — which is exactly what LOCAL.md said was missing.

The feature is **Built, check passed**, not Done, for one reason:

- **Paystack refuses to make a transfer recipient on this key.** `verifyPayoutAccount` resolves the
  account name fine, then calls `createTransferRecipient`, which answers **403** — "Sorry, We can't
  make the transfer to this recipient at the moment" — for 0000000000/057, 0000000000/044 and every
  other test pair tried directly against the API, outside the app. The account therefore never
  leaves PENDING_VERIFICATION, SO4 draws "Checking with your bank" for ever, and the merchant
  application can never be sent. **No real person can pass step four of F-040 on this stack, and
  F-037 cannot be checked at all.** It is a Paystack business setting (transfers are not enabled
  behind this test key), not a line of Komtru code — but it would stop F-040 dead on any deployment
  whose Paystack business is in the same state. **For the owner: please confirm transfers are
  enabled on the staging and production Paystack businesses before F-040 is called released.**
- Behind the 403 is a retry storm nobody can see. The verify job throws rather than failing the
  account — rightly, since an outage must be retried — so BullMQ re-runs it and the retry calls
  `bank.resolve` again, which Paystack then answers 429. One run left six provider failures in the
  worker log for one account. Nothing on any screen says so; the applicant just waits.

The walk works around it the narrowest way available: the seeder adds the account through the
platform's own `POST /v1/me/payout-accounts` as the persona, so the encryption, the HMAC
de-duplication key, the mask and the bank-code check are all the platform's work and the verify job
is genuinely queued — and then writes **only** the three columns the refused provider call would
have filled (`account_name`, `provider_recipient_id`, `verified_at`). The record quotes that split.

### Retracted: "the T-055 bank name-match is unsigned"

F-040's 2026-11-28 progress note says the criterion is unsigned, "SO4 shows the banner but nothing
checks the name". **That is not true.** `verifyPayoutAccount` reads `readNameMatch` before it creates
a recipient and fails the account with "The name on this account does not match your verified
business name." on a MISMATCH. What is true, and much narrower, is that the rule needs a verdict on
record to act on: a first-time applicant has none, so the account is accepted on the provider's
resolution alone, which is the owner's own decision 3 and not a gap. SO4's sentence is still stronger
than the rule for exactly the people most likely to read it. The feature map now carries the
correction; the old claim read as an open blocker on something that is built.

### The fixture reset, and the one permission it needed

`merchant.merchant_application_events` is append-only (`komtru_append_only`, KT001 for everybody, the
owner included), so a second run of F-040 could not start: the first run's application was still on
the account and the walk's premise is one that has never applied. The seeder now clears it inside
`SET LOCAL session_replication_role = replica`, which is the pattern the backend's own integration
tests already use for these guards (`merchant/review.service.int.test.ts`, `ledger/refund.int.test.ts`)
and which reverts at COMMIT, so unlike `ALTER TABLE … DISABLE TRIGGER` it cannot leave a trigger
switched off behind it. **The owner approved this on 2026-12-08**, after it was raised rather than
assumed. Payout accounts are retired the way the platform retires them — moved to DISABLED, which
`guard_payout_account` allows — rather than deleted, which `komtru_no_delete` forbids outright.

### Harness, fixed in this branch

- `guardFunding` installed its route with `void page.route(...)`, and an un-handled rejection there
  kills the process. It fires only when the page has gone — which on this runner means the browser is
  closing because the run **already** failed — so Node killed the process while the real error was
  still unwinding, and nothing was written at all. The first run of this walk printed
  "page.route: Target page, context or browser has been closed" and left an empty record directory;
  once the rejection was caught, the actual message was that `KOMTRU_STAGING_CHECK_PASSWORD` had not
  been exported. Same shape as the `--app` defect found on F-066: the harness was hiding its own
  cause and the symptom looked like something else entirely.
- The persona guard's exception for the provider's test bank account is gone again, with its tests.
  It was added so SO4 could be typed into; SO4 is no longer typed into, and a hole kept for a case
  that no longer exists is just a hole.

### Two smaller things, neither chased

- The platform **normalises** the CAC number: "RC 1487001" goes in, `RC1487001` is kept and shown on
  M2 and in the console. Good behaviour; the walk asserts the normalised form so it stays true.
- The T- ticket table at the bottom of FEATURE_MAP.md is stale **repo-wide**, not just for F-040:
  T-087, T-102, T-114, T-149, T-162 and others all read "Not started" against features that are Done
  or check-passed. Left alone deliberately — fixing it for F-040 alone would make one row lie less
  than its neighbours. It wants one pass by whoever owns that table.

### Owner's ruling, 2026-12-08: F-040 is Done

F-040 was written up above as **Built, check passed**, on the grounds that SO4 is the one step of the
walk the walk does not drive. **The owner moved it to Done the same day.** Recorded here because the
entry above argues the other way, and a reader who finds only that would re-open it.

What Done does **not** mean here, and what is still owed:

- The Paystack `createTransferRecipient` **403** is unchanged and unfixed. On any deployment whose
  Paystack business has transfers disabled, SO4 says "Checking with your bank" for ever and no
  merchant application can be sent at all. **Confirm transfers are enabled on the staging and
  production businesses before release.** This is the release gate F-040's Done does not carry.
- **F-037 is still unchecked** for the same reason, and nothing about this ruling touches it.
- The payout account in the F-040 walk is still part fixture, and the record still quotes the split.
  Done is a statement about the feature, not a promotion of the fixture.

The precedent worth keeping: a blocker that lives in a third party's account settings rather than in
Komtru's code or screens does not hold a feature back, as long as it is named in the feature map, is
named here, and is on the release gate. A blocker in our own code still does.

## 2026-12-08 — one branch was hiding two shipped features from every phone

F-066's own check recorded the sharpest finding this project has produced, and then nearly sent the
fix in the wrong direction. The note said a seller could not choose a logistics company on a phone
**because "the chooser is only drawn at or above 768px"**. The first half was true and the second
half was wrong. `ShipMethodChoice` has no width gate at all — its own comment says it was written
for mobile web, and `/trade/:id/ship` draws it perfectly well at 390px. **Nothing routed a phone
there.** `DispatchRoute` drew the phone's own dispatch step (CWT-S08) below 768px and `ShipOrder`
above it, and `shipHref` — the only link anywhere meaning "seller, ship this" — lands on
`/trade/:id/dispatch`. So a phone seller met a screen hard-coded to "Delivery: Arranged by you"
whose single action was the waybill form, and never learned the other ways existed.

Acting on the finding as written would have bought a responsive layout nobody needed. **Re-read a
finding against the code before building from it**, especially one you wrote yourself.

**The fix is one branch deleted.** `DispatchRoute` renders `ShipOrder` at every width, which is what
tablet and desktop already did. Three things had to go with it so nothing was lost:

- The phone would have lost DX-19's handover checklist, which only the wide layout drew. `ShipOrder`
  now draws it at every width.
- X2 "Hand Over" is a **mobile web screen in the reference** and was reached through the deleted
  step's "Add waybill details". The phone now gets the same "Hand over step by step" link the wide
  layout already had — without it the fix would have introduced the very defect it removes.
- `ship-order.test.tsx` guarded the self-arranged form against `/PIN|handover/i`, to keep Park
  content out. The new checklist's label tripped it. The guard is now on the PIN it actually means,
  with a positive assertion for the checklist beside it, rather than deleted.

The dead CWT-S08 component and its test are removed. `ShipOrder` already gates on the same statuses
and has its own report-delivered state, so nothing it did is gone.

### What it was worth

Six walks re-run, **every one of them at 390px with the window never touched**:

| Walk  | Before               | Now                  |
| ----- | -------------------- | -------------------- |
| F-066 | 190/190 **at 834px** | **189/189 at 390px** |
| F-061 | 205/205 **at 834px** | **205/205 at 390px** |
| F-062 | 231/231 **at 834px** | **231/231 at 390px** |
| F-031 | 167/167              | **171/171**          |
| F-035 | passed               | **179/179**          |
| F-038 | passed               | **196/196**          |

Three of those used to widen the window, which is not a thing a seller can do. **F-066 is Done.**
Park (F-061, F-062) is choosable on a phone for the first time. The whole change is 41 lines added
and 16 removed.

### Two things found on the way, neither fixed here

- **F-038 failed once at step 147 of 147 and passed 196/196 on a clean re-run**, so it was delivery
  timing on the `trades.rating.invited` notification and not a regression. The template exists and
  the rest of the walk was untouched by any of this.
- **That step's guard is weak, though, and the near-miss showed why.** It asserts the bare text
  `is complete.` on `/alerts`, and the seeder clears notification PREFERENCES but never delivered
  notifications — so the inbox carries every run this laptop has ever made, the list pages behind
  "Show older", and the assertion is scoped to neither this run's trade nor a fresh inbox. An older
  run's completion notification would satisfy it; a busy inbox can push this run's off the first
  page. It should assert the trade's own code, which the walk could capture off the ship screen's
  "Ship KMT-…" heading. Left alone because F-038 is not this change's subject, and recorded here so
  it is not met cold a third time — it is the same family as the false guards already logged above.

## 2026-12-08 — staging was red, and "arrive, home and discover" was not what the plan said it was

### The red build, and why the suite caught what the implementer could not

`c31ec84e` — this morning's phone ship fix — **failed both CI workflows**, and nothing deployed from
it for four hours. Three tests in `apps/web-app-ui/test/ship-wide.test.tsx` asserted the breakpoint
branch the commit deliberately deleted: that the phone draws no handover checklist, and that
`DispatchRoute` keeps CWT-S08. The implementer updated `ship-order.test.tsx` and deleted
`delivery-dispatch.test.tsx` and never opened this third file.

**This is the "run your own tests" rule working as designed, not failing.** A whole-repo run costs
10–17 minutes on this laptop; CI found it in 2m53s. What it cost was the four hours between the
push and somebody reading the workflow — so the lesson is not "run more tests locally", it is
**read the workflow after a push that matters.** Fixed in `54d31be8`: the three assertions now say
what replaced the branch, including the one worth keeping — a phone seller is offered the choice
before any form, with the refused Park option drawn disabled and carrying the platform's own reason.
Staging green at `df5a13f5`, and the web-app-ui deploy ran: **the phone ship chooser is live on a
deployment for the first time.**

Also pruned, because it had been accumulating for weeks: 7 worktrees and 41 local branches, every
one fully merged into `staging`. Two branches and one worktree remain.

### F-067 / F-072 — the plan's six screens were five already built, one unbuildable, and two nobody had noticed were unblocked

The manager's priority list names DX-05, DX-06, DX-07, DX-09, TX-04 and TX-05 as the next work.
Read against the code, **not one of those was the work**:

- **DX-05, DX-06, DX-09, TX-04, TX-05 were built responsive on 2026-11-22 and merged.** What was
  missing was never the building — it was that **nothing had ever opened them above 390px.**
- **DX-07 cannot be built at all.** It browses a catalogue, and listings were withdrawn with F-041 on
  2026-11-20. It had sat in F-067's scope for eighteen days, during which the feature could not have
  reached Done whatever anyone built. **Cut on the owner's ruling**, the same way DX-20 and the
  DX-31/DX-32 shop panels went.
- **DX-08/TX-06 and DX-02 were recorded as blocked on things that had already shipped.** The note said
  DX-08 and TX-06 wait on F-016 and DX-02 on the YouVerify rebuild; F-016 is Done and F-045 is Done.
  **Two screens were not being built because of a sentence nobody had re-read.** That is the third
  stale-note obstacle in four days, after F-066's courier payload note and F-066's "the chooser is
  only drawn at or above 768px". The pattern is now unmistakable: **on this project the record goes
  stale faster than the code, and a blocker is a claim to verify, not a fact to route around.**

**Built: DX-08 and TX-06**, the public Trust Passport at width. One element at every width rather than
two copies behind a media query — on a phone it is still F-016's bottom bar, from `md` up it is the
sticky panel the reference asks for. `ui-kit` gained `WideColumn`; `TradeColumn` is now that same
component, so three breakpoints have one definition. The listings grid, "Completed trades by category"
and "Standards that apply" are **left out and recorded** — each needs data no passport response
carries, and F-070's precedent is that a plausible number on a trust page is worse than none.

**The walk: 31/31** (`docs/local-check/F-067/result.md`). Two parts of it were done the hard way and
both are worth keeping as convention:

- **The rail is asserted both ways.** Its copy is `hidden md:block`, so it lives in the phone's DOM and
  only `display: none` keeps it off the screen. A positive assertion alone would have passed whether or
  not the width mattered — **a fifth false guard, written by someone who had just spent the morning
  fixing the fourth.** The walk now asserts the same sentence present at 1280px and absent at 390px.
  Any assertion on content gated by `hidden`/`block` needs its negative, or it is not an assertion.
- **`expectTablet` was proved by making it fail.** The new step would otherwise have been a green line
  nobody had tested. Pointed at `/passport/:slug/report` — `ScreenColumn`, no width rules — it refuses
  with "the widest thing on this screen is 480px inside a 794px window". **The first control chosen,
  `/account`, passed, and was right to**: `AccountSections` is `md:max-w-[760px] md:columns-2`. A
  negative control that passes is a fact about the control until proven otherwise.

`expectTablet` exists because `expectDesktop` refuses below 1000px, which left the tablet unassertable
by anything. F-073's note records the same hole on the visual-check side, where the harness compares
tablet screens at 560px and so scores the phone layout; **that one is still open.**

**Both features are `Built, check passed`, not Done**, and the reason is one screen: **DX-02 identity
verification has no drawing above a phone and nothing blocks it.** TX-07 to TX-10 are built and
asserted by nothing at any width. MVP stays 46/67.

### Found, needing its own ticket

**The passport's own neighbours stop at the phone.** `ReportOrBlock` (I4), `PassportTabs` (I2 — About
and Reviews) and `MyPassport` (Customer-6) carry not one `md:` or `lg:` rule between them. DX-08 is
now wide and all three screens reached from it are 480px columns in a 1260px window. It belongs to
F-071, not F-067. Measured, not guessed — it is what the negative control above was run against.

## 2026-12-08 15:57 WAT — run summary (interactive, at the owner's request: "close both")

- Capacity: 1. Features: **F-067 merged and Done**, **F-072 merged and Done**. One implementer, one
  worktree (`f-067-dx-02-and-tablet-propose`), merged at `84fa9f8e` on top of `8b61f02a`.
- Usage: not measured. The owner drove this run directly, so the budget gate in step 0 did not apply.
- **MVP 46/67 → 48/67 (72%). Total 46/84 → 48/84 (57%).** The Desktop & tablet journey scores its first
  two features; it was 0/8.
- Next: F-068 / F-072's desktop sibling is the priority list's next item (1a.2), and F-071 / F-074 after
  it. F-073 is still blocked on the visual-check harness's tablet width.

### Both features' last gap was one cycle, and both notes naming it were partly wrong

F-067 and F-072 sat at `Built, check passed` with one named gap each. Both gaps were real; both
descriptions of them were not.

- **"DX-02 identity verification has no drawing above a phone" was false when it was written this
  morning.** Its app counterpart is `/account/verification`, not `/verify` (which is the SMS-code entry
  screen), and `Verification.tsx` had carried `md:max-w-[760px]` and a two-column `lg` layout since
  **2026-11-19**, when F-045 added it — nineteen days before the note said it was undrawn. F-045's own
  progress note says so in plain words. **This is the fourth stale note in five days**, after F-066's
  courier payload, F-066's "the chooser is only drawn at or above 768px", and DX-08/TX-06/DX-02's
  blockers. The pattern now has a second half worth naming: the first three were _blockers_ believed
  too long, this one is a _gap_ believed too long. Both directions cost the same. **A claim about the
  code is a claim to measure, whichever way it points.**
- What DX-02 actually lacked was the reference's right-column trust content, which is the thing the
  screen is _for_ ("what is verified, why, and who can see it"). It now has **"Why we ask"** from `md`
  up. Every line was checked against what the platform does rather than copied from the drawing: module
  6 D1 stores a masked value, a keyed hash and the outcome and never the raw NIN or BVN, and the public
  passport shows a "Verified Identity" chip and no number.

### What the walk was worth: two defects nothing else would have found

F-072's walk is new (`proposeAndFundAtWidthLocally`) — F-024's real funding walk, a trade carried to a
funded Paystack test checkout, run with **both** people in an 834px window. Its first run failed twice,
and both failures were real:

| Screen                                  | Was                                       | Now                                               |
| --------------------------------------- | ----------------------------------------- | ------------------------------------------------- |
| `SellerRequest` (TX-08, DX-12)          | `ScreenColumn` — 480px in an 834px window | `ProposeWorkspace`, decision beside the request   |
| `ReviewAccept` (the buyer's acceptance) | `ScreenColumn` — same                     | `ProposeWorkspace`, decision beside the agreement |

Both were merged on 2026-11-22 and **asserted by nothing for sixteen days.** Neither is a new
component: they moved onto the frame `AnswerProposal` already used, so the fix reused a shape rather
than inventing one, and a phone stacks them in the order it always had.

**Records: F-067 44/44, F-072 140 steps, both PASS**, in `docs/local-check/F-067/result.md` and
`docs/local-check/F-072/result.md`. Every width assertion passed; the skipped steps are the
conditional address-entry ones, skipped because the personas already had addresses.

### The negatives were proved by making them fail, four times

The convention from this morning held. "Only a Verified badge" (DX-02, `hidden md:block`), "Updates as
you type" (TX-07's preview) and "Have a Trade Code?" (TX-01) are each asserted **present at width and
absent at 390px**, and each negative was proved by pointing it at the wrong window until it refused.
One was not individually proved and is recorded as such: the `expectNoText` on DX-01's headline.

### Review caught one process miss, which happened to be harmless

The implementer ran its own tests but **not `apps/web-app-ui/test/propose-workspace.test.tsx`**, which
asserts all three components it changed. That is precisely the shape of `c31ec84e`, the commit that
turned CI red for four hours this morning by never opening a third test file. It passes (5/5), so
nothing was broken — but it was unverified at hand-back, and the merge gate caught it rather than the
rule working. Also run before merging: `@komtru/staging-check` lint, typecheck and 186 tests (the
implementer could not lint the walk file, reporting eslint missing from the path — it runs fine as the
workspace package's own `lint` script), web-app-ui typecheck, the four affected app test files (54
tests) and prettier on the changed files only.

### Found, each needing its own ticket, none fixed here

- **The coverage table in `FEATURE_MAP.md` §3 is stale well beyond these two rows.** T-130, T-147 and
  T-149 all read "Not started" against features that are Done. T-207 and T-212 were corrected because
  this run made them wrong; the rest was left alone rather than swept into an unrelated diff. It is a
  hand-maintained table that nothing verifies — the same class of defect as the stale notes above, and
  it will keep rotting until something checks it.
- **A local walk record contradicts itself about where it wrote.** `F-072/result.md` says "Every row is
  permanent on staging" and "Staging sends real email" in its side effects, then "Local only: every row
  is in this laptop's Postgres" immediately below. Pre-existing — `F-024/result.md` reads the same way,
  so it is the harness composing a staging walk's declared side effects into a local record, not
  something this branch introduced. A reader who stops at the first line believes the wrong thing.
- **`expectTablet` measures the widest block under `<main>`, not whether two panels sit side by side.**
  It catches a marooned phone column, which is what it was built for, and it does not prove an
  arrangement. Said plainly on both records so nobody reads more into a pass than it carries.
- **`AnswerProposal` is still asserted by nothing at any width.** It is TX-08's literal drawing (accept,
  counter, decline), but the reachable seller screen is `SellerRequest`, which is what the walk asserts.
  It belongs to F-068's DX-13, not here.
- **F-073's hole is still open:** `pnpm visual-check` compares tablet screens at 560px, below the app's
  768px `md` breakpoint, so its tablet score still measures the phone layout. Nothing in this run is a
  pixel comparison with the reference.

### Left out of DX-02 deliberately

The reference's "Progress · Step 2 of 4 · about 2 minutes left" panel: nothing supplies a step count or
a time estimate. A unit test now pins its absence, so it cannot reappear as a plausible guess. The
reference's date-of-birth field and government-ID upload are also out — identity here is a NIN or BVN
plus the provider's selfie SDK, which is what F-045 built.

## 2026-12-08 18:30 WAT — run summary (interactive: three skeleton fixes, then F-068)

- Capacity: 1 at a time, by necessity. Features: **F-068 merged and Done.** Plus three loading-state
  defects the owner found by using the product.
- **MVP 48/67 → 49/67 (73%). Total 48/84 → 49/84 (58%).**
- Next: **F-069 + F-073** as one responsive pass (fulfil, deliver, inspect, payouts at both widths),
  13 of their 15 screens already built. Then F-070.

### The owner found a defect four walks had missed, and it was in three places

"On the page we see after login I still see a mobile-optimized skeleton loader." Home's two loading
branches were `ScreenColumn` — a fixed 480px — under a loaded page that is `WideColumn` and lays its
groups out in two columns from `md` up. On a desktop that is a narrow strip of shimmer that snaps to
full width when the trades land. The same defect was on **`Payouts`** and **`AddressList`** (whose load
FAILURE state had it too, so a retry jumped as well).

**`ui-kit` already states the rule, in `RAIL_COLUMNS`'s own doc comment**: a skeleton's whole job is to
be the shape of what is coming. Three screens were written against that comment and did not follow it.
Payouts now shares `WideColumn` between the wait and the wide screen, which deleted a hand-written copy
of the class list; Addresses ends at 920px rather than full, so it has one `COLUMN` constant that all
three of its states use.

**Why no walk caught it.** Every walk signs in, waits for content and asserts the loaded screen. **Not
one of them asserts the screen that is drawn while the content is on its way**, so a loading state can
be any width at all and every record still reads PASS. That is a hole in the method, not in these three
screens, and it is worth its own ticket: a width walk that pauses the API and asserts the wait.

Each fix's test reads the column off the **loaded** page rather than restating it, so the two cannot
drift apart, and each was proved by reverting the fix and watching it fail.

### F-068 — the record was three days behind the code

Three of the four blockers recorded on F-068 were already resolved **on 2026-12-05** and nobody wrote it
down: `GET /trades/:id/terms/versions` (O2) landed in `201ecf4f`, and `e44c7774` drew DX-13's three-panel
comparison, DX-14's agreed-terms rail and DX-16/DX-17's two-column layouts the same afternoon. The
feature map still said DX-13 was blocked, DX-14 belonged to F-032, and DX-16/DX-17 were "not reworked".
**Sixth stale note in five days, and the first where the work predated the note denying it by three days.**

The walk passes **175 steps**: two people in a 1280px window from step one, a real counter-proposal round
(₦48,000 answered with ₦50,000) and a funded Paystack test checkout.

### `expectDesktop` could not see this feature's defect, so the walk grew a step that can

This morning's F-072 note recorded the limitation honestly — `expectTablet`/`expectDesktop` measure the
widest block under `<main>`, not whether two panels sit side by side. F-068 is where that mattered: **the
first run passed 126/126 with `expectDesktop` alone.**

`expectBeside` names one thing from each panel and asserts the first is entirely left of the second, with
a `stacked: true` form for the 390px control. Two blocks in one column share a left edge, so the
assertion cannot be satisfied by stacking — the geometry, not a class name, is what it reads.

**It was proved by breaking the real app.** With the decision column's grid rule removed from
`ProposeWorkspace`, the walk failed at DX-12 — "What the buyer asked for" (x 204–1256) is not left of
"What you confirm becomes the accepted specification" (from x 243) — **while `expectDesktop` on the step
before it passed on that same broken frame.** That is the clearest demonstration yet of why a layout
assertion has to measure the arrangement and not the envelope. Every earlier width record
(F-067, F-068's siblings, F-072) proves "not a marooned phone column" and nothing stronger; they are not
wrong, they are narrower than they read.

**One real defect found by it:** `WaitingOnThem` ("Request sent"), the screen every proposal and every
counter ends on, was a 480px column marooned in the window. Now `ProposeWorkspace`.

### Verification before merging, and one thing the implementer had not run

The implementer said plainly that it had not run `apps/web-app-ui/test/fund-wide.test.tsx`, the only
coverage for DX-16, the one screen in scope no walk can stand on. Run here: 12/12. Also run before the
merge: the four test files covering the changed `WaitingOnThem` (78 tests), the staging-check package's
lint, typecheck and 192 tests, and the app typecheck. **Saying what it had not run is what made that
cheap to close** — the opposite of yesterday's four-hour red build, where the gap was discovered by CI.

### Still open

- **DX-16 (Verifying)** is asserted by a unit test and no walk, by nature.
- **`ClaimInvitation`** is still a phone column; it belongs to invitations, not here.
- **No walk asserts any loading state**, per the section above.
- The §3 coverage table remains stale beyond the rows corrected today, and local walk records still
  carry contradictory "permanent on staging" / "Local only" side effects.

## 2026-12-08 20:05 WAT — F-069 and F-073, fulfil, deliver and inspect at width

**Progress after this run: MVP 51/67 (76%), total 51/84 (61%). 91 of 168 tickets Done.**

Merged `f-069-f-073-fulfil-wide` into `staging`. F-069 and F-073 are Done; T-209 and T-213 are Done.

### Three walks, 591 steps

- `docs/local-check/F-069/result.md` — **196/196** at 1280px: DX-18, DX-19, DX-21, DX-23, DX-38, DX-31, DX-32.
- `docs/local-check/F-069/DX-22/result.md` — **206/206**, the Park pickup, which needed the Park app on 3004.
- `docs/local-check/F-073/result.md` — **189/189** at 834px: TX-11, TX-12, TX-13, TX-14, TX-22, TX-19.

Each funds a real trade and drives both personas through the journey: the seller dispatches with a real
receipt photo, the buyer confirms arrival, inspects, opens the evidence and releases the payment.

### `expectDesktop` missed a second shape, and the step grew again

Yesterday's lesson was that `expectDesktop` measures the envelope, not the arrangement, which is why
`expectBeside` exists. **Today `expectBeside` turned out to miss one too.** DX-38's three evidence panels
were drawn side by side, in order, inside a 640px reading column on a 1280px desktop, under a page header
that spans the window. `expectDesktop` passed it. Plain `expectBeside` passed it. Order is not width.

`expectBeside` gained `apart`: the panels' left edges must be at least N pixels apart. With the fix
reverted the walk fails at "437px apart" against 600 required. The fix is a `fill` option on `Frame`.

**That is twice in two days that a width assertion passed a screen that was visibly wrong.** The envelope,
then the order. Each hole was found by building the next feature, not by reviewing the assertion — which
is an argument for the walks being written by whoever is looking at the screen.

### The seventh stale note, and one the implementer was right to refuse

- **DX-22 "needs F-062" was stale.** F-062 is Done, the hub, PIN and parcel state were already read, and
  the screen only ever lacked a layout. Built and walked here.
- **F-073's 560px visual-check blocker is dead**, not stale — the 2026-12-04 rule change retired it. The
  harness bug is real and still open; it just no longer holds a feature back. F-073 has no pixel score.
- **Inspect & Confirm still told the buyer "Reporting an issue isn't in the app yet."** F-070 shipped the
  dispute flow. A sentence denying a built feature, to the user's face, in the product.
- **DX-20 the implementer refused to cut, and asked for the owner. That was the right call and the answer
  already existed.** DX-20 is the catalogue listing form; listings went with the F-041 withdrawal on
  2026-11-20, and the same ruling is already recorded against DX-07 and the DX-31/DX-32 shop panels. Applied
  here rather than parked, and recorded in F-069's scope line so the owner can reverse it. **It had been
  written as "not built (F-041, deferred)" rather than as cut, so for eighteen days it read as a screen
  still owed** — the same bookkeeping that cost F-067 eighteen days on DX-07.

### Verification before merging

The implementer listed six test files it had not run. All six run here: **89/89**. App typecheck clean.
It also listed, unprompted, the five assertions it had not proved by mutation — DX-19's two absences,
DX-32's tiles, DX-21/TX-13's trade list, TX-22's pill switch and DX-22's `expectBeside`. DX-19's two were
closed by reading the source instead: `tier` is a JS branch, not a media query, so at 390px neither string
is in the DOM and the label reads "Waybill and driver". The other four are recorded as unproved.

### CI caught what the hand-back's own numbers hid

**The merge turned `staging` red**, on `tools/staging-check/test/walks.test.ts`: the local walk table's
invariant is that a walk's key and its `feature` field are the same string, and the DX-22 walk was keyed
`F-069-DX-22` with `feature: 'DX-22'`. Fixed in `fdad30ad`; the repo workflow is green on it.

**The implementer reported “all 193 tests pass” and that was true when it ran them.** It ran the walk
package's suite after `c04a03d3`, then added the DX-22 walk in `efc5c059` and did not run it again. So the
number in the hand-back was stale rather than wrong — which is harder to catch than a gap it declares,
because nothing in the report looks like a gap. The six files it _said_ it had not run were all fine.
**A pass count is only worth the commit it was taken at**, and a hand-back should name that commit.

The fix was not cosmetic. `run.ts` builds the record directory by joining the record root with `feature`,
so `'DX-22'` would have written the record to `docs/local-check/DX-22/`, not `docs/local-check/F-069/DX-22/`
where it was committed — **the record had been filed by hand and could not have been reproduced by re-running
the walk.** Both strings are now `F-069/DX-22`, and `mkdir` is recursive, so a re-run writes it where it sits.

### Still open

- **The visual-check harness compares tablet screens at 560px**, below the app's 768px `md` breakpoint, so
  its tablet score measures the phone layout. A release gate that cannot see a tablet.
- **At 834px the account shell's top navigation is wider than the window**, so TX-19 sits under a bar that
  runs off the right edge. Shared by every account screen; belongs to F-074. `expectTablet` cannot see it.
- **On a Park trade the pickup's own wait is a phone-width column** before it widens.
- **No walk asserts any loading state** — carried from yesterday, and the reason three skeletons shipped wrong.

## 2026-12-08 — F-054 and F-063 in parallel (interactive, owner asked for the next tickets)

Owner asked for three features to run in parallel. **Two were run, not three** — the cap in
`parallel-work.md` and `MANAGER.md` exists because three parallel tickets ran the budget out
mid-ticket on 2026-10-06. The third candidate, F-064, shares the `park` module with F-063 and
could not have run beside it anyway; F-053 is out because T-076 is `Blocked on design §12 Q3`,
and F-033 needs owner answers and its own schema.

Picked **F-054** (`operations-app`, no backend) and **F-063** (`park` module + `park-agent-app`),
disjoint on module, app and migration. Both merged to `staging`: `c21efb15` and `eb7d05b9`.
**Neither adds a migration.**

### The bookkeeping was wrong before the work started

F-054 read `Not started` while **T-103's backend was already merged** — the `admin` module,
`admin_action_log`, impersonation and migrations `0064`/`0065` were all in. The feature was
scoped as backend+UI and is in fact UI-only. That is the eighth stale record this build has
found, and like the others it was found by picking the work up, not by reading the record.
T-140's note that `GET /admin/me` is missing is also stale; the route exists.

A second one fell out of F-063: **T-091's criterion "hub staff invites by agents with
`can_add_staff`" was never built**, on a feature already marked Done. `POST /logistics/members`
refuses the Park company outright (`portalRefusal` returns `'PARK_TEAM'`).

### Both reviews earned their cost, and both found the same class of defect

**A test that cannot fail.** F-063's ledger assertion — the T-094 acceptance criterion, the one
thing proving Park never touches money — compared 0 against 0 on a scene with no ledger rows and
drove only the subscriber, not the real release path. A fee posting added to the PIN-match path
in `custody.service.ts` would have sailed through it. It is now `release-ledger.int.test.ts`:
a funded trade with a real escrow journal, the real `releaseParcel`, every subscriber, asserting
journals, lines and per-account balances unchanged — and **proven by two separate mutations**.
The two weak 0-vs-0 tests were deleted rather than left as decoration.

**What surfaced it was the implementer volunteering that it had never seen the test fail.** The
same hand-back also declared a commit made while a suite was red, and a new test that first
failed for the wrong reason. None of that had to be said. A report that had only given pass
counts would have buried all three, and the ledger hole would have shipped.

**Screens that lie.** F-063's count summary queued a write for every missing parcel without
checking `can.raiseIncident`, while its banner promised "a missing parcel stays on this phone";
the server 403s it and the agent sees a rejected receipt for something the app said it would not
send. Same family as the Inspect & Confirm line that told buyers a built feature did not exist.
Fixed and tested. The copy now says "Count saved on this phone", which is what actually happens.

**Offline was a forever-skeleton.** Queries started offline sit in `fetchStatus: 'paused'` —
pending, never errored — so the "You're offline" state was unreachable on four screens, and the
test covering it returned an immediate mocked 503. In an app built for motor-park counters on
bad connections that is the worst failure it has. Fixed; all four tests failed before the fix.

### The visual check certifies default states only

F-054's fixes were sent back for regenerated images, and the regeneration is what exposed the
hole: **four of the five fixes could not move a pixel, because no walk reaches them.** OP-25's
confirmation banner only exists after a decision; the `DecisionPanel` on revoke and the
impersonation time label live on the person page, which **has no walk at all**. Each record now
names the states its walk does not exercise. This is the third hole found in the width and walk
assertions in a week — the envelope, then the order, now the states behind an interaction — and
all three were found by building the next feature, not by reviewing the assertion.

### Verification

`git merge-tree` before each merge, then typecheck across the five affected packages on the
**merged** tree (9/9 green) and the shared-file suites re-run there: `visual-check` 190 passed,
16 skipped, carrying both branches' walks. The `ProofTile` case is why that happens on the merge
and not on either branch. Prettier clean on every changed file. The whole-repo suites were not
run here — that is CI's, on the push.

### Still open

- **Six owner questions**, logged under _Waiting on the owner_ above. Two are money rules: whether
  a Park parcel snapshots its cash fee, and whether a stock count may freeze a trade's funds.
- **Neither feature is Done**, and neither can be without backend work: F-054 has no tier model,
  no roster route and no access-review campaigns; F-063 has no stock-count table, no staff-invite
  endpoint and no agent-side hours route.
- `config/fees.yaml` and `docs/runbooks/fees.md` **still contradict the code** on fee snapshotting,
  annotated rather than rewritten, pending the owner.

## 2027-01-01 — owner ruling: automated tests replace the local walk for Done

- **A local end-to-end walk is no longer required to mark a feature Done.** It is optional and may
  be run when the local environment supports it.
- A feature is Done when its absorbed tickets are Done, a user can use the completed feature
  through the app UI (not stubs), and relevant automated tests for the accepted behavior pass.
  Implementers continue to run focused tests they create or change and lint/typecheck only the
  packages they touch; no whole-repo test run is required.
- UI work continues to run the visual check. The staging check remains a separate release gate.
- Existing local-walk records remain historical evidence; this ruling changes the future Done
  requirement and does not rewrite past results.

## 2027-01-01 — F-034, F-036 and F-005 in parallel (interactive, at the owner's request)

Three implementers at once, against the documented cap of two. The owner was shown
`parallel-work.md`'s "never more than two" rule and the bar on running cross-cutting
infrastructure work alongside anything, and chose three anyway. The cap held up better than
feared here for a reason that was luck rather than judgement: the three features turned out to
touch three different apps — `web-app-ui`, `park-agent-app` and `backend-api`'s test harness —
so there was no file contention and no migration between them.

**Two of the three were blocked before a line was written, and both blockers were already in
this document.** That is the finding worth keeping: F-036 and F-005 were picked by a dependency
scan over `FEATURE_MAP.md` that read each feature's `Depends on` and `Backend scope` lines and
trusted them. Both lines were stale. The graph says what a feature waits on; it does not say
whether the thing it waits on exists.

### F-034 — replacement and mutual settlement: 3 of 6 screens, on `f-034-replacement-settlement`

Built, tested and visual-checked: **RX-13, RX-14, RX-15**, at one route
(`/trade/[id]/settlement`) that picks the screen from the case and the viewer's side.
`settlement.test.tsx` adds 17 tests covering accept, decline, the counter diff, the agreed view,
empty and error states and axe; 54 tests green across it and `dispute.test.tsx`, re-run by the
orchestrator on the branch. Typecheck and lint clean on `web-app-ui`. Visual check 11.2–12.7%,
in the same band as T-199's 9.6–15.4%. Records in `docs/ui-review/f-034/`.

**The missing button is no longer missing.** `CaseStatus` and `SellerNotice` now offer "Review the
offer" when the other side has one open, wired to the existing `useRespondToSettlement` — no
backend or api-client change. That is the hole named on 2026-12-13 as the reason no user of any
Komtru app could reach a return: the buyer could propose and nobody could answer. C13's 48h
mediation window can now end in something other than a timeout.

**Not built, and why:**

- **RX-10, RX-11 (Track B, replacement).** The platform has no replacement concept at all. A
  replacement is only an agreed `note` on one of the four money outcomes, no endpoint ships one
  (proof, IMEI, waybill, logistics method), nothing starts a fresh inspection window, and
  `review.service.ts:224` hard-codes `agreedNote: null`. Owner decision plus backend, probably a
  migration.
- **RX-12, and RX-13's counter-offer field.** `POST /disputes/:id/mediation/proposals` requires
  **both** `amountToBuyerMinor` and `amountToSellerMinor` summing to the escrow
  (`http/validations.ts:60`), so any partial or counter amount would need client-side subtraction
  — which T-200's own "the app computes nothing" rule forbids. The domain already has the fix and
  documents it: `amountsForOutcome` (`domain/decision.ts:51`) "needs one side named and completes
  the other, so a caller never has to do the subtraction (and never gets it wrong by a kobo)".
  The route simply does not use it. A full-outcome offer needs no arithmetic and already exists
  on Y1, so an RX-12 built today would only duplicate Y1; it was not built.

### F-036 — return custody at a Park hub: blocked, nothing written

See the parked question at the top of this document. The screens need a Return Code, a return
parcel, a dispute-to-parcel link and a waybill-matched release, none of which exist, and the
owner's 2026-12-13 Q10 ruling already recorded that F-036 "has no money gate to serve and is now
a tracking feature or nothing". Its `Backend scope: … no new backend of its own` line is wrong
and needs correcting whichever way the owner rules.

### F-005 — deterministic integration suite: blocked on CI rights, not on code

Four of the five acceptance criteria are met in the tree, with file and line evidence: the queue
factory takes a `prefix` (`factory.ts:64`), `db-urls.ts` gives each worker a run-scoped database,
template and BullMQ namespace, every `eventually(` call at a queue or relay wait site passes a
`describe` callback, and no `flushdb`/`flushall` exists anywhere under `test/` or `src/`.

The fifth — 20 consecutive runs — **has not been measured and therefore T-029 cannot close**.
`gh` is authenticated as `emmanuel-micro1`, which holds `{"admin":false,"push":false,"pull":true}`
on `Komtru/komtru-web-mono-repo`, so `gh workflow run backend-infra-soak.yml` answers
`HTTP 403: Must have admin rights to Repository`. Git pushes succeed because they go over SSH as
`mannyOE`, a different identity. The branch `f-005-test-isolation` is pushed and identical to
staging, so a dispatch on either ref measures the same code. The ticket status was deliberately
left unchanged rather than claim an unmeasured streak.

### Still open

- **F-036's parked question** — build the tracking backend, or descope T-201 and RX-16/17/20/21.
- **F-034's Track B** — does a replacement exist in Komtru as anything but a note?
- **The mediation route's amount pair** — a small, self-contained backend change that would
  unblock RX-12 and RX-13's counter field. It is money-adjacent, so it is not taken unasked.
- **The soak dispatch** — needs an account with write access on the repo.

## F-041 — owner decisions

- Every category requires `BUSINESS_VERIFIED` to publish or republish a listing.
- A listing-originated trade carries its listing ID; the trade's listing ID is nullable otherwise.
- T-056 stock is reserved when escrow is funded. Full cancellation refunds release the reservation; partial dispute refunds do not, because the existing trade event contract leaves the trade active.
- If funding arrives after tracked stock is exhausted, use T-072 decision 8: keep the escrow held for review and do not auto-refund.
