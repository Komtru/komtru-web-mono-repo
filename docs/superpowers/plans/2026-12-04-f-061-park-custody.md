# F-061 / T-092 — Custody operations API

**Branch:** `f-061-park-custody` · **Module:** `apps/backend-api/src/modules/park`
**Design:** §7.3 (auth), §7.4 steps 3–7 (flows), §7.5 (events), §7.7 (C23: no money in `park`)
**Ticket:** [docs/tickets/11-park.md](../../tickets/11-park.md) → T-092

T-090 built the schema and the parcel state machine; T-091 built onboarding, hubs and assignments.
This ticket is what a Park Agent does in the field: log an arrival, inspect, dispatch, validate a
handover PIN, release, and raise an exception. T-093 (trade integration, parcel creation, coverage,
ageing) is NOT here; parcels are created by fixtures in these tests.

**No migration.** `park_parcels`, `park_custody_events` and `park_handover_pins` already exist with
every column this ticket needs. If one turns out to be missing, stop and report it.

## Decisions taken before writing code

1. **The hub is never in the request body.** A custody call names a _parcel_ (by id, trade code or
   waybill). The server loads the parcel, then looks for an `ACTIVE` `park_hub_agents` row belonging
   to the caller, at the hub that parcel's current step belongs to (origin for a source-leg step,
   destination for a destination-leg step), carrying the flag the action needs. Agent of hub A acting
   on a hub-B parcel therefore gets a 403 with no hub ever having been named by the client.
2. **Park membership is re-resolved per request.** `logistics_company_members` must hold an `ACTIVE`
   row on the Park company for the caller. `REMOVED`/`SUSPENDED` assignment or a non-active
   membership loses access on the very next request (no caching anywhere).
3. **PIN legs map to actions, not to a generic endpoint.** `DROPOFF` is validated inside the
   source-leg arrival (design §7.4.3: the agent logs the parcel _and_ validates the seller's PIN in
   one step, screen U2). `PICKUP` is validated inside release (screen U4). There is no bare
   "validate a PIN" route, because a PIN validated without the act it authorises is a free oracle.
4. **The attempt is charged before the comparison**, exactly as `identity/services/otp.service.ts`
   does, so cutting the connection cannot buy an unmetered guess. The service returns an outcome; the
   controller raises the 4xx _after_ the transaction commits.
5. **A replayed success charges nothing and releases nothing.** Besides the platform's
   `Idempotency-Key` gate, the service itself is repeatable: when the leg's PIN is already
   `verified_at` and the parcel already sits in the state that validation would have moved it to, a
   matching PIN returns `REPLAYED` — no attempt, no custody event, no second `park.parcel.released`.
   A non-matching PIN against a spent PIN is a 409 and still charges nothing (there is nothing left
   to brute-force, and charging would let a third party lock a PIN after the fact).
6. **Exception is the seal/incident path, the PIN lock is not.** Three failed attempts lock the PIN
   (`locked_at`), which freezes release, and opens a `CUSTODY` case. It does _not_ move the parcel to
   `EXCEPTION` — §7.4.7 reserves that for a damaged/tampered seal or an incident report, and T-095
   gives staff "clear for another attempt" on the lock.
7. **Who may raise an exception:** any `ACTIVE` assignment at the parcel's hub holding at least one
   custody flag. Design names no flag for PA10, and a receive-only agent who finds a crushed box must
   not be unable to say so. Recorded here as a default, reported to the owner.
8. **Operating state gates intake only.** Logging an arrival needs the hub `ACTIVE` _and_ `OPEN`
   (§7.8's `isServing`); inspecting, dispatching, releasing and raising an exception need `ACTIVE`
   only — a temporarily closed hub still has parcels in custody that must be releasable.
9. **Dispatch is in scope** even though T-092's criteria do not name it: `AT_SOURCE_HUB → IN_TRANSIT`
   is the only way a two-hub parcel ever reaches the destination agent, the `DISPATCHED` custody
   event kind exists for it, and §7.4.4 is the step. It publishes no domain event (§7.5 lists none).
10. **Custody photos need a park-owned upload ticket.** `files`' own HTTP surface excludes
    `CUSTODY_EVIDENCE` deliberately, and `createUploadTicket` takes `captureHubId` "resolved
    SERVER-SIDE by the calling module" — that caller is this ticket.
11. **No money anywhere.** No price, fee or payout is read, written or returned. The cash-fee notice
    is T-094's.

## Files

### New

- `park/domain/custody.ts` — pure: leg detection (which hub and which flag a parcel's current status
  belongs to), the PIN leg for a step, the custody-event kind for an outcome, PIN length/attempts
  constants, the HMAC domain string, and `sealRaisesException`.
- `park/domain/custodyEvents.ts` — not a file; the four events go in the existing `domain/events.ts`.
- `park/services/custody.service.ts` — arrival, inspection, dispatch, release, and the authorisation
  resolver every one of them starts with.
- `park/services/pin.service.ts` — issue (the T-093 seam), reveal, and constant-time validation with
  the attempt cap and the lock.
- `park/services/exception.service.ts` — raise an exception (seal or incident), and the custody case
  a locked PIN or an exception opens.
- `park/infrastructure/redis/pin-budget.ts` — the per-parcel, per-agent and per-hub Redis budgets, on
  top of the attempt cap. Modelled on `identity/infrastructure/redis/lookup-budget.ts`. The hub key
  only exists server-side, which is why this is a service budget and not a route `rateLimit` spec.
- `park/http/agent.controller.ts` — the LOGISTICS half of the HTTP layer.

### Changed

- `park/domain/events.ts` — add `park.parcel.received` (with `leg`), `park.parcel.inspected`,
  `park.parcel.exception`, `park.parcel.released`. `released` carries exactly what T-093 needs to
  build a `DeliverySignalPayload` with `source: 'PARK_CUSTODY'`: `tradeId`, `parcelId`, `hubId`,
  `releasedByUserId`, `occurredAt`.
- `park/services/ports.ts` + `park/infrastructure/ports.ts` — three narrow additions:
  `findTradeIdByCode`, `tradeCodes`, and `createCustodyUploadTicket` (files, with the hub id).
- `park/http/routes.ts` — mount the agent routes.
- `park/http/validations.ts` — the agent request and response schemas.
- `park/module.ts` — bind redis, the HMAC hasher and the encryption to the new services at start().
- `park/index.ts` — export `issuePin`/`revealPin` and the parcel repository seam for T-093.
- `packages/shared-types/src/errors.ts` — add `PARK_PIN_INVALID` and `PARK_PIN_LOCKED`. Two codes,
  because the park agent app's next screen differs: "two attempts left" (U4) versus "release frozen,
  TrustOps has the case" (U5), and a bare `CONFLICT` cannot say which.

## Routes (all `scope: 'LOGISTICS'`, no RBAC permission — authorisation is the assignment flag)

| Method | Path                                  | Flag                           | Retryable | Notes                                                                          |
| ------ | ------------------------------------- | ------------------------------ | --------- | ------------------------------------------------------------------------------ |
| GET    | `/park/agent/me`                      | any                            | —         | the caller's hubs and flags, paginated                                         |
| GET    | `/park/agent/parcels`                 | any                            | —         | parcels at the caller's hubs, paginated, status filter                         |
| GET    | `/park/agent/parcels/:id`             | any                            | —         | one parcel (no money fields)                                                   |
| GET    | `/park/agent/parcels/:id/events`      | any                            | —         | the custody timeline, paginated                                                |
| POST   | `/park/agent/arrivals`                | `can_receive`                  | yes       | by trade code or waybill; leg detected; source leg validates the `DROPOFF` PIN |
| POST   | `/park/agent/parcels/:id/inspections` | `can_inspect`                  | yes       | seal state + photo; a bad seal raises the exception instead                    |
| POST   | `/park/agent/parcels/:id/dispatch`    | `can_receive`                  | yes       | carrier, driver, plate, waybill → `IN_TRANSIT`                                 |
| POST   | `/park/agent/parcels/:id/release`     | `can_release`                  | yes       | validates the `PICKUP` PIN → `RELEASED`                                        |
| POST   | `/park/agent/parcels/:id/exceptions`  | any                            | yes       | PA10 incident; prior state recorded                                            |
| POST   | `/park/agent/parcels/:id/evidence`    | `can_inspect` or `can_receive` | yes       | a `CUSTODY_EVIDENCE` upload ticket with the hub stamped server-side            |

Every mutating route declares `retryable: true`; the two PIN-bearing routes additionally carry the
tight `PIN_BUDGET` rate-limit spec (per user and per IP) with the per-parcel and per-hub budgets
charged in the service.

## Order of work (test-first, commit at every green step)

1. **Domain** (`domain/custody.ts`) + unit tests: leg detection over every parcel status and both hub
   roles, the flag each step needs, the PIN leg per step, `sealRaisesException`, the HMAC domain
   constant, 4 digits / 3 attempts. No database.
2. **Events**: the four definitions, with a unit test that each payload schema accepts the shape the
   publishers build and rejects a missing `leg`, and that no payload carries a money field.
3. **PIN service**: issue (unbiased generator, HMAC with the park domain, `pin_enc`), reveal,
   validate (lock FOR UPDATE, charge, constant-time compare, three strikes → `locked_at` + case).
   Integration tests, written here, run by the orchestrator.
4. **Custody service**: the authorisation resolver first (hub A / hub B, removed agent, missing
   flag), then arrival with leg detection and the drop-off PIN, inspection, dispatch, release.
   `canTransition` decides every move; the 409 comes from it.
5. **Exception service**: seal and incident paths, prior state stored, `park.parcel.exception`,
   custody case.
6. **Redis budgets** on PIN validation (parcel, agent, hub).
7. **HTTP**: controller, validations, routes, mounted; `module.ts` wiring.
8. **Idempotency tests**: the real gate with real Redis — a replayed arrival creates one custody
   event, a replayed successful release publishes one `park.parcel.released` and leaves
   `attempts_count` where it was, and a replayed failed PIN charges one attempt, not two.

## Tests

- `test/modules/park/custody-domain.test.ts` — pure, runs locally.
- `test/modules/park/custody.int.test.ts` — services against a real database (`infraEnabled`).
- `test/modules/park/custody-routes.int.test.ts` — the routes through `mountRoutes`, with the real
  idempotency gate for the replay criteria.

Local verification is the unit file, `tsc --noEmit` and lint for `@komtru/backend-api` and
`@komtru/shared-types`, and `prettier --write` on what changed. The integration suites are the
orchestrator's, on the merged branch, with `KOMTRU_INFRA_TESTS=1`.
