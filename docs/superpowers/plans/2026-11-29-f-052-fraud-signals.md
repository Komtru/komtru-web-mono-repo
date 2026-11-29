# F-052 — Fraud signals and restrictions

Scope: T-101 (risk and fraud, M13) and T-145 (TrustOps · 06 Risk: OP-17, OP-18; · 14 Risk & compliance: OP-44, OP-45).
Spec: `docs/specs/module-13-risk-and-fraud.md`. Migration slot: 0061 (the only one in this batch).

## Decisions taken (documented defaults; owner questions are in the final report)

- **New module `risk`.** It reads other modules only through their barrels and events; it writes only its own schema,
  plus the one hold the ledger already owns (`payout_holds`, T-073 built it for "M13 only requests a hold").
- **Signals are facts, restrictions are decisions, cases are human work** (M13 boundary note). `risk.signals` is
  append-only (trigger). Recorded from the events that exist: `identity.session.reuse_detected`,
  `trust.verification.level_revoked` / `.repeated_rejection` / `.duplicate_identity_detected`,
  `identity.device.registered` (shared device), `reputation.user.reported`, `disputes.dispute.resolved` /
  `disputes.appeal.resolved` (at fault), `trades.trade.state_changed` (cancellation, proposal sent), and
  `ledger.payment.review_required`. M13 §6 names `payment.failed` and chargebacks, PIN mismatch and flagged IMEI: no
  such event exists yet, so `recordSignal` is exported for their owners and nothing is invented here.
- **Rules are data** (`risk.rules`). Only the one rule M13 documents is seeded active: 3 `PAYMENT_DECLINED` signals in
  60 minutes puts a 24 hour `PAYOUT_HOLD`. No other threshold is documented, so none is shipped (owner question).
- **Restrictions** (`TRADE_HOLD`, `PAYOUT_HOLD`, `FULL_FREEZE`) carry D1 and D2 in the database: a rule-sourced one
  must expire; a reviewer-sourced one names its reviewer. A reviewer restriction that is indefinite, a `FULL_FREEZE`,
  or longer than `risk.single_reviewer_max_hold_hours` (default 24, the only figure the design draws) needs a second
  person: it is stored `PENDING_APPROVAL` and takes effect only when a different reviewer approves it (the database
  refuses a self-approval). OP-18 "above a limit, a second person" has no documented limit; 24h is the default.
- **Enforcement uses narrow optional ports wired in `createModules`**: trades refuses a send or an accept for a
  `TRADE_HOLD`/`FULL_FREEZE` user; the ledger's own payout hold is placed and released for `PAYOUT_HOLD`/`FULL_FREEZE`.
  The proposal-hold hook F-021 consumes is `riskSignalsFor` / `activeRestrictions` from the barrel.
- **Cases**: a rule trigger or a manual open registers a `FRAUD` case in the universal index (`registerCase`),
  and resolving it closes that case. The risk score is a routing number, never returned to the scored user (D4):
  it appears only on staff routes. Weights are all 1 until the owner supplies them.
- **Watchlists** (OP-45): entries by kind (device, phone, account, hub), effect `REVIEW` or `BLOCK`, a reason and an
  expiry. A `BLOCK` needs a second approver. A hit on `identity.device.registered` (device) records a signal; a
  `BLOCK` hit freezes the account for the entry's own remaining life (D1's hard blocklist exception, expiring).
  Hits are counted for devices and accounts; phone and hub entries carry no event to match yet and say so.
- **OP-44** shows what exists: screening hits (watchlist hits). Data requests and legal requests belong to M15 (T-104,
  not built); the screen says so rather than drawing rows.

## Tasks

1. Domain (pure, test first): signal catalogue, rule evaluation, restriction rules, score, watchlist matching.
2. Schema + migration 0061; settings seed; module seed for the rule.
3. Services: signals, rules, restrictions (ports), cases, watchlists; subscribers; module, barrel, registry wiring.
4. Routes under `/admin/risk/**` with `risk.view` / `risk.resolve` and a reason on every write.
5. Trades port; contract tests that pin changed events.
6. `@komtru/api-client` endpoints; operations-app screens OP-17, OP-18, OP-44, OP-45.
7. Visual check: stand-in reads and walks, records in `docs/ui-review/T-145/`.
8. Review (opus), fixes.

Verification is scoped to files touched. Integration tests are written but not run here (infra is the orchestrator's).
