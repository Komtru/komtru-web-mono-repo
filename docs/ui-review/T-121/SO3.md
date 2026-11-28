# SO3 — Business Verification (T-121)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 5456 — Become a Seller — Mobile Web · Complete Flow
- **Built:** http://localhost:3941/account/verification/merchant/verify-business
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 31,664 of 224,400 (14.11%)
- **Side by side:** `SO3.png` (reference · built · heat map) — **heat map:** `SO3.diff.png`

## Deviations

- **Reference wording overridden: "optional", "skip" and "you can list and trade today".** The reference's headline says the step is optional, its upload says "Optional — skip and sell as an individual seller for now", and its info line says "You can list and trade today without this". Owner correction (2026-11-19): an unverified default seller is capped on how much it can transact until it is a merchant. Those lines would contradict the cap, so none are drawn. The step is merchant verification, and the lead paragraph says that verifying makes the business a merchant and that until then the amount transacted is limited.
- **Lead paragraph added** (the copy above). The reference has no such line.
- **Frame title "Verification" becomes "Business verification"**, the reference's step name.
- **CAC number and CAC certificate are mandatory.** Per T-121, Submit needs the CAC documents, so the skip is removed.
- **Two more documents required.** A status report or memorandum and the proprietor or director ID are drawn as upload slots; the backend requires both before submit.
- **Primary action renamed.** "Submit for verification" becomes "Continue to payout account", because the application is sent on the payout step (submit needs the payout account).
- **Info banner rewritten.** The reference says the upload is optional; the build says all three are required.
- **Upload areas are a local compact box per document** (the reference's `.m-upload` look), not the ui-kit `FileDropzone` photo grid.
- **Uploading and failure states** shown per slot; a file that does not upload is said so and nothing is saved.
- **Replace, not remove.** A document is replaced by uploading another; there is no remove control. The draft save upserts the types it is sent and never removes one left out, and the backend has no delete for an applicant's document, so a removal would come back on reload.
- **Business type** is sent as registered business, because a CAC number is required.

**Stand-in run, 2026-11-28 (`pnpm visual-check --screen SO3 --walk`, seller, no application yet, so the empty form the reference draws).** Rendered with no error or empty state; the platform stand-in served every route it called. Captures: `docs/ui-review/T-121/SO3.png` and `SO3.diff.png` (git-ignored, regenerate with the walk).

- **Header and offset.** The shared ui-kit `ScreenHeader` draws a plain centred title row. The reference draws a white top bar with a divider and a circled back control, so the built title sits about 17px higher and every line below it is shifted; most of the heat map is that one offset moving the text, not different layout. Not changed here: `ScreenHeader` is shared by every account screen.
- **Primary action.** The sticky action is the ui-kit `StickyFooter` (a fade, no white bar with a divider), and it is grey while a required field is empty. The reference draws it black and filled.
- **Fixed in this run.** Each document drew the shared photo grid (two large empty squares) above its upload box, six squares in all, so the screen ran about four screens long. Each document is now one compact upload box, the reference's `.m-upload` strip, three of them. An attached document shows a check and "Attached. Tap to replace it".
- **CAC number field** was the wide, upper-case Trade Code style; it is now the plain input the reference draws.
- **Three upload boxes instead of one**, and the reference's grey "Optional" hint is the format list: the other two documents are backend-required (listed above).
