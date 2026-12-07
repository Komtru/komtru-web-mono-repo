'use client';

// SR2 "Respond to a Review": the one public answer the rated party may post. The one-response rule is the
// platform's — the response row's primary key IS the rating, so a second answers 409 — and this screen
// surfaces that rather than policing it: the control is not drawn once a response exists, and a 409 that
// arrives anyway (two tabs, a stale screen) is shown in the platform's own words.
//
// The review being answered is read from `GET /trades/:id/rating`, so the screen cannot show a review that is
// not this person's to answer.
import type { TradeRatingState } from '@komtru/api-client';
import { useRespondToRating, useTradeRating } from '@komtru/api-client/react';
import { ActionStack, Avatar, Button, LoadingScreen, ReadyBanner, TextArea } from '@komtru/ui-kit';
import { useState } from 'react';
import { Frame, ReadFailed, Refusal, tradeHref, TradeGate } from '../delivery/parts';
import { ago, initialsOf } from '../../passport/format';
import { myPassportHref } from '../../passport/links';
import { reviewWords } from './parts';

const TITLE = 'Respond to Review';
const BODY_MAX = 500;

export function RespondToReview({ id }: { id: string }): React.JSX.Element {
  return (
    <TradeGate id={id} title={TITLE}>
      {() => <Offer id={id} />}
    </TradeGate>
  );
}

/**
 * Which branch is drawn, and — before any of them — whether this reader has just answered.
 *
 * `posted` lives HERE rather than in `Form` for the reason F-038's local walk found on AC5:
 * posting invalidates `GET /trades/:id/rating`, `received.response` stops being null, and this
 * component swaps `Form` out for `Answered`. With the flag inside `Form`, that swap unmounted the
 * state holding it and "Response posted" was never shown — the seller saw the already-answered
 * screen instead of a confirmation of what they had just done.
 */
function Offer({ id }: { id: string }): React.JSX.Element {
  const offer = useTradeRating(id);
  const [posted, setPosted] = useState(false);
  if (posted) return <ResponsePosted id={id} />;
  if (offer.isPending) {
    return (
      <Frame title={TITLE} id={id}>
        <LoadingScreen label="Loading the review" />
      </Frame>
    );
  }
  if (offer.isError) {
    return <ReadFailed error={offer.error} noun="this review" onRetry={() => void offer.refetch()} />;
  }
  const { received } = offer.data;
  if (received === null) {
    return (
      <Refusal
        id={id}
        title={TITLE}
        why="Nobody has reviewed you on this trade, so there is nothing to answer yet."
      />
    );
  }
  if (received.response !== null) {
    return <Answered id={id} state={offer.data} />;
  }
  return (
    <Form
      id={id}
      received={received}
      onPosted={() => {
        setPosted(true);
      }}
    />
  );
}

/** The confirmation, drawn by `Offer` so that invalidating the read cannot take it away. */
function ResponsePosted({ id }: { id: string }): React.JSX.Element {
  return (
    <Frame title={TITLE} id={id}>
      <ReadyBanner title="Response posted">
        It sits under their review on{' '}
        <a href={myPassportHref} className="underline">
          your Trust Passport
        </a>
        . It can’t be changed.
      </ReadyBanner>
      <ActionStack>
        <Button asChild variant="secondary">
          <a href={tradeHref(id)}>Back to the trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

function Form({
  id,
  received,
  onPosted,
}: {
  id: string;
  received: NonNullable<TradeRatingState['received']>;
  onPosted: () => void;
}): React.JSX.Element {
  const [body, setBody] = useState('');
  const respond = useRespondToRating(received.id, id);

  return (
    <Frame title={TITLE} id={id}>
      <TheReview received={received} />

      {/* The reference's `.scr-label` over the box IS this field's label, so it is drawn once, by the field. */}
      <TextArea
        label="Your public response"
        placeholder="Thank the buyer, clarify what happened, or just say thanks"
        maxLength={BODY_MAX}
        value={body}
        disabled={respond.isPending}
        onChange={(event) => {
          setBody(event.target.value);
        }}
        helper={
          <>
            Visible to anyone reading this review on{' '}
            <a href={myPassportHref} className="underline">
              your Trust Passport
            </a>
            . You get one response, and it can’t be changed.
          </>
        }
      />

      {respond.isError && (
        <p role="alert" className="mt-[12px] text-[12px] text-risk-on-soft">
          {reviewWords(
            respond.error,
            'Your response is already posted. A review gets one response.',
            'We couldn’t post your response. Try again.',
          )}
        </p>
      )}

      <ActionStack>
        <Button
          disabled={body.trim() === '' || respond.isPending}
          onClick={() => {
            if (body.trim() === '' || respond.isPending) return;
            respond.mutate(
              { body: body.trim() },
              {
                onSuccess: onPosted,
              },
            );
          }}
        >
          {respond.isPending ? 'Posting…' : 'Post response'}
        </Button>
        <Button asChild variant="secondary">
          <a href={tradeHref(id)}>Not now</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

/** Already answered: the review and the answer, and no control to post a second one. */
function Answered({ id, state }: { id: string; state: TradeRatingState }): React.JSX.Element {
  const received = state.received!;
  return (
    <Frame title={TITLE} id={id}>
      <p role="status" className="mb-[14px] text-[12.5px] leading-[1.5] text-slate">
        You have answered this review. Each review gets one response, and it can’t be changed.
      </p>
      <TheReview received={received} />
      {received.response !== null && (
        <div className="rounded-sm bg-surface-secondary p-[10px]">
          <p className="m-0 text-[10.5px] font-bold text-slate">Your reply</p>
          <p className="mb-0 mt-[2px] text-[12px] leading-[1.5]">{received.response.body}</p>
        </div>
      )}
      <ActionStack>
        <Button asChild variant="secondary">
          <a href={`/trade/${id}`}>Back to the trade</a>
        </Button>
      </ActionStack>
    </Frame>
  );
}

/** The review being answered, drawn as the reference draws it: the avatar, the name, the age, the words. */
function TheReview({ received }: { received: NonNullable<TradeRatingState['received']> }): React.JSX.Element {
  return (
    <div className="mb-[16px] flex gap-[12px] border-b border-solid border-border-hairline py-[14px]">
      <Avatar initials={initialsOf(received.raterName)} tone="warning" />
      <div>
        <div className="text-[13px] font-semibold">
          <span>{received.raterName}</span>{' '}
          <span className="text-[11px] font-normal text-slate">· {ago(received.createdAt)}</span>
        </div>
        <span
          role="img"
          aria-label={`${String(received.stars)} out of 5 stars`}
          className="text-[12px] text-warning"
        >
          {`${'★'.repeat(received.stars)}${'☆'.repeat(5 - received.stars)}`}
        </span>
        {received.comment !== null && received.comment !== '' && (
          <p className="mb-0 mt-[4px] text-[13px] leading-[1.5] text-slate">{received.comment}</p>
        )}
      </div>
    </div>
  );
}
