# PH1 — Register a Park Hub (T-130)

- **Reference:** `docs/design-reference/Komtru — UI Living Master v2.html` line 6966 — Park Hub Registration & Onboarding — Mobile Web · Complete Flow
- **Built:** http://localhost:3933/hub/register
- **Frame:** mobile, 340px reference frame; compared at 340 × 660
- **Differing pixels:** 21,206 of 224,400 (9.45%)
- **Side by side:** `PH1.png` (reference · built · heat map) — **heat map:** `PH1.diff.png`

## Deviations

<!-- One line per deviation the heat map shows: what differs, where, and whether it is intended.
     Everything below this comment survives the next run; everything above it is regenerated. -->

- The reference draws a motor-park picker card ("God is Good Motors", "Change park affiliation"). Parks are not a catalogue yet, so the park is a typed `Motor park` field. Intended; the picker waits on a parks catalogue.
- The reference shows only terminal name, address and phone. State and city are added because the platform needs them to place the hub (a city is serviceable only with an active, open hub). Intended.
- Added after review: a city missing from the catalog goes through the city-request flow ("My city isn't listed", the same control as the address form), never free text; the city is still chosen from the list. This was not in the first deviation list.
- The reference header is a round back button with `1 / 5` at its right. The shared `ScreenHeader` draws a plain back control with the count below the title, as the merchant flow does. Intended (shared component).
- Fields run below the fold at 340 x 660, so the sticky footer covers the lower ones in the shot; they scroll above it on a device.

Built against a stand-in with a scratch Park application route (the shared stand-in has none); see `README.md` in this folder.
