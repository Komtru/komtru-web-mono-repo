'use client';

import { usePassport, usePassportRatings } from '@komtru/api-client/react';
import { Button, ScreenColumn, ScreenHeader, SectionLabel } from '@komtru/ui-kit';
import { BadgeList, BadgeMeaning } from './Badges';
import { passportHref, startTradeHref } from './links';
import { PassportHero } from './PassportHero';
import { PassportFailed, PassportLoading } from './PassportStates';
import { ReviewRow } from './Reviews';

/**
 * I1: a seller's public Trust Passport, the one page a buyer lands on cold from a shared link. Content first:
 * the record, the checks Komtru ran, what recent buyers said, then the way in. No navigation, by the
 * reference's own instruction. Reviews and the About page are I2 (`/listings`), and reporting is I4.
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
    <ScreenColumn>
      <ScreenHeader title="Trust Passport" as="p" />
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

      <div className="sticky bottom-0 mt-auto bg-[linear-gradient(to_top,var(--color-surface-primary)_70%,transparent)] py-[14px]">
        {data.username === null ? null : (
          <Button asChild>
            <a href={startTradeHref(data.username)}>Start a Trade with {data.displayName}</a>
          </Button>
        )}
      </div>
    </ScreenColumn>
  );
}
