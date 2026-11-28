# F-040 / T-121: Merchant verification (UI)

> **Reframed 2026-11-19 by the owner.** There is no becoming a seller: every account is already a buyer and a seller.
> These screens are merchant verification, and merchant status is what they earn. The routes, the entry point and the
> SO5 outcome below were revised to match; the first draft of this plan named `/sell/*` and a "Become a Seller" frame.

Scope: the merchant-facing screens of T-121 in `apps/web-app-ui`. SO1–SO5, BVR1 and M2. The backend (T-055, T-051)
and the operations-app review (T-154) are already merged and are not touched.

## Contract the screens build against

- Applicant endpoints in `packages/api-client/src/merchant.ts`: `GET/PUT /merchant/applications/me`, `POST
/merchant/applications/:id/submit`, `POST /merchant/applications/:id/resubmit`.
- `GET /me/payout-accounts` and `POST /me/payout-accounts` (202, PENDING until the bank decides), `GET /banks`.
- `GET /config/trade-standards` for the category tiles (inspection window comes from the data).
- Files: `uploadFile` as `KYC_DOCUMENT` / `PRIVATE_OWNER`, the same as VF1.
- Submit needs every field and the CAC certificate, a status report or memorandum, and the director ID. Submit
  is refused (422) otherwise, so the flow must collect all of them.
- A REJECTED application is terminal. `GET /me` returns the live application, or else the latest one, so a new
  draft (a PUT) starts a fresh application after a rejection.
- Resubmit is only valid from CHANGES_REQUESTED.

## Routes

The entry point is Account › Verification › "Merchant verification". Every route is under
`/account/verification/merchant`, inside the account's own frame; the four steps draw without the app shell.

| Route                                            | Screen                                                  | Shell                 |
| ------------------------------------------------ | ------------------------------------------------------- | --------------------- |
| `/account/verification/merchant/start`           | SO1                                                     | none (flow frame)     |
| `/account/verification/merchant/category`        | SO2                                                     | none                  |
| `/account/verification/merchant/verify-business` | SO3                                                     | none                  |
| `/account/verification/merchant/payout`          | SO4                                                     | none                  |
| `/account/verification/merchant/verified`        | SO5 ("You're a verified merchant")                      | AppShell, tab account |
| `/account/verification/merchant`                 | M2 / BVR1 / in-review / changes-requested / not started | AppShell, tab account |

There is no shop: listing for discovery is F-041 (deferred), which merchant status gates.

## Steps

1. api-client: `react/merchant.ts` with `useMyMerchantApplication`, `useSaveMerchantDraft`,
   `useSubmitMerchantApplication`, `useResubmitMerchantApplication`. Export from `react/index.ts`. Build `dist`.
2. `src/sell/rules.ts`: pure rules. Step ordering, which status shows which screen, draft body from form values,
   the "ready to submit" check, changes-requested labels. Test first.
3. Per screen, test first then build (frontend-design skill invoked per screen):
   SO1, SO2, SO3, SO4 (confirm = add or pick a payout account, save the draft, then submit or resubmit), SO5,
   then M2/BVR1 with its states.
4. Route pages under `app/(app)/account/verification/merchant/*`.
5. Commit after each green step. Visual check per screen into `docs/ui-review/T-121/`.
6. Verify with turbo lint/typecheck/test and prettier.

## Deviations from the reference (to record in `docs/ui-review/T-121/`)

- SO1: adds a registered address, state and city (the backend requires them). The phone field is not drawn: the
  application has no phone field, so it would not save.
- SO3: CAC number and CAC certificate are mandatory (T-121 note). Adds status report or memorandum and director ID
  (the backend requires them). "Skip for now" is removed. The primary action is "Continue to payout account",
  because submit needs the payout account, which comes on SO4.
- SO4: "Confirm payout account" also submits the application (or resubmits after changes were requested).
- SO5: shown only after approval, and reframed from "Your shop is live" to "You're a verified merchant" (nothing goes
  live). Copy says "Verified Merchant", not "Individual seller, upgradeable once your CAC clears". The primary action
  is "Start selling", which opens Start a Trade on the sell side (there is no shop until F-041).
- Every step: the frame title "Become a Seller" is dropped, since nothing is become. The lead copy says that verifying
  makes the business a merchant and that, until then, the account sells as a default seller with a limit on what it
  can transact.
- M2/BVR1: "Resubmit CAC details" starts a new draft (REJECTED is terminal). Status rows come from the application
  and the payout accounts.
