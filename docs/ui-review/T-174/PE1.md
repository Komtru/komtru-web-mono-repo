# PE1 — Hub Earnings (T-174)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 6892 — Park Agent / Hub Mode — Mobile Web · New Persona
- **Built:** http://localhost:3926/handovers
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 41,058 of 224,400 (18.30%)
- **Side by side:** `PE1.png` (reference · built · heat map) — **heat map:** `PE1.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- **C23, intended:** the reference draws "Hub Earnings": an "Available for withdrawal" balance, a Withdraw button, a per-parcel rate, a returns rate and a +₦ amount on every recent handover. None of it is built. No money is shown anywhere in this app, and nothing reads or pays an agent through Komtru. The screen is the **handover log**: counts for today, the last 7 days, the last 30 days and all time, and the latest releases, each with the time the server recorded. This is the largest part of the heat map (the whole balance block and the amount column).
- The reference's "Returns handled" and "Return handling" cells are not drawn: Park has no returns custody, and the second one is money.
- Titled "Handover log" (T-174's own name for it), not "Earnings". Recent rows read "KMT-88213 handed over" without a recipient's name: the agent's read model carries none, by design (§7.3).
- The list is paginated by a "Show older handovers" button the reference does not draw; the server pages it.
- The shell's hub header row (hub name, code, role, sign-out) and the back/title bar sit above the content, as on every screen in this app; the reference frame starts at its own title bar. Intended, shell-wide.
- **T-094 criterion 1, as read (backend, F-063):** "the cash handling fee shown on the ship/handover response" is delivered as `cashHandlingFee` on the buyer/seller **handover read** (the trade's park handover view) plus a standalone `GET /park/fees/cash-handling`. The **ship response itself is deliberately kept clean**: no fee key, because nothing in the ship step is paid or owed through Komtru, and a fee on a money-shaped response invites reading it as one. If the owner meant the literal ship response, that is a one-line addition, left for the owner to decide.
