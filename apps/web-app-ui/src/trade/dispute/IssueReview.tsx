'use client';

// DI-01 — "Report an Issue", the structured intake. The reference's own hand-off point: every
// other intake screen (CWT-S14, CWT-S17) says "Continue to issue review" and lands here, and this
// screen says "Continue to evidence" and lands on the evidence flow.
//
// By the time a person is here the case already exists — the previous screen opened it — so this
// screen reviews what was filed rather than asking again. That is a deliberate reading of the
// reference's graph: DI-01 sits between intake and evidence, and a second category picker at this
// point would be asking the same question twice and storing the second answer.
//
// At a tablet and a desktop (F-070) it takes the shape the rest of Issues & resolution takes: the
// report in the main column, and the thing the report is about beside it in the rail. The
// reference has no desktop drawing of its own for DI-01 — it sits between DX-24 and DX-25, and
// both of those keep the trade in view while the person works — so the item moves to the rail
// rather than sitting above the report and pushing it down a screen that is now twice as wide.
import type { DisputeDetail, TradeView } from '@komtru/api-client';
import { ActionStack, Button, ItemCard, NoteBanner, SectionLabel, TermList, TermRow } from '@komtru/ui-kit';
import { Frame, TradeGate } from '../delivery/parts';
import { itemTitle, naira } from '../format';
import { DisputeGate } from './parts';
import { CaseRail } from './rail';
import { comparisonHref, disputeStatusHref } from './routes';
import { INTAKE_NOTE, reasonLabel } from './words';

const TITLE = 'Report an Issue';

export function IssueReview({ id, disputeId }: { id: string; disputeId?: string }): React.JSX.Element {
  return (
    <TradeGate id={id} title={TITLE} wide role="BUYER">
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
  /* The rail: the item the case is about, moved here whole rather than copied — the same label and
     the same card the phone has always drawn, so nothing is announced twice and nothing reads
     differently at one width than another. It is deliberately not wrapped in the rail's panel: the
     card is already the reference's bordered block, and a card inside a panel draws two boxes
     around one thing.

     There is no "Financial state" block here, unlike DX-25's rail. This screen does not read the
     case's stage, so "Funds protected · Refund not issued" would be an assertion about money it
     has not checked. The escrow the case is over is on the card, which is a figure the platform
     answered with. */
  const rail = (
    <CaseRail>
      <div>
        <SectionLabel>Affected item</SectionLabel>
        <ItemCard
          title={itemTitle(trade.terms?.itemSpec)}
          sub={`${trade.tradeCode} · ${dispute.orderId === null ? 'Entire order' : 'One item of this order'}`}
          price={naira(dispute.totalEscrowMinor)}
        />
      </div>
    </CaseRail>
  );

  return (
    <Frame title={TITLE} id={id} wide aside={rail} asideLabel="The item this case is about">
      <p className="mb-[14px] text-[12.5px] leading-[1.5] text-slate">
        Your report is linked to this trade and the evidence you provide.
      </p>

      <SectionLabel>What you reported</SectionLabel>
      <TermList aria-label="What you reported">
        <TermRow label="Case">{dispute.code}</TermRow>
        <TermRow label="Issue">{reasonLabel(dispute.category)}</TermRow>
      </TermList>
      <blockquote className="mb-[14px] rounded-md border border-solid border-border-hairline bg-surface-primary p-[12px] text-[12.5px] leading-[1.6] text-slate">
        {dispute.openedReason}
      </blockquote>

      <NoteBanner>{INTAKE_NOTE}</NoteBanner>

      <ActionStack className="md:flex-row md:justify-end">
        <Button asChild className="md:w-auto! md:px-[22px]">
          <a href={comparisonHref(id)}>Continue to evidence</a>
        </Button>
        <Button asChild variant="secondary" className="md:w-auto! md:px-[22px]">
          <a href={disputeStatusHref(id)}>See where the case stands</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}
