'use client';

// H1 and H2 — "Dispute Resolved". The same case, two screens, asymmetric by design.
//
// This asymmetry is the reference's whole point and it is load-bearing, so it is worth saying
// plainly what it is. The buyer (H1) gets the outcome, the reasoning behind it and the timeline:
// they asked a question and this is the answer. The seller (H2) gets the outcome, what it means
// for their Trust Profile, and nothing else — no decision card, no timeline. Constitutional
// Principle VIII: the screen has to read as fact and next steps, not as a verdict on anyone's
// character, whichever way it went.
//
// Both are one component rather than two, so a change to one is a visible decision about the
// other rather than a drift nobody noticed.
import type { DisputeDecision, DisputeDetail, TradeView } from '@komtru/api-client';
import {
  ActionStack,
  Button,
  Chip,
  NoteBanner,
  ReadyBanner,
  SectionLabel,
  TradeRow,
  VersionTimeline,
} from '@komtru/ui-kit';
import { Frame } from '../delivery/parts';
import { naira } from '../format';
import { caseSteps } from './parts';
import { CaseRail, RailBlock } from './rail';
import { appealHref, returnHref, tradeHref } from './routes';
import { TRUST_EVENT, TRUST_EVENT_LABEL, canAppeal, outcomeCopy, returnDecision } from './words';

export function Resolved({
  id,
  trade,
  dispute,
  decision,
  other,
}: {
  id: string;
  trade: TradeView;
  dispute: DisputeDetail;
  decision: DisputeDecision;
  other: string;
}): React.JSX.Element {
  const copy = outcomeCopy(dispute.yourRole, decision, other);
  const buyer = dispute.yourRole === 'BUYER';
  const sellerReturn = !buyer && returnDecision(dispute) !== undefined;

  /* DX-26's rail. The decision is the main column; the rail answers what it MEANS — the path the
     money now takes, and what each side still has to do. The buyer gets the case timeline, the
     seller the Trust Profile effect, which is the reference's own split. */
  const rail = (
    <CaseRail>
      {buyer ? (
        <RailBlock title="What happens next">
          <VersionTimeline aria-label="How this case was decided" steps={caseSteps(dispute, other)} />
        </RailBlock>
      ) : (
        <RailBlock title="What this means for your Trust Profile">
          {/* Two halves, as the reference draws them. The second is deliberately NOT a fulfilment
              percentage: the reference shows "98.7% — unaffected", but this screen has not read a
              Trust Profile and must not print a number it did not get. It says the true thing
              instead — the rating is untouched — and the figure is a deviation on the review. */}
          <dl className="m-0 flex gap-[10px]">
            <div className="flex-1 rounded-md bg-trust-indigo-soft p-[12px]">
              <dd className="m-0 font-display text-[17px] font-semibold text-midnight-text">{TRUST_EVENT}</dd>
              <dt className="mt-[2px] text-[11px] text-slate">{TRUST_EVENT_LABEL}</dt>
            </div>
            <div className="flex-1 rounded-md bg-cloud-gray p-[12px]">
              <dd className="m-0 font-display text-[17px] font-semibold text-midnight-text">Unaffected</dd>
              <dt className="mt-[2px] text-[11px] text-slate">Your fulfilment rate</dt>
            </div>
          </dl>
        </RailBlock>
      )}
      {/* NO "Financial state" block here, and that is a decision rather than an omission.
          The reference draws one on DX-26, but this screen has not read the refund — it has read
          the DECISION, and on this platform the two are different numbers and different moments.
          A refund returns the fee with it (Q4), so `amountToBuyerMinor` is smaller than what the
          buyer actually gets back, and `return-track.test.tsx` already pins that the decision's
          share is never printed as the refund. The timing differs too: a refund with return begins
          when the parties agree and does not wait for the parcel (`ReturnApproved`), so a rail
          saying "Protected / after the return / Held" would contradict the screen two lines above
          it. Stating the money here needs `GET /trades/:id/refunds`, which is a read this screen
          does not do — so it says nothing rather than something plausible. */}
    </CaseRail>
  );

  return (
    <Frame title={`Dispute · ${dispute.code}`} id={id} wide aside={rail} asideLabel="Case outcome and money">
      <TradeRow
        amount={naira(dispute.totalEscrowMinor)}
        status={{ tone: 'resolved', label: 'Resolved' }}
        sub={trade.tradeCode}
      />

      {/* The one place the two screens differ in tone rather than content: the buyer's outcome is
          a resolution (emerald), the seller's is information (indigo). Painting the seller's red
          would make a corrective event read as a punishment. */}
      {copy.tone === 'success' ? (
        <ReadyBanner title={copy.title}>{copy.body}</ReadyBanner>
      ) : (
        <NoteBanner title={copy.title}>{copy.body}</NoteBanner>
      )}

      {copy.showRationale && (
        <>
          <SectionLabel>What TrustOps decided</SectionLabel>
          <blockquote className="mb-[14px] rounded-md border border-solid border-border-hairline bg-surface-primary p-[12px] text-[12.5px] leading-[1.6] text-slate">
            {decision.rationale}
          </blockquote>
          {decision.agreedNote !== null && (
            <p className="mb-[14px] text-[12px] leading-[1.5] text-slate">
              Agreed between you: {decision.agreedNote}
            </p>
          )}
        </>
      )}

      {copy.closing !== null && (
        <p className="mb-[4px] text-[12px] leading-[1.5] text-slate">{copy.closing}</p>
      )}

      {canAppeal(dispute) && (
        <p className="mt-[14px] text-[11.5px] leading-[1.5] text-trust-gray">
          If you disagree with this outcome, one appeal is available — reviewed by a specialist who wasn’t
          part of the original decision.
        </p>
      )}

      <ActionStack className="md:flex-row md:justify-end">
        {/* RX-05's way in: the seller of a refund with return is told the item is coming back. */}
        {sellerReturn && (
          <Button asChild className="md:w-auto! md:px-[22px]">
            <a href={returnHref(id)}>See the return</a>
          </Button>
        )}
        {canAppeal(dispute) && (
          <Button asChild variant="secondary" className="md:w-auto! md:px-[22px]">
            <a href={appealHref(id)}>File an appeal</a>
          </Button>
        )}
        <Button
          asChild
          variant={canAppeal(dispute) && !sellerReturn ? 'primary' : 'secondary'}
          className="md:w-auto! md:px-[22px]"
        >
          <a href={buyer ? '/trades' : tradeHref(id)}>{buyer ? 'Back to Trades' : 'Back to the trade'}</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

/** Kept beside the screen it belongs to: the chip the resolved states share. */
export const ResolvedChip = (): React.JSX.Element => <Chip tone="resolved">Resolved</Chip>;
