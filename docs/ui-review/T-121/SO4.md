# SO4 — Where Should We Send Payouts? (T-121)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 5480 — Become a Seller — Mobile Web · Complete Flow
- **Built:** http://localhost:3941/account/verification/merchant/payout
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 28,965 of 224,400 (12.91%)
- **Side by side:** `SO4.png` (reference · built · heat map) — **heat map:** `SO4.diff.png`

## Deviations

- **Frame title "Payout Account"** is kept, and the reference's "Become a Seller" frame title is dropped (owner correction, see SO1). The reference's copy is otherwise kept.
- **Verified accounts become a choice.** When the business already has a verified account, the bank and number fields give way to a list of verified accounts with the bank-resolved name. The reference draws only the form.
- **Save button added.** "Save payout account" sits under the form; the reference has one action, which here confirms the choice.
- **Confirm also sends the application.** "Confirm payout account" saves the choice and submits the application, or resubmits when staff asked for changes.
- **Checking state.** While the bank checks a new account the form is replaced by a "Checking with your bank" note, not drawn in the reference.
- **Name-match not enforced in the UI.** The reference's info banner (kept verbatim) says the account must match the verified name. The payout-account contract exposes the bank's name but no match verdict, so the screen cannot show or enforce the match. Still open: see the report's bank name-match note. The resolved account name is shown, nothing is compared.
- **Failure shown above the form** with the bank's reason.

**Stand-in run, 2026-11-28 (`pnpm visual-check --screen SO4 --walk`, buyer persona with a draft application, the person with no payout account yet, so the form the reference draws).** Rendered with no error or empty state; the platform stand-in served every route it called. Captures: `docs/ui-review/T-121/SO4.png` and `SO4.diff.png` (git-ignored, regenerate with the walk).

- **Header and offset.** The shared ui-kit `ScreenHeader` draws a plain centred title row. The reference draws a white top bar with a divider and a circled back control, so the built title sits about 17px higher and every line below it is shifted; most of the heat map is that one offset moving the text, not different layout. Not changed here: `ScreenHeader` is shared by every account screen.
- **Primary action.** The sticky action is the ui-kit `StickyFooter` (a fade, no white bar with a divider), and it is grey while a required field is empty. The reference draws it black and filled.
- **Fixed in this run.** The account number was the wide, upper-case Trade Code style; it is now the reference's left-aligned mono input.
- **Extra on the built screen:** an "Add a bank account" label above the form, a "Save payout account" button, and a "Your bank checks the account" chip (all listed above or part of the open name-match question).
- **Other persona, other state.** The `seller` persona already has a verified account, so its SO4 is the "Pay into" choice; the reference draws no such state.
- **Disabled "Confirm payout account"** while the form is empty, as on the other steps.
