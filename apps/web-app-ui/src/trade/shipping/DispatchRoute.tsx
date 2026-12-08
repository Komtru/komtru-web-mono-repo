'use client';

import { ShipOrder } from './ShipOrder';

/**
 * `/trade/[id]/dispatch`. The ship screen, at every width.
 *
 * It used to draw the phone's own dispatch step (CWT-S08) below 768px and `ShipOrder` above it, and that one
 * branch is what hid two shipped features from every seller on a phone. `shipHref` — the only link anywhere
 * that means "seller, ship this" — lands here; `/trade/[id]/ship` draws the chooser perfectly well at 390px
 * and nothing in the app ever linked to it. So a phone seller reached a screen hard-coded to
 * "Delivery: Arranged by you" whose one action was the waybill form, and could not choose a Park hub (F-062)
 * or a logistics company (F-066) at all. Both had passed their own checks, because both checks widened the
 * window to reach the chooser — which is not a thing a seller can do.
 *
 * `ShipOrder` already lays itself out for all three tiers and gates on the trade's status the same way the
 * dispatch step did, so nothing is lost by dropping the branch: `ShipMethodChoice` was written for mobile web
 * in the first place, and the handover checklist it drew is now drawn on the phone too.
 */
export function DispatchRoute({ id }: { id: string }): React.JSX.Element {
  return <ShipOrder id={id} />;
}
