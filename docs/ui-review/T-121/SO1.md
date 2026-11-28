# SO1 — Tell Us About Your Business (T-121)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 5411 — Become a Seller — Mobile Web · Complete Flow
- **Built:** http://localhost:3941/account/verification/merchant/start
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 25,505 of 224,400 (11.37%)
- **Side by side:** `SO1.png` (reference · built · heat map) — **heat map:** `SO1.diff.png`

## Deviations

- **Frame title "Become a Seller" dropped.** The reference titles every step "Become a Seller". Owner correction (2026-11-19): every account is already a seller, so nothing becomes one. The frame reads "Your business", and the flow is merchant verification.
- **Lead paragraph added.** "Merchant verification is how your business becomes a merchant. Until then you sell as a default seller, and the amount you can transact is limited." The reference has no such line. It states the owner's model without a figure, because the cap is not built.
- **Back goes to the verification tab**, not to the account, so the way back is the tab the flow was entered from.
- **Address fields added.** Registered address, state and city are drawn here, though the reference does not draw them. Submit refuses without them (the backend's required fields).
- **Phone field not drawn.** The reference's WhatsApp/phone field has no field on the merchant application, so it would not save.
- **Verify-ID warning.** When the identity check is not done, the ready banner is replaced by a warning titled "Verify your ID first", with a link to the account's Verification section. The reference shows only the ready state.
- **Step count under the title.** `ScreenHeader` has no slot for the counter, so "1 / 5" sits on its own line under the title, not inline. The count keeps the reference's five screens, including SO5.
- **Sticky action.** Drawn with the ui-kit `StickyFooter` rather than `.btn-sticky`.
- **Loading, error and offline states added** (the reference draws none).

**Stand-in run, 2026-11-28 (`pnpm visual-check --screen SO1 --walk`, seller, no application yet).** Rendered with no error or empty state; the platform stand-in served every route it called. Captures: `docs/ui-review/T-121/SO1.png` and `SO1.diff.png` (git-ignored, regenerate with the walk).

- **Header and offset.** The shared ui-kit `ScreenHeader` draws a plain centred title row. The reference draws a white top bar with a divider and a circled back control, so the built title sits about 17px higher and every line below it is shifted; most of the heat map is that one offset moving the text, not different layout. Not changed here: `ScreenHeader` is shared by every account screen.
- **Primary action.** The sticky action is the ui-kit `StickyFooter` (a fade, no white bar with a divider), and it is grey while a required field is empty. The reference draws it black and filled.
- **Fields below the name.** Registered address, state and city replace the reference's phone field (already listed above), so the form is longer and the button sits higher than the reference's.
- **Greyed button** is the empty form. The reference draws the filled state (phone prefilled).
