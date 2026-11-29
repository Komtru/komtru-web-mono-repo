# F-031 lifecycle exceptions: plan

No migration (slot 0061 is held elsewhere) and no backend change: every screen is wired to a route that exists, or is an honest placeholder.

| Screen                       | Backend that exists                                                | Built as                                                                                                    |
| ---------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| WD-01 withdrawal recorded    | `POST /trades/:id/cancel` (optional reason), `GET .../activity`    | Result screen after a party withdraws a proposal or invitation, and the closed screen of a withdrawn one    |
| IE-03 inspection update      | `POST /trades/:id/inspection-extension/:requestId/accept\|decline` | Seller's decision form replaces the two bare buttons of BEI2. No response note: the routes take none.       |
| SP-M20 scan a Trade Code     | `GET /trades/by-code/:code`                                        | Camera scan with `BarcodeDetector`, falls back to typing the code                                           |
| SP-M21 trade history         | `GET /trades?state=`                                               | `/trades/history`: closed trades, filter by outcome, search over the trades loaded. Export links statements |
| SP-M22 change delivery addr. | none (no route changes a delivery address after funding)           | Placeholder that says so                                                                                    |
| SP-M24 notifications         | `GET /notifications`, `POST /notifications/:id/mark-read`          | `/alerts`: the feed, category filter, mark read one by one and "Mark all read" over the loaded unread rows  |

Order: api-client notifications (test first), then each screen test first, then visual check, build check, review.
