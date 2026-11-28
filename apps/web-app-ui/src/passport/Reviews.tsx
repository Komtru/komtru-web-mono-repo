'use client';

import type { PassportRating } from '@komtru/api-client';
import { Button } from '@komtru/ui-kit';
import { ago } from './format';

const stars = (n: number): string => `${'★'.repeat(n)}${'☆'.repeat(5 - n)}`;

/** One public review, with the one response its owner may post. */
export function ReviewRow({ rating }: { rating: PassportRating }): React.JSX.Element {
  return (
    <li className="mb-[8px] rounded-md border border-solid border-border-hairline bg-surface-primary p-[12px]">
      <div className="flex items-baseline justify-between gap-[8px]">
        <span
          role="img"
          aria-label={`${String(rating.stars)} out of 5 stars`}
          className="text-[13px] text-warning"
        >
          {stars(rating.stars)}
        </span>
        <span className="text-[10.5px] text-slate">{ago(rating.createdAt)}</span>
      </div>
      {rating.comment !== null && rating.comment !== '' && (
        <p className="mb-0 mt-[6px] text-[12.5px] leading-[1.6]">“{rating.comment}”</p>
      )}
      <p className="mb-0 mt-[6px] text-[11px] font-semibold text-slate">{rating.raterName}</p>
      {rating.response !== null && (
        <div className="mt-[8px] rounded-sm bg-surface-secondary p-[10px]">
          <p className="m-0 text-[10.5px] font-bold text-slate">Their reply</p>
          <p className="mb-0 mt-[2px] text-[12px] leading-[1.5]">{rating.response.body}</p>
        </div>
      )}
    </li>
  );
}

export function ReviewList({
  items,
  hasMore,
  loadingMore,
  onMore,
}: {
  items: readonly PassportRating[];
  hasMore: boolean;
  loadingMore: boolean;
  onMore: () => void;
}): React.JSX.Element {
  return (
    <>
      <ul className="m-0 list-none p-0">
        {items.map((rating) => (
          <ReviewRow key={rating.id} rating={rating} />
        ))}
      </ul>
      {hasMore && (
        <Button type="button" variant="secondary" disabled={loadingMore} onClick={onMore}>
          {loadingMore ? 'Loading' : 'Show more reviews'}
        </Button>
      )}
    </>
  );
}
