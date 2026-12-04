# SR2 — Respond to a Review (T-127)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 7667 — Leave a Review — Mobile Web
- **Built:** http://localhost:3933/trade/0190b0a0-0000-7000-8000-000000000516/review/respond
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 34,816 of 224,400 (15.52%)
- **Side by side:** `SR2.png` (reference · built · heat map) — **heat map:** `SR2.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- **The review being answered carries its stars.** The reference draws the name, the age and the words, with
  no rating. A response is a response to a rating, and the Trust Passport shows the two together, so the
  stars are drawn here too. Intended.
- **"Your public response" is the field's own label, at the field's weight.** The reference writes it as a
  `.scr-label` (11px, uppercase) above the box; it is drawn once here, by `TextArea`, so the box has exactly
  one label and the screen reader reads exactly one. The size and case differ from the reference's.
- **"your Trust Passport" is a link, twice.** The reference sets both mentions as plain text. A screen that
  names the page a thing will appear on and then leaves the reader to find it is sending them hunting, so
  both go to `/account/trust-history` — the signed-in own-passport page, not the public slug URL. The
  underline is a pixel difference the figure above does not include: it was recorded before the links went
  in, and the next `pnpm visual-check` run will restate it.
- **The note says one response and no change, not "can't be edited after 24 hours".** The one-response rule is
  the platform's (`rating_responses`' primary key is the rating), and there is no edit route. As AC5.
- **The tab bar is the consumer one.** The reference draws SR2 inside a merchant section (Shop / Orders /
  Listings). This screen is reached from a trade, so it sits under the trade shell. Intended; if the owner
  wants it in the seller's own section too, that is a second entry point, not a different screen.

### Shared by all three screens

- **The sticky footer is in the flow, and the tab bar is real.** The reference pins `.btn-sticky` over a
  drawn-on tab bar; inside the app shell the tab bar is a real element, so the actions are `ActionStack` in
  the flow of the page. Intended, and the ui-kit decision behind it is in `primitives/ActionStack.tsx`.
- **A second action, "Back to the trade" / "Not now".** The reference draws only the primary. Added because
  the screen is reached from the trade and a person must be able to leave without posting. Intended.
- **The primary is disabled until there is something to post.** The reference draws it filled, with a choice
  already made. The platform refuses an empty rating and an empty response, so the control says so before it
  is pressed rather than after. Intended.
- **The character helper under the box.** Not in the reference. The platform caps a comment and a response at
  500 characters, and a person who types past that would otherwise find out when the post is refused.
  Intended.
- **Fixture names and dates differ from the reference's** (Ada Okafor / Tunde Bello / "23 Nov" against the
  reference's own copy). Stand-in data, not a deviation.
