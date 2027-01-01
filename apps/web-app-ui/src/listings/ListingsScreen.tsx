'use client';

import {
  useMyListings,
  usePauseListing,
  useRemoveListing,
  useUpdateListingStock,
} from '@komtru/api-client/react';
import type { MerchantListing } from '@komtru/shared-types';
import { formatNaira } from '@komtru/shared-types';
import {
  Button,
  EmptyState,
  LoadFailed,
  LoadingScreen,
  NoteBanner,
  ScreenColumn,
  ScreenHeader,
} from '@komtru/ui-kit';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { MERCHANT_STATUS_HREF } from '../trade/create/sellLimit';
import { problemMessage } from '../trade/format';
import { FileTile } from '../trade/proof/MediaGrid';

export function ListingsScreen({ certifiedMerchant }: { certifiedMerchant: boolean }): React.JSX.Element {
  if (!certifiedMerchant) {
    return (
      <ScreenColumn>
        <ScreenHeader title="My listings" backHref="/shop" backLabel="Shop" />
        <EmptyState
          title="Merchant certification required"
          body="Complete merchant certification before creating or managing listings."
        />
        <a
          href={MERCHANT_STATUS_HREF}
          className="mt-[12px] inline-flex min-h-[44px] items-center justify-center rounded-md bg-trust-indigo px-[16px] font-semibold text-pure-white"
        >
          Get merchant status
        </a>
      </ScreenColumn>
    );
  }
  return <MyListings />;
}

function MyListings(): React.JSX.Element {
  const listings = useMyListings({ page: 1, limit: 50 });
  const router = useRouter();

  if (listings.isPending) return <LoadingScreen label="Loading your listings" />;
  if (listings.isError) {
    return (
      <LoadFailed
        title="Couldn’t load your listings"
        body={problemMessage(listings.error, 'Check your connection and try again.')}
        onRetry={() => void listings.refetch()}
      />
    );
  }

  return (
    <ScreenColumn>
      <ScreenHeader title="My listings" backHref="/shop" backLabel="Shop" />
      {listings.data.items.length === 0 ? (
        <EmptyState
          title="No listings yet"
          body="Create a listing draft to keep your products and stock in one place."
        />
      ) : (
        <div className="flex flex-col gap-[10px]">
          {listings.data.items.map((listing) => (
            <ListingRow key={listing.id} listing={listing} />
          ))}
        </div>
      )}
      <div className="mt-[16px] flex flex-wrap gap-[8px]">
        <Button type="button" onClick={() => router.push('/listings/new')}>
          Create listing
        </Button>
      </div>
    </ScreenColumn>
  );
}

function ListingRow({ listing }: { listing: MerchantListing }): React.JSX.Element {
  const router = useRouter();
  const pause = usePauseListing();
  const remove = useRemoveListing();
  const updateStock = useUpdateListingStock();
  const [problem, setProblem] = useState<string>();
  const image = listing.images[0]?.fileId;
  const stockLabel =
    listing.stockQuantity === null
      ? 'Stock not tracked'
      : listing.stockQuantity === 0
        ? 'Out of stock'
        : `${listing.stockQuantity} in stock`;

  const perform = (operation: 'pause' | 'remove') => {
    setProblem(undefined);
    const mutation = operation === 'pause' ? pause : remove;
    mutation.mutate(listing.id, {
      onError: (error) => setProblem(problemMessage(error, `Couldn’t ${operation} this listing.`)),
    });
  };

  return (
    <article className="rounded-md border border-solid border-border-hairline bg-surface-primary p-[12px]">
      <div className="flex gap-[12px]">
        <div className="h-[68px] w-[68px] shrink-0 overflow-hidden rounded-md bg-surface-secondary">
          {image ? (
            <FileTile fileId={image} label={`${listing.title} photo`} />
          ) : (
            <div className="flex h-full items-center justify-center text-[11px] text-slate">No photo</div>
          )}
        </div>
        <button
          type="button"
          onClick={() => router.push(`/listings/${listing.id}`)}
          className="min-w-0 flex-1 text-left"
        >
          <span className="block truncate text-[14px] font-semibold text-midnight-text">{listing.title}</span>
          <span className="mt-[3px] block text-[12px] text-slate">
            {stockLabel} · {listing.status.replaceAll('_', ' ').toLowerCase()}
          </span>
          <span className="mt-[4px] block text-[13px] font-semibold text-midnight-text">
            {formatNaira(BigInt(listing.priceMinor))}
          </span>
        </button>
      </div>
      {listing.status === 'SOLD_OUT' && (
        <NoteBanner>
          Restocking is unavailable until category verification requirements are configured.
        </NoteBanner>
      )}
      {problem !== undefined && (
        <p role="alert" className="mt-[8px] text-[12px] text-risk-on-soft">
          {problem}
        </p>
      )}
      <div className="mt-[10px] flex flex-wrap gap-[8px]">
        <Button type="button" variant="secondary" onClick={() => router.push(`/listings/${listing.id}`)}>
          Edit &amp; stock
        </Button>
        {listing.status === 'ACTIVE' && (
          <Button
            type="button"
            variant="secondary"
            disabled={pause.isPending}
            onClick={() => perform('pause')}
          >
            Pause
          </Button>
        )}
        {listing.status === 'ACTIVE' && listing.stockQuantity !== null && listing.stockQuantity > 0 && (
          <Button
            type="button"
            variant="secondary"
            disabled={updateStock.isPending}
            onClick={() => {
              setProblem(undefined);
              updateStock.mutate(
                { id: listing.id, body: { stockQuantity: 0 } },
                { onError: (error) => setProblem(problemMessage(error, 'Couldn’t update stock.')) },
              );
            }}
          >
            Mark sold out
          </Button>
        )}
        {listing.status !== 'REMOVED' && (
          <Button type="button" variant="ghost" disabled={remove.isPending} onClick={() => perform('remove')}>
            Remove
          </Button>
        )}
      </div>
    </article>
  );
}
