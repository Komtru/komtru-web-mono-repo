'use client';

import { usePassport, usePassportRatings } from '@komtru/api-client/react';
import { Button, RAIL_COLUMNS, ScreenHeader, SectionLabel, WideColumn } from '@komtru/ui-kit';
import { BadgeList, BadgeMeaning } from './Badges';
import { passportHref, startTradeHref } from './links';
import { PassportHero } from './PassportHero';
import { PassportFailed, PassportLoading } from './PassportStates';
import { ReviewRow } from './Reviews';

/**
 * I1: a seller's public Trust Passport, the one page a buyer lands on cold from a shared link. Content first:
 * the record, the checks Komtru ran, what recent buyers said, then the way in. No navigation, by the
 * reference's own instruction. Reviews and the About page are I2 (`/listings`), and reporting is I4.
 *
 * DX-08 and TX-06 (F-067 / F-072) are this screen at a tablet's and a desktop's width. The reference asks one
 * thing of them — "the Start a Trade panel stays in view while scrolling" — so from `md` up the way in leaves
 * the foot of the column and becomes a sticky rail beside the record. It is the same markup at every width:
 * on a phone the rail is simply the last thing in the one column, pinned to its bottom as F-016 drew it, so
 * the order a screen reader meets the page in does not change with the window.
 *
 * What the reference draws there and this does not: the listings grid and "Completed trades by category" need
 * a catalogue, and listings were withdrawn with F-041; "Standards that apply" quotes an inspection window and
 * a cancellation rule per category, which no passport response carries. Each is left out rather than guessed
 * at — a plausible number on a trust page is worse than no number.
 */
export function PublicPassport({ slug }: { slug: string }): React.JSX.Element {
  const passport = usePassport(slug);
  const ratings = usePassportRatings(slug);

  if (passport.isPending) return <PassportLoading />;
  if (passport.data === undefined) {
    return (
      <PassportFailed
        error={passport.error}
        onRetry={() => {
          void passport.refetch();
        }}
      />
    );
  }
  const data = passport.data;
  const recent = (ratings.data?.pages.flatMap((page) => page.items) ?? [])
    .filter((rating) => rating.comment !== null && rating.comment !== '')
    .slice(0, 3);
  const reviewCount = data.stats.ratingCount;

  return (
    <WideColumn>
      <ScreenHeader title="Trust Passport" as="p" />
      <div className={RAIL_COLUMNS}>
        <div className="min-w-0">
          <PassportHero passport={data} />

          <SectionLabel>Badges earned</SectionLabel>
          <BadgeList badges={data.badges} />

          <SectionLabel>From recent buyers</SectionLabel>
          {recent.length > 0 ? (
            <ul className="m-0 list-none p-0">
              {recent.map((rating) => (
                <ReviewRow key={rating.id} rating={rating} />
              ))}
            </ul>
          ) : (
            <p className="m-0 text-[12px] leading-[1.6] text-slate">
              {reviewCount === 0
                ? 'No reviews yet. Every completed Trade can add one.'
                : 'No written reviews yet.'}
            </p>
          )}
          <p className="mt-[10px] text-[12px]">
            <a className="font-bold text-info-on-soft" href={passportHref(slug, 'listings', 'tab=reviews')}>
              {reviewCount > 0 ? `All reviews (${String(reviewCount)})` : 'About this seller'}
            </a>
          </p>
          <BadgeMeaning badges={data.badges} />

          <p className="mt-[18px] text-[11.5px]">
            <a className="font-semibold text-slate underline" href={passportHref(slug, 'report')}>
              Report or block
            </a>
          </p>
        </div>

        {/*
          The way in. On a phone this is the bar F-016 pinned to the foot of the column; from `md` up the same
          element becomes DX-08's panel, sticky so it is still there however far down the record a stranger has
          read. `mt-auto` is what pins it on a phone and has no effect inside the grid, so one element serves
          both without a second copy to keep in step.
        */}
        <aside
          aria-label="Start a trade"
          className="sticky bottom-0 mt-auto bg-[linear-gradient(to_top,var(--color-surface-primary)_70%,transparent)] py-[14px] md:bottom-auto md:top-[16px] md:mt-0 md:min-w-0 md:rounded-md md:border md:border-solid md:border-border-hairline md:bg-surface-primary md:bg-none md:p-[16px]"
        >
          <h2 className="m-0 mb-[8px] hidden text-[13px] font-semibold text-midnight-text md:block">
            Start a trade
          </h2>
          <p className="m-0 mb-[12px] hidden text-[12px] leading-[1.6] text-slate md:block">
            Agree on the terms first. Nothing is paid until you accept the agreement.
          </p>
          {data.username === null ? null : (
            <Button asChild>
              <a href={startTradeHref(data.username)}>Start a Trade with {data.displayName}</a>
            </Button>
          )}
          {/* DX-08's "Or share a Trade Code": the code goes to DX-09, which is a screen that exists. */}
          <p className="m-0 mt-[12px] hidden text-[11.5px] leading-[1.6] text-slate md:block">
            Or use a Trade Code the seller sends you.{' '}
            <a className="font-semibold text-info-on-soft" href="/find">
              Enter a Trade Code
            </a>
          </p>
        </aside>
      </div>
    </WideColumn>
  );
}
