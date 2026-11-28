# Customer-6 — My Trust Passport (T-114)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 4109 — Customer (Buyer) — Mobile Web
- **Built:** http://localhost:4151/account/trust-history
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 32,933 of 224,400 (14.68%)
- **Side by side:** `Customer-6.png` (reference · built · heat map) — **heat map:** `Customer-6.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- **URL:** the reference draws `app.komtru.com/passport`; `/passport` is the public passport host's prefix (D8), so this screen is the Account row that already existed, "Trust history", at `/account/trust-history`. The screen is headed "My Trust Passport".
- **Header:** the reference shows the Komtru wordmark and a bell (the app shell's top bar); this check starts at the screen's own content (`--content main`), so the heading "My Trust Passport" is drawn in its place.
- **Hero:** "Verified Buyer · Member since 2024" becomes "Member since 2024" with a "Verified Identity" chip, because the platform knows the verification level and not a buyer or seller role. The QR icon is not drawn (no QR share exists). Numbers are the persona's own, from the platform.
- **Badges:** only checks that were run; "98% On-Time" and "Fast Responder" are not drawn (no on-time or response-time measure exists).
- **Added:** the reviews you have received, with paging, and a prompt to choose a username when there is no link to share.
- **Share** copies the link (`passport.komtru.com/<username>`); it does not open a share sheet.
- **Bottom tab bar** is the real shell's (a floating "+" for Start Trade); the reference draws five plain tabs. Not this screen's.
