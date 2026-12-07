'use client';

// `/trade/:id/return` — RX-02 "Send It Back" for the buyer and RX-05 "Return Incoming" for the seller. One address
// for both, as the reference draws it; which one a person gets is decided by their side of the trade, never by the
// URL (the same rule as `DisputeScreen`).
//
// What is NOT here, on purpose. The reference's Track A tracks the parcel (a Park hub drop-off or a courier pickup,
// a Return Code, a 48-hour seller check that releases or pauses the refund). The platform has none of that: Q10
// records a return as the agreed note on a full refund with return shipping self-arranged, and F-035 issued the
// refund when the parties agreed. So the two methods are shown as the reference lists them, unavailable and saying
// why, and nothing on either screen claims the money is waiting on the parcel.
//
// DESKTOP AND TABLET (F-070, DX-27 / TX-16). The reference gives the buyer's return a two-column desktop: progress,
// custody and financial state on the left, the hub's "Return receipt" — the code, where it was handed in, the time,
// the seal — in the rail. Every one of those is a custody fact Komtru does not record, and the financial state it
// draws ("₦X · after the seller's check") is the money rule the platform does not run. So the buyer's screen takes
// the wider column and leaves the rail out rather than fill it with a receipt nobody issued. The seller's screen
// has what the reference's rail is for — where the parcel is — and moves that beside the case.
import type { DisputeDecision, DisputeDetail, TradeView } from '@komtru/api-client';
import { useTradeDispute } from '@komtru/api-client/react';
import {
  ActionStack,
  Button,
  NoteBanner,
  OptionCard,
  SectionLabel,
  TermList,
  TermRow,
  TradeRow,
} from '@komtru/ui-kit';
import { Frame, LoadingFrame, ReadFailed, Refusal, TradeGate } from '../delivery/parts';
import { naira, partyName } from '../format';
import { DisputeGate } from '../dispute/parts';
import { CaseRail, RailBlock } from '../dispute/rail';
import { disputeStatusHref, returnRefundHref, tradeHref } from '../dispute/routes';
import { reasonLabel, returnDecision } from '../dispute/words';
import { NOT_TRACKED } from './words';

const NO_RETURN = 'There is no return on this trade.';

export function ReturnScreen({ id }: { id: string }): React.JSX.Element {
  return (
    <ReturnGate id={id} title="Return">
      {(trade, dispute, decision) =>
        trade.yourRole === 'SELLER' ? (
          <ReturnIncoming id={id} trade={trade} dispute={dispute} decision={decision} />
        ) : (
          <SendItBack id={id} trade={trade} />
        )
      }
    </ReturnGate>
  );
}

/**
 * Reads the trade, its case and the decision in force, and hands them on only when that decision is a return.
 * Every state is answered: loading, offline or failed reads, no case, and a case that was not a return.
 */
export function ReturnGate({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: (trade: TradeView, dispute: DisputeDetail, decision: DisputeDecision) => React.ReactNode;
}): React.JSX.Element {
  return (
    <TradeGate id={id} title={title} wide>
      {(trade) => <CaseFor id={id} title={title} trade={trade} render={children} />}
    </TradeGate>
  );
}

function CaseFor({
  id,
  title,
  trade,
  render,
}: {
  id: string;
  title: string;
  trade: TradeView;
  render: (trade: TradeView, dispute: DisputeDetail, decision: DisputeDecision) => React.ReactNode;
}): React.JSX.Element {
  const open = useTradeDispute(id);
  if (open.isPending) {
    // The trade is already read here, so the side is known: the seller's screen puts the parcel's
    // travel in a rail beside the case, and the buyer's takes the wider column with no rail at all.
    return <LoadingFrame title={title} id={id} label="Loading the case" rail={trade.yourRole === 'SELLER'} />;
  }
  if (open.isError) {
    return (
      <Frame title={title} id={id} wide>
        <ReadFailed error={open.error} noun="this case" onRetry={() => void open.refetch()} />
      </Frame>
    );
  }
  if (open.data === null) return <Refusal id={id} title={title} why={NO_RETURN} wide />;
  return (
    <DisputeGate id={id} disputeId={open.data.id} title={title} wide>
      {(dispute) => {
        const decision = returnDecision(dispute);
        return decision === undefined ? (
          <Refusal id={id} title={title} why={NO_RETURN} wide />
        ) : (
          render(trade, dispute, decision)
        );
      }}
    </DisputeGate>
  );
}

const otherParty = (trade: TradeView, fallback: string): string =>
  trade.counterparty === undefined || trade.counterparty === null ? fallback : partyName(trade.counterparty);

/** RX-02. The method choice the reference draws, with neither method available, and the truth about shipping. */
function SendItBack({ id, trade }: { id: string; trade: TradeView }): React.JSX.Element {
  const seller = otherParty(trade, 'the seller');
  return (
    <Frame title="Send It Back" id={id} wide>
      <NoteBanner title="Return shipping is arranged between you">
        {`Send the item back to ${seller} the way you agree between you. ${NOT_TRACKED}`}
      </NoteBanner>

      <fieldset className="mb-[18px] border-0 p-0">
        <legend className="contents">
          <SectionLabel as="p">How will you send it back?</SectionLabel>
        </legend>
        <div className="flex flex-col gap-[8px]">
          <OptionCard
            name="return-method"
            value="PARK_HUB"
            checked={false}
            disabled
            onChange={() => undefined}
            description="Park hub returns aren’t available yet"
          >
            Drop at a Park Hub
          </OptionCard>
          <OptionCard
            name="return-method"
            value="COURIER"
            checked={false}
            disabled
            onChange={() => undefined}
            description="Courier pickup for returns isn’t available yet"
          >
            Courier pickup
          </OptionCard>
        </div>
      </fieldset>

      <p className="mb-[14px] text-[11.5px] leading-[1.6] text-trust-gray">
        Your refund began when you agreed, so nothing here waits on the parcel. Keep a record of how and when
        you sent it.
      </p>

      <ActionStack className="md:flex-row md:justify-end">
        <Button asChild className="md:w-auto! md:px-[22px]">
          <a href={returnRefundHref(id)}>See your refund</a>
        </Button>
        <Button asChild variant="ghost" className="md:w-auto! md:px-[22px]">
          <a href={disputeStatusHref(id)}>Back to the case</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

/** RX-05. The seller's heads-up: why it is coming back and how. No held payout, no check that releases anything. */
function ReturnIncoming({
  id,
  trade,
  dispute,
  decision,
}: {
  id: string;
  trade: TradeView;
  dispute: DisputeDetail;
  decision: DisputeDecision;
}): React.JSX.Element {
  const buyer = otherParty(trade, 'The buyer');

  /* The rail: where the parcel is. DX-28 puts the record the seller compares against beside the thing they are
     doing, and on this screen the only such record the platform holds is how the item is travelling — which is to
     say, by arrangement. The case itself (why it is coming back, and what was agreed) stays in the column, because
     that is what the screen is about. */
  const rail = (
    <CaseRail>
      <RailBlock title="How it’s travelling">
        <p className="mb-[14px] text-[12.5px] leading-[1.5] text-slate">
          {`Arranged between you and ${buyer}. ${NOT_TRACKED}`}
        </p>
      </RailBlock>
    </CaseRail>
  );

  return (
    <Frame
      title={`Return · ${trade.tradeCode}`}
      id={id}
      wide
      aside={rail}
      asideLabel="How the return is travelling"
    >
      <NoteBanner title="The item is coming back">
        {`You and ${buyer} agreed a full refund with the item returned to you. The refund began when you agreed.`}
      </NoteBanner>

      <TradeRow
        amount={naira(dispute.totalEscrowMinor)}
        status={{ tone: 'resolved', label: 'Resolved' }}
        sub={buyer}
      />

      <SectionLabel>Why it’s coming back</SectionLabel>
      <TermList aria-label="Why it’s coming back">
        <TermRow label="Issue">{reasonLabel(dispute.category)}</TermRow>
        <TermRow label="Agreed">{decision.agreedNote ?? ''}</TermRow>
      </TermList>

      <ActionStack className="md:flex-row md:justify-end">
        <Button asChild className="md:w-auto! md:px-[22px]">
          <a href={disputeStatusHref(id)}>Back to the case</a>
        </Button>
        <Button asChild variant="secondary" className="md:w-auto! md:px-[22px]">
          <a href={tradeHref(id)}>Back to the trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}
