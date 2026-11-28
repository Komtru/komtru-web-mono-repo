# F-065 owner answers (2026-11-28)

Three of the eight questions in the 2026-11-20 F-065 run-log entry were answered by the owner. The other
five stay as built.

## 1. Tell invitees who have no Komtru account

**Ruling.** A pending invitation to a phone or email with no account sends the invitee an SMS or an
email with a link to sign up and join. The invitation still activates the existing way: identity's
`email.verified` / `phone.verified` events, `materialiseInvitations`.

**What exists.** Nothing reaches a person with no account today. Staff invitations and party invitations
(T-035) both hand the link back to the inviter to share. `identity/domain/events.ts` says so in as many
words: notify "cannot address a non-user", and the party invitation event leaves the token out "until a
ticket teaches notify to send to a raw address". This is that ticket, so it extends notify rather than
building a second sending path next to it.

**Design.** Notify learns one new kind of recipient, an **address reference**:

- `NotificationRecipient` becomes a user recipient (as today) or `{ recipientRef, channels, variables }`.
  A ref is `<kind>:<id>`, and the only kind is `logistics.invitation`.
- The address is never copied into notify, which is the rule for user recipients too. Dispatch and the
  send job each resolve the ref through `services/address.service.ts`, which calls
  `pendingInvitationAddress` from the logistics barrel. That opens the sealed `destination_enc` and
  returns nothing once the invitation is not PENDING or has expired. So an invitation withdrawn before
  its send is suppressed, not delivered.
- The row is the same `notify.notifications` row, with the same claim, retries, stuck sweep and
  dead-letter handling. Its `user_id` is null and its new `recipient_ref` column is set. The id is the
  same uuid v5, keyed on the ref.
- Per-user preferences and the per-user cap don't apply, because there is no user. Abuse is bounded
  upstream: the invite route's write budget, admin-only invites, one pending invitation per address
  per company, and a company admin onboarded by staff.
- Binding: `logistics.invitation.created` maps to template `logistics.invitation.created`, with an EMAIL
  body and an SMS body. The channel is the invitation's (EMAIL goes to EMAIL, PHONE goes to SMS). The
  variables are `companyName`, `roleLabel`, `contactLabel` and `link`, which is `<NOTIFY_APP_URL>/signup`:
  this backend's own consumer app (staging sets `https://staging.komtru.com`; unset falls back to
  production's `https://app.komtru.com`). Trade links still hard-code the production origin.
- Logs carry the masked contact only. The dry-run gate and the fake providers in tests are unchanged.

**Migration 0059** (`0059_notify_address_recipients`) is unavoidable: `notifications.user_id` is NOT NULL
and the row is notify's idempotency boundary and its evidence of a send. The migration drops NOT NULL
on `user_id`, adds a nullable `recipient_ref text`, and adds `notifications_one_recipient`,
`CHECK (num_nonnulls(user_id, recipient_ref) = 1) NOT VALID`, so "exactly one of the two" is the
database's rule. NOT VALID scans nothing under the lock; every existing row has a user and no ref, so
a later migration can VALIDATE it. `invariants.json` gained the entry by hand, in the form
`pg_get_constraintdef` prints (the same form as `file_access_grants_one_grantee_type`, plus
` NOT VALID`); the full `pnpm migration:safety` on CI confirms it.

**Portal.** The "we cannot message them" copy becomes "we sent them a link to sign up".

## 2. A disabled company's members are read-only

- `403 COMPANY_DISABLED`, a new problem code in shared-types.
- Checked **per request, from the company row**, never from the session, so a company disabled
  mid-session takes effect on the next call. Every portal mutation checks under the company row lock
  it already takes (`lockCompany`, then `requireActingAdmin`), so a disable that races a mutation
  serialises against it. Mutating team handlers also check before the admin fast path, so the code a
  caller sees is the specific one.
- Sign-in, `/logistics/me` and the team reads keep working.
- Portal: `PortalFrame` shows a calm warning banner when `me.company.status === 'DISABLED'`, and the team
  screen treats the viewer as not able to change anything (no invite form, no row controls).
  `problemNotice` explains `COMPANY_DISABLED`.

## 3. Park members are refused on the team endpoints

- `403 PARK_TEAM_MANAGED_BY_STAFF`, a new problem code. The company type is `is_default`, which is Park.
- Applies to all five team routes (`GET`/`POST /logistics/members`, `PATCH /logistics/members/:id`,
  `GET`/`DELETE /logistics/invitations[/:id]`), reads included. It's checked from the company row on
  every request, and under the lock for the mutations.
- `/logistics/me` stays open, because the portal and the Park app need it to route a Park member.
  Staff routes are unaffected.

## Tests

- Unit: `test/modules/logistics/domain.test.ts` (refusal rules), `routes.test.ts`;
  `test/modules/notify/domain/binding.test.ts` (new binding and variables); `catalogue.test.ts` if it
  pins keys. Logistics-ops: `roster.test.ts`, `team-screen.test.tsx`.
- Integration (CI only): `test/modules/logistics/portal.int.test.ts` (disabled, Park, mid-session
  disable), a new `test/modules/logistics/invitation-notify.int.test.ts` (dispatch writes a ref row,
  resolves the address, suppresses a withdrawn invitation, and the send job delivers through the fake
  provider).
