'use client';

import { ActionStack, Button, NoteBanner } from '@komtru/ui-kit';
import { Frame, TradeGate, tradeHref } from '../delivery/parts';

/**
 * SP-M22 (F-031): change the delivery address after funding, before shipment. The platform has no route that
 * changes an address once a trade is agreed, no seller confirmation for it and no courier-cost difference to show,
 * and those rules are not written down, so this is an honest stop and not a form that would send nothing.
 */
export function ChangeAddress({ id }: { id: string }): React.JSX.Element {
  return (
    <TradeGate id={id} title="Delivery address">
      {(trade) => (
        <Frame title="Delivery address" id={trade.id}>
          <NoteBanner title="Changing the address isn’t available yet">
            After a trade is agreed, the delivery address can’t be changed from the app. The item goes to the
            address on the agreed terms. If it must go somewhere else, agree it with the other party in the
            trade and keep the evidence of what you agreed.
          </NoteBanner>
          <ActionStack>
            <Button asChild variant="secondary">
              <a href={tradeHref(trade.id)}>Back to the trade</a>
            </Button>
          </ActionStack>
        </Frame>
      )}
    </TradeGate>
  );
}
