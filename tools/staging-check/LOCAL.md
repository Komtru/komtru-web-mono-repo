# Local check

A **local check** drives this laptop's own stack — the API, the worker, the Next dev servers and the
Docker Postgres of `pnpm infra:up` — through a feature's flow as a real persona, and writes
`docs/local-check/<feature>/result.md`.

It is the same harness as [the staging check](../../docs/runbooks/staging-check.md): the same step vocabulary, the same
walks, the same money guard, the same record writer. The only thing that changes is which allowlist
the browser is bound to and which database the personas live in.

## Why it exists, and what it can and cannot say

A staging record means **a user can do this on the deployment**. A local record cannot mean that and
must never be read as if it did, which is why the two live in different directories and why every
local record opens with a paragraph saying so.

What a local check buys is the thing staging cannot give: **fixtures that are honestly in the state
the feature needs**. Thirteen features were built and merged and still not Done, and almost none of
them was blocked by a defect — they were blocked because §6.3 refuses to fund a trade until the
seller is `IDENTITY_VERIFIED`, and no persona on staging is, or can be. Level 2 needs a verified NIN
or BVN **and** a passed liveness check, and liveness on a deployment is a real camera in front of a
real face.

Locally that gate is satisfiable without being weakened. Development configures the deterministic
`FAKE` KYC adapter (`TRUST_KYC_PROVIDER`; `config/env.ts` refuses to let a production box fall back
to it), so the platform's own endpoints can be **asked** and the platform's own jobs **answer**. The
seller is not declared verified by a seeder — the seeder submits a NIN and a selfie as the persona,
waits, and the platform's `verification_level_changes` ledger records a `PROVIDER_AUTO` grant from
level 1 to level 2 for "A verified identity number and a passed liveness check".

That distinction is the whole discipline here, and the seeder prints it on every line:

| Half        | Meaning                                                                            |
| ----------- | ---------------------------------------------------------------------------------- |
| **WRITTEN** | a row the seeder inserted, with the backend's own hashing and normalisation        |
| **DECIDED** | a state the platform produced, because the seeder asked it to over HTTP and waited |

A record may claim only what the platform decided. A WRITTEN fixture is a starting position, not
evidence.

## First run

Docker Postgres, PgBouncer, Redis and Mailpit must be up (`pnpm infra:up` — once per machine, not
once per worktree). Then, in the worktree:

```bash
pnpm install
pnpm env:backend --force && pnpm env:apps
pnpm turbo run build --filter='./packages/*'      # the apps import the built dist
pnpm --filter @komtru/backend-api db:migrate
```

Start the API, **the worker** and the apps. The worker is not optional: identity verification, file
reconciliation and several trade events are BullMQ jobs, and without it the seeder times out saying
so rather than writing the level itself.

```bash
pnpm --filter @komtru/backend-api dev          # API on 7813
pnpm --filter @komtru/backend-api dev:worker   # BullMQ consumer
pnpm --filter @komtru/web-app-ui dev           # 3001
pnpm --filter @komtru/operations-app dev       # 3002
```

Then seed and run:

```bash
pnpm local-check:seed
pnpm local-check --feature F-024 --commit "$(git rev-parse --short HEAD)"
```

`pnpm local-check:seed` is re-runnable and idempotent. It never lowers a verification level a
previous run earned, so re-seeding is free.

`KOMTRU_STAGING_CHECK_PASSWORD` must be exported for both. It is not in the repository; it lives in
the git-ignored `docs/specs/backend-apis.env`, and `pnpm env:backend` copies it into the backend env.

## The walks that are local-only

`pnpm local-check --list` marks them. Where a feature has a row, the local walk REPLACES the staging
one for that run — it is a different claim, not a better one, and both records stand.

| Feature | What only a local run can show                                                           |
| ------- | ---------------------------------------------------------------------------------------- |
| `F-024` | funding, end to end. The keystone: the seller is really level 2, so §6.3 lets it through |
| `F-031` | IE-03, the inspection extension — funds, ships, receives, asks, and the seller agrees    |
| `F-082` | the per-day selling limit, and the merchant half (no merchant persona exists on staging) |
| `F-083` | the sell side of the Buy/Sell filter, for an account that has actually sold              |
| `F-084` | the half-verified contact steps, for an account with one contact confirmed and one not   |
| `F-060` | the TrustOps half of the hub application: the queue, the decision screen, the live hub   |
| `F-061` | a Park parcel taken into custody and frozen on a damaged seal — U1, U2, U3, U6           |
| `F-062` | the handover: the buyer's PIN, two wrong ones, and the release — U4 and U5               |
| `F-033` | the return track, on a case the parties really agreed — RX-01, RX-02, RX-05 and RX-07    |

F-031's local walk runs the whole of F-024 in front of itself, so it is long (about twelve minutes)
and it leaves a second funded trade behind. The staging F-031 walk — WD-01 and the trade extras — is
NOT part of it; that record is the one that speaks for them.

The two Park walks do the same: each funds a trade of its own, with the buyer's delivery address and
the seller's ships-from address both in **Aba**, because §7.8 offers Park only when both cities are
served and Aba is the one city a hub serves on this stack. They are long for the same reason, about
eight minutes each.

### F-033 needs a button that does not exist

The one walk here that has to go round the product, and the record says so three times over.

A return is not a money outcome: Q10 records it as the agreed NOTE on a full refund, written only
when one party ACCEPTS the other's settlement offer (`mediation.service.ts`). A reviewer's decision
cannot produce one — `review.service.ts` hard-codes `agreedNote: null`. The buyer CAN make the offer,
on Y1; nobody can answer it, because `useRespondToSettlement` has zero call sites in any app and
nothing in `web-app-ui` reads `dispute.proposals` at all. So every screen F-033 ships is correct and
unreachable, and the walk asserts that on the screen before it goes any further: after the buyer
offers the return, the seller's own case screen carries no trace of it.

The `agree` step then sends the request the missing button would send — from the seller's own
signed-in page, with the token the app's own refresh handler issues, to the platform's own route
(`mediation.ts`). It fakes the BUTTON and nothing else: the decision, the agreed note, the appeal
window, the escrow settlement and the buyer's refund are all the platform's. It is refused outside
`local`, and `walks.test.ts` keeps it out of the staging table.

**A record carrying an `agree` step may never say a user agreed a return.** That is the whole of the
discipline, and the one sentence to keep saying until a screen exists.

### The Park walks and F-082 cannot share a seller on one day

`pnpm local-check:sell-day` fills the registry seller's ₦2,000,000 day on purpose and deliberately
does not cancel what it sent, so after it has run that seller cannot sell again until midnight
Lagos — the send is refused with "you have ₦0 left today". The Park walks therefore buy from
`merchant`, whose ACTIVE MERCHANT capability lifts the cap. Note what that rests on: the capability
is **WRITTEN** (below), so what those two records prove is the Park custody chain, never the
merchant's exemption.

### F-082 needs its day committed first

The per-day cap refuses a price that is fine on its own, because the seller has already committed
₦2,000,000 today. A walk cannot reach that by typing anything, so the day is filled in first:

```bash
pnpm local-check:sell-day
pnpm local-check --feature F-082 --commit "$(git rev-parse --short HEAD)"
```

`commit-sell-day.mjs` makes the day by SENDING REAL TRADES through the platform's own routes — the
proof photos through M20, `POST /v1/trades`, `POST /v1/trades/:id/send` — never by writing a total.
It reads the limit off `POST /v1/trades/preview` before each one and stops when the platform says
there is not room for another, so it stays right if the figures in `config/fees.yaml` change. The
trades it leaves are not cancelled afterwards: a cancelled trade stops counting towards the day,
which would undo the state. They stop counting at midnight Lagos, so run it again the next day.

## The personas

`pnpm staging-check --list --env local` prints them. Five are the staging registry's, with local
state the deployment cannot hold; two exist only here.

| Persona        | What is true about it locally                                                         |
| -------------- | ------------------------------------------------------------------------------------- |
| `buyer`        | contact-verified, as on staging                                                       |
| `seller`       | **IDENTITY_VERIFIED, decided by the platform.** This is what unblocks funding         |
| `merchant`     | identity-verified, plus an ACTIVE MERCHANT capability (written, see below)            |
| `trustops`     | staff with `DISPUTE_REVIEWER`, `FRAUD_ANALYST` and — locally only — `PARK_OPERATIONS` |
| `logistics`    | a logistics company admin, as on staging                                              |
| `halfverified` | email confirmed, **phone deliberately not**: F-084's contact steps                    |
| `parkagent`    | a Park hub and a PRIMARY_AGENT assignment with receive/inspect/release                |

Merchant status and the Park hub are **WRITTEN**, not decided: the honest path for each is an
application with documents and a staff approval, and both of those endpoints exist and could be
driven by a later run. What is written is the end state, so that the rules downstream of it — the
selling limit, the agent's duties — can be walked against the platform's own code. Nothing about the
APPLICATION is proven by them, and no record may say otherwise.

## Safety

`tools/staging-check/src/targets.ts` holds **two** allowlists and never their union. Adding localhost
widened nothing:

- `komtru.com`, `app.komtru.com`, `api.komtru.com` and the rest are refused **by name**, first, in
  both environments — so `--env local --app https://app.komtru.com` is told it aimed at production.
- A `local` URL must be on a loopback hostname and on a port in `LOCAL_TARGETS`.
- A `staging` URL must still be https and still be a known staging host.
- `assertSafeRecipient` was widened on 2026-12-05 and is now stricter in the way that matters: a
  walk may address only a registered persona, AND only on `mailinator.com` or `komtru.invalid`, or
  on the reserved `+44 20 7946 0xxx` range. The domain check runs even for a registered address, so
  a real address put in the registry by mistake is still refused. Mailinator reaches nobody — the
  inbox belongs to no person — and in exchange a walk can finally READ a persona's email
  (`src/inbox.ts`). The inboxes are PUBLIC, so their names are unguessable; do not tidy them.
- A local run reads no email, and an `inbox` step in a local walk will fail. `pnpm env:backend`
  writes `MAILJET_SANDBOX=true`, so Mailjet validates the message and delivers nothing. The step
  exists for staging walks; locally the proof of a notification is still the in-app one.
- `guardFunding` is installed on every page: the deployment's — here, the local backend's — Paystack
  public key is read and refused unless it begins `pk_test_`, before the app can hand it to Paystack.
- The seeder refuses to run unless the database and the API are both on loopback.

`--video <dir>` records each browser context. Keep the directory git-ignored
(`tools/staging-check/.videos/` already is); videos are never committed.

## What a local pass does not prove

The deployed apps, on the deployed database, against the deployed providers. A real NIN against the
national record, a real liveness camera, a real courier and a real Paystack settlement are all out of
reach by construction. When a feature's remaining risk is "does this work where it is deployed", the
record that answers it is a staging one.
