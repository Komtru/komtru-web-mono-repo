# park-agent-app

The Park Agent custody app — mobile web, used by vetted agents standing in a motor park.

**State (F-061):** a Next 15 host on port 3004 with the logistics sign-in, session middleware and a mobile
shell. The shell names the agent's hub (name and code) on every screen, offers a hub picker to an agent at
more than one hub, shows an offline banner and a "waiting to send" indicator, and sends a member of any other
company to the logistics portal. Screens: the hub dashboard (U1), log arrival (U2), a parcel and its custody
timeline, inspection (U3, with U6 when the server puts the parcel on hold), the custody incident (PA10) and the
safe handover (U4, with U5 when the PIN does not match or is locked — F-062).

**F-063:** the handover log (PE1, `/handovers`), the hub and agent profile (PA9, `/hub`), scan a parcel (SP-M30,
`/scan`), shift and hours (SP-M31, `/shift`), the handover statement (SP-M32, `/statement`) and the hub count
(SP-M43/44/45, `/count`, `/count/scan`, `/count/summary`). PE1 and SP-M32 are the reference's "Hub Earnings" and
"Commission statement" with the money taken out (C23): counts and recent releases only, and PA9 has no payout row.
The count is kept on the phone; only a parcel the agent says they cannot find becomes a server write (a custody
incident, through the queue). Hours and operating state are read-only: no agent endpoint changes them.

Every custody write goes through the durable retry queue (`src/queue/`): one Idempotency-Key per tap, and a
screen says _queued_, _retrying_, _confirmed_ or _rejected_ from the queue's own events, never "recorded"
before the server answers. A photo is uploaded first and needs a line (it is not queued). Which actions show
comes from the agent's hub assignment flags (`GET /park/agent/me`); the server re-checks them. No money is
shown anywhere (C23). The Vercel project and DNS for park.komtru.com are owner work.

## What makes it different

- **It runs on bad connectivity.** Every mutation must be safely retryable: scan-arrival,
  PIN-validate-handover and mark-damage all need idempotency keys, and the UI must survive a
  retry that the server already applied.
- **Mobile web, not native-feeling.** Browser chrome, no app bezel.
- **Same auth as any courier portal.** A Park Agent is a `logistics_company_members` row on the
  Park company — `scope: 'LOGISTICS'`, its own login route, the same invite lifecycle. This app
  is a different frontend over that same auth, scoped server-side to Park membership only.
  Never let the client choose which company's data it sees.
- **Custody history is append-only.** Every scan, inspection and PIN attempt writes a
  `park_custody_events` row with actor, timestamp, hub and photo reference. Nothing in this app
  edits history.
- **PINs are never held in plaintext** — `pinHash`, with `attemptsCount`, `maxAttempts` and
  `lockedAt`. Exceeding the attempts flags the parcel for TrustOps review.

Screens, per the UI reference: Hub Dashboard, Log Arrival, Physical Inspection, Handover PIN
entry and its mismatch state, damage/exception logging, and the earnings view.
