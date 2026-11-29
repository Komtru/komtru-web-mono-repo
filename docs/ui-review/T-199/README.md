# T-199 — Resolution execution: the return track (F-033)

Four of the eleven screens are drawn and scored; seven answer as honest placeholders. Scores are against the v2
reference at the 340px mobile frame, through the stand-in's `dispute-returned` scenario.

| Screen | Route                          | Differing pixels | State                                                         |
| ------ | ------------------------------ | ---------------- | ------------------------------------------------------------- |
| RX-01  | `/trade/<id>/dispute/status`   | 11.39%           | Built, buyer, when the case is a refund with return           |
| RX-02  | `/trade/<id>/return` (buyer)   | 9.56%            | Built: both methods shown unavailable, shipping self-arranged |
| RX-05  | `/trade/<id>/return` (seller)  | 15.35%           | Built                                                         |
| RX-07  | `/trade/<id>/return/refund`    | 14.71%           | Built, from the dispute refund row                            |
| RX-03  | `/trade/<id>/return/hand-over` | not scored       | Placeholder                                                   |
| RX-04  | `/trade/<id>/return/status`    | not scored       | Placeholder                                                   |
| RX-06  | `/trade/<id>/return/check`     | not scored       | Placeholder                                                   |
| RX-08  | `/trade/<id>/return/review`    | not scored       | Placeholder                                                   |
| RX-09  | `/trade/<id>/return/closed`    | not scored       | Placeholder                                                   |
| RX-18  | `/trade/<id>/return/receipt`   | not scored       | Placeholder (target, Park return custody F-036, not built)    |
| RX-19  | `/trade/<id>/return/courier`   | not scored       | Placeholder (no courier return booking exists)                |

## Why most of Track A is a placeholder

The reference draws a tracked return that holds the refund until the seller checks the item. What is written down is
different: Q10 (design §12, conflict C13) records "refund with return" as the agreed note on a full refund with
return shipping self-arranged, and F-035 settles that refund in the agreement's own transaction (M3 §6). The
reference itself leaves "the return window length, who bears return shipping and fee treatment" to category policy,
which does not exist. Building the tracked return would change when money moves, against the documented default,
and needs schema (a return record, its states, Park return custody). It is an owner question, not a screen gap.

A return is recognised by Y1's agreed note (`RETURN_AGREED_NOTE` in `src/trade/dispute/words.ts`), because the
decision has no structured return marker. That needs a column, so a migration.

## Placeholders

Each placeholder says what the step would do, that Komtru doesn't track returns yet, and links back to the return.
Nothing links to them from the built screens; they exist so a later notification or the F-036 hub flow has an address
to land on. They are not compared: a placeholder against a full reference frame is not a measurement.
