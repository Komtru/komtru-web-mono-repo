# Logistics portal — Packages (T-162)

- **Reference:** none (see T-160's record: the v2 master draws no screen for this portal). Checked for
  design-system conformance — tokens, shells and primitives used correctly — not against a frame. There is
  no pixel percentage to quote, and none is invented here.
- **Built:** `apps/logistics-ops` `/packages` and `/packages/[id]`, production build on port **3967** against the
  visual stand-in on **7967**, signed in as the stand-in's `courier-admin` and `courier-operator` personas
  (fixture company Swift Couriers, eight packages covering every status).
- **Shots (not committed, `docs/ui-review/**/*.png` is git-ignored):**
  - `pnpm visual-capture`: `packages-list-desktop.png` (1040), `packages-list-tablet.png` (560, operator),
    `detail-requested.png`, `detail-packaged-tracking.png`, `detail-shipped.png`, `detail-rejected.png`,
    `detail-not-here.png`.
  - a scratch Playwright script, kept outside the repository (T-161's precedent), because the stand-in serves
    the two package reads and **none** of the four writes: `list-reject-form.png`,
    `list-reject-needs-reason.png`, `list-accepted.png`, `list-filtered-requested.png`,
    `list-empty-filtered.png`, `list-load-failed.png`, `list-offline.png`, `list-company-disabled.png`,
    `detail-tracking-required.png`, `detail-tracking-refused-by-platform.png`,
    `detail-invalid-transition.png`, `detail-company-disabled.png`.

## Conformance

- Both screens are drawn inside `PortalFrame` → `ui-kit`'s `ConsoleShell`, brand label "Komtru Logistics".
  The rail now has two items, **Packages** (new, with a parcel icon on the shell's 24px grid and 1.8 stroke,
  `currentColor`) and Team, with Sign out in the rail footer. The page head names the company:
  "Swift Couriers · What your company has been asked to carry".
- **Status filter:** one `Select` ("Status") with "Every status" and the seven statuses. A single-choice
  control, not `FilterBar`'s `aria-pressed` chips — a package holds exactly one status, and seven toggles
  would announce seven independent switches where there is one choice. It asks the platform (`?status=`)
  rather than hiding rows in the browser.
- **List rows:** `Card` (stack) with the trade code as a mono link to the detail, the last move and its time,
  a `Chip`, and the tracking number where there is one. Chip tones: Requested `awaiting`, Accepted /
  Picked up / Packaged `verifying`, Shipped `protected`, Delivered `verified`, Rejected `risk`. The rows are
  an `<ul aria-label="Packages">` and each `<li>` is labelled by its trade code.
- **Accept and reject** are on every `REQUESTED` row and on the detail: a primary `Button` ("Accept") and a
  `ghost` ("Reject"). Reject opens a `TextArea` ("Why are you refusing it?") in the same card with a `danger`
  "Send refusal" and a `ghost` "Cancel"; the reason is required before anything is sent.
- **Detail** is five `Card`s under `SectionLabel`s: the head (mono trade code + `Chip` + the disclosure note),
  **Pipeline**, **Facts** (`TermList` / `TermRow`), **What happens next**, and `ui-kit`'s `Timeline`
  ("History", the backend's append-only trail, oldest first).
- **Pipeline** is an `<ol aria-label="Pipeline">` of all six stages from `PACKAGE_PIPELINE`, each with its own
  timestamp or "Not yet", the current one carrying `aria-current="step"`. Dots are `trust-emerald` (done),
  `trust-indigo` (current) and `border-hairline` over `surface-secondary` (ahead). A `REJECTED` package shows
  Requested done and the rest "Not yet", with a `warning` `Banner` carrying the company's own reason.
- **Advance** offers exactly one next step, named ("Mark picked up" / "Mark packaged" / "Mark shipped" /
  "Mark delivered"). At `SHIPPED` a required `TextField` ("Tracking number") appears above the button; the
  form refuses an empty one, and the platform's own `errors[].path === 'trackingNumber'` message is rendered
  under the field when it refuses anyway.
- **409 `INVALID_TRANSITION`** is a `warning` `Banner`, "This package has already moved on", whose body names
  the stage the package actually holds and the step that follows it — read from the problem's extension
  members — and the screen re-reads the package rather than leaving a dead button.
- **A disabled company** gets no action controls at all on either screen, and "What happens next" says why.
  The frame's own disabled banner sits above (T-161's `companyNotice`).
- **Four states on both screens.** Loading: a named `role="status"` line, never a bare spinner. Empty: an
  `EmptyState` that differs for "no packages yet" and "no `<stage>` packages" — and on the detail, the 404
  that is also another company's package ("That package is not here", with a `Button asChild` link back).
  Error: an `EmptyState` with "Try again". Offline: `ui-kit`'s `OfflineBanner`, driven by a `useSyncExternalStore`
  copy of `web-app-ui`'s `useOnline`.
- **No company id anywhere** — not in a URL, a query or a body. The list query is `strictObject` and would be
  refused if one were sent; the socket room is named from `GET /logistics/me`. A test asserts it.
- No colour, radius, shadow or duration is declared in this app. Everything is a `@komtru/config` token
  utility or a `ui-kit` primitive.

## Deviations

- **`w-auto` does not override `.btn-primary`'s `w-full`.** In the built stylesheet `.w-full` is emitted
  _after_ `.w-auto`, so the later rule wins and an inline action rendered full width (first capture of
  `packages-list-desktop.png`). Fixed with `className="w-auto!"`, which is the idiom `operations-app` already
  uses in a dozen places and which `cx`'s own docblock points at. **T-161's record claims `w-auto` works for the
  Team screen's `danger` button; it does not** — `apps/logistics-ops/src/team/TeamScreen.tsx` has the same
  ineffective override and its remove button is full width. One character, in another ticket's file.
- **The frame's disabled-company banner is Team-worded on a package screen**: "You can still sign in and see
  your **team**, but nothing can be changed for now" (`detail-company-disabled.png`). `companyNotice` lives in
  `src/team/roster.ts`, outside this ticket's files; the fix is to say "sign in and look" instead.
- **`apps/logistics-ops/next.config.ts` does not honour `KOMTRU_NEXT_DIST_DIR`** (only `web-app-ui` does), so
  the visual build wrote to `apps/logistics-ops/.next`. Nothing was serving logistics-ops at the time, so no
  dev server was clobbered, and `next-env.d.ts` was not rewritten — but the runbook's safeguard is not actually
  available for this app.
- **No write is served by the stand-in**, so every outcome shot above comes from the scratch script answering
  the call in the browser. `detail-invalid-transition.png` shows the banner correctly, but the re-read behind
  it returns the stand-in's unchanged fixture, so the button on screen still reads "Mark picked up"; against
  the real backend that read returns the new stage.
- **Socket.io is not served** by the stand-in (31 `NOT SERVED` lines in its log), so the board fell back to its
  30s read throughout the check. Realtime itself is covered by `test/packages-live.test.tsx`, not by a shot.
- **The screens are thin, on purpose.** The contract carries no address, no item and no party's name or
  contact, so a row is a trade code, a stage and a time. The detail says so in one sentence rather than
  leaving a courier to assume the portal is broken. Widening that payload is the owner's parked disclosure
  decision (RUN_LOG, 2026-12-05), not a screen change.
