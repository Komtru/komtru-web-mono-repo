'use client';

// RX-13 (the seller answers the buyer's offer), RX-14 (the buyer answers the seller's counter) and
// RX-15 (the settlement both agreed). One route, `/trade/:id/settlement`, because all three are the
// same conversation seen at different moments, and which one a person gets is decided by the case
// and by which side they are on, never by the address.
//
// **The app computes nothing.** Every figure is the platform's `amountToBuyerMinor` /
// `amountToSellerMinor` on a proposal or a decision, formatted and never summed or subtracted.
// That is also why two things in the reference are not here: RX-13's counter-offer field and
// RX-12's partial amount. The platform wants both shares from the caller and they must sum to the
// escrow, so typing "₦25,000" would need the screen to work out the other share. Recorded as a
// blocker on the ui-review file.
import type { DisputeDecision, DisputeDetail, MediationProposal, TradeView } from '@komtru/api-client';
import { useRespondToSettlement } from '@komtru/api-client/react';
import {
  ActionStack,
  Button,
  CounterDiffRow,
  EmptyState,
  ItemCard,
  NoteBanner,
  ReadyBanner,
  SectionLabel,
  StatusHero,
  TermList,
  TermRow,
} from '@komtru/ui-kit';
import { Frame, TradeGate } from '../delivery/parts';
import { itemTitle, nairaShort, partyName, problemMessage } from '../format';
import { DisputeCountdown, DisputeGate } from './parts';
import { CaseRail, FinancialState } from './rail';
import { comparisonHref, disputeStatusHref, returnHref, settlementHref, tradeHref } from './routes';
import { agreedSettlement, isReturnNote, offerBefore, offerToAnswer, ownOpenOffer } from './words';

const TITLE = 'Settlement';

export function Settlement({ id, disputeId }: { id: string; disputeId?: string }): React.JSX.Element {
  return (
    <TradeGate id={id} title={TITLE} wide>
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
  const other = trade.counterparty ? partyName(trade.counterparty) : 'The other party';
  const agreed = agreedSettlement(dispute);
  if (agreed !== undefined) return <Agreed id={id} dispute={dispute} decision={agreed} />;

  const offer = offerToAnswer(dispute);
  if (offer !== undefined)
    return <Offer id={id} trade={trade} dispute={dispute} offer={offer} other={other} />;

  const own = ownOpenOffer(dispute);
  const rail = (
    <CaseRail>
      <FinancialState funds="Protected" refund="Not issued" payout="Held" />
    </CaseRail>
  );
  return (
    <Frame
      title={TITLE}
      id={id}
      wide
      aside={dispute.status === 'MEDIATION' ? rail : undefined}
      asideLabel="Where the money stands"
    >
      <EmptyState
        title={own === undefined ? 'No settlement offer is open on this case' : `Your offer is with ${other}`}
        body={
          own === undefined
            ? 'If you and the other side agree an outcome, it appears here. Otherwise a TrustOps specialist decides.'
            : 'You will see their answer here. If they decline, your evidence goes to TrustOps unchanged.'
        }
        action={
          <Button asChild variant="secondary">
            <a href={disputeStatusHref(id)}>Back to the case</a>
          </Button>
        }
      />
    </Frame>
  );
}

/** Names the note's author's words without dressing them as the platform's. */
function Quote({ who, children }: { who: string; children: string }): React.JSX.Element {
  return (
    <>
      <SectionLabel>{who}</SectionLabel>
      <blockquote className="mb-[16px] rounded-md border border-solid border-border-hairline bg-surface-primary p-[12px] text-[12.5px] leading-[1.6] text-midnight-text">
        “{children}”
      </blockquote>
    </>
  );
}

function Offer({
  id,
  trade,
  dispute,
  offer,
  other,
}: {
  id: string;
  trade: TradeView;
  dispute: DisputeDetail;
  offer: MediationProposal;
  other: string;
}): React.JSX.Element {
  const respond = useRespondToSettlement();
  // A seller who is answering is answering the buyer's first offer (RX-13); a buyer is answering the
  // seller's counter (RX-14).
  const counter = dispute.yourRole === 'BUYER';
  const before = counter ? offerBefore(dispute, offer) : undefined;
  const refund = nairaShort(offer.amountToBuyerMinor);
  const toSeller = nairaShort(offer.amountToSellerMinor);
  const title = counter ? 'Counter-Offer' : 'Settlement Offer';

  const answer = (accept: boolean): void => {
    if (respond.isPending) return;
    respond.mutate(
      { disputeId: dispute.id, proposalId: offer.id, accept, tradeId: id },
      {
        onSuccess: () => {
          window.location.assign(accept ? settlementHref(id) : disputeStatusHref(id));
        },
      },
    );
  };

  const rail = (
    <CaseRail>
      <FinancialState funds="Protected" refund="Not issued" payout="Held" />
    </CaseRail>
  );

  return (
    <Frame title={title} id={id} wide aside={rail} asideLabel="Where the money stands">
      <DisputeCountdown dispute={dispute} />

      <h2 className="mb-[10px] font-display text-[19px] font-semibold text-midnight-text">
        {counter ? 'The seller’s counter-offer' : 'Settlement offer for you'}
      </h2>
      <ItemCard
        title={itemTitle(trade.terms?.itemSpec)}
        sub={`${trade.tradeCode} · ${other}`}
        price={nairaShort(dispute.totalEscrowMinor)}
      />

      {counter ? (
        <NoteBanner>
          {other} sent a counter-offer. Accept it to close the case, or let TrustOps decide.
        </NoteBanner>
      ) : (
        <p className="mb-[14px] text-[12.5px] leading-[1.5] text-slate">
          {other} has offered a way to close this case without a TrustOps decision.
        </p>
      )}

      {before !== undefined ? (
        <>
          <SectionLabel>What’s changing</SectionLabel>
          <CounterDiffRow
            label="Refund to buyer"
            before={nairaShort(before.amountToBuyerMinor)}
            beforeCaption="your offer"
            after={refund}
            afterCaption="their counter"
          />
          <CounterDiffRow
            label="Seller receives"
            before={nairaShort(before.amountToSellerMinor)}
            after={toSeller}
          />
        </>
      ) : (
        <>
          <SectionLabel>If you accept</SectionLabel>
          <TermList aria-label="What accepting does">
            <TermRow label="Refund to buyer">{refund}</TermRow>
            <TermRow label="Released to seller">{toSeller}</TermRow>
            {isReturnNote(offer.note) && <TermRow label="Item">Goes back to the seller</TermRow>}
          </TermList>
        </>
      )}

      {offer.note !== null && <Quote who={counter ? 'Seller’s note' : `${other}’s note`}>{offer.note}</Quote>}

      <p className="mb-[4px] text-[11.5px] leading-[1.5] text-trust-gray">
        If you decline, the case stays open until the mediation window closes and then goes to TrustOps.
        Nothing you decide here is used against you.
      </p>

      {respond.isError && (
        <p role="alert" className="mt-[12px] text-[12px] text-risk-on-soft">
          {problemMessage(respond.error, 'We couldn’t send your answer. Try again.')}
        </p>
      )}

      <ActionStack className="md:flex-row md:justify-end">
        <Button
          className="md:w-auto! md:px-[22px]"
          disabled={respond.isPending}
          onClick={() => {
            answer(true);
          }}
        >
          {counter ? `Accept ${refund}` : 'Accept offer'}
        </Button>
        {counter && (
          <Button asChild variant="secondary" className="md:w-auto! md:px-[22px]">
            <a href={comparisonHref(id)}>View the evidence</a>
          </Button>
        )}
        <Button
          variant="ghost"
          className="md:w-auto! md:px-[22px]"
          disabled={respond.isPending}
          onClick={() => {
            answer(false);
          }}
        >
          Decline — let TrustOps decide
        </Button>
      </ActionStack>
    </Frame>
  );
}

function Agreed({
  id,
  dispute,
  decision,
}: {
  id: string;
  dispute: DisputeDetail;
  decision: DisputeDecision;
}): React.JSX.Element {
  const buyer = dispute.yourRole === 'BUYER';
  const returned = isReturnNote(decision.agreedNote);
  return (
    <Frame title={`Dispute · ${dispute.code}`} id={id} wide>
      <StatusHero tone="success" as="h2" title="Settlement agreed">
        You both accepted, so no TrustOps decision was needed. The agreed split is below.
      </StatusHero>

      <ReadyBanner title="Resolved by agreement">
        Recorded as a fair, cooperative close — not a penalty for either side.
      </ReadyBanner>

      <SectionLabel>Settlement</SectionLabel>
      <TermList aria-label="The agreed settlement">
        <TermRow label="Agreed for the buyer">{nairaShort(decision.amountToBuyerMinor)}</TermRow>
        <TermRow label="Agreed for the seller">{nairaShort(decision.amountToSellerMinor)}</TermRow>
        {returned && <TermRow label="Item">Goes back to the seller</TermRow>}
      </TermList>
      {decision.agreedNote !== null && (
        <p className="mt-[12px] text-[12px] leading-[1.5] text-slate">
          Agreed between you: {decision.agreedNote}
        </p>
      )}

      <ActionStack className="md:flex-row md:justify-end">
        {returned && (
          <Button asChild className="md:w-auto! md:px-[22px]">
            <a href={returnHref(id)}>See the return</a>
          </Button>
        )}
        <Button asChild variant={returned ? 'secondary' : 'primary'} className="md:w-auto! md:px-[22px]">
          <a href={buyer ? '/trades' : tradeHref(id)}>{buyer ? 'Back to Trades' : 'Back to the trade'}</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}
