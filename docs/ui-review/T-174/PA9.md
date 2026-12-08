# PA9 — Hub & Agent Profile (T-174)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 10006 — Park Agent / Hub — TrustOps-owned onboarding, activation & lifecycle
- **Built:** http://localhost:3926/hub
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 8,779 of 224,400 (3.91%)
- **Side by side:** `PA9.png` (reference · built · heat map) — **heat map:** `PA9.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- **C23, intended:** the "Payout account" row (GTBank •••• 5567) is dropped. No money is paid to a hub through Komtru and the app holds no account number.
- No agent name or avatar and no operator name ("Chidi O.", "God is Good Motors"): `GET /park/agent/me` carries neither, and the screen does not invent them. The profile card names the role ("Primary Park Agent") and what the agent may do, from the assignment flags.
- "Authorization" reads "Approved by TrustOps" with a Valid chip while the hub is ACTIVE; the reference's "reviewed Sep 26" date is not in any contract this app reads.
- "+ Add staff" shows only when the assignment has `canAddStaff`, with the reference's own caveat. **It is not a button**: there is no staff-invite endpoint to call (the invitation lifecycle is TrustOps's), so it is a statement of what the agent may start, not a control. Unmet: staff invitation itself.
- A "Hub tools" group of links (handover log, scan, hours, statement, count) that the reference does not draw on this screen: this is where the rest of F-063's screens are reached from.
- The shell's hub header row (hub name, code, role, sign-out) and the back/title bar sit above the content, as on every screen in this app; the reference frame starts at its own title bar. Intended, shell-wide.
