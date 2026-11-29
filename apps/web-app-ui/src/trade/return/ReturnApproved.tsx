'use client';

// RX-01 — "Return Approved", the buyer's outcome when a case ended as a refund with return. Built on H1, and drawn
// where H1 is (the case status), in place of it.
//
// The reference says the money "stays protected" until the seller confirms the item is back. The platform does not
// do that: Q10 records the return as the agreed note on a full refund and F-035 issues that refund when the parties
// agree. So the banner and the steps say what happened — the refund was issued at agreement, its state is the
// refund row's, and the parcel goes back by arrangement. A "seller checks it" step is not drawn: nothing on the
// platform checks it.
import type { DisputeDecision, DisputeDetail, TradeView } from '@komtru/api-client';
import { useTradeRefunds } from '@komtru/api-client/react';
import {
  ActionStack,
  Button,
  NoteBanner,
  SectionLabel,
  TradeRow,
  VersionTimeline,
  type VersionStep,
} from '@komtru/ui-kit';
import { Frame, SubReadFailed } from '../delivery/parts';
import { naira, whenLabel } from '../format';
import { appealHref, returnHref } from '../dispute/routes';
import { canAppeal } from '../dispute/words';
import { NOT_TRACKED, disputeRefund, refundStep, returnAgreedTitle } from './words';

export function ReturnApproved({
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
  const refunds = useTradeRefunds(id);
  const { stage, refund } = disputeRefund(refunds.data?.refunds ?? []);
  // The refund row's figure or none: the decision's share leaves out the fee the row returns with it (Q4).
  const yourRefund = refund === undefined ? 'Your refund' : `Your ${naira(refund.amountMinor)} refund`;
  const step = refundStep(stage);
  const appeal = canAppeal(dispute);

  const steps: VersionStep[] = [
    {
      id: 'agreed',
      title: decision.decisionType === 'MEDIATED' ? 'Agreement recorded' : 'Decision recorded',
      detail: whenLabel(decision.decidedAt),
      state: 'done',
    },
    { id: 'refund', ...step },
    {
      id: 'send-back',
      title: 'Send the item back',
      detail: `Arranged between you and ${other}. ${NOT_TRACKED}`,
      // Independent of the refund: the two were agreed together and neither waits on the other.
      state: 'active',
    },
  ];

  return (
    <Frame title={`Dispute · ${trade.tradeCode}`} id={id}>
      <NoteBanner title={returnAgreedTitle(stage)}>
        {`You and ${other} agreed a full refund with the item going back. ${yourRefund} began when you agreed — it doesn’t wait for the return.`}
      </NoteBanner>

      <TradeRow
        amount={naira(dispute.totalEscrowMinor)}
        status={{ tone: 'resolved', label: 'Resolved' }}
        sub={dispute.code}
      />

      <SectionLabel>What you agreed</SectionLabel>
      <blockquote className="mb-[14px] rounded-md border border-solid border-border-hairline bg-surface-primary p-[12px] text-[12.5px] leading-[1.6] text-slate">
        {decision.agreedNote}
      </blockquote>

      {refunds.isError && <SubReadFailed noun="the refund details" onRetry={() => void refunds.refetch()} />}

      <SectionLabel>What happens next</SectionLabel>
      <VersionTimeline aria-label="What happens next" steps={steps} />

      <p className="mt-[14px] text-[11.5px] leading-[1.6] text-trust-gray">
        Return shipping is arranged between you, as you agreed. Before packing, sign out of device accounts
        and remove any screen lock.
        {appeal && ' If you disagree with this outcome, one appeal is available.'}
      </p>

      <ActionStack>
        <Button asChild>
          <a href={returnHref(id)}>How to send it back</a>
        </Button>
        {appeal ? (
          <Button asChild variant="secondary">
            <a href={appealHref(id)}>File an appeal</a>
          </Button>
        ) : (
          <Button asChild variant="secondary">
            <a href="/trades">Back to Trades</a>
          </Button>
        )}
      </ActionStack>
    </Frame>
  );
}
