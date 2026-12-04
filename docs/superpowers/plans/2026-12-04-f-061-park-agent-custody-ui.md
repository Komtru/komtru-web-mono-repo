# F-061 frontend: log an arrival, inspect and hold an item (T-170, T-171, T-172)

Scope: `apps/park-agent-app` and the `api-client` contracts for the ten `/park/agent` routes (T-092 is the backend).
Release and handover (T-173), the handover log (T-174) and the stock count (T-206) are not here.

## Audit of T-170 against F-060

Already built: logistics sign-in (first login activates an invited agent), session middleware, the redirect of a
non-Park member to the logistics portal, sign-out. Missing and built here: the hub picker for an agent at more than one
hub, permission flags hiding actions, the offline banner and the queue indicator, hub identity in the top shell on
every screen. The F-060 console shell and its landing page were replaced by the mobile shell.

## Steps

1. `api-client`: the ten endpoint contracts in `park-agent.ts` (a new file, so T-173 adds no lines to `park.ts`), with
   a contract test. The write endpoints are the queue's endpoint registry.
2. Action center (`src/queue`): wraps `createRetryQueue`, tracks each tap as queued, retrying, confirmed or rejected,
   holds the queue while the phone is offline, restores what an earlier visit left, and clears on sign-out. Tested over a
   memory store with a fake platform.
3. Shell: `HubProvider` (assignments, selected hub, permissions), `HubBar`, `ConnectionBanner`, `AgentFrame` on `MobileShell`.
4. U1 dashboard, then U2 arrival (scan with `BarcodeDetector` where present, typed code always, drop-off PIN), then the
   parcel screen, U3/U6 inspection, PA10 incident. Each screen: loading, empty, error and offline states, axe clean.
5. Visual check against the stand-in (a `park-agent` persona and the four reads were added to `tools/visual-check`).

Each step test first, committed green, with explicit paths.

## Decisions on questions the reference does not answer

- The incident route takes a note, not a reason code: the chosen reason leads the note.
- The parcel read has no item, buyer or collector, so rows show the trade code, a status chip and the server's time.
- A photo cannot be queued (bytes need a line); the screen says so.
