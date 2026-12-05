# F-054 — Directory, roles, approvals and impersonation

**Tickets:** T-103 (backend: impersonation and the admin action log) and T-150 (console: OP-25,
OP-26, OP-27, OP-29–OP-32). MVP since 2026-11-19. No outstanding dependencies.

## Why this feature, now

Granting the first SUPER_ADMIN on staging on 2026-12-05 needed an SSH session, a privileged shell
as the app user and the break-glass script. That is the correct path for the _first_ one — it is
designed to be — but it is also the **only** path, because nothing in the console can grant,
approve or revoke a staff role. Every later grant is supposed to be two people clicking in
TrustOps, and the dual-approval columns, the role catalogue and the permission checks for it have
all existed since T-037. The missing half is this feature.

## What exists already, and is not rebuilt

- **The role model is identity's** (decision C2): `identity.roles`, `identity.admin_role_assignments`
  with `granted_by` / `approved_by`, the three DB CHECKs that stop self-grant and self-approval,
  `requires_dual_approval`, and `rbac.service.ts` refusing any grant to an account with no second
  factor. T-103 adds **no** roster or role storage and must not.
- **`identity.identity_audit_log`** (append-only, migration 0012) records auth-sensitive actions.
  The cases module already writes to it, with a comment saying it is standing in "until T-103's own
  `admin_action_log` exists".
- **The route registry** (`platform/http/route.ts`) declares every route once and checks invariants
  at boot. That is where "a registry test fails if an admin route opts out" belongs.

## The two logs are not the same log, and this is the decision

`identity_audit_log` answers _"what happened to this account"_ — one row per auth-sensitive event,
no reason column, written by whichever service did the thing. `admin.admin_action_log` answers
_"what did this staff member do, and why"_ — one row per admin **request**, written by middleware
rather than by each service, with a reason the actor supplied.

Keeping them separate rather than widening the identity table:

- the cardinality differs (a request vs. an event), so one table would make both queries worse;
- `reason` is meaningless on most identity rows and mandatory here;
- identity's table has no foreign keys on purpose, and neither will this one, for the same reason:
  an audit row must outlive the account it describes.

A staff action therefore writes **both**: the identity row the subject can see in their own
activity, and the admin row TrustOps answers to. That duplication is deliberate.

## T-103, in three parts

### 1. `admin.admin_action_log`, migration 0064

New Postgres schema `admin`. Append-only via `platform.reject_mutation()`, no foreign keys.
Columns: `occurred_at`, `actor_user_id` (never null — a system job is not an admin action),
`actor_session_id`, `action`, `route`, `outcome` (`SUCCESS` | `FAILURE` | `DENIED`), `reason`,
`subject_type`, `subject_id`, `impersonated_user_id`, `ip`, `user_agent`, `correlation_id`,
`metadata`. Indexed by actor, by subject and by action, each with `occurred_at DESC NULLS FIRST`
to match the identity table's pathkey lesson.

### 2. Shared middleware, and the invariant that keeps it honest

`RouteDefinition` gains `adminAction`. Every `scope: 'STAFF'` route must declare one; there is no
opt-out, and `assertRouteInvariants` fails the process at boot if a STAFF route omits it. A
mutating STAFF route must declare `reason: 'REQUIRED'`, and the middleware refuses the request
with 422 when the body carries none — so "with reason" is enforced by the platform rather than
remembered per route.

A read declares `reason: 'NONE'` and still writes its row: who looked at whose record is the
question an audited reveal (OP-27) exists to answer, and a log that only holds writes cannot
answer it.

The row is written **after** the handler, with the real outcome, so a 403 is recorded as `DENIED`
rather than missing. The handler names its subject through the context; it cannot be inferred.

### 3. Impersonation

`admin.impersonation_sessions`: `staff_user_id`, `subject_user_id`, `reason` (not null),
`started_at`, `expires_at`, `ended_at`, `ended_reason`. Thirty minutes, from
`admin.impersonation_minutes` in the settings catalogue, snapshotted onto the row so a session
keeps the window it was opened under.

- **Read-only is enforced at the mount, not in each handler**: an impersonated principal is
  refused every mutating method, so a route added next year is covered.
- **The consumer app shows a banner**: the viewer read carries `impersonation`, and the app draws
  it. A person must be able to tell.
- **The subject sees it in their own activity**: an identity audit row with `subject_user_id` set.
- Starting one needs `user.impersonate`, which already exists in the RBAC catalogue.

## T-150, the console

OP-25 directory search; OP-26 customers and staff lists; OP-27 user detail with masked PII and an
audited reveal; OP-29–OP-32 role grants with dual approval and the impersonation start. Each list
paginated, each action reason-required, every screen gated on the permission the route checks.

## Order of work

1. Migration 0064 and the schema. 2. The middleware and the registry invariant, with every existing
   STAFF route given its declaration. 3. Impersonation. 4. The console screens. 5. The local
   end-to-end walk, which is what makes the feature Done.

Only one migration-bearing branch may be in flight; 0063 merged on 2026-12-05, so 0064 is free.
