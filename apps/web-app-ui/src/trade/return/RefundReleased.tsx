'use client';

// RX-07 — "Refund Released", the buyer's refund on a refund with return. Built on CR3, and it reuses CR3's money
// lines rather than drawing its own: every figure is the refund row's, as the ledger wrote it (Q4's fee rule is
// applied there, never here).
//
// The reference opens "The seller confirmed the return, so…". That is not what released it: the refund was issued
// when the parties agreed (Q10, F-035). So the hero says only what the refund row says, "released" only of a
// PROCESSED refund, and no arrival time the platform has not promised.
//
// DESKTOP AND TABLET (F-070). A receipt reads as one thing, so this takes the wider centred column rather than a
// second one: the hero and the ledger's own lines are the whole screen, and there is nothing beside them to move
// out that would not be the same money said twice.
import { useTradeRefunds } from '@komtru/api-client/react';
import { ActionStack, Button, Skeleton, StatusHero, type StatusHeroTone } from '@komtru/ui-kit';
import { RefundLines } from '../cancel/RefundOutcome';
import { Frame, SubReadFailed } from '../delivery/parts';
import { naira } from '../format';
import { BACK_TO_TRADES } from '../parts';
import { disputeStatusHref } from '../dispute/routes';
import { ReturnGate } from './ReturnScreen';
import { disputeRefund } from './words';

const TITLE = 'Refund';

export function RefundReleased({ id }: { id: string }): React.JSX.Element {
  return (
    <ReturnGate id={id} title={TITLE}>
      {(trade) =>
        trade.yourRole === 'SELLER' ? (
          <Frame title={TITLE} id={id} wide>
            <p role="status" className="mb-[14px] text-[12.5px] leading-[1.5] text-slate">
              This is the buyer’s refund. The case shows how it was settled.
            </p>
            <ActionStack className="md:flex-row md:justify-end">
              <Button asChild variant="secondary" className="md:w-auto! md:px-[22px]">
                <a href={disputeStatusHref(id)}>Back to the case</a>
              </Button>
            </ActionStack>
          </Frame>
        ) : (
          <Body id={id} />
        )
      }
    </ReturnGate>
  );
}

function Body({ id }: { id: string }): React.JSX.Element {
  const refunds = useTradeRefunds(id);
  const { stage, refund } = disputeRefund(refunds.data?.refunds ?? []);

  let hero: { tone: StatusHeroTone; title: string; body: string } | null = null;
  if (refund !== undefined) {
    const amount = naira(refund.amountMinor);
    hero =
      stage === 'issued'
        ? {
            tone: 'success',
            title: 'Refund released',
            body: `${amount} was sent back to your original payment method, as you agreed. Fees are itemised below.`,
          }
        : stage === 'held'
          ? {
              tone: 'risk',
              title: 'Your refund hasn’t completed',
              body: [refund.failureReason ?? '', `Contact support with the reference ${refund.reference}.`]
                .filter((part) => part !== '')
                .join(' '),
            }
          : {
              tone: 'info',
              title: 'Refund on its way',
              body: `${amount} is being sent back to your original payment method.`,
            };
  }

  return (
    <Frame title={TITLE} id={id} wide>
      {refunds.isPending && <Skeleton className="mb-[14px]" />}
      {refunds.isError && <SubReadFailed noun="the refund details" onRetry={() => void refunds.refetch()} />}
      {hero !== null && refund !== undefined ? (
        <>
          <StatusHero tone={hero.tone} as="h2" title={hero.title}>
            {hero.body}
          </StatusHero>
          <RefundLines refund={refund} stage={stage} />
        </>
      ) : (
        !refunds.isPending &&
        !refunds.isError && (
          <p role="status" className="mb-[14px] text-[12.5px] leading-[1.5] text-slate">
            We can’t see the refund yet. It shows here as soon as the platform has it.
          </p>
        )
      )}
      {/* Stacked at every width: `BACK_TO_TRADES` is the app's shared full-width button, and a row would
          stretch it across the column. */}
      <ActionStack>
        {BACK_TO_TRADES}
        <Button asChild variant="ghost">
          <a href={disputeStatusHref(id)}>Back to the case</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}
