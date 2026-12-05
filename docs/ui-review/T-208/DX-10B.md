# DX-10B — Complete a trade — item & delivery (seller) (T-208)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 8258 — Desktop · 04 · Propose & agree
- **Built:** http://localhost:3913/trade/new?side=sell
- **Frame:** desktop, 1040px reference frame; compared at 1040 × 1405
- **Differing pixels:** 61,958 of 1,461,200 (4.24%)
- **Side by side:** `DX-10B.png` (reference · built · heat map) — **heat map:** `DX-10B.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

**95.76% of pixels match — but the score is not a verdict on this screen.** Read the deviations first.

- **Blocked — the shot is stage 1, not the seller's "Complete the details" stage.** DX-10B is the
  seller completing a buyer's request: the "Trade assembly" rail, "Item specification — Electronics"
  (brand, model, storage, colour, IMEI, condition, the photo grid), "Delivery to Park" with the
  delivery charge and promise, and the "Live contract preview" with "Total due on funding
  ₦461,280.00". The capture is `/trade/new?side=sell` stage 1, "Who are you trading with?", because
  the wizard cannot be advanced without `POST /trades/preview`, which the stand-in does not serve.
- **The reference's screen is not the create wizard at all** — it is a seller answering an existing
  request (`CompleteRequest`), which has its own trade id and so its own URL. The harness has no
  registered walk for it; a buyer-requested trade awaiting the seller's specification is not in the
  stand-in's fixtures. **Not done.**
- **Same harness gap as DX-10 and DX-11.** Scoring any of the three needs the two writes added to the
  stand-in, and DX-10B additionally needs a fixture trade in the "seller must complete the
  specification" state.
