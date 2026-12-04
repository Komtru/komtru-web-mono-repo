'use client';

// The rating as a finished trade offers it. Both places a trade can end draw this: DX-31, the Trade Completed
// screen, and the workspace's own settled body (Customer-5). Neither decides whether to offer it.
//
// THE ENTRY POINT DISAPPEARS, and it disappears because the platform says so. `GET /trades/:id/rating` answers
// `canRate`, and `reviewInvite` returns nothing when the answer is no — rated already, the window shut, or the
// trade never finished. A screen that kept the button and let the press fail would be worse than one that never
// offered it: it would be an invitation the platform refuses.
//
// The one exception is the response. A person who has been reviewed and has not answered is offered SR2 here,
// because that is also something to do with a finished trade, and it is also something the platform allows once.
import type { TradeRatingState } from '@komtru/api-client';
import { ActionStack, Button } from '@komtru/ui-kit';
import { windowLabel } from './parts';
import { respondHref, reviewHref } from './routes';

export interface ReviewInvite {
  body: string;
  label: string;
  href: string;
}

/** Pure, so what a trade offers is tested without a DOM. `null` means the trade offers nothing. */
export function reviewInvite(state: TradeRatingState, tradeId: string): ReviewInvite | null {
  if (state.canRate) {
    const until = windowLabel(state.windowClosesAt);
    return {
      body:
        state.yourRole === 'BUYER'
          ? `How did this go? A review builds the seller's Trust Profile, and it can only be left on a trade you completed.${until === undefined ? '' : ` ${until}.`}`
          : `How was this buyer to deal with? A rating builds their Trust Profile the same way a buyer's review builds yours.${until === undefined ? '' : ` ${until}.`}`,
      label: state.yourRole === 'BUYER' ? 'Leave a review' : 'Rate this buyer',
      href: reviewHref(tradeId),
    };
  }
  if (state.received !== null && state.received.response === null) {
    return {
      body: 'The other party reviewed you on this trade. You can post one public response to it.',
      label: 'Respond to the review',
      href: respondHref(tradeId),
    };
  }
  return null;
}

export function ReviewOffer({ invite }: { invite: ReviewInvite }): React.JSX.Element {
  return (
    <div className="rounded-md border border-solid border-border-hairline bg-surface-primary p-[14px]">
      <p className="m-0 text-[12.5px] leading-[1.5] text-slate">{invite.body}</p>
      <ActionStack className="mt-[12px]">
        <Button asChild>
          <a href={invite.href}>{invite.label}</a>
        </Button>
      </ActionStack>
    </div>
  );
}
