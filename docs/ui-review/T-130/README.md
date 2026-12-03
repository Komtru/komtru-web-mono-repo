# T-130 visual check

Eight screens were compared at 340 x 660: PH1 to PH6, PA7 and PA8. Each was built with `next build`, served with `next start`, signed in as the `buyer` persona by the seeder, and compared with `pnpm visual-check --screen <id> --url <url>`.

The shared stand-in serves no Park application route and has no walk for these screens. Rather than edit `tools/visual-check` (outside this ticket's files), a scratch proxy in front of the stand-in answered `GET /v1/park/applications/me` with a fixed application for each screen and forwarded everything else. A follow-up should add a `park` scenario to the stand-in and walks for these screens.

| Screen | Application the screen was drawn from      | Differing pixels |
| ------ | ------------------------------------------ | ---------------- |
| PH1    | none                                       | 9.45%            |
| PH2    | draft, hub details complete                | 13.32%           |
| PH3    | draft, identity document added             | 12.91%           |
| PH4    | complete draft                             | 13.85%           |
| PH5    | complete draft                             | 14.03%           |
| PH6    | in review                                  | 9.52%            |
| PA7    | in review                                  | 4.82%            |
| PA8    | changes requested (authorization evidence) | 15.27%           |

Most of each score is text and the shared header drawn a few pixels apart; the deviations list the differences of substance. Not checked: tablet and desktop widths, the loading and error states, an approved or rejected PA7, and every write (the stand-in answers writes with 404).
