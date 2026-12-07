# F-016 — Claim a handle, and the Trust Passport it makes openable

- **Result:** **PASS**
- **Ran:** 2026-12-07T12:45:58.437Z
- **App:** http://localhost:3011 (target `app`) against http://localhost:7813
- **Persona:** nohandle — @stagingchecknohandle, komtru-nohandle-q4m2v8cjx7rptw5nzk3hb69d@mailinator.com
- **Also signed in:** buyer — @stagingcheckbuyer, komtru-buyer-aiw865hc6xack3keyz7nm8us@mailinator.com, on http://localhost:3011
- **Commit:** `a8634190`
- **Side effects:**
  - Writes: the `nohandle` persona claims @localcheckhandle. The platform allows a first claim once, so the seeder is what makes this repeatable — it nulls the handle and DELETES the username history on every run, because §6.4 holds a released handle for 90 days and the walk would otherwise be quarterly.
  - Local only: the account, the handle and its history are rows in this laptop’s Postgres. No money moves and no email is sent.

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

The half of F-016 no deployed run can reach, and the reason the feature was not Done: a person with no handle gets one through the app, and the Trust Passport that nobody could open a moment ago opens. The walk shows the buyer a dead passport URL first, then signs in as an account the seeder deliberately left with `username = NULL` — the state every account on staging is in — claims the handle through Account › Your handle, and goes back to the same URL as the buyer, where the passport now renders with the owner’s name, their record and their badges. It then reads I2’s About tab, I4’s Report or Block and the buyer’s own trust history (Customer-6), which is the staging walk’s content, against a handle a user set rather than one a provisioner wrote. It does NOT prove that a counter moves on a completed trade — the passport here is a zero state, as the staging record’s was, and that needs a trade finished against THIS seller rather than a handle claimed.

## Steps

1. pass — the buyer tries the passport link before anyone owns the handle _(buyer)_
2. pass — and there is nothing there — which is what F-016 was stuck on _(buyer)_
3. pass — screenshot F-016-passport-before-the-claim _(buyer)_
4. pass — the handle-less account opens Account _(nohandle)_
5. pass — the section is reachable — before this it was not there at all _(nohandle)_
6. pass — click link:Your handle _(nohandle)_
7. pass — see “Your Handle” _(nohandle)_
8. pass — the screen says what having no handle costs, which is exactly what the buyer just saw _(nohandle)_
9. pass — screenshot F-016-no-handle-yet _(nohandle)_
10. pass — fill label:Choose your handle _(nohandle)_
11. pass — the platform was asked, and answered — the tick is its answer and not the field’s _(nohandle)_
12. pass — screenshot F-016-handle-available _(nohandle)_
13. pass — click button:Claim this handle _(nohandle)_
14. pass — the claim went through _(nohandle)_
15. pass — and the screen says what it just bought them _(nohandle)_
16. pass — with the link itself, which did not exist a moment ago _(nohandle)_
17. pass — screenshot F-016-handle-claimed _(nohandle)_
18. pass — click link:Open it _(nohandle)_
19. pass — see “Trust Passport” _(nohandle)_
20. pass — it is theirs _(nohandle)_
21. pass — do not see “There’s no Trust Passport here” _(nohandle)_
22. pass — screenshot F-016-owner-opens-their-passport _(nohandle)_
23. pass — the buyer opens the very link that was dead at the top of this walk _(buyer)_
24. pass — and it is no longer dead — the claim is what changed, nothing else _(buyer)_
25. pass — do not see “Couldn’t load this Trust Passport” _(buyer)_
26. pass — the owner is named to a stranger _(buyer)_
27. pass — the record is on the page _(buyer)_
28. pass — see “Fulfilment rate” _(buyer)_
29. pass — see “Active since” _(buyer)_
30. pass — see “Unresolved disputes” _(buyer)_
31. pass — see “Badges earned” _(buyer)_
32. pass — and the way in is offered _(buyer)_
33. pass — screenshot F-016-I1-passport-after-the-claim _(buyer)_
34. pass — open the profile, About (I2) _(buyer)_
35. pass — see “Their record” _(buyer)_
36. pass — see “Member since” _(buyer)_
37. pass — screenshot F-016-I2-profile-about _(buyer)_
38. pass — open Report or Block (I4) _(buyer)_
39. pass — reachable; the walk never submits one _(buyer)_
40. pass — screenshot F-016-I4-report-or-block _(buyer)_
41. pass — the buyer’s own trust history (Customer-6) _(buyer)_
42. pass — the session was accepted _(buyer)_
43. pass — see “My Trust Passport” _(buyer)_
44. pass — see “Badges earned” _(buyer)_
45. pass — screenshot F-016-Customer-6-trust-history _(buyer)_

## Why port 3011, and why a production build

Two Next dev servers from a different worktree (`.claude/worktrees/park-check`) held 3001 and 3004
throughout and could not be stopped, so this checkout's `web-app-ui` was served on 3011 — with
`NEXT_PUBLIC_KOMTRU_APP_URL` and `NEXT_PUBLIC_KOMTRU_PASSPORT_URL` pointed at itself, `ALLOWED_ORIGINS`
widened by that one loopback origin, and `LOCAL_TARGETS` edited for the run and restored after. The
committed allowlist still says 3001 and still refuses every production host by name.

It was also a **`next build` + `next start`**, not `next dev`, and that was not a preference: a third
dev server logged 44 Watchpack `EMFILE`s and served 404s while `kern.num_files` sat at 30k of 184320,
so the ceiling is the watcher's and raising `ulimit -n` does nothing. A production build watches no
files. The walk therefore drove the BUILT app, which is what a deployment serves — a stronger run
rather than a weaker one. See `docs/runbooks/local-check.md`.

## Screenshots

- `docs/local-check/F-016/01-F-016-passport-before-the-claim.png` (not committed; re-run to regenerate)
- `docs/local-check/F-016/02-F-016-no-handle-yet.png` (not committed; re-run to regenerate)
- `docs/local-check/F-016/03-F-016-handle-available.png` (not committed; re-run to regenerate)
- `docs/local-check/F-016/04-F-016-handle-claimed.png` (not committed; re-run to regenerate)
- `docs/local-check/F-016/05-F-016-owner-opens-their-passport.png` (not committed; re-run to regenerate)
- `docs/local-check/F-016/06-F-016-I1-passport-after-the-claim.png` (not committed; re-run to regenerate)
- `docs/local-check/F-016/07-F-016-I2-profile-about.png` (not committed; re-run to regenerate)
- `docs/local-check/F-016/08-F-016-I4-report-or-block.png` (not committed; re-run to regenerate)
- `docs/local-check/F-016/09-F-016-Customer-6-trust-history.png` (not committed; re-run to regenerate)
