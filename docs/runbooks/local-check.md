# Local check: optional real-user verification

A local end-to-end walk is optional additional verification for a feature in
[FEATURE_MAP.md](../tickets/FEATURE_MAP.md). Focused tests covering the feature's acceptance criteria are the
requirement for **Done**; a local walk is not. The staging check remains a release gate.

## What it adds

Focused tests remain the completion gate. When local infrastructure is available, this walk can additionally
exercise a real user journey against the actual API, worker, database and provider test checkout.

## What a local check is, and what it is not

|                | `pnpm visual-check`                   | **local check**                                       | `pnpm staging-check`                     |
| -------------- | ------------------------------------- | ----------------------------------------------------- | ---------------------------------------- |
| The app        | built locally                         | built locally                                         | deployed                                 |
| The backend    | fixture stand-in on 7913              | **the real API and worker, local Postgres and Redis** | the real staging API                     |
| The session    | a cookie the seeder seals             | **a real login by a seeded user**                     | a real login                             |
| What it proves | the screen matches the reference      | an additional real-user journey                       | the deployment works                     |
| What it writes | `docs/ui-review/<ticket>/<screen>.md` | `docs/local-check/<feature>/result.md`                | `docs/staging-check/<feature>/result.md` |

**It does not prove the deployment.** A local check cannot see a red pipeline that never shipped the build, a
host serving the wrong branch, an environment variable that differs in production, or a DNS record pointing at
the wrong project. This repository has been bitten by every one of those. That is what the staging check is now
for, and why it was kept.

So: focused tests establish feature completion; a local check adds an end-to-end signal, and a staging check
clears a release. They answer different questions and neither substitutes for the other.

## Running one

The harness is the one `tools/staging-check/` already provides — the same walk vocabulary, the same record
writer — pointed at a `local` target. The allowlist in `tools/staging-check/src/targets.ts` still refuses
`komtru.com`, `api.komtru.com` and every other production host by name; adding localhost did not weaken that,
and `targets.test.ts` holds the line.

The local stack must include **the worker as well as the API** (`src/worker-process.ts`): several flows depend
on BullMQ jobs and published events, and a walk against the API alone will quietly prove less than it looks.

### Two frontends at a time, and raise the file-descriptor limit

This machine runs **at most two Next dev servers at once**. `kern.maxfiles` is 184320, and a third
exhausts it. The failure is silent and reads as a product bug rather than an environment one:
Watchpack logs `EMFILE: too many open files`, Next then discovers **zero routes**, and every path —
including `/` — answers **404** while the server cheerfully prints "Ready in 2.1s".

The fingerprint is `apps/<app>/.next/server/app-paths-manifest.json` holding only `_not-found`. If a
whole app 404s, look there before looking at the app.

Start each one with the limit raised, and check it afterwards:

```bash
cd apps/web-app-ui && (ulimit -n 65536; nohup pnpm dev > /tmp/app.log 2>&1 &)
grep -c EMFILE /tmp/app.log                                    # must be 0
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3001/   # must not be 404
```

A server already poisoned by `EMFILE` does not recover: kill it, `rm -rf .next`, and start it again
with one fewer server running.

**When you cannot free a slot, build it instead.** The limit is Watchpack's, not the file
descriptor table's — `kern.num_files` sat at 30k of 184320 and `kern.maxfilesperproc` at 92160
while a third `next dev` logged 44 `EMFILE`s and served 404s, and raising `ulimit -n` changed
nothing. A PRODUCTION build does not watch files at all, so it has no such ceiling:

```bash
cd apps/web-app-ui && rm -rf .next && npx next build && npx next start --port 3001
```

That is how F-016's walk was run on 2026-12-07, with two dev servers from another worktree holding
their ports and unable to be stopped. It is a better check rather than a weaker one — the walk
drives the built app, which is what a deployment serves — and the only cost is that a code change
needs another `next build` before the next run.

No walk needs all three frontends. F-060 wants the consumer app and the TrustOps console; F-061 and
F-062 want the consumer app and the Park agent app. Stop the one you are not using.

## What a record must keep

When a local check is run, its record states the commit, that it ran locally, and — the part that matters —
**what it does not prove**. A seeded user who is genuinely in the state the product gates on is evidence. A
check switched off, a guard stubbed, or a row written to make a refusal go away is not.

If code changes after a walk, its record describes the earlier build and should not be presented as evidence for
the new one.
