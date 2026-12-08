# F-054 / T-150 — Team & access screens in the console

Backend (T-103 admin log, impersonation, T-037 RBAC and approvals, T-038 staff invitations) is merged.
This plan is the console half: OP-25, OP-26, OP-27, OP-29, OP-30, OP-31, OP-32. No migration, no new
backend route.

## What the platform has, and so what each screen can be

| Screen                      | Real routes behind it                                                                                   | What cannot be drawn (no route)                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| OP-26 Team (`/team`)        | `GET /admin/users` (search), `GET /admin/staff-invitations`, person page below                          | A roster of who holds which role; tier; last active; 2FA per person                 |
| Person (`/team/people/:id`) | `GET /admin/users/:id`, `GET .../pii` (reason, audited), grant/revoke role, `POST /admin/impersonation` | A person's current roles (nothing lists role assignments)                           |
| OP-27 Invite                | `POST /admin/staff-invitations` (email, role, reason, expiry); role privileges from the T-037 catalogue | Full name, team lead, start date, tier                                              |
| OP-29 Onboarding            | `GET /admin/staff-invitations`, `DELETE /admin/staff-invitations/:id`                                   | The six-step setup, reminders, sign-off                                             |
| OP-30 / OP-31 Roles         | The T-037 catalogue (roles, permissions, matrix), copied into the console and pinned by a test          | Role holders, per-role headcount, "change role privileges" (a role changes in code) |
| OP-25 Tiers & approvals     | `GET /admin/approvals`, `POST .../approve`, `POST .../reject`                                           | Tiers: the platform has none. The tier table is not drawn                           |
| OP-32 Access review         | none                                                                                                    | Everything. An honest unsupported state that points at the revoke action            |

## Decisions

- New nav section `team` ("Team & access", `/team`), opened by `role.view`, `role.grant`, `role.revoke`
  or `user.impersonate`. Every screen sits under it; `ConsoleFrame` already refuses the body without.
- Reads that need a `reason` (the platform answers 400 without one) send a fixed, truthful one for
  browsing; the PII reveal and every write take the staff member's own words.
- Dual approval is the platform's: a grant of a dual-approval role answers `PENDING_APPROVAL` and the
  screen says so and links to approvals. Approve is disabled for your own request (the platform also
  refuses it). MFA-reset approval asks for the identity-challenge reference.
- The role catalogue is a generated copy (`src/team/catalogue.ts`), compared with the backend file by
  `test/team-catalogue.test.ts`, as `PERMISSION_CODES` is.
- Staff decisions (approve/decline, grant, impersonate) use `DecisionPanel`.

## Steps (test first, commit after each green)

1. api-client `team.ts` endpoints + test.
2. Catalogue copy + parity test; nav section + test updates.
3. Hooks, Team frame, OP-26 + person page.
4. OP-27 invite, OP-29 onboarding.
5. OP-30, OP-31, OP-32.
6. OP-25 approvals.
7. Lint, typecheck, prettier, visual-check.
