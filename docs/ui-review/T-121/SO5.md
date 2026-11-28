# SO5 — Your Shop Is Live (T-121)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 5500 — Become a Seller — Mobile Web · Complete Flow
- **Built:** http://localhost:3941/account/verification/merchant/verified
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 30,962 of 224,400 (13.80%)
- **Side by side:** `SO5.png` (reference · built · heat map) — **heat map:** `SO5.diff.png`

## Deviations

- **Reframed from "Your shop is live" to the approved outcome.** Owner correction (2026-11-19): nothing goes live. The account gains merchant status, so the heading is "You're a verified merchant".
- **Reference wording overridden: "Individual seller, upgradeable to Verified Merchant once your CAC clears".** That line describes the state before approval, and "individual seller" is the become-a-seller model. The copy names the status the account now holds: "{category} · Verified Merchant".
- **Reference's landing overridden: "lands directly on My Shop".** The screen is reached from the verification tab once the application is approved ("See your merchant status"), inside the account frame, not the Shop tab.
- **Shown only after approval.** Before it, the screen says the business is not a merchant yet and links to the verification tab, where the status is.
- **Primary action is "Start selling".** The reference's "Create your first listing" needs listings, which are F-041 and deferred. It links to Start a Trade on the sell side (`/trade/new?side=sell`) until then.
- **Body adds that buyers see the badge on the Trust Passport.** The reference's Trust Passport line (M2) is the source; the line is kept short.
- **StatusHero** carries the success mark and the heading.

**Stand-in run, 2026-11-28 (`pnpm visual-check --screen SO5 --walk`, seller, application approved).** Rendered with no error or empty state; the platform stand-in served every route it called. Captures: `docs/ui-review/T-121/SO5.png` and `SO5.diff.png` (git-ignored, regenerate with the walk).

- **Shell.** The built screen sits in the account frame with the Komtru top bar, the Buy/Sell switch and the buyer tab bar (Home, Trades, Messages, Account). The reference is the Sell side of the app with the seller tabs and no top bar. Not changed: it is the app shell, as on M2 and BVR1.
- **Heading sits lower** (about 50px) because of that shell; the hero, copy length and the single black action match the reference's structure.
- **Action is "Start selling"**, not "Create your first listing" (see above). An earlier version of this record said "Go to your shop"; that was out of date.
- **Category line** reads "Electronics · Verified Merchant" from the fixture application.
