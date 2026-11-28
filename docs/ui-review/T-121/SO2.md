# SO2 — What Do You Sell? (T-121)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 5431 — Become a Seller — Mobile Web · Complete Flow
- **Built:** http://localhost:3941/account/verification/merchant/category
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 30,516 of 224,400 (13.60%)
- **Side by side:** `SO2.png` (reference · built · heat map) — **heat map:** `SO2.diff.png`

## Deviations

- **Frame title "Category" becomes "What you sell"**, and the reference's "Become a Seller" frame title is dropped (owner correction, see SO1).
- **Tiles come from the trade standards.** Names and inspection windows are read from the published standards, not typed. The reference's copy is kept as drawn.
- **Several categories can be chosen.** The reference shows one selected tile; the application holds a list.
- **Generic mark for other categories.** Electronics and Fashion & Luxury have the reference's marks; any other category gets a generic box.
- **Two-column grid from sm.** Tiles stack on mobile and sit side by side from 640px.
- **Step count under the title** (see SO1).
- **Loading, empty and error states added.**

**Stand-in run, 2026-11-28 (`pnpm visual-check --screen SO2 --walk`, seller, draft application with Electronics chosen).** Rendered with no error or empty state; the platform stand-in served every route it called. Captures: `docs/ui-review/T-121/SO2.png` and `SO2.diff.png` (git-ignored, regenerate with the walk).

- **Header and offset.** The shared ui-kit `ScreenHeader` draws a plain centred title row. The reference draws a white top bar with a divider and a circled back control, so the built title sits about 17px higher and every line below it is shifted; most of the heat map is that one offset moving the text, not different layout. Not changed here: `ScreenHeader` is shared by every account screen.
- **Primary action.** The sticky action is the ui-kit `StickyFooter` (a fade, no white bar with a divider), and it is grey while a required field is empty. The reference draws it black and filled.
- **Fixed in this run.** The tiles were one column at 340px (`sm:` two-column only); they are two columns at every width, as drawn. The tile mark and tint are matched on the category code regardless of case (the stand-in publishes upper-case codes).
- **Categories come from the published Trade Standards.** The stand-in publishes Phones, Furniture, Appliances and Electronics at 72h, so four tiles show and every tile reads "72h inspection standard"; the reference draws Electronics (48h) and Fashion & Luxury (24h). The lead sentence still says 48 and 24 because it is the reference's copy. That sentence names figures the Trade Standards own, so it can disagree with the tiles. Stand-in data, not layout; flagged for the owner (see the report).
- **Only Electronics has a drawn mark and tint** here; the other three get the generic box.
