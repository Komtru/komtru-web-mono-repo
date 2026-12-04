# AC5 — Leave a Review (T-127)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 7606 — Leave a Review — Mobile Web
- **Built:** http://localhost:3933/trade/0190b0a0-0000-7000-8000-000000000506/review
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 31,924 of 224,400 (14.23%)
- **Side by side:** `AC5.png` (reference · built · heat map) — **heat map:** `AC5.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- **The rating choice is five stars, not three words.** The reference offers Positive / Mixed / Negative; the
  platform records 1–5 stars (`POST /trades/:id/rate`, `stars` 1..5) and the Trust Passport already draws
  ratings as stars (F-016, shipped). Three buttons would have to invent a mapping onto five, and a "Mixed"
  that stored 3 would read back as ★★★☆☆ beside other people's real 4s. **The owner's call**: either the
  reference's three options win and the backend's scale changes, or this does.
- **The banner names the counterparty and the item, not a delivery date.** The reference writes "delivered
  Aug 6"; the rating read carries no delivery date and the screen does not go looking for one. Intended, and
  the owner may want the date added.
- **The note under the box says the post can't be changed, not "can't be edited after 24 hours".** There is no
  edit at all: the platform has no update route for a rating, and a 24-hour grace would be a product rule
  nobody has decided. The sentence also carries the window, which the platform names (`windowClosesAt`).
  **Flagged for the owner**: the reference promises an edit window the platform does not have.
- **The textarea is empty.** The reference pre-fills it to show the shape of an answer. A state, not a
  deviation.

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
