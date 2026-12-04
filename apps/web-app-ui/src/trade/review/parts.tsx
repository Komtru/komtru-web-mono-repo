'use client';

// What AC5, SR1 and SR2 share: the star choice, the tick the reference's info banner carries, and the
// sentence for each refusal the platform can answer with.
//
// The refusals are the platform's vocabulary, not a guess. A screen that invented "the window has probably
// closed" would be lying on the two occasions out of three it was wrong about which rule stopped the person.
import type { TradeRatingRefusal } from '@komtru/api-client';
import { cx } from '@komtru/ui-kit';
import { isProblem, platformWords } from '../format';

/**
 * The sentence for a refused write on a review screen.
 *
 * `platformWords` falls through to `problemMessage` when the platform sent no `detail`, and
 * `problemMessage` answers every CONFLICT with "The terms changed while you were looking. We loaded the
 * latest." — the right words on a proposal, and a lie here: there are no terms on this screen and nothing
 * was reloaded. The platform does send a detail on both of the 409s these screens can provoke
 * (`reputation/services/ratings.service.ts`), so this catches only a CONFLICT that arrives without one —
 * and it is the layer that makes the lie unreachable from the app, whatever the platform sends.
 */
export const reviewWords = (error: unknown, conflict: string, fallback: string): string =>
  isProblem(error, 'CONFLICT') && error.problem.detail === undefined
    ? conflict
    : platformWords(error, fallback);

/** The reference draws the AC5 and SR1 info banner with its tick mark, not the info circle. */
export const TICK = (
  <svg viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" aria-hidden>
    <path d="M4.5 12.5l4.5 4.5L20 6" />
  </svg>
);

export const STARS = [1, 2, 3, 4, 5] as const;
export type Stars = (typeof STARS)[number];

const WORD: Record<Stars, string> = {
  1: 'Bad',
  2: 'Poor',
  3: 'Mixed',
  4: 'Good',
  5: 'Great',
};

/**
 * `.rating-select` — the segmented row the reference draws over the comment box. The reference has three
 * options (Positive, Mixed, Negative); the platform records 1 to 5 stars and the Trust Passport already
 * draws them as stars (F-016), so five is what this offers. Recorded as a deviation in
 * `docs/ui-review/T-127`.
 *
 * A real radio group under it, so the keyboard and the screen reader are the browser's and not re-made here.
 */
export function StarChoice({
  legend,
  value,
  onChange,
  disabled = false,
}: {
  legend: string;
  value: Stars | null;
  onChange: (stars: Stars) => void;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="mb-[8px] text-[11px] font-bold uppercase tracking-[.04em] text-slate">
        {legend}
      </legend>
      <div className="flex gap-[6px]">
        {STARS.map((stars) => (
          <label
            key={stars}
            className={cx(
              'flex flex-1 cursor-pointer flex-col items-center gap-[2px] rounded-sm border-[1.5px] border-solid',
              'bg-surface-primary py-[8px] text-[10.5px] font-semibold',
              'has-[:focus-visible]:outline-[2.5px] has-[:focus-visible]:outline-trust-indigo has-[:focus-visible]:outline-offset-[2px]',
              value === stars ? 'border-trust-indigo bg-trust-indigo-soft' : 'border-border-hairline',
              disabled && 'cursor-not-allowed opacity-55',
            )}
          >
            <input
              type="radio"
              name="stars"
              value={String(stars)}
              checked={value === stars}
              disabled={disabled}
              // The name a screen reader reads, because "★★★ Mixed" is not one.
              aria-label={`${String(stars)} out of 5 stars`}
              onChange={() => {
                onChange(stars);
              }}
              className="sr-only"
            />
            <span aria-hidden className="text-[13px] text-warning">
              {'★'.repeat(stars)}
            </span>
            <span aria-hidden>{WORD[stars]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Why the rating is not on offer, in the platform's own terms. `NOT_A_PARTY` never reaches a screen — the
 * platform answers that with the same 404 it gives a trade that does not exist — but it is in the union, so
 * it is answered here rather than left to a default that would say something untrue.
 */
export function refusalWhy(refusal: TradeRatingRefusal, role: 'BUYER' | 'SELLER'): string {
  switch (refusal) {
    case 'ALREADY_RATED':
      return role === 'BUYER'
        ? 'You have already reviewed this trade. A review can’t be changed once it is posted.'
        : 'You have already rated this buyer. A rating can’t be changed once it is posted.';
    case 'WINDOW_CLOSED':
      return 'The time to rate this trade has passed. Ratings close a set number of days after a trade completes.';
    case 'NOT_COMPLETED':
      return 'This trade isn’t finished yet. You can rate the other party once it completes.';
    case 'NOT_A_PARTY':
      return 'This isn’t your trade.';
  }
}

/** "Open until 18 Dec", straight from the platform's `windowClosesAt`. Never worked out on the device. */
export function windowLabel(windowClosesAt: string | null): string | undefined {
  if (windowClosesAt === null) return undefined;
  const date = new Date(windowClosesAt);
  if (Number.isNaN(date.getTime())) return undefined;
  return `Open until ${new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    day: 'numeric',
    month: 'short',
  }).format(date)}`;
}
