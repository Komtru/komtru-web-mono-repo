# Epic 16 — `park-agent-app` (park.komtru.com)

Mobile-web, used at motor-park counters on unreliable connections. Same definition of done as Epic 13. Additional rules for this app:

- Every mutation goes through `api-client`'s durable retry queue with a stable `Idempotency-Key`, and the UI shows queued, sent and confirmed states honestly.
- Hub identity ("Jibowu Park Hub · H-JIB-004") stays visible in the top shell on every screen.
- Camera capture stamps time and hub server-side; the client never asserts a timestamp.
- Order on the dashboard: Arriving, Awaiting pickup, Exceptions, then the handover log (gap-audit guidance in the reference). No money is shown anywhere in this app (design C23).

---

### T-170 — App scaffold, login and hub context

- **Status:** Done (2026-12-04). The F-060 console shell was replaced with a mobile one; hub picker, hub identity in the shell, permission-gated actions, offline banner and queue indicator added.
- **Depends on:** T-017, T-092, T-190
- **Acceptance criteria:** login via `POST /auth/logistics/login` (first login activates an `INVITED` agent); non-Park logistics members are redirected to `logistics.komtru.com`; hub picker when an agent is assigned to more than one hub; permission flags hide actions the agent cannot perform; offline banner and queue indicator.

### T-171 — Hub dashboard and log arrival

- **Status:** Built, one criterion unmet (2026-12-04). U1 and U2 are built, scanned arrival and the drop-off PIN work, and the visual check has run (U1 4.49%, U2 3.83%). **"The arrival leg shows who will collect" is NOT met**: no collector exists in the schema, and whether an agent may be shown a party's name — beside the PIN prompt that is the actual authorisation — is an owner decision parked in `docs/manager/RUN_LOG.md`. The read model reaches the trade through T-093's seam, so the field belongs there once the rule is settled.
- **Screens (v2):** U1, U2
- **Depends on:** T-170, T-190
- **Acceptance criteria:** barcode scan through the camera with manual trade-code entry fallback; drop-off leg asks for the seller's drop-off PIN; arrival leg shows who will collect.

### T-172 — Inspection, damage and incidents

- **Status:** Done (2026-12-04). U3, U6 and PA10 built; visual check U3 12.07%, U6 6.09%, PA10 5.11%. U6 is reachable from a held arrival now that a bad seal freezes the parcel.
- **Screens (v2):** U3, U6, PA10
- **Depends on:** T-171, T-190

### T-173 — Safe handover

- **Status:** Done (2026-12-04). Plan: `docs/superpowers/plans/2026-12-04-f-062-park-handover.md`. `/parcels/<id>/handover` in park-agent-app, with U5 drawn from the server's own 422 and the locked state from its 409. Visual check: U4 3.47%, U5 4.65% of 224,400 pixels; deviations in `docs/ui-review/T-173/`.
- **Screens (v2):** U4, U5
- **Depends on:** T-171, T-190
- **Acceptance criteria:** after a PIN match, a reminder to collect the handling fee from the buyer in cash, recording nothing; remaining-attempts copy matches the reference ("Two more attempts before this gets flagged for TrustOps review"); locked state after the cap; "Flag this pickup attempt" opens an incident.

### T-174 — Handover log, hub profile and staff

- **Screens (v2):** PE1, PA9
- **Depends on:** T-094, T-091, T-190
- **Acceptance criteria:** PE1 shows handover counts and recent releases with no earnings, balance or withdraw (listed deviation, design C23); PA9 drops the payout-account row; staff invite only for `can_add_staff`, labelled "Requires TrustOps approval before release rights".
