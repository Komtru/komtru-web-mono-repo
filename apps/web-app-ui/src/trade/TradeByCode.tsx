'use client';

import { getTradeByCode, ProblemError } from '@komtru/api-client';
import { useApiClient } from '@komtru/api-client/react';
import { tradeCodeSchema, TRADE_CODE_EXAMPLE } from '@komtru/shared-types';
import {
  ActionStack,
  Button,
  CodeCard,
  EmptyState,
  LoadFailed,
  LoadingScreen,
  NoteBanner,
  PartyStrip,
  ScreenColumn,
  ScreenHeader,
} from '@komtru/ui-kit';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { ClaimPanel } from './ClaimPanel';
import { LinkNotFound } from '../system/LinkNotFound';
import { initialsOf, partyName, problemMessage } from './format';

const BACK = (
  <Button asChild variant="secondary">
    <a href="/trades">Back to your trades</a>
  </Button>
);

/**
 * A trade opened from its code (a typed code, or the link a sender shared).
 *
 * The platform answers a party and the person the trade invited, and everyone else with the same
 * "not found" it gives for a code that does not exist, so this screen cannot tell a wrong code from
 * someone else's trade and does not try to: a 404 is "no trade found for you", worded to say neither
 * "forbidden" nor "it exists". That route allows ten tries a minute, so nothing here retries on its own.
 *
 * An invitee only gets this far after signing up with the phone number or email the invitation was sent
 * to. A link or a code is not a key, and the copy says so rather than implying it is.
 *
 * `then` is the screen under the trade that the link was for, when the link named one.
 */
/**
 * The path segment as typed. A malformed escape is left as it is, and fails as "not a Trade Code".
 * It lives beside the screen that consumes it because every `/trades/<code>` page needs it and the
 * two of them had drifting copies.
 */
export const typedCode = (segment: string): string => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

export function TradeByCode({ typed, then }: { typed: string; then?: 'review' }): React.JSX.Element {
  const router = useRouter();
  const client = useApiClient();
  const parsed = tradeCodeSchema.safeParse(typed);
  const code = parsed.success ? parsed.data : undefined;

  const lookup = useQuery({
    queryKey: ['trades', 'by-code', code],
    queryFn: ({ signal }) => client.call(getTradeByCode, { params: { code: code ?? '' } }, { signal }),
    enabled: code !== undefined,
    // Ten a minute: a failed lookup is never silently repeated, and a window refocus is not a retry.
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });

  const tradeId = lookup.data?.access === 'PARTY' ? lookup.data.trade.id : undefined;
  useEffect(() => {
    // `then` carries the deep link's own destination through the code lookup: F-038's rating invitation
    // links to `/trades/<code>/review`, and landing on the trade's front page instead would be the gap
    // that made the whole feature unreachable in the first place. An invitee has no trade yet, so the
    // claim panel below is still what they see.
    if (tradeId !== undefined) {
      router.replace(then === undefined ? `/trade/${tradeId}` : `/trade/${tradeId}/${then}`);
    }
  }, [tradeId, then, router]);

  if (code === undefined) {
    return (
      <ScreenColumn>
        <ScreenHeader title="Trade Code" backHref="/trades" />
        <EmptyState
          title="That isn't a Trade Code"
          body={`A Trade Code looks like ${TRADE_CODE_EXAMPLE}. Check it and try again.`}
          action={BACK}
        />
      </ScreenColumn>
    );
  }
  if (lookup.isPending || tradeId !== undefined) return <LoadingScreen label="Opening the trade" />;

  if (lookup.isError) {
    const missing = lookup.error instanceof ProblemError && lookup.error.status === 404;
    // SP-M19. The platform answers a code that does not exist and a trade that is not this person's the same way, and so
    // does this: the screen never says which.
    if (missing) return <LinkNotFound />;
    return (
      <LoadFailed
        title="Couldn't open that trade"
        body={problemMessage(lookup.error, 'Check your connection and try again.')}
        {...(lookup.error instanceof ProblemError && lookup.error.status === 429
          ? {}
          : { onRetry: () => void lookup.refetch() })}
      />
    );
  }

  // The caller is the person this trade invited, and has not taken their place yet.
  const { trade, counterparty } = lookup.data;
  return (
    <ScreenColumn>
      <ScreenHeader title="You're invited" backHref="/trades" />
      <NoteBanner>
        {counterparty === null ? 'Someone has' : `${partyName(counterparty)} has`} invited you to a trade
        {trade.categoryName === null ? '' : ` in ${trade.categoryName}`}. You can see it because you signed up
        with the phone number or email the invitation was sent to; a link or a code on its own doesn&apos;t
        open anyone&apos;s trade.
      </NoteBanner>
      {counterparty !== null && (
        <PartyStrip
          name={partyName(counterparty)}
          initials={initialsOf(partyName(counterparty).replace(/^@/, ''))}
        />
      )}
      <CodeCard label="Trade Code" code={trade.tradeCode} />
      <p className="mb-[16px] text-[11.5px] leading-[1.6] text-slate">
        The terms, the price and the fees aren&apos;t shown until you take your place. Taking it needs a saved
        address.
      </p>
      <ClaimPanel
        tradeId={trade.id}
        role={trade.yourRole}
        onClaimed={() => {
          router.push(`/trade/${trade.id}`);
        }}
      />
      <ActionStack>{BACK}</ActionStack>
    </ScreenColumn>
  );
}
