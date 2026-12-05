# Staging check: proving a feature on the deployed app

> **Since 2026-12-04 this is a release gate, not the bar for `Done`.** The owner replaced it with the
> local end-to-end walk — [local-check.md](local-check.md) — because staging's personas cannot be put
> into the states the product gates on, which had left thirteen features built and unprovable at once.
> A staging check still answers the one question a local check never can: whether the thing that is
> actually deployed works. Run it before a release, and whenever a deploy touches a feature.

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

Four rules. The first two and the fourth are code, with tests; the third is yours to keep.

1. **Staging only.** `tools/staging-check/src/targets.ts` holds an allowlist. `komtru.com`, `app.komtru.com`,
   `api.komtru.com` and the other production hosts are refused by name, and a host nobody allowlisted is refused
   as unknown. The guard runs on every URL — the target, an `--app` override, and every `go` step inside a walk —
   before a browser exists. `tools/staging-check/test/targets.test.ts` is the test.
2. **Nobody real is messaged.** Staging sends **real email**: `MAILJET_SANDBOX=false` since 2026-11-19 (SMS and
   push are still dry-run; see [deploy-backend.md](deploy-backend.md)). So every persona address is on
   **`mailinator.com`** — an inbox that belongs to no person, created by mail arriving and emptied after a few
   hours — or on `komtru.invalid`, a reserved TLD that resolves nowhere; and every persona number is in Ofcom's
   reserved `+44 20 7946 0xxx` drama range. A walk that types an address into a field goes through
   `assertSafeRecipient`, which demands **both** that the value is a persona in the registry **and** that it is
   on one of those two domains, so a real address cannot be admitted even by editing the registry. A walk may
   never address the owner's inbox, a colleague's, or a throwaway.

   **A Mailinator inbox is PUBLIC.** Anyone who knows the name reads the mail in it, so the local parts are
   deliberately unguessable — 24 random characters each, generated once and committed so runs repeat. Do not
   rename one to something friendly: a sign-in link or an OTP in a guessable inbox is an account takeover.
   What the move buys is the first thing this harness could never do — **read a persona's email**, which is what
   an `inbox` walk step does (`tools/staging-check/src/inbox.ts`) — and funding, because the payment provider
   refuses a reserved TLD outright.

3. **No credential in the repo, a log or a report.** The persona password comes from the environment and is
   passed to one `fill` call. It is never printed, never put in a URL, and never written to a record. It lives in
   the git-ignored `docs/specs/backend-apis.env`, as `KOMTRU_STAGING_CHECK_PASSWORD`. Do not echo that file.
4. **No real money.** `tools/staging-check/src/payments.ts` refuses to let a checkout open unless the deployment
   answered with a **test-mode** Paystack key, and the only card details a walk may ever type are the provider's
   own documented test card, named once in that file. The guard is installed on **every** actor's page, whether
   or not its walk funds anything, for the same reason `fixturePath` lives in the runner: the walk that starts
   funding something without anybody having thought about it is exactly the one it has to catch.

   It cannot run before the browser does, and that is a property of the platform rather than a shortcut. The key
   is not a constant this repository holds: it is issued per attempt, in the body of
   `POST /trades/:code/payment/initiate`, so that rotating it on the host lands on the next call. So the guard
   **intercepts** that response — fetches it, reads `inline.key`, and only then hands it to the app. A listener
   would fire in the same tick as the app's own success handler, and "we noticed afterwards" is not a guard.
   `tools/staging-check/test/payments.test.ts` is the test, and it asserts the order of those two calls.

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

| Persona     | Handle                  | App       | For                                       | On staging      |
| ----------- | ----------------------- | --------- | ----------------------------------------- | --------------- |
| `buyer`     | `@stagingcheckbuyer`    | app       | The reader in every read-only walk        | provisioned     |
| `seller`    | `@stagingcheckseller`   | app       | The subject of F-016's Trust Passport     | provisioned     |
| `merchant`  | `@stagingcheckmerchant` | app       | Storefront and merchant-application walks | not provisioned |
| `trustops`  | `@stagingcheckstaff`    | ops       | TrustOps console walks                    | provisioned     |
| `logistics` | `@stagingcheckcourier`  | logistics | Partner portal walks                      | provisioned     |

The addresses are not in this table on purpose. Each is `komtru-<persona>-<24 random characters>@mailinator.com`
and the random half is the only thing keeping a world-readable inbox private, so there is one copy of it, in
`personas.ts`, and `pnpm staging-check --list` prints it. Copying them around is how one ends up in a place
nobody thinks to redact.

**The accounts on staging still hold the OLD `@komtru.invalid` addresses.** The addresses changed on
2026-12-05; until `provision-personas.mjs` is re-run on the staging host, `logistics` and `park` — the two apps
whose sign-in form takes an email — cannot sign in there at all, and no inbox step can pass. The provisioner
migrates an account in place: the new address becomes the primary and the old one is deleted.

Two personas carry more than a password. `trustops` holds a **TOTP authenticator** — the console demands a second
factor of every staff session (`IDENTITY_STAFF_REQUIRE_MFA=true`), so the seed is sealed onto the account by the
provisioner and exported to the harness as `KOMTRU_STAGING_CHECK_TOTP_TRUSTOPS`; it also holds `DISPUTE_REVIEWER`
and `FRAUD_ANALYST`, the two narrow roles F-035 and F-052 need, and deliberately not `SUPER_ADMIN`. `logistics`
belongs to its own company, "Staging Check Logistics", as an ADMIN — never to Komtru Park, whose members the
portal bounces out.

### The account reference

Each provisioned persona's row also carries a `reference`: the `KMT-U-…` the TrustOps console asks a reviewer to
type to find a person. It is a **staging database fact**, not a constant. The provisioner prints it:

```
buyer: @stagingcheckbuyer ready (refreshed); reference KMT-U-QGK77N
```

Copy it into the registry row. If staging's database is ever rebuilt the references change, and the walk that
types one fails at the console's "we could not find that person" — re-run the provisioner and copy the new line.

It lives in the registry because **no consumer screen shows it.** Account, verification, trust history and the
Trust Passport were all read on 2026-12-04 without finding it; it surfaces only on the notice a suspended person
is given. That is recorded as a finding against F-052, and it is also why a walk cannot simply read it off a page.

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
# The password, the authenticator seeds and the registry travel together on stdin, so none of them is
# an argument another process on the host could read out of `ps`.
python3 -c '
import json, re, sys
env = {}
for line in open("docs/specs/backend-apis.env"):
    m = re.match(r"^([A-Z0-9_]+)=(.*)$", line.strip())
    if m: env[m.group(1)] = m.group(2).strip("\"\x27")
rows = [r for r in json.load(open("/tmp/personas.json")) if r["provisioned"]]
totp = {r["id"]: env[k] for r in rows for k in ["KOMTRU_STAGING_CHECK_TOTP_" + r["id"].upper()] if env.get(k)}
json.dump({"password": env["KOMTRU_STAGING_CHECK_PASSWORD"], "totp": totp, "personas": rows}, sys.stdout)
' | ssh -i ~/.ssh/komtru-ec2 ubuntu@staging-api.komtru.com 'sudo -u komtru node /srv/komtru/provision-personas.mjs'
```

It prints one line per persona — the handle, whether it was created or refreshed, the account reference, and
anything extra it sealed or attached:

```
buyer: @stagingcheckbuyer ready (refreshed); reference KMT-U-QGK77N
trustops: @stagingcheckstaff ready (refreshed); reference KMT-U-PY0XQ3; authenticator refreshed
trustops: roles DISPUTE_REVIEWER, FRAUD_ANALYST in force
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
- **`steps`** — `go`, `click`, `fill`, `select`, `upload`, `pay`, `waitFor`, `expectText`,
  `expectNoText`, `expectUrl`, `shot`, in order. The walk stops at the first failing step, because every
  assertion after it is about a screen the user never reached.
- **`status`** — `implemented` or `stub`.

Four more fields matter once a walk does anything:

- **`alsoAs`** — further personas, each signed in in a browser context of its own. A step's `actor` says who
  performs it. This is what makes a two-party feature provable: F-052 holds a staff session on the console and a
  consumer session on the app at the same time, and asserts that one acted on the other.
- **`cleanup`** — steps that run after the walk, **pass or fail**, to put staging back. Every undo is attempted
  even after one fails, and a failed clean-up turns the whole run red. F-052's lifts the trade hold it applied
  first, before anything else, because a hold left in force stops every later walk that trades.
- **`findings`** — what the walk found that a pass does not say, one sentence each in a user's words. A check that
  passes is not a check that found nothing, and these are printed in the record under _What this run found_. A
  finding left in a code comment is a finding nobody meets again.
- **`optional: true`** on a step — skip it, and say so in the record, when its control is not on the screen. For
  one situation only: a control that legitimately appears on one path and not another, where both are a pass. The
  delivery-address block is the case it exists for — the picker shows its form on an account with no saved
  address and a chosen address on every run after. **Never on an assertion**: a skipped `expectText` would turn a
  broken screen into a pass, which is the one thing this harness must not do.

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

### Attaching a file

`{ upload: '<selector>', file: 'staging-check-document.png' }` hands a file to a file input. The file is named,
never pathed: a walk may only name something in `tools/staging-check/fixtures/`, and `fixturePath` refuses a `/`
or a `..` — anything else on this machine is a file a deployed app would accept just as happily, and the walk
would read the same either way. One fixture exists, a plain two-tone placeholder image, and it is what F-060
attaches as an identity document and as proof of park authorization. The selector targets the real
`<input type="file">`, which the ui-kit keeps `sr-only` inside the card a person taps — so it is addressed by CSS
(`section[aria-label="Evidence 1"] input[type="file"]`) and attached while hidden, which `setInputFiles` allows.

### Funding a trade

`{ pay: 'card' }` types the provider's test card into the checkout the app opened and answers whatever it asks
next. Everything that makes it safe is in _Safety_ above and in `payments.ts`; what matters when writing a walk
around it is the shape of the thing:

- **Pay by card, never by transfer.** A bank transfer hands the buyer a one-time account number and then waits
  for money to arrive from a bank, which no browser can send. The card is the only method a walk can finish.
- **Nothing is asserted between the press and `pay`.** The platform answers "Confirm & pay" with a round trip,
  and a `expectNoText` placed after that press passes before the answer arrives — see the troubleshooting row
  below, which cost this harness three clean passes against a screen carrying a refusal. `pay` is the step that
  waits, so `pay` is the step that reports: when no checkout opens it reads the screen's own `role="alert"` and
  fails with those words.
- **The record gains a `## Money` section** on any run that funds or meant to: which mode the deployment's key
  was in, or the platform's own refusal to issue a checkout, in its own words. That is the one fact nobody can
  reconstruct afterwards, because the key is issued per attempt and never written down anywhere else.

A walk that funds has **no clean-up**, and F-024's `sideEffects` says why in full: clean-up steps run even after
one of them has failed, so a guard step reading "only cancel an unfunded trade" would not stop the cancel after
it — and cancelling a trade the walk did not create is worse than leaving one it did.

A **stub** is a row with `status: 'stub'`, no steps, a filled-in `proves` and `sideEffects`, and a `blockedBy`
saying what stands in the way. `walkFor` refuses to run one rather than passing it silently. One stub is left:
**F-035**, and its `blockedBy` says exactly why. Read `sideEffects` before running anything that is not read-only.

### Attaching a photo of an item

Three further fixtures — `staging-check-item-1.png`, `-2.png`, `-3.png` — exist for the seller's proof of the
item, which the platform will not let a trade go past without. Three, and distinct, for two reasons the screen
enforces: the Fashion standard asks for **three photos** (Electronics asks for four _and_ a video, which is why
F-024 trades a tote bag and not a power bank), and the capture screen refuses the same file twice with "You've
already added this one". Each is at least 400px on its shortest side, because anything smaller is rejected as
"Too small to show the item clearly". The input to address is `input[type="file"][multiple]` — the gallery
picker; the other file input on that screen is the camera one.

## How a result is recorded

`docs/staging-check/<feature>/result.md`, overwritten on every run:

- the verdict, the time, the deployment, the persona and the commit if one was given;
- what a pass means, copied from the walk;
- every step, numbered, with the reason the failing one failed;
- the side effects the run had on staging;
- **What this run found**, from the walk's `findings`, on a pass as well as a failure;
- for a failure, a **What a user sees** section to fill in by hand.

That last section is the point. A failing staging check is a finding about the product, not a bug in the harness,
until the harness is proven to be the cause — so the record asks for the symptom in a user's words, and the fix
belongs to the feature's owner. When a check passes, the feature's `Status:` in FEATURE_MAP.md moves to
`Built, staging check passed`, and the record is the evidence for that line.

**A passed check is not a Done feature.** Done means a user can do the whole thing, and a walk proves the part it
walks. Every progress note written after one of these runs says, in the same breath, what the run did _not_ prove
— write yours the same way, or the status is worth less than nothing.

## What has been proven, and what has not

Eight walks pass and one fails. Each row is a statement about one deployment at one time, not a permanent fact —
re-run after every deploy that touches the feature.

| Feature | Steps     | Against                         | Last run   |
| ------- | --------- | ------------------------------- | ---------- |
| F-016   | 24/24     | `staging.komtru.com`            | 2026-12-04 |
| F-024   | **91/92** | `staging.komtru.com`            | 2026-12-04 |
| F-031   | 66/66     | `staging.komtru.com`            | 2026-12-04 |
| F-052   | 75/75     | `staging-ops` **and** `staging` | 2026-12-04 |
| F-060   | 61/61     | `staging.komtru.com`            | 2026-12-04 |
| F-065   | 20/20     | `staging-logistics.komtru.com`  | 2026-12-04 |
| F-082   | 26/26     | `staging.komtru.com`            | 2026-12-04 |
| F-083   | 31/31     | `staging.komtru.com`            | 2026-12-04 |
| F-084   | 35/35     | `staging.komtru.com`            | 2026-12-04 |

Be exact about what they do not prove. Each record's own _What a pass means_ is the long form; the short form:

- **F-016** reads a Trust Passport whose record is the zero state — the personas have no trading history, so the
  page renders `0` trades, `—` fulfilment and `New` active since. Whether a counter moves when a real trade
  completes is F-016's reputation half, and no walk reaches it. Separately, **no screen sets a username**, so a
  real seller cannot have a reachable passport at all; the personas have handles only because the provisioner
  wrote them.
- **F-024 FAILS, and it is the reason five other halves of the platform are unreachable.** The walk carries a
  trade the whole way — the buyer asks a named seller for an item, the seller fills in the category's
  specification and attaches its three photos, the buyer accepts and lands on Fund & Protect with the platform's
  own item price, protection fee and total, chooses a card and reviews it — and then **the platform refuses to
  issue a checkout at all**: `403 — The seller is not identity-verified yet`. Design §6.3 wants the seller at
  `IDENTITY_VERIFIED` before any trade can be funded, and the provisioner pins every persona at
  `CONTACT_VERIFIED`. **Paystack was never the blocker** — the keys are the test ones, and the money guard never
  even got a key to check, because none was issued. Nothing in this harness can lift the gate: VF1 grants level 2
  only for a verified NIN or BVN **and** a passed liveness check, and liveness is the Youverify SDK opening a
  real camera with no file input, deliberately (F-045). That is an owner decision, not a walk.

  Each run of it leaves **one live trade at `PENDING_PAYMENT`** on the buyer persona, on purpose and explained in
  its `sideEffects`. Two exist as of 2026-12-04 (`KMT-5198425-NG`, `KMT-8979383-NG`). Worth knowing before
  running anything else: F-031 finds the trade it just sent by clicking the first `/trade/` link on `/trades`,
  which is the newest row — so if that step ever opens the wrong trade, these are why. Do not re-run F-024 for
  the sake of it until a seller persona can be identity-verified; every run adds another trade nobody can finish.

- **F-031** withdraws a trade that was never funded. IE-03 (inspection extension) needs a funded, shipped and
  delivered trade; SP-M22 is untouched; expiry cannot be observed on staging at all. It is blocked behind F-024
  and will stay blocked until a seller persona can be identity-verified.
- **F-052** opens its review **by hand**. Nothing here proves a rule firing — only one rule is seeded — and a
  FULL_FREEZE cannot be walked, because it needs a second approver who is not the person who asked and the
  harness has one staff persona. OP-44 and OP-45 are untouched.
- **F-060** proves the APPLICANT's half only, and stops one press short of submitting. That is deliberate and the
  reason is in the walk's findings: the platform gives an applicant no way to withdraw an application, so a single
  submit would leave every later run on "This application can't be edited right now" for ever. Nothing here
  touches the TrustOps queue (OP-07), the review (OP-08) or the TO-PA3 activation — and neither could, today, for
  two further reasons worth knowing before anyone tries: the `trustops` persona holds neither `park.view` nor
  `park.manage` (they belong to `PARK_OPERATIONS`, which the provisioner could grant), and an approval is refused
  while the applicant's `verification_level` is below `IDENTITY_VERIFIED`, which the provisioner pins at
  `CONTACT_VERIFIED`.
- **F-065** reads without writing. Sending an invitation would send real email, and the console still has no
  screen for onboarding a logistics company.
- **F-082** proves the side step and the PER-TRADE selling limit. The per-DAY half ("Over what you can sell
  today") needs a day's worth of committed sales, which means funding trades; and the merchant half — that a
  certified merchant can buy, and that merchant status lifts the limit — needs the `merchant` persona, which has
  never been provisioned.
- **F-083** proves the switch, both dashboards and the side filter on Orders. The filter is only proved in one
  direction: the persona has eight trades it bought and none it sold, so Orders being empty is the evidence, and
  "Trades lists only purchases" has nothing to exclude. A link straight to `/shop` draws Sell's dashboard under
  Buy's navigation — the mode is a cookie the switch writes, and that is in the walk's findings.
- **F-084** proves the ID step on both sides, its link into VF1 and "Not now". It cannot prove the contact steps
  at all: the provisioner verifies both contacts on every persona, so nobody exists in the half-verified state
  the email and phone steps are written for. "In review" and "Try again" need a real ID check in flight.

**F-035 is blocked twice over, and the first blocker is new.** The staff half is solved — `trustops` signs in to
the console and F-052 drives that session end to end. What stands in the way is, in order:

1. **Nothing can be funded** (F-024, above). This paragraph used to say "funding is possible (staging holds
   Paystack **test** keys, so the checkout can be driven with a test card)". The keys really are test keys and a
   checkout really could be driven — but the platform never issues one, because the seller is not
   identity-verified. The staged half of F-035 starts with a funded trade, so it starts nowhere.
2. **The window cannot be waited out**, which was right and still is: `disputes.evidence_window_days` is an
   INTEGER with `min: 1` and `evidenceDeadline` takes whole days, so the shortest window the platform can be
   configured to is **24 hours**, and a dispute reaches the queue only when that window closes.

So proving F-035 needs an identity-verified seller persona first, and then a two-phase check — a `stage` run
that funds and disputes a trade, and a `decide` run a day later — which is a change to this harness, not a walk.
**With the funding capability in place, the `stage` half is now a short walk and not a design problem:** it is
F-024's steps plus dispatch, delivery and "Report an issue", all of which exist. Writing the dispute straight
into the database would make the check a lie about the thing it checks.

Still true of every walk here:

- ~~**A persona with a real inbox.**~~ **Answered on 2026-12-05** by the owner: the personas moved to
  unguessable Mailinator inboxes, and `inbox.ts` reads them in Playwright. An `inbox` step waits for a message,
  asserts what it says and carries a link out of it; nothing arriving is a failure, never a skip, and a copy
  left from an earlier run is refused as stale. F-065 is the first walk to use it.
- **Money.** No walk has funded anything, and on 2026-12-04 none can. The harness is ready for it — `pay`, the
  test card, and a guard that refuses a live key — and staging's Paystack keys are the test ones. What stops it
  is the platform, not the provider: funding needs an identity-verified seller and no persona is one. **The
  `pay` step has therefore never been reached by any run**, so the provider's own checkout is the one part of
  this harness nothing has watched work; treat the first run that gets that far as the thing that proves it.
- **An identity-verified persona.** It is the gate under F-024, and therefore under F-031's IE-03, F-082's
  per-day limit, F-083's sell-side filter and F-035's staged half. Level 2 needs a verified NIN or BVN **and** a
  passed liveness check; the liveness step is a camera-only third-party SDK. The unblock is a provisioner change
  — seal a passed liveness onto the seller, or pin it at `IDENTITY_VERIFIED` and say so in the registry row —
  and that is an owner decision, because it means a persona the platform treats as identity-verified on the
  strength of a fixture. **Relaxing the rule is not the answer and is already settled:** Q12 in the platform
  design asks exactly this — "must a casual, non-merchant seller still pass NIN/BVN plus liveness before their
  trade can be funded?" — and the owner answered **yes, to protect payouts**. So the gate stays and the fixture
  has to meet it, the same bargain the provisioner already makes about passwords and handles.

## Troubleshooting

| Symptom                                                      | Cause and fix                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Refusing to run against app.komtru.com: that is production` | Working as intended. Do not add a production host to `TARGETS`.                                                                                                                                                                                                                                                                                                                                                                                  |
| `KOMTRU_STAGING_CHECK_PASSWORD is not set`                   | Export it from `docs/specs/backend-apis.env` (see _One-time setup_).                                                                                                                                                                                                                                                                                                                                                                             |
| `Persona "trustops" … has never been provisioned`            | Provision it on the host and flip its `provisioned` flag.                                                                                                                                                                                                                                                                                                                                                                                        |
| `Signing in as buyer … left the browser on /login`           | Either the password on staging is not the one you exported — re-run the provisioner — or the app did not hydrate before the form was filled.                                                                                                                                                                                                                                                                                                     |
| `input[…] would not keep what was typed into it`             | The page never hydrated. Usually a deploy in flight; re-run. If it persists, the app is broken on staging and that is the finding.                                                                                                                                                                                                                                                                                                               |
| `F-035 is a stub`                                            | By design, and its `blockedBy` says why: nothing can be funded, and the evidence window is a whole day.                                                                                                                                                                                                                                                                                                                                          |
| `403 — The seller is not identity-verified yet`              | Not a fault. Design §6.3 refuses funding until the seller is at `IDENTITY_VERIFIED`, and no persona is. See F-024 above; it needs the provisioner and an owner decision, not a change to the walk.                                                                                                                                                                                                                                               |
| A click times out on a button that plainly worked            | It renamed itself. "Record decision" becomes "Recording…" mid-press, so the locator stops matching. `click` in `walk.ts` already forgives this — but only for a control it SAW first. If you are hand-rolling a click, do the same.                                                                                                                                                                                                              |
| A click times out on a radio                                 | The ui-kit draws a choice as a card with the real `<input type="radio">` `sr-only` inside it. A person presses the card; `click` sends a `radio:` press to the enclosing `<label>` for exactly this reason.                                                                                                                                                                                                                                      |
| The trade form will not go past "About"                      | The category was not detected from the item name and nothing was chosen, so Continue does nothing and the screen still reads "Choose a category to carry on". Use an item name the detector places, and assert the detection.                                                                                                                                                                                                                    |
| A step times out on a control that is plainly on the screen  | The app draws its navigation and its account list once per window size and hides all but one, so "Park Agent" matches three elements on Account and two are for windows this one is not. Every step asks for the first VISIBLE match for exactly this reason — if you are hand-rolling a locator, do the same.                                                                                                                                   |
| A step times out on text that is plainly on the screen       | `expectText` matches a single text node. A sentence split across elements needs the fragment inside one node, or a `waitFor` on a selector.                                                                                                                                                                                                                                                                                                      |
| An `expectNoText` passed and the screenshot shows the words  | It was asked before the answer arrived. A negative assertion straight after a press that starts a round trip resolves against a screen with nothing on it yet, and "no match" reads as "not there" — this cost F-024's first run three clean passes against a screen carrying the platform's refusal. Assert the absence BEFORE the press, and let the step that waits (`pay`, or a `waitFor` on what success looks like) report what came back. |
| `the payment provider’s checkout never opened`               | The step is quoting the screen back at you: what follows the colon is the app's own banner, and it is the finding. No banner at all means the provider's script never loaded, which is a different problem.                                                                                                                                                                                                                                      |
| The record says PASS and you do not believe it               | Open the screenshots beside it. They are the only thing that cannot be argued with.                                                                                                                                                                                                                                                                                                                                                              |

## Its own tests

```bash
cd tools/staging-check && pnpm test        # the guard, the registry, the record
```

They cover the harness's logic only: the production refusal, the persona rules, the money guard (which key may
open a checkout, and that the key is read before the app is handed it), the walk registry's invariants (every
walk names a known target and persona, every stub has no steps and a reason, every implemented walk asserts
something) and the result record. They start no browser and touch no deployment.
