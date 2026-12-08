'use client';

import type { TradeView } from '@komtru/api-client';
import { tradeKeys, useAcceptTrade, useDeclineTrade, usePreviewTrade } from '@komtru/api-client/react';
import {
  ActionStack,
  Button,
  ItemCard,
  NoteBanner,
  ReadyBanner,
  RiskBanner,
  ScreenColumn,
  ScreenHeader,
  TextField,
} from '@komtru/ui-kit';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { isProblem, itemSub, itemTitle, naira, partyName, problemMessage } from '../format';
import { ConfirmSheet } from '../parts';
import { Agreement } from './parts';
import { ProposeWorkspace } from './ProposeWorkspace';
import { readRequest } from './read';

/**
 * CT-B10. The seller finished the buyer's request; the full cost is visible and the choice is the buyer's. Accepting
 * locks the version on screen as the agreement, then goes on to pay. The figures are the platform's: the snapshot the
 * trade carries once it has one, else the preview for the same category and price.
 */
export function ReviewAccept({ trade }: { trade: TradeView }): React.JSX.Element {
  const router = useRouter();
  const queryClient = useQueryClient();
  const accept = useAcceptTrade();
  const decline = useDeclineTrade();
  const preview = usePreviewTrade();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const terms = trade.terms;
  const request = readRequest(trade);
  const seller =
    trade.counterparty === undefined || trade.counterparty === null
      ? 'The seller'
      : partyName(trade.counterparty);

  const { mutate: runPreview } = preview;
  const category = trade.categoryCode;
  const amountMinor = terms?.itemAmountMinor;
  const hasSnapshot = trade.fees !== null;
  useEffect(() => {
    if (hasSnapshot || category === null || amountMinor === undefined) return;
    runPreview({ role: 'BUYER', categoryCode: category, itemAmountMinor: amountMinor });
  }, [hasSnapshot, category, amountMinor, runPreview]);

  if (terms === null)
    return (
      <ScreenColumn>
        <ScreenHeader title="Review & Accept" backHref="/trades" />
      </ScreenColumn>
    );

  const amounts = preview.data?.fees[0]?.snapshot.amounts;
  const fees =
    trade.fees !== null
      ? {
          itemMinor: trade.fees.itemAmountMinor,
          protectionFeeMinor: trade.fees.buyerProtectionFeeMinor,
          totalMinor: trade.fees.buyerTotalMinor,
        }
      : amounts === undefined
        ? undefined
        : {
            itemMinor: amounts.itemMinor,
            protectionFeeMinor: amounts.buyerProtectionFeeMinor,
            totalMinor: amounts.buyerTotalMinor,
          };
  const sub = itemSub(terms.itemSpec);

  const onAccept = () => {
    if (request.open) return;
    setProblem(undefined);
    accept.mutate(
      { id: trade.id, termsVersionId: terms.versionId },
      {
        onSuccess: () => {
          router.push(`/trade/${trade.id}/fund`);
        },
        onError: (error) => {
          setProblem(problemMessage(error, "We couldn't accept that. Try again."));
          // A newer version arrived: show it, so the next accept is of what is on screen.
          if (isProblem(error, 'CONFLICT'))
            void queryClient.invalidateQueries({ queryKey: tradeKeys.one(trade.id) });
        },
      },
    );
  };

  const onDecline = () => {
    setProblem(undefined);
    decline.mutate(
      { id: trade.id, reason: reason.trim() },
      {
        onSuccess: () => {
          setDeclining(false);
        },
        onError: (error) => {
          setDeclining(false);
          setProblem(problemMessage(error, "We couldn't decline that. Try again."));
        },
      },
    );
  };

  return (
    // The buyer's half of the same pair as `SellerRequest` (TX-08, DX-12): the agreement on the left, the decision
    // beside it, sticky; a phone stacks them in the order it always has.
    <ProposeWorkspace
      header={<ScreenHeader title="Review & Accept" backHref="/trades" />}
      decision={
        <>
          <p className="mb-[12px] mt-[12px] text-[11px] leading-[1.5] text-trust-gray md:mt-0">
            Accepting locks this version as the agreement. Funds are protected only after you fund the Trade.
          </p>
          {problem !== undefined && <RiskBanner>{problem}</RiskBanner>}
          <ActionStack>
            <Button type="button" onClick={onAccept} disabled={request.open || accept.isPending}>
              {accept.isPending ? 'Accepting…' : 'Accept & continue to payment'}
            </Button>
            <Button asChild variant="secondary">
              <a href={`/trade/${trade.id}/counter`}>Propose a change</a>
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="self-center"
              onClick={() => {
                setDeclining(true);
              }}
            >
              Decline
            </Button>
          </ActionStack>
        </>
      }
    >
      {request.open ? (
        <NoteBanner title="Still waiting on the seller">
          {seller} hasn&apos;t confirmed the item details yet, so there is nothing to accept.
        </NoteBanner>
      ) : (
        <ReadyBanner title={`${seller} confirmed the details`}>
          Item details, delivery cost and promise are now complete.
        </ReadyBanner>
      )}
      <ItemCard
        title={itemTitle(terms.itemSpec)}
        {...(sub === undefined ? {} : { sub })}
        price={naira(terms.itemAmountMinor)}
      />
      <Agreement
        sellerName={seller}
        sellerLocation={request.sellerLocation}
        itemDetails={request.itemDetails}
        deliveryLine={request.deliveryLine}
        collectionPhone={request.collectionPhone}
        deliveryChargeMinor={request.deliveryChargeMinor}
        deliveryPromise={request.deliveryPromise}
        inspectionHours={terms.inspectionWindowHours}
        categoryName={trade.categoryName ?? undefined}
        fees={fees}
        totalNote="The delivery charge is paid to the seller outside Komtru protection and is not part of this total."
      />
      <ConfirmSheet
        open={declining}
        title="Decline these terms"
        confirm="Decline terms"
        pending={decline.isPending}
        onConfirm={onDecline}
        onClose={() => {
          setDeclining(false);
        }}
      >
        <p className="mb-[12px] text-[12.5px] leading-[1.5] text-slate">
          They&apos;ll see your reason. This ends the trade; nothing has been paid.
        </p>
        <TextField
          label="Reason"
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
          }}
          {...(reason.trim().length > 0 && reason.trim().length < 3
            ? { helper: 'Give a few words', invalid: true }
            : {})}
        />
      </ConfirmSheet>
    </ProposeWorkspace>
  );
}
