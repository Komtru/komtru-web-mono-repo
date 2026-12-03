# Staging check: proving a feature on the deployed app

A feature in [FEATURE_MAP.md](../tickets/FEATURE_MAP.md) is **Done** only when a user can do the thing in an app.
Merged, deployed and green on CI is `Built, awaiting staging check` — the gap between the two is this runbook. A
staging check signs a persona in to the real deployment through the real login form, walks the feature's flow,
asserts what a user would see, and writes a pass or fail record that is committed beside the feature.

It is the opposite of [visual-check](visual-check.md) on both axes, and the two do not overlap:

|                | `pnpm visual-check`                   | `pnpm staging-check`                                         |
| -------------- | ------------------------------------- | ------------------------------------------------------------ |
| The app        | built locally, from this worktree     | whatever is deployed at `staging.komtru.com`                 |
| The backend    | the fixture stand-in on port 7913     | the real `staging-api.komtru.com`, real Postgres, real email |
| The session    | a cookie the seeder seals; no login   | a session the deployed backend issued, through the form      |
| What it proves | the screen matches the reference      | a user can do the thing                                      |
| What it writes | `docs/ui-review/<ticket>/<screen>.md` | `docs/staging-check/<feature>/result.md`                     |

The harness is a sibling, `tools/staging-check/`, not a mode of the other one. They share Playwright and the idea
of a walk-as-data, and nothing else: visual-check's stand-in, personas, fixtures, reference frames and pixel diff
are all about a local build with no backend, and every one of them would have to be switched off here.

## Safety, before anything else

Three rules. The first two are code, with tests; the third is yours to keep.

1. **Staging only.** `tools/staging-check/src/targets.ts` holds an allowlist. `komtru.com`, `app.komtru.com`,
   `api.komtru.com` and the other production hosts are refused by name, and a host nobody allowlisted is refused
   as unknown. The guard runs on every URL — the target, an `--app` override, and every `go` step inside a walk —
   before a browser exists. `tools/staging-check/test/targets.test.ts` is the test.
2. **Nobody real is messaged.** Staging sends **real email**: `MAILJET_SANDBOX=false` since 2026-11-19 (SMS and
   push are still dry-run; see [deploy-backend.md](deploy-backend.md)). So every persona address is on
   `komtru.invalid` — a reserved TLD that resolves nowhere — and every persona number is in Ofcom's reserved
   `+44 20 7946 0xxx` drama range. A walk that types an address into a field goes through `assertSafeRecipient`,
   which refuses anything that is not a persona in the registry. A walk may never address the owner's inbox, a
   colleague's, or a throwaway.
3. **No credential in the repo, a log or a report.** The persona password comes from the environment and is
   passed to one `fill` call. It is never printed, never put in a URL, and never written to a record. It lives in
   the git-ignored `docs/specs/backend-apis.env`, as `KOMTRU_STAGING_CHECK_PASSWORD`. Do not echo that file.

## One-time setup

```bash
pnpm install
pnpm browsers:install        # Chromium for Playwright, once per machine
```

Then export the persona password in the shell you will run from:

```bash
export KOMTRU_STAGING_CHECK_PASSWORD="$(grep '^KOMTRU_STAGING_CHECK_PASSWORD=' docs/specs/backend-apis.env | cut -d= -f2-)"
```

Nothing else is built or served: the app under check is already deployed.

## Run a check

```bash
pnpm staging-check --feature F-016
pnpm staging-check --list                 # every walk, its persona, its side effects
```

It exits 0 on a pass and 1 on a fail, prints one summary line, and writes `docs/staging-check/F-016/result.md`
with the numbered steps and the screenshots beside it. The record is committed; the `.png`s are not (they are
shot against a deployment that changes with every deploy, so they are evidence for one run only).

| Flag              | What it does                                                                   |
| ----------------- | ------------------------------------------------------------------------------ |
| `--feature`       | The feature id. Only a feature with an implemented walk runs.                  |
| `--app`           | Override the app origin. Still goes through the guard, so only a staging host. |
| `--commit`        | The staging commit under check, recorded in the result.                        |
| `--headed`        | Watch it happen in a window.                                                   |
| `--list`          | Print the walks and the personas, and run nothing.                             |
| `--personas-json` | Print the registry as JSON — what the provisioner on the staging host reads.   |

Re-run it after every deploy that touches the feature. A record is a statement about one deployment at one time,
not a permanent fact.

## The personas

`tools/staging-check/src/personas.ts` is the registry, and it is the only place a persona may come from.

| Persona     | Handle                  | Address                                  | App       | For                                       | On staging      |
| ----------- | ----------------------- | ---------------------------------------- | --------- | ----------------------------------------- | --------------- |
| `buyer`     | `@stagingcheckbuyer`    | `staging-check-buyer@komtru.invalid`     | app       | The reader in every read-only walk        | provisioned     |
| `seller`    | `@stagingcheckseller`   | `staging-check-seller@komtru.invalid`    | app       | The subject of F-016's Trust Passport     | provisioned     |
| `merchant`  | `@stagingcheckmerchant` | `staging-check-merchant@komtru.invalid`  | app       | Storefront and merchant-application walks | not provisioned |
| `trustops`  | `@stagingcheckstaff`    | `staging-check-staff@komtru.invalid`     | ops       | TrustOps console walks                    | not provisioned |
| `logistics` | `@stagingcheckcourier`  | `staging-check-logistics@komtru.invalid` | logistics | Partner portal walks                      | not provisioned |

All five share `KOMTRU_STAGING_CHECK_PASSWORD` unless a `KOMTRU_STAGING_CHECK_PASSWORD_<ID>` is set. A persona
marked "not provisioned" fails loudly when a walk names it, rather than at the login form.

### Provisioning one

The honest version: **the personas are fixtures written straight into the staging database**, not people who
signed up. Registration ends in an OTP, OTPs are stored hashed, and staging sends real email — so driving the
real sign-up would mean either a real mailbox per persona or reading the code out of the database anyway. The
provisioner therefore writes the rows with the backend's own deployed code: the same argon2 parameters, the same
username skeleton, the same email and phone normalisation, imported from `dist` on the host. What the harness
then proves for real is the login and everything after it.

```bash
# From the repository root, with KOMTRU_STAGING_CHECK_PASSWORD exported.
scp -i ~/.ssh/komtru-ec2 tools/staging-check/scripts/provision-personas.mjs ubuntu@staging-api.komtru.com:/tmp/
ssh -i ~/.ssh/komtru-ec2 ubuntu@staging-api.komtru.com \
  'sudo cp /tmp/provision-personas.mjs /srv/komtru/ && sudo chown komtru:komtru /srv/komtru/provision-personas.mjs'

# The password and the registry travel together on stdin, so neither is an argument another
# process on the host could read out of `ps`.
node --experimental-strip-types tools/staging-check/src/cli.ts --personas-json > /tmp/personas.json
python3 -c 'import json,re,sys;pw=[m.group(1) for m in (re.match(r"^KOMTRU_STAGING_CHECK_PASSWORD=(.*)$",l.strip()) for l in open("docs/specs/backend-apis.env")) if m][0];p=[x for x in json.load(open("/tmp/personas.json")) if x["provisioned"]];json.dump({"password":pw,"personas":p},sys.stdout)' \
  | ssh -i ~/.ssh/komtru-ec2 ubuntu@staging-api.komtru.com 'sudo -u komtru node /srv/komtru/provision-personas.mjs'
```

It refuses to run unless the host issues tokens as `https://staging-api.komtru.com`, and refuses any persona
whose address or number is outside the safe ranges. It is idempotent: a second run refreshes the password, the
verified contacts and the handle, and creates nothing twice.

When a persona is provisioned, flip its `provisioned` flag in the registry in the same commit — that flag is what
stops a walk failing obscurely later.

## Adding a feature's walk

A walk is data in `tools/staging-check/src/walks.ts`, keyed by the feature id. Four fields carry the meaning:

- **`proves`** — the one sentence that would satisfy "a user can do the thing in an app". Write this first; if it
  cannot be written, the walk is not understood yet.
- **`sideEffects`** — everything the walk writes, moves or sends on staging. `[]` means it only reads. This is the
  field somebody reads at 2am before running it.
- **`steps`** — `go`, `click`, `fill`, `waitFor`, `expectText`, `expectNoText`, `expectUrl`, `shot`, in order. The
  walk stops at the first failing step, because every assertion after it is about a screen the user never reached.
- **`status`** — `implemented` or `stub`.

```ts
'F-0xx': {
  feature: 'F-0xx',
  title: 'The feature title from FEATURE_MAP.md',
  target: 'app',              // app | ops | logistics
  persona: 'buyer',           // or null for a walk that must work signed out
  proves: 'A buyer can …',
  sideEffects: [],            // or every row of damage this walk does
  status: 'implemented',
  steps: [
    { go: '/somewhere', as: 'open the thing' },
    { expectText: 'What a user reads when it worked' },
    { expectNoText: 'Something went wrong' },
    { shot: 'SCREEN-ID' },
  ],
},
```

Two habits worth keeping. Assert the **absence** of the failure text as well as the presence of the success text:
a deployed app answers a broken read with an empty state that contains none of the words you were looking for, and
`expectNoText` is what tells those two apart. And name a step with `as` when the selector is not self-explanatory —
the record reads as a list of what a user did, and that is its whole value.

A **stub** is a row with `status: 'stub'`, no steps, a filled-in `proves` and `sideEffects`, and a `blockedBy`
saying what stands in the way. `walkFor` refuses to run one rather than passing it silently. Stubs exist today for
F-031, F-035, F-052 and F-065 — read them before writing one of those walks, and read `sideEffects` before running
anything that is not read-only.

## How a result is recorded

`docs/staging-check/<feature>/result.md`, overwritten on every run:

- the verdict, the time, the deployment, the persona and the commit if one was given;
- what a pass means, copied from the walk;
- every step, numbered, with the reason the failing one failed;
- the side effects the run had on staging;
- for a failure, a **What a user sees** section to fill in by hand.

That last section is the point. A failing staging check is a finding about the product, not a bug in the harness,
until the harness is proven to be the cause — so the record asks for the symptom in a user's words, and the fix
belongs to the feature's owner. When a check passes, the feature's `Status:` in FEATURE_MAP.md can move from
`Built, awaiting staging check` to `Done`, and the record is the evidence for that line.

## What has been proven, and what has not

`F-016 — View a seller's profile and Trust Passport` passed against `https://staging.komtru.com` on 2026-12-03:
24 of 24 steps, `docs/staging-check/F-016/result.md`. The buyer signs in through the form, reads the seller's
Trust Passport (I1), the profile's About tab (I2), the Report or Block page (I4) and their own trust history
(Customer-6).

Be exact about what that does **not** prove. The two personas are new accounts with no history, so the record the
passport draws is the zero state: `0` trades completed, `—` fulfilment rate, `New` active since, score 50, no
reviews, and the Verified Email and Verified Phone badges. The page renders the record correctly; whether a
counter moves when a real trade completes is F-016's reputation half, and this walk does not reach it. A walk
that proved that would need a completed trade on staging, which is F-017 to F-029 and is not read-only.

Also not done yet:

- **Writes of any kind.** Every implemented step reads. No walk funds, cancels, disputes, or submits a form.
- **The ops and logistics apps.** Both are allowlisted targets and neither has been driven. `staging-ops` and
  `staging-logistics` were reachable on 2026-12-03 (logistics answers 307 to its own `/sign-in`, so the DNS move
  the deploy runbook left open has happened), but no persona exists on either and the logistics portal's sign-in
  is a different route with an MFA step.
- **A second browser context.** Every two-party feature — F-031, F-035, F-065 — needs the buyer and the seller
  signed in at once. The harness runs one context.
- **A persona with a real inbox.** Anything that verifies an address, accepts an invitation or follows an email
  link needs a mailbox that exists. `komtru.invalid` does not deliver, by design. That is an open question for
  the owner, not a thing to solve by typing a real address into a walk.

## Troubleshooting

| Symptom                                                      | Cause and fix                                                                                                                                |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `Refusing to run against app.komtru.com: that is production` | Working as intended. Do not add a production host to `TARGETS`.                                                                              |
| `KOMTRU_STAGING_CHECK_PASSWORD is not set`                   | Export it from `docs/specs/backend-apis.env` (see _One-time setup_).                                                                         |
| `Persona "trustops" … has never been provisioned`            | Provision it on the host and flip its `provisioned` flag.                                                                                    |
| `Signing in as buyer … left the browser on /login`           | Either the password on staging is not the one you exported — re-run the provisioner — or the app did not hydrate before the form was filled. |
| `input[…] would not keep what was typed into it`             | The page never hydrated. Usually a deploy in flight; re-run. If it persists, the app is broken on staging and that is the finding.           |
| `F-031 is a stub`                                            | By design. The row says what the walk must prove and what it would cost; writing it is the work.                                             |
| A step times out on text that is plainly on the screen       | `expectText` matches a single text node. A sentence split across elements needs the fragment inside one node, or a `waitFor` on a selector.  |
| The record says PASS and you do not believe it               | Open the screenshots beside it. They are the only thing that cannot be argued with.                                                          |

## Its own tests

```bash
cd tools/staging-check && pnpm test        # the guard, the registry, the record
```

They cover the harness's logic only: the production refusal, the persona rules, the walk registry's invariants
(every walk names a known target and persona, every stub has no steps and a reason, every implemented walk
asserts something) and the result record. They start no browser and touch no deployment.
