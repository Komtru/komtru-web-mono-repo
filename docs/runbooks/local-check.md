# Local check: what makes a feature Done

A feature in [FEATURE_MAP.md](../tickets/FEATURE_MAP.md) is **Done** only when a user can do the thing. Since
**2026-12-04, by the owner's ruling, the local end-to-end walk is what proves that** — it replaced the staging
check, which stays as a release gate but no longer holds a feature back.

## Why it was replaced

Not because the staging check was wrong. Because it had stopped being a proof and become a queue.

Thirteen features were built, merged and unprovable at once, and almost none of them for a reason in the code.
Staging's personas cannot be put into the states the product gates on. Design §6.3 refuses to fund a trade until
the **seller** is `IDENTITY_VERIFIED`, and the provisioner pins every persona at `CONTACT_VERIFIED`; the funding
walk reached 91 of 92 steps and stopped there. Level 2 needs a passed liveness check, and VF1's selfie step is a
real camera with deliberately no file input — so no fixture on a remote host can reach it without someone
deciding to write the row by hand anyway. The `merchant` persona was never provisioned. Nobody exists
half-verified, so the verification-step copy could not be walked. The Park console needs `PARK_OPERATIONS`,
which the staff persona does not hold.

Every one of those is a fixture problem, and every fix needed shell access to a remote host plus an owner's
blessing. Locally none of it applies: the seed user **really is** identity-verified, the merchant **really is**
certified, and the walk drives the real API, the real worker, real Postgres and the provider's own test
checkout.

## What a local check is, and what it is not

|                | `pnpm visual-check`                   | **local check**                                       | `pnpm staging-check`                     |
| -------------- | ------------------------------------- | ----------------------------------------------------- | ---------------------------------------- |
| The app        | built locally                         | built locally                                         | deployed                                 |
| The backend    | fixture stand-in on 7913              | **the real API and worker, local Postgres and Redis** | the real staging API                     |
| The session    | a cookie the seeder seals             | **a real login by a seeded user**                     | a real login                             |
| What it proves | the screen matches the reference      | **a user can do the thing**                           | the deployment works                     |
| What it writes | `docs/ui-review/<ticket>/<screen>.md` | `docs/local-check/<feature>/result.md`                | `docs/staging-check/<feature>/result.md` |

**It does not prove the deployment.** A local check cannot see a red pipeline that never shipped the build, a
host serving the wrong branch, an environment variable that differs in production, or a DNS record pointing at
the wrong project. This repository has been bitten by every one of those. That is what the staging check is now
for, and why it was kept.

So: a local check closes a feature. A staging check clears a release. They answer different questions and
neither substitutes for the other — the change in 2026-12-04 was about which one a _feature_ waits on.

## Running one

The harness is the one `tools/staging-check/` already provides — the same walk vocabulary, the same record
writer — pointed at a `local` target. The allowlist in `tools/staging-check/src/targets.ts` still refuses
`komtru.com`, `api.komtru.com` and every other production host by name; adding localhost did not weaken that,
and `targets.test.ts` holds the line.

The local stack must include **the worker as well as the API** (`src/worker-process.ts`): several flows depend
on BullMQ jobs and published events, and a walk against the API alone will quietly prove less than it looks.

## The rule a record must keep

A record states the commit it ran at, that it ran locally, and — the part that matters — **what it does not
prove**. A seeded user who is genuinely in the state the product gates on is evidence. A check switched off,
a guard stubbed, or a row written to make a refusal go away is not, and a record that does not distinguish the
two is worse than no record, because it reads the same.

Re-run a feature's walk whenever its code changes. A record is a statement about one build at one time.
