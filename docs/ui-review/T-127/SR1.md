# SR1 — Rate This Buyer (T-127)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 7635 — Leave a Review — Mobile Web
- **Built:** http://localhost:3933/trade/0190b0a0-0000-7000-8000-000000000516/review
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 35,698 of 224,400 (15.91%)
- **Side by side:** `SR1.png` (reference · built · heat map) — **heat map:** `SR1.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- **The rating choice is five stars, not three words.** Same as AC5, same reason, same owner's call.
- **"What specifically went well?" and its three tags are not built.** The reference offers Paid promptly /
  Clear communication / Responsive to questions. `POST /trades/:id/rate` takes `stars` and one free-text
  `comment` and has no field for tags, so storing them would need a migration and a backend change that T-127
  says not to make. **Parked for the owner**: the tags need a column and a contract before a screen can
  collect them; silently folding them into the comment would put words in the seller's mouth.
- **The banner names the counterparty and the item.** As AC5.
- **The note under the box says the post can't be changed.** As AC5.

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
