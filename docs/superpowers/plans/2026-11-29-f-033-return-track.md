# F-033 — Resolution execution: the return track (T-199)

## What the documents decide

- **Q10 / design C13:** "replacement" and "refund with return" are **not** dispute outcomes. A return is
  recorded as the agreed note on a money outcome (`REFUND_BUYER_FULL`), with return shipping
  **self-arranged**. Q10's question was literally "real outcomes needing return logistics?"; the
  default is no.
- **M3 §6 / F-035:** a decision (or an agreed mediation offer) settles escrow **in its own
  transaction** — DISPUTE_SPLIT journal, the buyer refund row, `RESOLVE_DISPUTE` on the trade.
- **Q4:** a full refund returns the buyer protection fee. The owner's 2026-11-19 ruling (commission
  from the seller) means a full refund takes no commission.
- **MVP.md:** "a return can be self-arranged or go through a hub" (the hub half is F-036).

So on a refund-with-return the money moves **at agreement**, the item goes back by arrangement
between the parties, and Komtru records nothing about the parcel.

## What the reference draws that no document decides

RX-01–RX-09 draw a different model: escrow held until the seller confirms the return, a return
window that lapses (RX-09), a seller check that releases or pauses the refund (RX-06, RX-08), a
tracked Park or courier return with a Return Code (RX-02–RX-04, RX-18, RX-19). The reference itself
says "the return window length, who bears return shipping and fee treatment are design values".
Building that would change **when money moves** against Q10's documented default, and it needs
schema (a returns table, dispute or trade states, Park return custody from F-061/F-062) while the
migration slot is held elsewhere. It is not built; it is the owner question.

## Build (frontend only, no migration, no backend change)

1. `RETURN_AGREED_NOTE` moves to `src/trade/dispute/words.ts`, shared by Y1 (which sends it) and
   `isReturnAgreement(decision)` (which reads it).
2. **RX-01** — buyer, on `/trade/[id]/dispute/status` when the latest decision is a return
   agreement: "Return agreed — refund issued", the steps that are true (agreed, refund from the
   refund row, item back by arrangement), appeal when open. "Start return" → `/trade/[id]/return`.
3. **RX-02** — buyer, `/trade/[id]/return`: the two methods the reference offers, both disabled
   with the reason, and the self-arranged truth.
4. **RX-05** — seller, `/trade/[id]/return` (same URL, role-split as `DisputeScreen` is), and a
   "See the return" link on H2.
5. **RX-07** — buyer, `/trade/[id]/return/refund`: the dispute refund row (reason
   `DISPUTE_DECISION`), "released" only when `PROCESSED`, ledger amounts as sent.
6. **RX-03, RX-04, RX-06, RX-08, RX-09, RX-18, RX-19** — one honest placeholder,
   `/trade/[id]/return/<step>`: what the screen would do, why it is not available, the way back.
7. Every data screen answers loading, error, offline (via `TradeGate`/`DisputeGate`/`ReadFailed`),
   and "no return on this trade".
8. Visual-check stand-in: a `dispute-returned` scenario (mediated return agreement, a processed
   dispute refund) and `GET /v1/trades/:id/refunds`; walks for RX-01, RX-02, RX-05, RX-07.

## Tests (run by path only)

- `apps/web-app-ui/test/return-track.test.tsx` (new), `test/dispute.test.tsx` (changed lines).
- `tools/visual-check/test/standin.test.ts`, `walkthroughs.test.ts`.
