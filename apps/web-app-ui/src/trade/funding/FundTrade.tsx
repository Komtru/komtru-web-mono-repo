'use client';

import type { PaymentStatus, PaystackInline, TradeView } from '@komtru/api-client';
import {
  paymentKey,
  tradeKeys,
  useConfirmPayment,
  useInitiatePayment,
  usePaymentStatus,
  useTrade,
} from '@komtru/api-client/react';
import {
  ActionStack,
  Button,
  LoadFailed,
  LoadingScreen,
  NodeLoader,
  NoteBanner,
  ReadyBanner,
  RiskBanner,
  ScreenColumn,
  ScreenHeader,
  SectionLabel,
  StatusHero,
  TermList,
  TermRow,
  VersionTimeline,
  WarnBanner,
} from '@komtru/ui-kit';
import { isFundedTradeStatus } from '@komtru/shared-types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { hoursLabel, isProblem, naira, nairaShort, partyName, problemMessage, whenLabel } from '../format';
import { ProposeWorkspace } from '../create/ProposeWorkspace';
import { isRequestSpec } from '../create/request';
import { readRequest } from '../create/read';
import { ConfirmSheet, ItemSummary } from '../parts';
import { Panel, TradeColumn } from '../workspace/layout';
import { channelsFor, paystackCheckout, type Checkout, type PayMethod } from './checkout';

export type { Checkout } from './checkout';

/** How often, and how many times, V3 reads the trade again while the platform moves it to FUNDED. */
export const TRADE_FOLLOW_MS = 3000;
const TRADE_FOLLOW_LIMIT = 10;

const tradeHref = (id: string) => `/trade/${id}`;

/**
 * F-024: the screens between "Fund this trade" and "funded". Which one shows is the platform's display state
 * for the payment (T-072), not the screen's own memory: V1 and V2 while nothing is paid, AB3 while the platform
 * verifies with Paystack (polled), AB4 when it could not confirm, V3 once the money is held. The only local
 * step is V1 → V2, because choosing a method costs nothing on the server.
 *
 * Every amount is the platform's: the trade's fee snapshot before an attempt exists, the attempt's own after.
 */
export function FundTrade({
  id,
  checkout = paystackCheckout,
  via,
}: {
  id: string;
  checkout?: Checkout;
  /** `?via=transfer`: open on V2, the reference's `/fund/transfer`. */
  via?: 'transfer';
}): React.JSX.Element {
  const trade = useTrade(id);
  const view = trade.data;
  const buyer = view?.yourRole === 'BUYER';
  const payable =
    view !== undefined && (view.status === 'PENDING_PAYMENT' || isFundedTradeStatus(view.status));
  // Read for the buyer whatever the trade's status: money can have arrived for a trade that has since ended.
  // A request the seller has not completed has nothing to fund yet, whatever its status says.
  const incomplete = view !== undefined && isRequestSpec(view.terms?.itemSpec);
  const payment = usePaymentStatus(id, buyer && !incomplete);

  if (incomplete) {
    return (
      <NothingToPay
        id={id}
        why="The seller hasn't confirmed the item details yet, so there is nothing to pay."
      />
    );
  }

  if (trade.isPending || (buyer && payment.isPending)) {
    // Where this load ends decides the shape it should promise. `?via=transfer` opens straight on V2, which is
    // the single phone column it has always been. Everything else ends on the checkout, where the order summary
    // sits beside the payment methods from `md` up — so the frame is held at the checkout's width and the
    // skeleton draws that second column, instead of a 480px column that jumps the moment the trade arrives.
    const toCheckout = via !== 'transfer';
    return (
      <Frame title="Fund & Protect" back={tradeHref(id)} wide={toCheckout}>
        <LoadingScreen label="Loading the payment" shape={toCheckout ? 'split' : 'column'} />
      </Frame>
    );
  }
  if (trade.isError) {
    return (
      <LoadFailed
        title="Couldn't open this trade"
        body={problemMessage(trade.error, 'Check your connection and try again.')}
        {...(isProblem(trade.error, 'NOT_FOUND') ? {} : { onRetry: () => void trade.refetch() })}
      />
    );
  }
  if (!buyer) return <NothingToPay id={id} why="Only the buyer pays for a trade." />;
  if (payment.isError || payment.data === undefined) {
    return (
      <LoadFailed
        title="Couldn't read the payment"
        body={problemMessage(payment.error, 'Check your connection and try again.')}
        onRetry={() => void payment.refetch()}
      />
    );
  }
  if (!payable) {
    // Money the platform holds for a trade that is no longer waiting for it goes to the team (T-072 decision
    // 8, F-024's review signal); the buyer is told it is being checked, never that nothing was paid.
    const held = payment.data.displayState === 'CONFIRMED' || payment.data.displayState === 'UNDER_REVIEW';
    return held ? (
      <UnderReview trade={trade.data} />
    ) : (
      <NothingToPay id={id} why="This trade isn't waiting for payment." />
    );
  }
  return <Funding trade={trade.data} payment={payment.data} checkout={checkout} via={via} />;
}

function Funding({
  trade,
  payment,
  checkout,
  via,
}: {
  trade: TradeView;
  payment: PaymentStatus;
  checkout: Checkout;
  via: 'transfer' | undefined;
}): React.JSX.Element {
  const queryClient = useQueryClient();
  const initiate = useInitiatePayment(trade.id);
  const confirm = useConfirmPayment(trade.id);
  const [step, setStep] = useState<'choose' | 'review' | 'transfer'>(via ?? 'choose');
  const [method, setMethod] = useState<PayMethod>('transfer');
  const [opened, setOpened] = useState(false);
  // Held from the tap on a pay button until Paystack's checkout is on screen: loading its script can take seconds on a
  // slow connection, and a second tap in that time would open a second modal over the first.
  const [submitting, setSubmitting] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const state = payment.displayState;
  const funded = isFundedTradeStatus(trade.status);

  // The money is held and the platform moves the trade to FUNDED moments later (the trades subscriber to the
  // ledger's event). Read the trade again until it has, a bounded number of times; the push does the rest.
  useEffect(() => {
    if (state !== 'CONFIRMED' || funded) return undefined;
    let reads = 0;
    const timer = setInterval(() => {
      reads += 1;
      if (reads > TRADE_FOLLOW_LIMIT) {
        clearInterval(timer);
        return;
      }
      void queryClient.invalidateQueries({ queryKey: tradeKeys.one(trade.id), exact: true });
    }, TRADE_FOLLOW_MS);
    return () => clearInterval(timer);
  }, [state, funded, queryClient, trade.id]);

  const onConfirm = () => {
    setProblem(undefined);
    confirm.mutate(undefined, {
      onError: (error) => setProblem(problemMessage(error, "We couldn't check the payment. Try again.")),
    });
  };

  // CWT-S05's "Check status": read the platform's own state again; nothing is asked of Paystack.
  const onCheckStatus = () => void queryClient.invalidateQueries({ queryKey: paymentKey(trade.id) });

  const openCheckout = (setup: PaystackInline) => {
    checkout
      .open(
        { ...setup, channels: channelsFor(method, setup.channels) },
        {
          onSuccess: onConfirm,
          onClose: () => setOpened(true),
          onError: () =>
            setProblem("Paystack couldn't take this payment. Try again, or choose another way to pay."),
        },
      )
      .catch(() => setProblem("Paystack's checkout didn't open. Check your connection and try again."))
      .finally(() => setSubmitting(false));
  };

  const onPay = () => {
    if (submitting) return;
    setSubmitting(true);
    setProblem(undefined);
    initiate.mutate(
      {},
      {
        onSuccess: (answer) => openCheckout(answer.inline),
        onError: (error) => {
          setSubmitting(false);
          if (isProblem(error, 'CONFLICT')) {
            // Already paid for, or a payment in flight: re-read, and say so in case the status has not moved.
            void queryClient.invalidateQueries({ queryKey: tradeKeys.one(trade.id) });
            setProblem(
              "This trade has already been paid for, or a payment is in progress. We've reloaded where it stands.",
            );
            return;
          }
          setProblem(problemMessage(error, "We couldn't start the payment. Try again."));
        },
      },
    );
  };

  const onRestart = () => {
    setProblem(undefined);
    initiate.mutate(
      { restart: true },
      {
        onSuccess: () => {
          setRestarting(false);
          setStep('choose');
          setOpened(false);
        },
        onError: (error) => {
          setRestarting(false);
          setProblem(problemMessage(error, "We couldn't start a new payment. Try again."));
        },
      },
    );
  };

  const busy = initiate.isPending || confirm.isPending || submitting;
  const notice = problem === undefined ? null : <RiskBanner>{problem}</RiskBanner>;

  if (state === 'CONFIRMED' || funded) {
    return <Protected trade={trade} payment={payment} funded={funded} />;
  }
  if (state === 'UNDER_REVIEW') return <UnderReview trade={trade} />;
  if (state === 'VERIFYING') {
    return <Verifying trade={trade} payment={payment} onCheck={onCheckStatus} />;
  }
  if (state === 'NOT_CONFIRMED') {
    return (
      <NotConfirmed
        trade={trade}
        payment={payment}
        notice={notice}
        busy={busy}
        onCheckAgain={onConfirm}
        onRestart={onRestart}
        restarting={restarting}
        setRestarting={setRestarting}
      />
    );
  }

  const fees = trade.fees;
  if (fees === null) return <NothingToPay id={trade.id} why="This trade has no agreed amount to pay yet." />;
  // One source for all three lines: the attempt's own amounts once one exists, the trade's fee snapshot before. Never
  // a mix, or the lines stop adding up to the total on the screen where the buyer commits.
  const shown = payment.attempt ?? {
    itemAmountMinor: fees.itemAmountMinor,
    buyerProtectionFeeMinor: fees.buyerProtectionFeeMinor,
    amountMinor: fees.buyerTotalMinor,
  };
  const total = shown.amountMinor;
  const deliveryCharge = readRequest(trade).deliveryChargeMinor;
  const deliveryNote =
    deliveryCharge === undefined ? null : (
      <p className="-mt-[8px] mb-[16px] text-[11.5px] leading-[1.5] text-slate">
        The seller&apos;s delivery charge of {naira(deliveryCharge)} is paid to the seller outside Komtru
        protection and is not part of this total.
      </p>
    );

  if (step === 'review') {
    const method_ = method === 'transfer' ? 'Bank transfer' : 'Debit card or USSD';
    return (
      <Frame
        title="Review Payment"
        back={tradeHref(trade.id)}
        onBack={() => setStep('choose')}
        backLabel="Back to payment methods"
      >
        <p className="mb-[14px] text-[12.5px] leading-[1.6] text-slate">
          Review the amount and funding method before leaving Komtru for payment processing.
        </p>
        <ItemSummary trade={trade} />
        <dl
          aria-label="What you pay"
          className="mb-[16px] rounded-md border border-solid border-border-hairline bg-surface-primary p-[14px]"
        >
          <FeeRow label="Amount">{naira(shown.itemAmountMinor)}</FeeRow>
          <FeeRow label="Buyer Protection Fee">{naira(shown.buyerProtectionFeeMinor)}</FeeRow>
          <FeeRow label="Total" total>
            {naira(total)}
          </FeeRow>
        </dl>
        {deliveryNote}
        <TermList aria-label="Payment method">
          <TermRow label="Method">{method_}</TermRow>
        </TermList>
        <NoteBanner>
          Komtru moves the trade to Protected only after the payment provider confirms the transaction.
        </NoteBanner>
        {notice}
        <ActionStack>
          {method === 'transfer' ? (
            <Button type="button" onClick={() => setStep('transfer')}>
              Confirm &amp; pay
            </Button>
          ) : (
            <Button type="button" disabled={busy} onClick={onPay}>
              Confirm &amp; pay
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={() => setStep('choose')}>
            Back
          </Button>
        </ActionStack>
      </Frame>
    );
  }

  if (step === 'transfer') {
    return (
      <Frame
        title="Bank Transfer"
        back={tradeHref(trade.id)}
        onBack={() => setStep('choose')}
        backLabel="Back to payment methods"
      >
        <div className="mb-[14px] rounded-lg bg-komtru-midnight p-[20px] text-pure-white">
          <p className="mb-[8px] text-[10px] uppercase tracking-[.08em] text-[rgba(255,255,255,.55)]">
            Transfer exactly
          </p>
          <p className="mb-[4px] font-mono text-[22px] font-semibold tracking-[.03em]">{naira(total)}</p>
          <p className="mb-0 mt-[12px] text-[12px] text-[rgba(255,255,255,.75)]">
            Paystack gives you an account number for this payment only. Send the exact amount from any banking
            app.
          </p>
        </div>
        <NoteBanner>
          The money never goes to the seller directly. Komtru holds it until you confirm delivery.
        </NoteBanner>
        {notice}
        <ActionStack>
          <Button type="button" disabled={busy} onClick={onPay}>
            Show account details
          </Button>
          {opened && (
            <Button type="button" variant="secondary" disabled={busy} onClick={onConfirm}>
              I have sent the funds
            </Button>
          )}
        </ActionStack>
      </Frame>
    );
  }

  return (
    <Frame
      title="Fund & Protect"
      back={tradeHref(trade.id)}
      summary={
        <>
          <dl
            aria-label="What you pay"
            className="mb-[16px] rounded-md border border-solid border-border-hairline bg-surface-primary p-[14px]"
          >
            <FeeRow label="Trade reference">{trade.tradeCode}</FeeRow>
            <FeeRow label="Item price">{naira(shown.itemAmountMinor)}</FeeRow>
            <FeeRow label="Buyer Protection Fee">{naira(shown.buyerProtectionFeeMinor)}</FeeRow>
            <FeeRow label="Total to pay" total>
              {naira(total)}
            </FeeRow>
          </dl>
          {deliveryNote}
        </>
      }
    >
      <fieldset className="m-0 border-0 p-0">
        <legend className="p-0">
          <SectionLabel as="p">Choose how to pay</SectionLabel>
        </legend>
        <PayMethodRow
          value="transfer"
          checked={method === 'transfer'}
          onChange={setMethod}
          title="Bank transfer"
          detail="A one-time account for this payment — pay from any banking app"
          icon={
            <>
              <rect height="12" rx="2.5" width="16" x="4" y="7" />
              <path d="M8 7V5.5A2.5 2.5 0 0 1 10.5 3h3A2.5 2.5 0 0 1 16 5.5V7" />
            </>
          }
        />
        <PayMethodRow
          value="card"
          checked={method === 'card'}
          onChange={setMethod}
          title="Debit card or USSD"
          detail="Instant, in Paystack's checkout"
          icon={
            <>
              <rect height="14" rx="2" width="18" x="3" y="5" />
              <path d="M3 10h18" />
            </>
          }
        />
      </fieldset>
      <NoteBanner>
        Your funds are protected for this trade. Seller payout stays locked until an authorised settlement
        outcome.
      </NoteBanner>
      {state === 'AWAITING_PAYMENT' && (
        <WarnBanner title="A payment was started and not completed">
          Nothing has been charged or confirmed yet. Finish paying below, or return to the trade. Do not
          dispatch while payment is pending.
        </WarnBanner>
      )}
      {notice}
      <ActionStack>
        <Button type="button" onClick={() => setStep('review')}>
          Continue to payment
        </Button>
        <Button asChild variant="secondary">
          <a href={tradeHref(trade.id)}>Cancel</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

/** CWT-S05 (and AB3): waiting is not the same as protected. The rows are the platform's own read of the attempt. */
function Verifying({
  trade,
  payment,
  onCheck,
}: {
  trade: TradeView;
  payment: PaymentStatus;
  onCheck: () => void;
}): React.JSX.Element {
  const attempt = payment.attempt;
  // DX-16: the wait on the left with the three steps of a bank confirmation, the trade's own facts beside it.
  // A phone stacks them in the same order, so the instruction that matters — don't pay again, the reference's
  // own subtitle — is still the first thing read. One estimate, not two: the loader and the step it describes
  // quote the same figure, because a reader 70px away from both cannot tell which of two answers is true.
  return (
    <Frame
      title="Fund & Protect"
      back={tradeHref(trade.id)}
      side={
        <Panel title="Trade">
          <TermList aria-label="Payment">
            <TermRow label="Trade">{trade.tradeCode}</TermRow>
            {attempt !== null && <TermRow label="Reference">{attempt.reference}</TermRow>}
            {attempt !== null && <TermRow label="Amount">{naira(attempt.amountMinor)}</TermRow>}
            <TermRow label="Provider status">Processing</TermRow>
            <TermRow label="Trade state">Awaiting confirmation</TermRow>
          </TermList>
          <p className="mt-[6px] text-[11.5px] leading-[1.6] text-trust-gray">
            This state is not the same as protected funds. The trade updates only after payment confirmation
            is received. You can leave this page; the trade updates as soon as the payment is confirmed.
          </p>
        </Panel>
      }
      sideLabel="This trade"
    >
      <Panel title="Payment status">
        <NodeLoader
          title="Verifying your payment"
          body="We are still confirming your payment. Please don’t pay again. Komtru is waiting for payment confirmation — checking with Paystack, usually under 30 seconds, occasionally up to 2 minutes on a busy network."
        />
        <VersionTimeline
          className="mt-[16px]"
          aria-label="What happens to this payment"
          steps={[
            {
              id: 'sent',
              title: 'Payment request sent',
              state: 'done',
              ...(attempt === null ? {} : { detail: `Reference ${attempt.reference}` }),
            },
            {
              id: 'bank',
              title: 'Awaiting bank confirmation',
              detail: 'Usually under 30 seconds',
              state: 'active',
            },
            {
              id: 'protected',
              title: 'Trade updates to Protected',
              detail: 'The seller is then notified',
              state: 'pending',
            },
          ]}
        />
      </Panel>
      <ActionStack>
        <Button type="button" onClick={onCheck}>
          Check status
        </Button>
        <Button asChild variant="secondary">
          <a href={tradeHref(trade.id)}>Return to trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

/** CWT-S07 (and AB4): nothing is lost, the trade is waiting, and the ways forward. */
function NotConfirmed({
  trade,
  payment,
  notice,
  busy,
  onCheckAgain,
  onRestart,
  restarting,
  setRestarting,
}: {
  trade: TradeView;
  payment: PaymentStatus;
  notice: React.ReactNode;
  busy: boolean;
  onCheckAgain: () => void;
  onRestart: () => void;
  restarting: boolean;
  setRestarting: (open: boolean) => void;
}): React.JSX.Element {
  const attempt = payment.attempt;
  return (
    <Frame title="Fund & Protect" back={tradeHref(trade.id)}>
      <StatusHero tone="risk" as="h2" title="We couldn't confirm this payment">
        The provider did not confirm the payment. No protected-funds state has been created. We haven&apos;t
        seen the money arrive, and your trade is still waiting, untouched. If you sent a transfer, this is
        usually a bank delay, not a failed payment.
      </StatusHero>
      <SectionLabel>Payment</SectionLabel>
      <TermList aria-label="Payment">
        {attempt !== null && <TermRow label="Amount">{naira(attempt.amountMinor)}</TermRow>}
        {attempt !== null && <TermRow label="Reference">{attempt.reference}</TermRow>}
        <TermRow label="Status">Not confirmed</TermRow>
        <TermRow label="Trade">Awaiting funding</TermRow>
      </TermList>
      <p className="mb-[14px] text-[12.5px] leading-[1.6] text-slate">
        Do not dispatch. If you sent a transfer, check again before paying a second time. If you contact
        support, quote <span className="font-mono">{trade.tradeCode}</span>.
      </p>
      {notice}
      <ActionStack>
        {/* The safe action is the primary one: checking only reads. Starting again abandons the reference a
            transfer may already be travelling to, so it is a quieter choice that asks first. */}
        <Button type="button" disabled={busy} onClick={onCheckAgain}>
          I&apos;ve sent it — check again
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setRestarting(true);
          }}
        >
          Try payment again
        </Button>
        <Button asChild variant="secondary">
          <a href={tradeHref(trade.id)}>Return to trade</a>
        </Button>
      </ActionStack>
      <ConfirmSheet
        open={restarting}
        title="Start the payment again?"
        confirm="Start again"
        pending={busy}
        onConfirm={onRestart}
        onClose={() => {
          setRestarting(false);
        }}
      >
        <p className="text-[12.5px] leading-[1.5] text-slate">
          A new payment gets a new reference, and the one you already used stops being valid. If you have sent
          a transfer, don&apos;t start again: check again instead, or the money may need our team to return
          it.
        </p>
      </ConfirmSheet>
    </Frame>
  );
}

/**
 * What happened to the money, from the trade's own status: held, paid out to the seller, returned, or cancelled.
 * `CANCELLED_REFUNDED` only means the ledger decided a refund; the refund itself can still be on its way or held, and
 * the trade overview reads its row to say which. So this screen says the trade was cancelled and does not say the money
 * was returned.
 */
type Outcome = 'held' | 'released' | 'refunded' | 'cancelled';
const outcomeOf = (status: string): Outcome =>
  status === 'SETTLED' || status === 'RESOLVED_RELEASED'
    ? 'released'
    : status === 'CANCELLED_REFUNDED'
      ? 'cancelled'
      : status === 'RESOLVED_REFUNDED'
        ? 'refunded'
        : 'held';

/**
 * CWT-S06 (and V3): the money is held, paid out or returned, and the screen says which, because this address stays
 * open for every status after payment. "Held until settlement" and "dispatch is eligible" are true only while the
 * money is held and the seller has not shipped; they are not said of a trade that has since settled or refunded.
 */
function Protected({
  trade,
  payment,
  funded,
}: {
  trade: TradeView;
  payment: PaymentStatus;
  funded: boolean;
}): React.JSX.Element {
  const attempt = payment.attempt;
  const amount = attempt?.amountMinor ?? trade.fees?.buyerTotalMinor;
  const seller = trade.counterparty ? partyName(trade.counterparty) : 'The seller';
  const outcome = outcomeOf(trade.status);
  const paid = amount === undefined ? 'Your payment' : nairaShort(amount);
  const awaitingDispatch = trade.status === 'FUNDED' || !funded;
  const inspection = trade.terms === null ? null : hoursLabel(trade.terms.inspectionWindowHours);
  // Confirmed by the provider, but the trade has not been moved to FUNDED yet (the window TRADE_FOLLOW_MS
  // polls through). The seller has not been told and cannot dispatch, so this step hedges exactly as the
  // hero beside it does; only a funded trade says dispatch is allowed.
  const dispatch = !funded
    ? 'Allowed as soon as the trade updates'
    : awaitingDispatch
      ? 'Dispatch is now allowed'
      : 'Already on its way';
  return (
    <Frame
      title="Fund & Protect"
      back={tradeHref(trade.id)}
      sideLabel="What happens next"
      side={
        // DX-17: the sequence the buyer is now waiting on, beside the money. Only while the money is held:
        // a settled or refunded trade has no "seller prepares the order" left to promise.
        outcome === 'held' ? (
          <Panel title="What happens next">
            <VersionTimeline
              aria-label="What happens next on this trade"
              steps={[
                {
                  id: 'protected',
                  title: 'Payment protected',
                  state: 'done',
                  ...(attempt === null || attempt.confirmedAt === null
                    ? {}
                    : { detail: whenLabel(attempt.confirmedAt) }),
                },
                {
                  id: 'prepare',
                  title: 'Seller prepares the order',
                  detail: dispatch,
                  state: awaitingDispatch ? 'active' : 'done',
                },
                {
                  id: 'deliver',
                  title: 'Delivery and inspection',
                  state: 'pending',
                  ...(inspection === null ? {} : { detail: `${inspection} to inspect after delivery` }),
                },
                {
                  id: 'confirm',
                  title: 'You confirm',
                  detail: 'Payment is released',
                  state: 'pending',
                },
              ]}
            />
            <ActionStack>
              <Button asChild>
                <a href={tradeHref(trade.id)}>View trade</a>
              </Button>
            </ActionStack>
          </Panel>
        ) : undefined
      }
    >
      {outcome === 'held' && (
        <StatusHero tone="success" as="h2" title="Funds protected" className="pt-[32px]">
          {paid} is now held in escrow.
          {trade.status === 'FUNDED' && ` ${seller} is told it's safe to dispatch.`}
          {!funded && ` ${seller} will be told it's safe to dispatch as soon as the trade updates.`}
        </StatusHero>
      )}
      {outcome === 'released' && (
        <StatusHero tone="success" as="h2" title="Payment released" className="pt-[32px]">
          {paid} was held in escrow and has been released to {seller}. This trade is settled.
        </StatusHero>
      )}
      {outcome === 'refunded' && (
        <StatusHero tone="info" as="h2" title="Payment refunded" className="pt-[32px]">
          {paid} was held in escrow and has been returned to you. Nothing was paid to {seller}.
        </StatusHero>
      )}
      {outcome === 'cancelled' && (
        <StatusHero tone="info" as="h2" title="Cancelled after payment" className="pt-[32px]">
          {paid} was held in escrow and nothing was paid to {seller}. The refund shows on the trade, with
          where it stands.
        </StatusHero>
      )}
      <Panel title="Payment">
        <TermList aria-label="Protected payment">
          {amount !== undefined && (
            <TermRow label={outcome === 'held' ? 'Protected amount' : 'Amount paid'}>{naira(amount)}</TermRow>
          )}
          {attempt !== null && <TermRow label="Payment reference">{attempt.reference}</TermRow>}
          <TermRow label="Payment state">
            {outcome === 'held'
              ? 'Protected'
              : outcome === 'released'
                ? 'Released to the seller'
                : outcome === 'cancelled'
                  ? 'Cancelled after payment'
                  : 'Refunded'}
          </TermRow>
          <TermRow label="Seller payout">
            {outcome === 'held' ? 'Held until settlement' : outcome === 'released' ? 'Paid' : 'Not paid'}
          </TermRow>
        </TermList>
      </Panel>
      {payment.displayState === 'UNDER_REVIEW' && (
        <NoteBanner>
          Another payment for this trade is being checked by our team. You don&apos;t need to pay again.
        </NoteBanner>
      )}
      {attempt !== null && attempt.displayState === 'CONFIRMED' && attempt.confirmedAt !== null && (
        <ReadyBanner title={`Confirmed ${whenLabel(attempt.confirmedAt)}`}>
          The payment provider confirmed this payment.
        </ReadyBanner>
      )}
      {outcome === 'held' && awaitingDispatch && (
        <ReadyBanner title="Dispatch is now eligible">
          This follows the trade state and fulfilment terms. Seller payout is still not released.
        </ReadyBanner>
      )}
      <ActionStack>
        <Button asChild>
          <a href={tradeHref(trade.id)}>{outcome === 'held' ? 'View delivery' : 'View the trade'}</a>
        </Button>
        <Button asChild variant="secondary">
          <a href={`${tradeHref(trade.id)}/activity`}>Back to trade timeline</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

/** Money arrived that did not match the attempt (T-072 decisions 2, 3, 10); the team settles it by hand. */
function UnderReview({ trade }: { trade: TradeView }): React.JSX.Element {
  return (
    <Frame title="Fund & Protect" back={tradeHref(trade.id)}>
      <StatusHero tone="warning" as="h2" title="We're checking this payment">
        We received a payment for this trade that our team needs to check before the trade can move on. You
        don&apos;t need to pay again.
      </StatusHero>
      <ActionStack>
        <Button asChild variant="secondary">
          <a href={tradeHref(trade.id)}>Back to the trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

function NothingToPay({ id, why }: { id: string; why: string }): React.JSX.Element {
  return (
    <Frame title="Fund & Protect" back={tradeHref(id)}>
      <p className="mb-[14px] text-[12.5px] leading-[1.5] text-slate">{why}</p>
      <ActionStack>
        <Button asChild variant="secondary">
          <a href={tradeHref(id)}>Back to the trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

function Frame({
  title,
  back,
  onBack,
  backLabel = 'Back to the trade',
  summary,
  wide = false,
  side,
  sideLabel,
  children,
}: {
  title: string;
  back: string;
  /** A step back inside this screen (V2 → V1) instead of leaving it. */
  onBack?: () => void;
  backLabel?: string;
  /**
   * The order summary the checkout keeps beside its methods on tablet and desktop (DX-15, TX-10). Where a screen has
   * none, the frame is the single column it always was.
   */
  summary?: React.ReactNode;
  /**
   * No second column of its own, but the width of the screen that is coming: the checkout's loading state is
   * laid out for the window it is in rather than for a phone. Read only where there is no `summary` or `side`.
   */
  wide?: boolean;
  /**
   * The narrower column DX-16 and DX-17 put beside the main one: the trade's facts while a payment is being
   * verified, and what happens next once it is protected. Under the main column on a phone, beside it from
   * `md`, in the reference's own 1.3 : 1 proportion.
   */
  side?: React.ReactNode;
  sideLabel?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const header =
    onBack === undefined ? (
      <ScreenHeader title={title} backHref={back} backLabel={backLabel} />
    ) : (
      <ScreenHeader title={title} onBack={onBack} backLabel={backLabel} />
    );
  if (side !== undefined) {
    return (
      <ProposeWorkspace
        header={header}
        decision={side}
        {...(sideLabel === undefined ? {} : { decisionLabel: sideLabel })}
      >
        {children}
      </ProposeWorkspace>
    );
  }
  if (summary === undefined) {
    return wide ? (
      <TradeColumn>
        {header}
        {children}
      </TradeColumn>
    ) : (
      <ScreenColumn>
        {header}
        {children}
      </ScreenColumn>
    );
  }
  return (
    <ProposeWorkspace header={header} preview={summary} previewLabel="Order summary" previewOnMobile>
      {children}
    </ProposeWorkspace>
  );
}

/** `.fee-summary .fee-row`: label left, amount right; the total ruled off, in mono. */
function FeeRow({
  label,
  total = false,
  children,
}: {
  label: string;
  total?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <div
      className={
        total
          ? 'mt-[4px] flex justify-between border-t border-solid border-border-hairline pt-[10px] text-[14px] font-bold text-midnight-text'
          : 'flex justify-between py-[6px] text-[12.5px] text-slate'
      }
    >
      <dt>{label}</dt>
      <dd className={total ? 'm-0 font-mono' : 'm-0'}>{children}</dd>
    </div>
  );
}

/** `.pay-method-row`: icon, title and line, radio on the right. A real radio, so the group is the browser's. */
function PayMethodRow({
  value,
  checked,
  onChange,
  title,
  detail,
  icon,
}: {
  value: PayMethod;
  checked: boolean;
  onChange: (value: PayMethod) => void;
  title: string;
  detail: string;
  icon: React.ReactNode;
}): React.JSX.Element {
  return (
    <label
      className={[
        'mb-[8px] flex cursor-pointer items-center gap-[12px] rounded-md border-[1.5px] border-solid p-[14px]',
        'has-[:focus-visible]:outline-[2.5px] has-[:focus-visible]:outline-offset-[2px] has-[:focus-visible]:outline-trust-indigo',
        checked ? 'border-trust-indigo bg-trust-indigo-soft' : 'border-border-hairline bg-surface-primary',
      ].join(' ')}
    >
      <span
        aria-hidden
        className="flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-[8px] bg-surface-secondary"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          strokeWidth="1.8"
          strokeLinecap="round"
          className="h-[16px] w-[16px] stroke-midnight-text"
        >
          {icon}
        </svg>
      </span>
      <span>
        <b className="block text-[12.5px]">{title}</b>
        <span className="text-[10.5px] text-slate">{detail}</span>
      </span>
      <input
        type="radio"
        name="pay-method"
        value={value}
        checked={checked}
        onChange={() => onChange(value)}
        className="sr-only"
      />
      <span
        aria-hidden
        className={[
          'relative ml-auto h-[16px] w-[16px] shrink-0 rounded-[50%] border-2 border-solid',
          checked
            ? "border-trust-indigo after:absolute after:inset-[3px] after:rounded-[50%] after:bg-trust-indigo after:content-['']"
            : 'border-border-hairline',
        ].join(' ')}
      />
    </label>
  );
}
