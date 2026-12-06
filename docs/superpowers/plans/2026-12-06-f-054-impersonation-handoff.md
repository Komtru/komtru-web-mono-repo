# F-054 — impersonation as a real consumer session (T-103 revision)

**Owner decision, 2026-12-06.** T-103 shipped impersonation as a mode on the staff member's own
STAFF session, read-only, enforced at the route mount. The owner has specified a different product:
the admin opens the consumer app in a new tab, signed in **as the subject**, with full access and a
banner. This document records what changes and why, because it inverts the decision documented at
length in `src/platform/http/principal.ts`.

## The two decisions behind it

| Question                                  | Answer                        |
| ----------------------------------------- | ----------------------------- |
| What may an admin do while impersonating? | **Full access, fully logged** |
| What travels in the URL to the new tab?   | **A one-time handoff code**   |

**Full access ends the read-only rationale.** T-103 kept the staff principal precisely so a
read-only guarantee would not rest on each handler remembering it. With mutation allowed, that
reason is gone, and the honest model is the one the owner described: the session _is_ the subject's.
What replaces prevention is attribution — every request on such a session is logged with both
identities, and that logging has to be impossible for a route to opt out of, exactly as
`adminAction` is today.

**The handoff code exists because the URL is not a safe place for a credential.** A bearer token in
a URL survives in browser history, in the `Referer` of the next outbound request, in access logs,
and in cross-device history sync — while remaining a full session on someone else's escrow account.
A single-use code with a short TTL, exchanged server-side for the app's normal cookies, gives the
identical click-through experience and is worthless seconds later. It also keeps the access token
out of JS-readable storage, which is the rule the rest of the app already follows
(`packages/app-kit/src/session.ts`: the access token is in no cookie and no `localStorage`).

## Model change

Today: principal = the staff member, `impersonatedUserId` = whom they are viewing, mutations
refused.

After: the staff member's own STAFF session in the ops console is **untouched**. Starting an
impersonation mints a **separate CONSUMER session belonging to the subject**, marked with who is
driving it. So:

- `identity.sessions` gains `impersonated_by_user_id` (real FK to `identity.users` — same schema)
  and `impersonation_id` (plain `uuid`, no FK: `admin.impersonation_sessions` is another schema).
- `Principal` gains `impersonatedByUserId` and `impersonationId`; `impersonatedUserId` goes.
- `principal.service.ts` reads both off the session row instead of calling the `impersonating`
  port, which the registry no longer needs. A session carries its own truth rather than depending
  on a lookup keyed by the staff member.
- The `IMPERSONATION_READ_ONLY` guard in `mount.ts` is removed, along with
  `allowedWhileImpersonating` — with full access there is nothing to let a route out of.

## Logging every request, not just admin routes

This is the part that carries the guarantee now, and it is new work. `adminAction` is declared on
STAFF routes; an impersonated session hits CONSUMER routes. So the mount gains a second trigger:
**when the principal carries `impersonatedByUserId`, the request is logged regardless of the
route's scope or declaration.** A route cannot opt out, because it never opts in.

The row names both people: `actor_user_id` = the staff member driving,
`impersonated_user_id` = the subject whose account it happened to. That is the inverse of what
T-103 writes today and is what makes "who moved this customer's money" answerable.

## The handoff

1. `POST /v1/admin/impersonation` (exists, reason-required) also mints the subject's CONSUMER
   session and a one-time code. Returns the code and the app URL.
2. The code lives in Redis under a short TTL, consumed with `GETDEL` so a replay finds nothing.
   Not a table: it is a credential with a lifetime measured in seconds, and `GETDEL` is the atomic
   single-use primitive the race needs.
3. `POST /v1/auth/impersonation/exchange` — PUBLIC scope, rate-limited — takes the code and returns
   the normal token pair. Only this route accepts a code.
4. `web-app-ui` gets `/api/auth/impersonate?code=…`: exchanges server-side, sets `komtru_rt` and a
   `komtru_session` hint stamped with the impersonation, redirects to the app.
5. The banner is drawn from the **sealed** hint, so the impersonator cannot remove it by editing
   storage. The backend does not trust it either — it reads the session row.

## Ending it

`DELETE /v1/admin/impersonation` ends the row **and revokes the subject session family**, so the
tab stops working rather than lingering until the window lapses. The banner's "stop" calls the same
route. The expiry sweep revokes the session too.

## Not in scope

The ops-console UI for finding a user and pressing the button is T-150, which is unbuilt. This plan
covers the backend, the handoff route in `web-app-ui`, and the banner.

## Open risk, stated plainly

Full access means a staff member can fund a trade, confirm delivery or release money as a customer,
and the product's only defence is that the log names them. That is the owner's call and is recorded
here as deliberate. If a later review wants prevention rather than attribution, the narrow lever is
the route-level allowlist (option 3 at the time of the decision), not a re-run of this design.
