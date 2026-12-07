# F-046 — Choose what Komtru may tell you, and have the platform keep it

- **Result:** **PASS**
- **Ran:** 2026-12-07T14:36:25.248Z
- **App:** http://localhost:3011 (target `app`) against http://localhost:7813
- **Persona:** buyer — @stagingcheckbuyer, komtru-buyer-aiw865hc6xack3keyz7nm8us@mailinator.com
- **Commit:** `14574d2a`
- **Side effects:**
  - Writes: one notification preference row for the `buyer` persona — MARKETING/EMAIL, opted out. `pnpm local-check:seed` DELETES the persona’s preference rows before the next run, which is what puts the matrix back to its defaults: absent means opted in (M11 §4.4), so there is nothing to restore, only rows to remove.
  - No money, no trade, and no message sent. The walk changes what WOULD be sent, and sends nothing.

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

NP1, the half of F-046 that has never existed on any device. The backend has had `GET`/`PUT /notification-preferences` since M11 §4.4 and the Account rail has had a Notifications row that opened a 404, so every account on Komtru has run on the defaults with no way to change one. The walk opens the row, finds a matrix of categories by channels with every pair at its platform default, turns marketing email off, saves, and then LEAVES THE SCREEN AND COMES BACK — where the switch is still off. That last part is the feature: a screen can move a switch and say “Saved” having told the platform nothing, and only a read after a reload distinguishes the two. The pairs that were not touched come back untouched, which is the save sending one pair rather than the whole matrix. It also proves the two deliberate absences: security is stated in prose rather than drawn as a switch that cannot move (M11 D2 makes it bypass preferences entirely), and there is no in-app row, because that is the durable record the bell reads. It does NOT prove that a notification is then actually withheld — that is the pipeline’s half, and reading what was and was not sent needs an inbox this machine does not have (`MAILJET_SANDBOX=true`). Nor does it exercise the 422 a SECURITY opt-out earns, because the screen never offers one to press.

## Steps

1. pass — the buyer opens Account
2. pass — the row is in the rail — it has been, and it opened a 404
3. pass — click link:Notifications
4. pass — and now it opens a screen
5. pass — see “Notifications”
6. pass — do not see “This page could not be found”
7. pass — security is stated in prose — M11 D2 makes it bypass preferences, so there is no switch to offer
8. pass — the categories a person may actually change
9. pass — see “Money”
10. pass — see “Disputes”
11. pass — see “News from Komtru”
12. pass — and no in-app row, because that is the durable record the bell reads — turning it off would delete history
13. pass — screenshot F-046-NP1-defaults
14. pass — marketing email is on, which is the default every account has silently run on
15. pass — and so is everything else
16. pass — turn marketing email off — the canonical opt-out
17. pass — the switch moved
18. pass — screenshot F-046-NP1-one-turned-off
19. pass — click button:Save changes
20. pass — the platform took it, and the confirmation outlived the refetch it triggered
21. pass — see “Your notification settings are up to date.”
22. pass — screenshot F-046-NP1-saved
23. pass — leave the screen — every piece of its state goes with it
24. pass — see “Notifications”
25. pass — and come back, so the matrix is read from the platform afresh
26. pass — the matrix loaded
27. pass — STILL off — the platform kept it, which no amount of screen state could have faked
28. pass — and the pairs that were not touched are untouched: the save sent one pair, not thirty
29. pass — a fresh load is not a confirmation — nothing was just saved
30. pass — screenshot F-046-NP1-after-a-reload

## Screenshots

- `docs/local-check/F-046/01-F-046-NP1-defaults.png` (not committed; re-run to regenerate)
- `docs/local-check/F-046/02-F-046-NP1-one-turned-off.png` (not committed; re-run to regenerate)
- `docs/local-check/F-046/03-F-046-NP1-saved.png` (not committed; re-run to regenerate)
- `docs/local-check/F-046/04-F-046-NP1-after-a-reload.png` (not committed; re-run to regenerate)

## What the database says, and why the reload is the whole walk

After the run, the persona's preference rows are exactly one:

```
 category  | channel | opted_in
-----------+---------+----------
 MARKETING | EMAIL   | f
```

Two things follow, and neither is visible on a screen.

**The platform kept it.** `getPreferences` returns every changeable pair with its EFFECTIVE value and
an absent row means opted in (M11 §4.4), so this row is the only thing in the database that could have
made the switch come back off after step 24 left the screen entirely. A screen can move a switch, say
"Saved", and have told the platform nothing — the switch and the confirmation are both local state,
and both survive a save that 400s. That is not hypothetical here: F-035's walk found a route in exactly
that condition, answering 400 to every client while the form cleared. The reload is what distinguishes
the two, and it is the reason this walk exists rather than a unit test.

**The save sent one pair, not thirty.** The matrix is six categories by five channels. A screen that
submitted what it was showing would have written all thirty rows, and every untouched setting would
have become an explicit write — so a second tab changing a different row would be silently undone by
whichever saved last. One row is the proof that `useSetNotificationPreferences` sends only the pairs
that moved.

One correction to the standing paragraph above: the apps in this run were production builds served by
`next start`, not dev servers. `web-app-ui` was built and started with `NEXT_PUBLIC_KOMTRU_APP_URL` and
`NEXT_PUBLIC_KOMTRU_PASSPORT_URL` pointing at port 3011, which the app's own `/api/auth/*` handlers
check the request Origin against — without it they refuse a sign-in with "the request did not come from
this app's own origin", which the screen reports as "We couldn't reach Komtru".
