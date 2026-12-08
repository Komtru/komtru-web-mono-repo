'use client';

import type { ParkHandover, TradeView } from '@komtru/api-client';
import { useInspection, useParkHandover } from '@komtru/api-client/react';
import {
  ActionStack,
  Button,
  CodeCard,
  InfoCard,
  InfoRow,
  NoteBanner,
  SectionLabel,
  Skeleton,
  WarnBanner,
} from '@komtru/ui-kit';
import { addressLine, hoursLabel } from '../format';
import { trackHref } from '../workspace-state';
import { Panel } from '../workspace/layout';
import { useViewport } from '../workspace/viewport';
import { Frame, Refusal, SubReadFailed, TradeGate, tradeHref } from './parts';

const TITLE = 'Delivery Details';
const ON_THE_WAY = ['FUNDED', 'SHIPPED', 'UNCONFIRMED_DELIVERY'];

/**
 * CWT-S11, and AB2 for a trade going through Park (F-062).
 *
 * Which one shows is the platform's answer, not a choice here: a trade with a Park parcel has a handover read,
 * and then this screen is the hub and the reader's own PIN. Everything else is the self-arranged path — the
 * seller arranges delivery to the buyer's address and the buyer confirms receipt on the trade.
 */
export function Pickup({ id }: { id: string }): React.JSX.Element {
  return (
    <TradeGate id={id} title={TITLE}>
      {(trade) => <Details trade={trade} />}
    </TradeGate>
  );
}

function Details({ trade }: { trade: TradeView }): React.JSX.Element {
  const listening = ON_THE_WAY.includes(trade.status) && trade.status !== 'FUNDED';
  const inspection = useInspection(trade.id, listening);
  // 404 is the answer for a trade that is not going through Park, so an error here is "no parcel" and not a
  // failure worth showing. The query does not retry.
  const park = useParkHandover(trade.id, ON_THE_WAY.includes(trade.status));
  if (!ON_THE_WAY.includes(trade.status)) {
    return (
      <Refusal
        id={trade.id}
        title={TITLE}
        why={
          trade.status === 'INSPECTION'
            ? 'This item has been received. Its inspection time is running on the trade.'
            : 'There are no delivery details to show for this trade yet.'
        }
      />
    );
  }
  const buyer = trade.yourRole === 'BUYER';
  if (park.isPending && ON_THE_WAY.includes(trade.status)) {
    return (
      <Frame title={TITLE} id={trade.id}>
        <Skeleton width="full" lines={3} />
      </Frame>
    );
  }
  if (park.data !== undefined) {
    return <ParkPickup trade={trade} handover={park.data} buyer={buyer} />;
  }
  const to = trade.terms?.deliveryAddress;
  const record = inspection.data?.deliveryEvidence.selfArranged;
  return (
    <Frame title={TITLE} id={trade.id}>
      <p className="mb-[14px] text-[12.5px] leading-[1.6] text-slate">
        {buyer
          ? 'The seller is arranging this delivery to your address. There is no release PIN: confirm on the trade once the item is in your hands.'
          : 'You are arranging this delivery to the buyer’s address. The buyer confirms on the trade once the item is in their hands.'}
      </p>
      {listening && inspection.isPending ? (
        <Skeleton width="full" lines={2} />
      ) : (
        <InfoCard aria-label="Delivery details">
          {to !== undefined && to !== null && (
            <InfoRow title={buyer ? 'Delivery to you' : 'Delivery to the buyer'} detail={addressLine(to)} />
          )}
          <InfoRow
            title="Arranged by the seller"
            detail={
              record === undefined || record === null
                ? trade.status === 'FUNDED'
                  ? 'Not handed over yet'
                  : 'Waybill not available'
                : `Waybill ${record.waybillNumber}`
            }
          />
        </InfoCard>
      )}
      {listening && inspection.isError && (
        <SubReadFailed noun="the shipment details" onRetry={() => void inspection.refetch()} />
      )}
      {buyer && trade.terms !== null && (
        <p className="mb-[14px] text-[11.5px] leading-[1.6] text-trust-gray">
          Your {hoursLabel(trade.terms.inspectionWindowHours)} of inspection time starts when you confirm you
          have the item.
        </p>
      )}
      <ActionStack>
        <Button asChild>
          <a href={tradeHref(trade.id)}>Back to trade</a>
        </Button>
        <Button asChild variant="secondary">
          <a href={trackHref(trade.id)}>Track the delivery</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

/** Where the parcel is, in the words the party reading it needs. */
const PARCEL_WORDS: Record<string, string> = {
  AWAITING_SOURCE_DROPOFF: 'Waiting for the seller to drop it at the hub',
  AT_SOURCE_HUB: 'In the hub’s custody',
  IN_TRANSIT: 'On its way to the collection hub',
  AT_DESTINATION_HUB: 'At the collection hub, ready for you',
  RELEASED: 'Handed over',
  EXCEPTION: 'On hold while Komtru looks into it',
};

/** The hub to go to, as both parties are shown it: the address and the hours, and nobody's name (C23, §7.3). */
function HubCard({ hub, title }: { hub: ParkHandover['collectionHub']; title: string }): React.JSX.Element {
  return (
    <InfoCard aria-label={title}>
      <InfoRow
        title={hub.name}
        detail={hub.landmark === null ? hub.addressLine : `${hub.addressLine} · ${hub.landmark}`}
      />
      {hub.operatingHours !== null && <InfoRow title="Open" detail={hub.operatingHours} />}
      <InfoRow title="Hub code" detail={hub.code} />
    </InfoCard>
  );
}

/**
 * AB2 for the buyer, and the seller's own drop-off leg of the same trade.
 *
 * The PIN shown is the reader's own: the platform decides the leg from who is asking, and this screen cannot
 * ask for the other party's. It is shown only while it is still usable — once it has been used, or locked by
 * three wrong attempts, there is nothing to present and the screen says so instead.
 *
 * No money: the cash handling fee the agent collects is not in this read and not drawn here (C23). T-094 owns
 * telling the buyer about it.
 */
function ParkPickup({
  trade,
  handover,
  buyer,
}: {
  trade: TradeView;
  handover: ParkHandover;
  buyer: boolean;
}): React.JSX.Element {
  const pickup = handover.leg === 'PICKUP';
  const hub = pickup ? handover.collectionHub : handover.dropoffHub;
  const showPin = handover.pin !== null && !handover.pinVerified && !handover.pinLocked;
  const ready =
    handover.status === 'AT_DESTINATION_HUB' || (handover.sameHub && handover.status === 'AT_SOURCE_HUB');
  const wide = useViewport() !== 'mobile';
  const intro = (
    <p className="mb-[14px] text-[12.5px] leading-[1.6] text-slate">
      {pickup
        ? `You collect this item from a Park hub, not a doorstep delivery. Show your PIN to the agent at ${hub.name} — it is the only thing that unlocks your parcel.`
        : `Take the item to ${hub.name} and give the agent your drop-off PIN. Custody — and the buyer's protection — starts the moment they log it in.`}
    </p>
  );
  const pin = (
    <>
      {showPin ? (
        <CodeCard label={pickup ? 'Your pickup PIN' : 'Your drop-off PIN'} code={handover.pin as string} />
      ) : handover.pinLocked ? (
        <WarnBanner title="This PIN is locked">
          Three wrong attempts were made at the hub, so the parcel stays there and Komtru is looking into it.
          Nothing has been released.
        </WarnBanner>
      ) : (
        <NoteBanner title="This PIN has been used">
          {pickup
            ? 'The parcel has been handed over against this PIN.'
            : 'The hub has logged the item in against this PIN.'}
        </NoteBanner>
      )}
      {showPin && (
        <p className="mb-[14px] text-[11.5px] leading-[1.6] text-trust-gray">
          Only share this in person, at the hub — never over the phone, and never with anyone who calls or
          messages asking for it.
        </p>
      )}
    </>
  );
  const hubCard = (
    <>
      <SectionLabel>{pickup ? 'Collect from' : 'Drop off at'}</SectionLabel>
      <HubCard hub={hub} title={pickup ? 'Collection hub' : 'Drop-off hub'} />
    </>
  );
  const where = (
    <InfoCard aria-label="Where the parcel is">
      <InfoRow
        title={PARCEL_WORDS[handover.status] ?? 'With Park'}
        {...(ready && pickup ? { detail: 'Bring your PIN and collect it at any time the hub is open.' } : {})}
      />
    </InfoCard>
  );
  const inspectionNote =
    buyer && trade.terms !== null ? (
      <p className="mb-[14px] text-[11.5px] leading-[1.6] text-trust-gray">
        Your {hoursLabel(trade.terms.inspectionWindowHours)} of inspection time starts when the agent hands
        the parcel over, so you have time to collect it first.
      </p>
    ) : null;
  const actions = (
    <ActionStack>
      <Button asChild>
        <a href={tradeHref(trade.id)}>Back to trade</a>
      </Button>
      <Button asChild variant="secondary">
        <a href={trackHref(trade.id)}>Track the delivery</a>
      </Button>
    </ActionStack>
  );
  if (!wide) {
    return (
      <Frame title={TITLE} id={trade.id}>
        {intro}
        {pin}
        {hubCard}
        {where}
        {inspectionNote}
        {actions}
      </Frame>
    );
  }
  // DX-22: the PIN and the place to go in one column, where the parcel is and what to check beside it. The reference
  // also draws an inspection clock that "starts automatically 12 hours after arrival", which is not what the
  // platform does (the window opens when the agent hands the parcel over, as the note below says), so it is left out.
  return (
    <Frame
      title={TITLE}
      id={trade.id}
      wide
      aside={
        <>
          {where}
          {pickup && (
            <Panel title="Before you collect" className="mb-[14px]">
              <ul className="m-0 list-disc pl-[18px] text-[12.5px] leading-[1.7]">
                <li>Check the seal on the parcel is intact</li>
                <li>Check the parcel matches the waybill</li>
                <li>Open it with the agent present</li>
              </ul>
            </Panel>
          )}
          {inspectionNote}
        </>
      }
      asideLabel="Where the parcel is and what to check"
    >
      {intro}
      {pin}
      {hubCard}
      {actions}
    </Frame>
  );
}
