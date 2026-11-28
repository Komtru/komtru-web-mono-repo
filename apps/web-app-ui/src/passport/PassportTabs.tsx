'use client';

import type { Passport } from '@komtru/api-client';
import { usePassport, usePassportRatings } from '@komtru/api-client/react';
import {
  Button,
  EmptyState,
  LoadFailed,
  ScreenColumn,
  ScreenHeader,
  SectionLabel,
  TabNav,
} from '@komtru/ui-kit';
import { BadgeList } from './Badges';
import { activeSince, fulfilmentLabel, memberSinceYear } from './format';
import { passportHref, startTradeHref } from './links';
import { PassportFailed, PassportLoading } from './PassportStates';
import { ReviewList } from './Reviews';

export type PassportTab = 'listings' | 'reviews' | 'about';

export const tabOf = (raw: string | string[] | undefined): PassportTab =>
  raw === 'reviews' || raw === 'about' ? raw : 'listings';

/**
 * I2: the profile as three views of one seller. Listings are a merchant storefront, which does not exist in
 * this release, so that view says so and offers what does exist: agreeing a Trade with them directly.
 */
export function PassportTabs({ slug, tab }: { slug: string; tab: PassportTab }): React.JSX.Element {
  const passport = usePassport(slug);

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

  return (
    <ScreenColumn>
      <ScreenHeader
        title={data.displayName}
        backHref={passportHref(slug)}
        backLabel="Back to Trust Passport"
      />
      <TabNav
        aria-label={`${data.displayName} profile`}
        current={tab}
        items={[
          { id: 'listings', label: 'Listings', href: passportHref(slug, 'listings') },
          {
            id: 'reviews',
            label: `Reviews (${String(data.stats.ratingCount)})`,
            href: passportHref(slug, 'listings', 'tab=reviews'),
          },
          { id: 'about', label: 'About', href: passportHref(slug, 'listings', 'tab=about') },
        ]}
      />
      {tab === 'listings' && <ListingsTab passport={data} />}
      {tab === 'reviews' && <ReviewsTab slug={slug} passport={data} />}
      {tab === 'about' && <AboutTab passport={data} />}
    </ScreenColumn>
  );
}

function StartTrade({ passport }: { passport: Passport }): React.JSX.Element | null {
  if (passport.username === null) return null;
  return (
    <Button asChild>
      <a href={startTradeHref(passport.username)}>Start a Trade with {passport.displayName}</a>
    </Button>
  );
}

function ListingsTab({ passport }: { passport: Passport }): React.JSX.Element {
  return (
    <EmptyState
      title="No listings to browse yet"
      body={`${passport.displayName} doesn’t have a shop on Komtru yet. You can still agree the item and price together in one protected Trade.`}
      action={<StartTrade passport={passport} />}
    />
  );
}

function ReviewsTab({ slug, passport }: { slug: string; passport: Passport }): React.JSX.Element {
  const ratings = usePassportRatings(slug);
  if (ratings.isPending) return <PassportLoading />;
  if (ratings.data === undefined) {
    return (
      <LoadFailed
        title="Couldn’t load the reviews"
        body="Check your connection and try again."
        onRetry={() => {
          void ratings.refetch();
        }}
      />
    );
  }
  const items = ratings.data.pages.flatMap((page) => page.items);
  const { ratingAverage, ratingCount } = passport.stats;
  if (items.length === 0) {
    return (
      <EmptyState
        title="No reviews yet"
        body="After a Trade completes, the buyer and the seller can each review the other. Reviews show here."
        action={<StartTrade passport={passport} />}
      />
    );
  }
  return (
    <>
      {ratingAverage !== null && (
        <p className="mb-[12px] mt-0 text-[12.5px]">
          <b className="font-mono text-[18px]">{ratingAverage.toFixed(1)}</b> out of 5 from {ratingCount}{' '}
          {ratingCount === 1 ? 'review' : 'reviews'}
        </p>
      )}
      <ReviewList
        items={items}
        hasMore={ratings.hasNextPage}
        loadingMore={ratings.isFetchingNextPage}
        onMore={() => {
          void ratings.fetchNextPage();
        }}
      />
    </>
  );
}

function AboutTab({ passport }: { passport: Passport }): React.JSX.Element {
  return (
    <>
      <SectionLabel>Their record</SectionLabel>
      <dl className="m-0 grid grid-cols-2 gap-[12px] text-[12.5px]">
        <Fact label="Trades completed" value={String(passport.stats.tradesCompleted)} />
        <Fact label="Fulfilment rate" value={fulfilmentLabel(passport.stats.fulfilmentRate)} />
        <Fact label="Active since" value={activeSince(passport.memberSince)} />
        <Fact label="Member since" value={memberSinceYear(passport.memberSince)} />
        <Fact label="Unresolved disputes" value={String(passport.stats.unresolvedDisputes)} />
        <Fact
          label="Average review"
          value={
            passport.stats.ratingAverage === null ? '–' : `${passport.stats.ratingAverage.toFixed(1)} / 5`
          }
        />
      </dl>
      <SectionLabel>Behaviour score</SectionLabel>
      <p className="m-0 text-[12.5px] leading-[1.6]">
        <b className="font-mono text-[18px]">{Math.round(passport.score)}</b> out of 100. It comes from how
        often their Trades complete, the reviews they receive and disputes decided against them. It starts at
        50, so a new member is unproven, not bad.
      </p>
      <SectionLabel>Checks Komtru has run</SectionLabel>
      <BadgeList badges={passport.badges} />
      <div className="mt-[18px]">
        <StartTrade passport={passport} />
      </div>
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-[11px] text-slate">{label}</dt>
      <dd className="m-0 font-mono font-semibold">{value}</dd>
    </div>
  );
}
