# F-062 / T-093 + T-173 — Safe handover at the hub

**Branch:** `f-062-park-handover` · **Modules:** `apps/backend-api/src/modules/{park,trades}`, `apps/park-agent-app`, `apps/web-app-ui`
**Design:** §7.4 steps 2 and 6, §7.5 (events), §7.8 (coverage), C23 (no money in Park)
**Tickets:** [11-park.md](../../tickets/11-park.md) → T-093, [16-park-agent-app.md](../../tickets/16-park-agent-app.md) → T-173

F-061 built the whole custody surface: a parcel can be received, inspected, dispatched, released and
frozen, and the four `park.parcel.*` events go out. Nothing creates a parcel, and nothing listens to
those events. This feature is both ends of that: the seller chooses Park at the ship step and a
parcel appears, and the buyer's pickup PIN at the counter is what moves the trade on.

The user-facing test: **a buyer collects their item at the hub against a pickup PIN, and the trade
moves because of it.**

**No migration.** `park_parcels` carries `origin_hub_id`, `destination_hub_id`, `waybill`,
`transit_carrier`, `driver_phone`, `vehicle_plate`; `trade_hold_source` has `PARK_EXCEPTION`;
`delivery_signal_source` has `PARK_CUSTODY`; `fulfilment_substate` has `AWAITING_SHIPMENT`; and
`park.custody_ageing_hours` is already in the settings catalogue. If one turns out to be missing,
stop and report it rather than taking `0063_`.

## Decisions taken before writing code

1. **The dependency points one way: park → trades.** `park` already imports the trades barrel
   (`infrastructure/ports.ts`, `review.service.ts`); trades imports nothing of park and must not
   start. So **the ship step calls Park through a port** wired in `modules/index.ts` exactly as
   `hasOpenDispute` is, and **the trade is moved by subscribers inside the park module**.
2. **Parcel creation is the ship step's, not an agent's.** `POST /trades/:id/ship/park` creates the
   parcel in `AWAITING_SOURCE_DROPOFF` and issues both PINs in one transaction, behind the same
   `assertDispatchOpen` guard (X1) as every other shipping endpoint. The trade does **not** become
   `SHIPPED` here: it stays `FUNDED` with `fulfilment_substate = 'AWAITING_SHIPMENT'`, the same wait
   T-087's company branch uses. Custody has not begun until a hub actually has the parcel.
3. **A receipt on the source leg is what ships the trade.** `park.parcel.received` with
   `leg: 'SOURCE'` → `BEGIN_CUSTODY`, `FUNDED → SHIPPED`, in the event's own transaction. A
   `DESTINATION` receipt moves nothing (the trade is already SHIPPED) — it is T-094's cue to tell the
   buyer, which is what `finalHub` on the event is for.
4. **Release is a delivery signal, not a transition of its own.** `park.parcel.released` →
   `applyDeliverySignal` with `source: 'PARK_CUSTODY'`, `reference: { kind: 'PARK_PARCEL', id }` and
   `hubId`. `PARK_CUSTODY` is already a trusted source, so the consumer moves `SHIPPED → INSPECTION`
   and starts the inspection clock. Park decides nothing about the trade; the one consumer does.
   `deliverySignal.service.ts` gains a `tx`-taking variant so the signal commits with the event
   claim; its behaviour is unchanged.
5. **One hub at both ends is the null-origin case** (F-061's decision, which this must match). A
   parcel with `origin_hub_id = null` has one `SOURCE` receipt that both ships the trade **and** is
   the arrival the buyer collects from (`finalHub: true`), and `canTransition` releases it straight
   from `AT_SOURCE_HUB`. Both subscribers are written against `leg`, never against the status, so
   this falls out instead of being special-cased.
6. **A `PARK_EXCEPTION` hold is a row in `trade_holds`, placed by the event.** The partial unique
   index `trade_holds_one_active` is what makes a redelivered event harmless, not a read-then-write.
   Clearing lifts it: park gains `clearException` (resume the stored prior state) and
   `park.parcel.exception_cleared`, and the trades subscriber releases the hold. **The TrustOps
   screen and route for clearing are T-095's**, so F-062 ships the service, the event and the lift,
   proven by an integration test rather than by a screen. Recorded as a known gap.
7. **Coverage is one SQL question, cached in Redis.** A city is serviceable when it has a hub that is
   `ACTIVE` and `OPEN` (`isServing`) with at least one `ACTIVE` assignment holding **both**
   `can_receive` and `can_release` — §7.8's wording, and the honest one: a hub that can take a parcel
   but never hand it over is not coverage. Both answers are cached (a negative is what the ship step
   renders) with a short TTL, and invalidated on `park.hub.created/activated/suspended/lifecycle_changed`
   and whenever an assignment changes. Redis being down is a cache miss, never a refusal.
8. **The hub must be in the right city, re-checked inside the creation transaction.** The ship-options
   read is advisory: a hub can close between the screen rendering and the seller tapping. Destination
   in the delivery city, origin in the ships-from city, both serviceable, or
   `409 PARK_NOT_AVAILABLE_IN_CITY`.
9. **A PIN is revealed to one party and one leg.** `GET /trades/:id/park-handover` resolves the
   caller's role from the trade and asks the port for that leg only — the seller can never ask for
   `PICKUP`, because the request carries no leg. `revealPin` itself cannot tell who is asking
   (F-061's note), which is exactly why the party check lives here.
10. **No money, anywhere.** `config/fees.yaml` documents `park_cash_handling_fee` as ₦300–₦500
    cash, informational only; exposing that range is **T-094's**. F-062 shows no amount on any
    screen. U4's reminder is copy ("collect the handling fee in cash") and records nothing, which is
    what T-173 asks for. Nothing in park reads a fee.
11. **U5 is U4's failure state, not a second route.** The reference draws both at
    `…/handover/KMT-88213`; the screen renders from the queue's own answer
    (`PARK_PIN_INVALID` with `attemptsRemaining`, or `PARK_PIN_LOCKED`), never from what the agent
    typed. Same rule as `InspectScreen` drawing U6.

## Files

### New — backend

- `park/domain/coverage.ts` — pure: the cache key, the TTL, and `isCovered` over a hub+flags row.
- `park/services/coverage.service.ts` — the serviceable-cities query, the per-city Redis cache, the
  hubs-in-a-city read, and the invalidation.
- `park/services/parcel.service.ts` — create a parcel for a trade (coverage and city re-check, both
  PINs issued), the handover view for a party, and the ageing sweep.
- `park/infrastructure/redis/coverage-cache.ts` — the cache itself, modelled on
  `infrastructure/redis/pin-budget.ts`.
- `park/jobs/ageing.job.ts` — `park.custody-ageing`, hourly.
- `park/services/tradeLink.ts` — the three subscribers' bodies (received → SHIPPED, released →
  delivery signal, exception → hold / cleared → lift), so `module.ts` stays a composition root.
- `park/http/public.controller.ts` — the two coverage reads.

### Changed — backend

- `park/domain/events.ts` — add `park.parcel.exception_cleared`.
- `park/services/exception.service.ts` — `clearException`: resume the stored prior state, publish.
- `park/services/ports.ts` + `park/infrastructure/ports.ts` — reads the parcel work needs from
  trades and geo: `tradeForPark` (status, parties, delivery and ships-from city), `cityOfHub` is
  park's own.
- `park/index.ts` — export the fulfilment port factory (`createParkFulfilmentPort`) and the coverage
  reader for the trades seam.
- `park/http/{routes,validations}.ts` — the coverage routes and their schemas.
- `park/module.ts` — the three subscribers, the hub-event cache invalidation, the ageing schedule.
- `trades/services/fulfilmentPorts.ts` — `FulfilmentDeps['park']` grows `createParcel` and
  `handover`; `noParkCoverage` grows the refusals the seam answers with today.
- `trades/services/fulfilment.service.ts` — `shipViaPark` and `parkHandoverView`.
- `trades/services/deliverySignal.service.ts` — split out `applyDeliverySignalIn(tx, now, raw)`.
- `trades/services/inspection.service.ts` — export the hold helpers (`placeHold`, `releaseHold`), or
  add them beside `hasActiveHold` if they do not exist.
- `trades/http/fulfilment.{routes,validation}.ts` — the two new routes.
- `trades/module.ts` + `modules/index.ts` — wire the park port in, closing the `noParkCoverage` seam.
- `packages/shared-types/src/errors.ts` — `PARK_NOT_AVAILABLE_IN_CITY` if it is not already there.

### Changed / new — frontend

- `packages/api-client/src/park-agent.ts` — nothing for release (the contract is already there); add
  the coverage reads only if the consumer screens need them.
- `packages/api-client/src/trades.ts` (or wherever fulfilment lives) — `shipViaPark`,
  `getParkHandover`, the coverage reads, and their React hooks.
- `apps/park-agent-app/app/(agent)/parcels/[id]/handover/page.tsx` — U4/U5's route.
- `apps/park-agent-app/src/screens/HandoverScreen.tsx` — U4, and U5 from the refusal.
- `apps/park-agent-app/src/hubs/permissions.ts` — `canReleaseParcel`.
- `apps/park-agent-app/src/screens/ParcelScreen.tsx` — "Hand over to the buyer", gated.
- `apps/park-agent-app/src/screens/ArrivalScreen.tsx` — lift the attempts-remaining copy into one
  shared helper rather than writing it a third time.
- `apps/web-app-ui/src/trade/shipping/ShipOrder.tsx` — the Park branch: choose Park, choose the
  hubs, see the drop-off PIN.
- `apps/web-app-ui/src/trade/delivery/Pickup.tsx` — the Park branch: the hub, and the buyer's own
  pickup PIN.
- `tools/visual-check/src/standin/parkAgent.ts`, `server.ts`, `walkthroughs.ts` — a release route and
  a U4/U5 walk, the way F-061 added the frozen arrival for U6.

## Routes

| Method | Path                                 | Scope    | Notes                                                               |
| ------ | ------------------------------------ | -------- | ------------------------------------------------------------------- |
| GET    | `/park/coverage`                     | CONSUMER | serviceable cities, paginated                                       |
| GET    | `/park/coverage/cities/:cityId/hubs` | CONSUMER | the hubs a seller may choose in that city                           |
| POST   | `/trades/:id/ship/park`              | CONSUMER | seller only, retryable; creates the parcel and both PINs            |
| GET    | `/trades/:id/park-handover`          | CONSUMER | the caller's own leg: seller the drop-off PIN, buyer the pickup PIN |

Everything a park agent does is already mounted (F-061). No new agent route.

## Order of work (test-first, commit at every green step)

1. **Coverage**: `domain/coverage.ts` + unit tests, then the service and cache, then the two routes.
   Integration test: Jos with no hub rejects Park; a Jos hub in onboarding still rejects it;
   activating it with a release-capable agent allows it; suspending that agent removes it again.
2. **Parcel creation**: `parcel.service.ts` + the trades `shipViaPark` branch and route. Integration
   tests: the happy path (parcel `AWAITING_SOURCE_DROPOFF`, two live PINs, substate
   `AWAITING_SHIPMENT`), the wrong-city refusal, the not-serviceable refusal, the X1 guard, a replay.
3. **The handover view**: seller gets `DROPOFF`, buyer gets `PICKUP` plus the hub address, a stranger
   gets a 403, and neither party can ask for the other's leg.
4. **The subscribers**: received(SOURCE) → SHIPPED (including the one-hub parcel), released →
   INSPECTION through the real delivery-signal consumer, exception → hold, cleared → lift. These are
   the criteria that matter most, and all four are proved against the real database.
5. **The ageing job** and the hub-suspension cases.
6. **U4/U5** in the park agent app, with its own tests, then the visual check and the deviation
   records in `docs/ui-review/T-173/`.
7. **The consumer ends**: the seller's Park choice and the buyer's pickup PIN.

## Tests

- `test/modules/park/coverage.int.test.ts` — the four coverage cases, against real Postgres.
- `test/modules/park/parcel.int.test.ts` — creation, the city and coverage refusals, both PINs.
- `test/modules/park/trade-link.int.test.ts` — the four subscribers end to end: a release really does
  put a real trade into `INSPECTION`, and an exception really does hold it.
- `test/modules/trades/services/ship-park.int.test.ts` — the route, the guard, the party checks.
- `apps/park-agent-app/test/handover-screen.test.tsx` — U4, the wrong-PIN state with the exact copy,
  the locked state, the fee reminder, the flag link, and the offline-honesty case.
- `packages/api-client/test/` — the new endpoint contracts.

Run with `KOMTRU_TEST_DB_PREFIX=komtru_f062` exported, integration suites with
`KOMTRU_INFRA_TESTS=1 pnpm --filter @komtru/backend-api exec vitest run <path>`. Only the suites this
branch creates or changes, and lint/typecheck only for the packages it touches.

**The one thing F-061 got wrong that this must not repeat:** every suite written here is run here.
A stubbed port agrees with itself; three of F-061's five escaped defects were invisible from inside
the module that owned them. The subscriber tests in particular go through the real
`applyDeliverySignal` and the real `trade_holds` index, not a fake.
