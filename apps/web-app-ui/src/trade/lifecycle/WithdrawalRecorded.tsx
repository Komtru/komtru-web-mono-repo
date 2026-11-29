'use client';

import type { TradeView } from '@komtru/api-client';
import { useTradeActivity } from '@komtru/api-client/react';
import {
  ActionStack,
  ReadyBanner,
  ScreenColumn,
  ScreenHeader,
  StatusHero,
  TermList,
  TermRow,
} from '@komtru/ui-kit';
import { partyName } from '../format';
import { BACK_TO_TRADES } from '../parts';

/**
 * WD-01 (F-031): a proposal or invitation withdrawn before there was an agreement. Who withdrew and the reason come
 * from the trade's own history (`TRADE_CANCELLED`, whose reason only a party writes); a history that can't be read
 * leaves those two rows out and nothing else. "Not funded" is what the trade proves: a payment is only possible
 * after the agreement, and this trade never had one. Closure and any later reconciliation stay the platform's.
 */
export function WithdrawalRecorded({ trade }: { trade: TradeView }): React.JSX.Element {
  const feed = useTradeActivity(trade.id);
  const entry = feed.data?.pages
    .flatMap((page) => page.items)
    .find((item) => item.kind === 'TRADE_CANCELLED');
  const mine = entry?.actor === 'YOU';
  const them =
    trade.counterparty === undefined || trade.counterparty === null
      ? undefined
      : partyName(trade.counterparty);
  const role = (side: TradeView['yourRole']): string => (side === 'BUYER' ? 'Buyer' : 'Seller');
  const theirRole = trade.yourRole === 'BUYER' ? 'SELLER' : 'BUYER';
  const requestedBy =
    entry === undefined || entry.actor === 'KOMTRU'
      ? undefined
      : mine
        ? `${role(trade.yourRole)} · You`
        : `${role(theirRole)}${them === undefined ? '' : ` · ${them}`}`;
  const reason = entry?.reason ?? null;

  return (
    <ScreenColumn>
      <ScreenHeader title={trade.tradeCode} backHref="/trades" backLabel="Back to your trades" as="p" />
      <StatusHero
        tone="success"
        as="h1"
        title={
          entry === undefined
            ? 'This request was withdrawn'
            : mine
              ? 'Your withdrawal is recorded'
              : 'This request was withdrawn'
        }
      >
        {mine
          ? 'The request and reason are attached to this trade history.'
          : 'The request is closed and nothing was paid. It stays in this trade history.'}
      </StatusHero>
      <TermList aria-label="Withdrawal">
        <TermRow label="Trade">{trade.tradeCode}</TermRow>
        {requestedBy !== undefined && <TermRow label="Withdrawn by">{requestedBy}</TermRow>}
        {reason !== null && reason !== '' && <TermRow label="Reason">{reason}</TermRow>}
        <TermRow label="Trade status">Withdrawal recorded</TermRow>
        <TermRow label="Payment state">Not funded</TermRow>
      </TermList>
      <ReadyBanner title="No funds are recorded as received">Nothing was paid on this trade.</ReadyBanner>
      <p className="mb-[14px] text-[11.5px] leading-[1.6] text-trust-gray">
        Withdrawing is available to either party. Closure, payment reconciliation or any refund follows the
        authoritative trade and payment state.
      </p>
      <ActionStack>{BACK_TO_TRADES}</ActionStack>
    </ScreenColumn>
  );
}
