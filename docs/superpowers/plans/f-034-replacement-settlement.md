# F-034 Replacement and mutual settlement Implementation Plan

> **For agentic workers:** use superpowers:executing-plans. Steps use checkboxes.

**Goal:** Build the Track B and Track C screens (RX-10 to RX-15) in `apps/web-app-ui` over the existing disputes API.

**Architecture:** One route, `/trade/[id]/settlement`, reads the case (`useDispute`) and draws one of: the offer to answer (RX-13 for the seller, RX-14 for the buyer), the agreed settlement (RX-15), or an honest empty state. Accept/decline use `useRespondToSettlement`. Every amount is a server string passed to `naira()`; the app does no money arithmetic.

**Tech Stack:** Next 15, `@komtru/ui-kit`, `@komtru/api-client/react`, vitest + jsdom + axe.

**Spec:** `docs/tickets/FEATURE_MAP.md` F-034, T-200; `docs/design-reference/SCREEN_INDEX.md` RX-10..RX-15.

## Global Constraints

- No client-side arithmetic on money. Amounts are the platform's `amountToBuyerMinor` / `amountToSellerMinor`.
- No backend change, no stubs. Anything the API cannot do is reported as a blocker.
- Loading, empty, error, offline states on every data-backed screen (reuse `TradeGate`, `DisputeGate`, `Frame`, `ReadFailed`).

## Scope findings (read before building)

- **Track B (RX-10, RX-11) is blocked.** The platform has no replacement concept: a replacement is only an agreed `note` on a money outcome (Q10). No endpoint ships a replacement (proof, IMEI, waybill), starts a fresh inspection window, or records a replacement decision; a reviewer's decision cannot carry `agreedNote`. Y1 already hides the option for this reason. Needs owner + backend work.
- **RX-12 partial amounts and the counter-offer field of RX-13 are blocked.** `POST /disputes/:id/mediation/proposals` requires both `amountToBuyerMinor` and `amountToSellerMinor` and they must sum to escrow, so a partial offer needs subtraction on the client. The backend has `amountsForOutcome` (completes the other side) but the route does not use it. Full-outcome offers need no arithmetic and already exist on Y1.
- **Buildable and built:** RX-13, RX-14 (answer an offer), RX-15 (agreed), with real proposals and decisions.

## Tasks

### Task 1: words and routes

- `routes.ts`: `settlementHref(id)`.
- `words.ts`: `openOffer(dispute, userId)`, `agreedSettlement(dispute)`.
- Test: `apps/web-app-ui/test/settlement.test.tsx`.

### Task 2: Settlement screen (RX-13, RX-14, RX-15)

- `Settlement.tsx` exporting `Settlement({id, disputeId})`; wired as `screen="settlement"` in `DisputeScreen.tsx`; page at `app/(app)/trade/[id]/settlement/page.tsx`.
- Tests: seller sees the buyer's offer with server amounts and accepts (POST respond accept:true, redirect to settlement); declines (accept:false); buyer sees counter with diff against own offer; agreed view; no offer empty state; loading, error states; axe.

### Task 3: entry points

- `CaseStatus` and `SellerNotice` link to the screen when the other side has an open offer.

### Task 4: visual check record under `docs/ui-review/f-034/`.

## Review Focus

- Accepting twice (retry): api-client idempotency handles it; button disabled while pending.
- Offer already answered (409): error shown in `role="alert"`.
- Own offer pending: no accept button shown (platform refuses).
- Expired mediation window: no actions offered.
- Return agreement note shown verbatim.
