# F-063 / T-094 + T-174 + T-206 — Park fees, handover log, hub tools and stock count

**Branch:** `f-063-park-fees-handover` · **Modules:** `apps/backend-api/src/modules/{park,notify,trades}`, `apps/park-agent-app`
**Design:** §7.7 (cash handling fee), C23 (no money in the park-agent-app)
**Tickets:** [11-park.md](../../tickets/11-park.md) T-094, [16-park-agent-app.md](../../tickets/16-park-agent-app.md) T-174, [18-ui-master-v2.md](../../tickets/18-ui-master-v2.md) T-206

**No migration.** Everything is a read model over `park_parcels`, `park_custody_events` and `park_hub_agents`.
If one turns out to be needed, stop and report it (the sibling feature owns the `000N_` slot).

## Backend (T-094)

1. **One reader of the fee.** `park/services/cashFee.ts` is the only Park file that touches the fee
   schedule (through the config barrel's `snapshotParkCashFee`). It returns a display object
   `{ currency, minMinor, maxMinor, paidTo: 'AGENT_IN_CASH', throughKomtru: false, notice }`. Test: a source
   scan proves no other Park file imports it except the two read-model files, and that none of them is
   a custody / PIN / trade-link file. `park.parcel.released` posts zero ledger entries (full path through
   the real delivery-signal consumer).
2. **Read models.** `handoverForLeg` (the buyer/seller's AB1/AB2 read, surfaced by
   `GET /trades/:id/park-handover`) gains `cashHandlingFee`. The park-agent-app's own parcel read model stays
   money-free (C23): the agent app already reminds the agent to collect the fee, with no figure.
3. **Arrival notification.** `park.parcel.received` with `finalHub: true` tells the buyer: template
   `park.parcel.arrived` (IN_APP, PUSH, EMAIL) carrying the hub name and address and the cash-fee notice.
   Audience is looked up in the event transaction (buyer of the trade). A drop-off at the source hub of a
   two-hub parcel (`finalHub: false`) tells nobody.
4. **Handover log.** `GET /park/agent/handovers?hubId&page&limit` (LOGISTICS scope, paginated): counts for
   today (Africa/Lagos calendar day), the last 7 days, the last 30 days and all time, plus the recent
   `RELEASED` custody events at the caller's hub(s). No money value anywhere in the response; a test walks the
   keys. Scoped server-side to the caller's own assignments: a hub they are not at is a 404.
5. **Controllers.** `http/fees.controller.ts` (the fee view, mounted by the handover read) and
   `http/handovers.controller.ts`. Routes in `http/routes.ts`.

## Frontend (T-174, T-206) — park-agent-app

C23 deviations, applied and noted: PE1 shows handover counts and recent releases (no earnings, balance or
withdraw); SP-M32 is a handover statement, not a commission statement; PA9 drops the payout-account row; staff
invite shows only for `can_add_staff`, labelled "Requires TrustOps approval before release rights".

| Screen                                            | Route                                     | Data                                                                       |
| ------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------- |
| PE1 Hub Earnings -> Handover log                  | `/handovers`                              | `GET /park/agent/handovers`                                                |
| PA9 Hub & Agent Profile                           | `/hub`                                    | `GET /park/agent/me`                                                       |
| SP-M30 Scan a parcel                              | `/scan`                                   | parcels list lookup, then the parcel screen                                |
| SP-M31 Shift & hours                              | `/shift`                                  | `GET /park/agent/me` (hub operating hours, state)                          |
| SP-M32 Commission statement -> Handover statement | `/statement`                              | handover log, no money                                                     |
| SP-M43/44/45 Count the hub                        | `/count`, `/count/scan`, `/count/summary` | parcels at the hub vs scanned; **local to the device, nothing is written** |

Each data-backed screen has loading, empty, error and offline states. Every mutation uses the durable queue —
the stock count writes nothing to the server (there is no stock-count endpoint or table), so it has no
mutation; reported as such.

## Order

Tests first, commit after each green step: cash fee view -> handover read model -> notification -> handover
log API -> ledger/fee-guard tests -> typecheck/lint -> frontend screens (tests first) -> visual-check.
