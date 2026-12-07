'use client';

// AC5 "Leave a Review" and SR1 "Rate This Buyer" — one screen, because they are one thing seen from the two
// sides of a trade (the reference labels SR1 "symmetric to AC5"). The buyer reviews the seller, the seller
// rates the buyer, and each builds the other's Trust Profile.
//
// Everything that decides whether the form is drawn at all comes from `GET /trades/:id/rating`: whether this
// person may still rate, why not when they may not, and when the window shuts. The window's LENGTH is
// platform configuration, so the device is never told to work it out — it is told the answer.
//
// The ratings themselves are read on the Trust Passport (F-016, shipped). This screen links there and
// rebuilds none of it.
import type { TradeRatingState, TradeView } from '@komtru/api-client';
import { useRateTrade, useTradeRating } from '@komtru/api-client/react';
import {
  ActionStack,
  Button,
  LoadingScreen,
  NoteBanner,
  ReadyBanner,
  SectionLabel,
  TextArea,
} from '@komtru/ui-kit';
import { useState } from 'react';
import { Frame, ReadFailed, TradeGate } from '../delivery/parts';
import { itemTitle, partyName } from '../format';
import { passportHref } from '../../passport/links';
import { refusalWhy, reviewWords, StarChoice, TICK, windowLabel, type Stars } from './parts';
import { respondHref } from './routes';

const COMMENT_MAX = 500;

/** Which side of the trade the reader is on is the platform's answer, so until it lands neither word is used. */
const LOADING_TITLE = 'Review';

const titleFor = (role: 'BUYER' | 'SELLER'): string =>
  role === 'BUYER' ? 'Leave a Review' : 'Rate This Buyer';

/** The other party's passport, when they have a public one to link to. */
const theirPassport = (trade: TradeView): string | undefined => {
  const username = trade.counterparty?.username;
  return username === undefined || username === null ? undefined : passportHref(username);
};

export function LeaveReview({ id }: { id: string }): React.JSX.Element {
  return (
    <TradeGate id={id} title={LOADING_TITLE}>
      {(trade) => <Offer id={id} trade={trade} />}
    </TradeGate>
  );
}

/**
 * Which branch is drawn, and — before any of them — whether this reader has just posted.
 *
 * `posted` lives HERE rather than in `Form`, and that is the whole point of it. Posting invalidates
 * `GET /trades/:id/rating`, so `canRate` flips to false a moment later and this component swaps
 * `Form` out for `Closed`. With the flag inside `Form`, that swap unmounted the state holding it,
 * and the person who had just written a review was shown "You have already reviewed this trade" —
 * a refusal — instead of "Review posted". The confirmation screen was unreachable in practice:
 * caught by F-038's local walk on 2026-12-07, which posted a real review and never saw it.
 *
 * It is checked before `isPending` and `isError` too, because the refetch it races is the one the
 * post itself triggered: a reader who has posted should not be shown a loader or a read failure
 * about the very thing they just did.
 */
function Offer({ id, trade }: { id: string; trade: TradeView }): React.JSX.Element {
  const offer = useTradeRating(id);
  const [posted, setPosted] = useState<'BUYER' | 'SELLER' | null>(null);
  if (posted !== null) return <Posted id={id} trade={trade} role={posted} />;
  if (offer.isPending) {
    return (
      <Frame title={LOADING_TITLE} id={id}>
        <LoadingScreen label="Loading the trade" />
      </Frame>
    );
  }
  if (offer.isError) {
    return <ReadFailed error={offer.error} noun="this review" onRetry={() => void offer.refetch()} />;
  }
  const state = offer.data;
  return state.canRate ? (
    <Form id={id} trade={trade} state={state} onPosted={setPosted} />
  ) : (
    <Closed id={id} trade={trade} state={state} />
  );
}

/** The form itself: AC5's and SR1's shape — the banner, the choice, the optional words, the one action. */
function Form({
  id,
  trade,
  state,
  onPosted,
}: {
  id: string;
  trade: TradeView;
  state: TradeRatingState;
  onPosted: (role: 'BUYER' | 'SELLER') => void;
}): React.JSX.Element {
  const role = state.yourRole;
  const [stars, setStars] = useState<Stars | null>(null);
  const [comment, setComment] = useState('');
  const rate = useRateTrade(id);
  const them = trade.counterparty === undefined || trade.counterparty === null ? null : trade.counterparty;
  const name = them === null ? 'the other party' : partyName(them);
  const item = trade.terms === null ? null : itemTitle(trade.terms.itemSpec);
  const until = windowLabel(state.windowClosesAt);

  return (
    <Frame title={titleFor(role)} id={id}>
      <NoteBanner icon={TICK}>
        {role === 'BUYER'
          ? `Reviewing a completed trade with ${name}${item === null ? '' : `: ${item}`}.`
          : `Rating ${name} on your completed trade${item === null ? '' : ` for ${item}`} — this builds their Trust Profile the same way a buyer's review builds yours.`}
      </NoteBanner>

      <StarChoice
        legend={role === 'BUYER' ? 'How did this go?' : 'How was this buyer to deal with?'}
        value={stars}
        onChange={setStars}
        disabled={rate.isPending}
      />

      <div className="mt-[16px]">
        <TextArea
          label={
            role === 'BUYER' ? 'Tell other buyers what happened (optional)' : 'Anything else? (optional)'
          }
          placeholder={role === 'BUYER' ? 'What went well or could improve?' : 'Notes for other sellers'}
          maxLength={COMMENT_MAX}
          value={comment}
          disabled={rate.isPending}
          onChange={(event) => {
            setComment(event.target.value);
          }}
          /* Counted untrimmed, because `maxLength` is what actually stops the typing and it counts
             untrimmed too. Trimming here made the counter say characters were left while the box had
             already gone deaf. */
          helper={`${String(COMMENT_MAX - comment.length)} characters left. Anyone reading their Trust Passport can see this.`}
        />
      </div>

      <p className="m-0 text-[11px] leading-[1.5] text-slate">
        It can’t be changed once it is posted{until === undefined ? '' : `. ${until}`}.
      </p>

      {rate.isError && (
        <p role="alert" className="mt-[12px] text-[12px] text-risk-on-soft">
          {reviewWords(
            rate.error,
            'Your review is already in. Each side rates a trade once.',
            'We couldn’t post that. Try again.',
          )}
        </p>
      )}

      <ActionStack>
        <Button
          disabled={stars === null || rate.isPending}
          onClick={() => {
            if (stars === null || rate.isPending) return;
            rate.mutate(
              { stars, comment: comment.trim() === '' ? null : comment.trim() },
              {
                onSuccess: () => {
                  onPosted(role);
                },
              },
            );
          }}
        >
          {rate.isPending ? 'Posting…' : role === 'BUYER' ? 'Submit review' : 'Submit rating'}
        </Button>
        <Button asChild variant="secondary">
          <a href={`/trade/${id}`}>Back to the trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

/** Posted. The rating is on their Trust Passport now, which is the only place it is read. */
function Posted({
  id,
  trade,
  role,
}: {
  id: string;
  trade: TradeView;
  role: 'BUYER' | 'SELLER';
}): React.JSX.Element {
  const href = theirPassport(trade);
  return (
    <Frame title={titleFor(role)} id={id}>
      <ReadyBanner title={role === 'BUYER' ? 'Review posted' : 'Rating posted'}>
        It is on their Trust Passport now. It can’t be changed.
      </ReadyBanner>
      <ActionStack>
        {href !== undefined && (
          <Button asChild variant="secondary">
            <a href={href}>See their Trust Passport</a>
          </Button>
        )}
        <Button asChild variant="secondary">
          <a href={`/trade/${id}`}>Back to the trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

/**
 * The rating is not on offer, and the screen says which rule stopped it in the platform's own words. A person
 * who has already rated is shown what they said, so the screen answers the question they came with.
 */
function Closed({
  id,
  trade,
  state,
}: {
  id: string;
  trade: TradeView;
  state: TradeRatingState;
}): React.JSX.Element {
  const role = state.yourRole;
  const href = theirPassport(trade);
  const canRespond = state.received !== null && state.received.response === null;
  return (
    <Frame title={titleFor(role)} id={id}>
      <p role="status" className="mb-[14px] text-[12.5px] leading-[1.5] text-slate">
        {state.refusal === null ? 'This trade isn’t open for rating.' : refusalWhy(state.refusal, role)}
      </p>

      {state.given !== null && (
        <>
          <SectionLabel>What you said</SectionLabel>
          <div className="rounded-md border border-solid border-border-hairline bg-surface-primary p-[12px]">
            <span
              role="img"
              aria-label={`${String(state.given.stars)} out of 5 stars`}
              className="text-[13px] text-warning"
            >
              {`${'★'.repeat(state.given.stars)}${'☆'.repeat(5 - state.given.stars)}`}
            </span>
            {state.given.comment !== null && state.given.comment !== '' && (
              <p className="mb-0 mt-[6px] text-[12.5px] leading-[1.6]">“{state.given.comment}”</p>
            )}
          </div>
        </>
      )}

      <ActionStack>
        {canRespond && (
          <Button asChild>
            <a href={respondHref(id)}>Respond to the review you received</a>
          </Button>
        )}
        {href !== undefined && (
          <Button asChild variant="secondary">
            <a href={href}>See their Trust Passport</a>
          </Button>
        )}
        <Button asChild variant="secondary">
          <a href={`/trade/${id}`}>Back to the trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}
