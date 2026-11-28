'use client';

import { useMyPassport, useMyRatings } from '@komtru/api-client/react';
import { Banner, ScreenColumn, SectionLabel } from '@komtru/ui-kit';
import { useState } from 'react';
import { BadgeList, BadgeMeaning } from './Badges';
import { passportHref } from './links';
import { PassportHero } from './PassportHero';
import { PassportFailed, PassportLoading } from './PassportStates';
import { ReviewList } from './Reviews';

/**
 * Customer-6: your own Trust Passport, "what compounds after every trade". The same record a stranger sees,
 * plus the one thing only you can do with it: send the link. Without a username there is no link to send, and
 * the screen says so instead of drawing a button that has nothing to share.
 */
export function MyPassport(): React.JSX.Element {
  const passport = useMyPassport();
  const ratings = useMyRatings();
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');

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
  const link = data.slug === null ? null : passportHref(data.slug);
  const items = ratings.data?.pages.flatMap((page) => page.items) ?? [];

  const share = () => {
    if (link === null) return;
    const absolute = link.startsWith('/') ? `${window.location.origin}${link}` : link;
    navigator.clipboard.writeText(absolute).then(
      () => {
        setCopy('copied');
      },
      () => {
        setCopy('failed');
      },
    );
  };

  return (
    <ScreenColumn>
      <h1 className="mb-[14px] mt-0 text-[19px] font-semibold">My Trust Passport</h1>
      <PassportHero passport={data} headingLevel="h2">
        {link !== null && (
          <button
            type="button"
            onClick={share}
            className="mt-[16px] w-full cursor-pointer rounded-sm border border-solid border-white/20 bg-white/10 p-[9px] text-[12px] font-semibold text-pure-white"
          >
            {copy === 'copied' ? 'Link copied' : 'Share your Trust Passport'}
          </button>
        )}
      </PassportHero>
      {copy === 'failed' && link !== null && (
        <p role="status" className="mb-[12px] text-[12px] text-slate">
          Couldn’t copy it. Your link is {link}
        </p>
      )}
      {link === null && (
        <Banner tone="info" className="mb-[16px]">
          Choose a username and you’ll get a link to send people before they trade with you.
        </Banner>
      )}

      <SectionLabel>Badges earned</SectionLabel>
      <BadgeList badges={data.badges} />
      <BadgeMeaning badges={data.badges} />

      <SectionLabel>What buyers and sellers said about you</SectionLabel>
      {ratings.isPending ? (
        <p className="m-0 text-[12px] text-slate">Loading your reviews</p>
      ) : items.length === 0 ? (
        <p className="m-0 text-[12px] leading-[1.6] text-slate">
          No reviews yet. After each completed Trade, the other person can review you.
        </p>
      ) : (
        <ReviewList
          items={items}
          hasMore={ratings.hasNextPage}
          loadingMore={ratings.isFetchingNextPage}
          onMore={() => {
            void ratings.fetchNextPage();
          }}
        />
      )}
      {data.stats.ratingAverage !== null && (
        <p className="mb-0 mt-[10px] text-[12px] text-slate">
          Average {data.stats.ratingAverage.toFixed(1)} out of 5 from {data.stats.ratingCount}{' '}
          {data.stats.ratingCount === 1 ? 'review' : 'reviews'}.
        </p>
      )}
    </ScreenColumn>
  );
}
