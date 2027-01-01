'use client';

// Seller-7 — "Dispute Notice". Constitutional Principle VIII: neutral, not accusatory.
//
// The buyer's words are quoted, attributed and kept apart from the platform's own voice. The
// screen never editorialises about them and never takes a side; what it says in its own voice is
// that responding is the seller's turn, and that the money is safe either way.
//
// At width (F-070) the second of those two moves into the rail its siblings use: the case the
// buyer opened stays the whole of the main column, and "where the money stands" sits beside it.
// It is the only rail this screen can honestly carry — the case timeline the other desktop
// screens show is written in the voice of the person who filed ("You reported this issue"), and
// on the seller's side that sentence is not true.
import type { DisputeDetail, TradeView } from '@komtru/api-client';
import { ActionStack, Button, ItemCard, SectionLabel } from '@komtru/ui-kit';
import { Frame, TradeGate } from '../delivery/parts';
import { itemTitle, naira, partyName } from '../format';
import { DisputeCountdown, DisputeGate } from './parts';
import { CaseRail, FinancialState } from './rail';
import { respondHref, settlementHref, tradeHref } from './routes';
import { offerToAnswer, reasonLabel } from './words';

const TITLE = 'Dispute';

export function SellerNotice({ id, disputeId }: { id: string; disputeId?: string }): React.JSX.Element {
  return (
    <TradeGate
      id={id}
      title={TITLE}
      role="SELLER"
      deniedWhy="This is the seller's view of the case. Open the case from your own side of the trade."
      wide
    >
      {(trade) => (
        <DisputeGate id={id} disputeId={disputeId} title={TITLE} wide>
          {(dispute) => <Body id={id} trade={trade} dispute={dispute} />}
        </DisputeGate>
      )}
    </TradeGate>
  );
}

function Body({
  id,
  trade,
  dispute,
}: {
  id: string;
  trade: TradeView;
  dispute: DisputeDetail;
}): React.JSX.Element {
  const buyer = trade.counterparty ? partyName(trade.counterparty) : 'The buyer';

  /* Drawn only while the case is still running. "Protected", "Not issued" and "Held" are three
     certainties about an open case; once it is decided they are claims about money that has
     already moved, and this screen has not read the decision to know which way. No rail then —
     a wide, centred column rather than a block that might be wrong. */
  const undecided = dispute.decidedAt === null && dispute.status !== 'CLOSED';
  const rail = undecided ? (
    <CaseRail>
      <FinancialState funds="Protected" refund="Not issued" payout="Held" />
    </CaseRail>
  ) : undefined;

  return (
    <Frame title={`${TITLE} · ${dispute.code}`} id={id} wide aside={rail} asideLabel="Where the money stands">
      <DisputeCountdown dispute={dispute} />

      <ItemCard
        title={itemTitle(trade.terms?.itemSpec)}
        sub={`${trade.tradeCode} · ${buyer}`}
        price={naira(dispute.totalEscrowMinor)}
      />

      <SectionLabel>Buyer’s reported issue</SectionLabel>
      <blockquote className="mb-[14px] rounded-md border border-solid border-border-hairline bg-surface-primary p-[12px] text-[12.5px] leading-[1.6] text-slate">
        “{dispute.openedReason}” — reason: {reasonLabel(dispute.category).toLowerCase()}
      </blockquote>

      <p className="mb-[4px] text-[11.5px] leading-[1.55] text-slate">
        This isn’t a penalty — it’s a chance to respond with your side before TrustOps decides. Responding
        quickly and clearly is itself part of your Trust Profile.
      </p>

      <ActionStack className="md:flex-row md:justify-end">
        {/* F-034: the buyer has put a settlement on the table; this is the only way to it. */}
        {offerToAnswer(dispute) !== undefined && (
          <Button asChild className="md:w-auto! md:px-[22px]">
            <a href={settlementHref(id)}>Review the offer</a>
          </Button>
        )}
        <Button
          asChild
          variant={offerToAnswer(dispute) === undefined ? 'primary' : 'secondary'}
          className="md:w-auto! md:px-[22px]"
        >
          <a href={respondHref(id)}>Respond with evidence</a>
        </Button>
        <Button asChild variant="secondary" className="md:w-auto! md:px-[22px]">
          <a href={tradeHref(id)}>Back to the trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}
