# F-035 — Decide a dispute in TrustOps (T-143)

**Goal:** a staff user decides a dispute in the operations app, and the decision moves the money and
the trade. Screens OP-20 (dispute case), OP-21 (returns & settlements), OP-22 (appeal review).

## What a decision did before this branch (traced 2026-11-29)

- `decideDispute` (and an accepted mediation offer) wrote the decision row, moved the case to `DECIDED`
  and published `disputes.dispute.resolved`. **Nothing subscribed to it.**
- The ledger had the split posting (`releaseEscrow` with `DISPUTE_SPLIT`, T-080's) but no caller; the
  trade's `RESOLVE_DISPUTE` edge had no caller either. So a decided case left the trade in `DISPUTED`
  and the escrow untouched for ever — neither at decision time nor when the appeal window closed.
- An appeal `OVERTURN` wrote a new decision row and published `disputes.appeal.resolved`, also unheard.
- The D5 exclusion compared the appeal lead with `assigned_reviewer_id`, which `decideDispute` never
  set, so the original decider could decide the appeal of an unassigned case.

## Documented rules this branch implements

| Rule                                                                                                  | Source                                |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Money executes when the case is decided (`dispute.resolved` → M7 `RESOLVED_*`, M8 refund/release)     | M3 §3 diagram, §6 event table         |
| REFUND outcomes → `RESOLVED_REFUNDED`, RELEASE outcomes → `RESOLVED_RELEASED`                         | design §6.2, `decision.ts` note       |
| Buyer protection fee refunded on a full refund (as the trade's snapshot froze Q4), retained otherwise | design §12 Q4, `feeTreatmentForSplit` |
| Commission comes from the seller's share, whole, not pro rata; the buyer's award is paid whole        | owner, RUN_LOG 2026-11-19             |
| Provider refund posts from the ledger's decision, `requested_by = M3_DISPUTE`                         | M8 §7                                 |

## Not documented — left refused and parked for the owner

1. **A seller share smaller than the trade's frozen commission.** Refused (409), nothing moves. Under
   Q14 the commission is 0%, so no trade can reach this today.
2. **An appeal that overturns money already moved.** The spec moves money at decision time and says
   M8 acts again on a money-changing overturn, but no document says how a release is clawed back or
   a refund reversed. `OVERTURN` is refused (409); `UPHOLD` works.

## Tasks

1. Ledger, pure: `planDisputeSplit` (outcome + two amounts + frozen snapshot → the three shares).
   Unit tests first.
2. Ledger, service: `settleDisputeDecision` — the split journal under `trade:<id>:release`, and when the
   buyer gets money, a refund row against the settled charge plus `payment.escrow_refunded` so the
   existing dispatch pays it. Integration test (CI only).
3. Disputes: a `settleDecision` port, called in the decision's own transaction by `decideDispute` and by
   an accepted mediation offer. The adapter asks the ledger, then moves the trade with
   `RESOLVE_DISPUTE`. A refusal throws 409 and rolls the decision back.
4. Disputes: refuse `OVERTURN`; take the original decider for D5; refuse a decision by someone other
   than the assigned reviewer, and record the decider as the reviewer.
5. Disputes, staff reads: `GET /admin/disputes/:id` (case, parties, trade, decisions, evidence, money
   state), `GET /admin/disputes/settlements` (OP-21's rows) and its summary.
6. api-client: the admin dispute endpoints.
7. operations-app: `/disputes` (queue), `/disputes/[id]` (OP-20 or OP-22 by status),
   `/disputes/settlements` (OP-21), on `CaseLayout` + `DecisionPanel`. Component tests.
8. Visual check: staff dispute routes in the stand-in, walks for OP-20/21/22, records in
   `docs/ui-review/T-143/`.
9. Opus review focused on money; fix must-fix.
