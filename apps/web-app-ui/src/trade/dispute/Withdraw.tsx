'use client';

// SP-M23 — "Withdraw a dispute". A dispute can be closed by the person who opened it, with the
// consequences stated before they do it.
//
// The three "what happens" steps are the point of the screen, and each one is a real consequence
// the platform will carry out (F-032, owner's rule of 2026-11-20): the case closes and the other side
// is told; the trade goes back to the status it was disputed from, and the clock running there
// resumes with the time it had left when the dispute was opened (an inspection window, or a delivery
// or grace period before one); and payment is still released only when the buyer confirms or the
// inspection time runs out, with a new report possible until then. The steps say this in general
// terms, true in all three cases, because the trade reads DISPUTED here and the screen cannot
// know which of them applies.
//
// At width (F-070) it takes the same shape as its siblings: the decision — why you are closing it
// and what that does — in the main column, and beside it the case you are closing. The rail is
// case facts only, because everything on the left is the choice itself.
import { useState } from 'react';
import type { DisputeDetail } from '@komtru/api-client';
import { useWithdrawDispute } from '@komtru/api-client/react';
import {
  ActionStack,
  Button,
  NoteBanner,
  SectionLabel,
  TermList,
  TermRow,
  VersionTimeline,
} from '@komtru/ui-kit';
import { Frame, Refusal, TradeGate } from '../delivery/parts';
import { problemMessage } from '../format';
import { DisputeGate, ReasonChoice } from './parts';
import { CaseRail, FinancialState, RailBlock } from './rail';
import { disputeStatusHref, tradeHref } from './routes';
import { WITHDRAW_REASONS, canWithdraw, reasonLabel, stageLabel } from './words';

const TITLE = 'Withdraw';

export function Withdraw({ id, disputeId }: { id: string; disputeId?: string }): React.JSX.Element {
  return (
    <TradeGate id={id} title={TITLE} wide>
      {() => (
        <DisputeGate id={id} disputeId={disputeId} title={TITLE} wide>
          {(dispute) => {
            const mine = dispute.yourRole === 'BUYER' ? dispute.buyerUserId : dispute.sellerUserId;
            return canWithdraw(dispute, mine) ? (
              <Form id={id} dispute={dispute} />
            ) : (
              <Refusal
                wide
                id={id}
                title={TITLE}
                why={
                  dispute.openedByUserId === mine
                    ? 'This case is past the point where it can be withdrawn. It is with a reviewer now, and their decision will close it.'
                    : 'Only the person who opened this dispute can withdraw it. You can agree an outcome with them instead.'
                }
              />
            );
          }}
        </DisputeGate>
      )}
    </TradeGate>
  );
}

function Form({ id, dispute }: { id: string; dispute: DisputeDetail }): React.JSX.Element {
  const [reason, setReason] = useState<string | null>(null);
  const withdraw = useWithdrawDispute();

  /* The rail: which case this is, and where the money stands while it runs. `canWithdraw` is true
     only in MEDIATION, so the case is open and these three are the same certainties DX-25's rail
     states — the escrow is held, nothing has been refunded, and nothing has been paid out. */
  const rail = (
    <CaseRail>
      <RailBlock title="The case you’re closing">
        <TermList aria-label="This case">
          <TermRow label="Case">{dispute.code}</TermRow>
          <TermRow label="Issue">{reasonLabel(dispute.category)}</TermRow>
          <TermRow label="Stage">{stageLabel(dispute.status)}</TermRow>
        </TermList>
      </RailBlock>
      <FinancialState funds="Protected" refund="Not issued" payout="Held" />
    </CaseRail>
  );

  return (
    <Frame title={TITLE} id={id} wide aside={rail} asideLabel="The case and where the money stands">
      <h2 className="mb-[6px] font-display text-[19px] font-semibold text-midnight-text">
        Withdraw this dispute?
      </h2>
      <p className="mb-[16px] text-[12.5px] leading-[1.5] text-slate">
        Only do this if it has really been sorted out.
      </p>

      <ReasonChoice
        legend="Why are you closing it?"
        name="withdraw-reason"
        options={WITHDRAW_REASONS.map((option) => ({ id: option.code, label: option.label }))}
        value={reason}
        onChange={setReason}
      />

      <SectionLabel>What happens</SectionLabel>
      <VersionTimeline
        aria-label="What happens when you withdraw"
        steps={[
          { id: 'closes', title: 'The dispute closes', detail: 'The other side is told', state: 'active' },
          {
            id: 'resumes',
            title: 'Your trade picks up where it was',
            detail: 'With the time it had left when you opened this dispute',
            state: 'pending',
          },
          {
            id: 'release',
            title: 'Payment is released when you confirm or the inspection time runs out',
            detail: 'You can still report a new issue until then',
            state: 'pending',
          },
        ]}
      />

      <NoteBanner>
        Settled with the other party? You can also agree an outcome on the case and keep your protection.
      </NoteBanner>

      {withdraw.isError && (
        <p role="alert" className="mt-[12px] text-[12px] text-risk-on-soft">
          {problemMessage(withdraw.error, 'We couldn’t withdraw the dispute. Try again.')}
        </p>
      )}

      <ActionStack className="md:flex-row md:justify-end">
        <Button
          className="md:w-auto! md:px-[22px]"
          disabled={reason === null || withdraw.isPending}
          onClick={() => {
            if (reason === null || withdraw.isPending) return;
            const label = WITHDRAW_REASONS.find((option) => option.code === reason)?.label ?? reason;
            withdraw.mutate(
              { disputeId: dispute.id, tradeId: id, reason: label },
              {
                onSuccess: () => {
                  window.location.assign(tradeHref(id));
                },
              },
            );
          }}
        >
          {withdraw.isPending ? 'Withdrawing…' : 'Withdraw the dispute'}
        </Button>
        <Button asChild variant="secondary" className="md:w-auto! md:px-[22px]">
          <a href={disputeStatusHref(id)}>Keep it open</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}
