'use client';

import { UploadError, uploadFile } from '@komtru/api-client';
import type { MerchantListing } from '@komtru/shared-types';
import { formatNaira, nairaToKobo } from '@komtru/shared-types';
import {
  useApiClient,
  useCreateListing,
  useMyListing,
  usePauseListing,
  usePublishListing,
  useRemoveListing,
  useTradeStandards,
  useUpdateListing,
} from '@komtru/api-client/react';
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

const LISTING_IMAGE = { category: 'LISTING_IMAGE', visibility: 'PUBLIC' } as const;

export function ListingEditor({
  id,
  certifiedMerchant,
}: {
  id?: string;
  certifiedMerchant: boolean;
}): React.JSX.Element {
  if (!certifiedMerchant) {
    return (
      <ScreenColumn>
        <ScreenHeader title={id ? 'Edit listing' : 'New listing'} backHref="/shop" backLabel="Shop" />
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
  if (!id) return <EditorForm />;
  return <ExistingListingEditor id={id} />;
}

function ExistingListingEditor({ id }: { id: string }): React.JSX.Element {
  const listing = useMyListing(id);
  if (listing.isPending) return <LoadingScreen label="Loading the listing" />;
  if (listing.isError) {
    return (
      <LoadFailed
        title="Couldn’t open this listing"
        body={problemMessage(listing.error, 'Check your connection and try again.')}
        onRetry={() => void listing.refetch()}
      />
    );
  }
  return <EditorForm id={id} initial={listing.data} />;
}

function EditorForm({ id, initial }: { id?: string; initial?: MerchantListing }): React.JSX.Element {
  const router = useRouter();
  const client = useApiClient();
  const standards = useTradeStandards();
  const create = useCreateListing();
  const update = useUpdateListing();
  const publish = usePublishListing();
  const pause = usePauseListing();
  const remove = useRemoveListing();
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [category, setCategory] = useState(initial?.category ?? '');
  const [price, setPrice] = useState(
    initial ? formatNaira(BigInt(initial.priceMinor)).replace(/^₦/, '') : '',
  );
  const [stock, setStock] = useState(initial?.stockQuantity?.toString() ?? '');
  const [images, setImages] = useState<string[]>(initial?.images.map(({ fileId }) => fileId) ?? []);
  const [videoFileId, setVideoFileId] = useState<string | undefined>(initial?.videoFileId ?? undefined);
  const [uploading, setUploading] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const saving = create.isPending || update.isPending || uploading;

  if (standards.isPending) return <LoadingScreen label="Loading categories" />;
  if (standards.isError) {
    return (
      <LoadFailed
        title="Couldn’t load categories"
        body={problemMessage(standards.error, 'Check your connection and try again.')}
        onRetry={() => void standards.refetch()}
      />
    );
  }
  if (standards.data.length === 0) {
    return (
      <ScreenColumn>
        <ScreenHeader title={id ? 'Edit listing' : 'New listing'} backHref="/listings" backLabel="Listings" />
        <EmptyState
          title="No categories are available"
          body="Try again when a trade category has been opened."
        />
      </ScreenColumn>
    );
  }

  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (images.length + files.length > 20) {
      setProblem('A listing can have at most 20 photos.');
      return;
    }
    setProblem(undefined);
    setUploading(true);
    try {
      for (const file of files) {
        const fileId = await uploadFile(client, file, LISTING_IMAGE);
        setImages((current) => [...current, fileId]);
      }
    } catch (error) {
      setProblem(
        error instanceof UploadError
          ? error.message
          : problemMessage(error, 'Couldn’t upload that photo. Try again.'),
      );
    } finally {
      setUploading(false);
    }
  };

  const handleVideoUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const [file] = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (!file) return;
    setProblem(undefined);
    setUploading(true);
    try {
      setVideoFileId(await uploadFile(client, file, { category: 'LISTING_VIDEO', visibility: 'PUBLIC' }));
    } catch (error) {
      setProblem(
        error instanceof UploadError
          ? error.message
          : problemMessage(error, 'Couldn’t upload that video. Try again.'),
      );
    } finally {
      setUploading(false);
    }
  };

  const save = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProblem(undefined);
    setNotice(undefined);
    if (images.length < 3) {
      setProblem('Add at least 3 photos before saving this listing.');
      return;
    }
    if (!videoFileId) {
      setProblem('Add a video before saving this listing.');
      return;
    }
    let priceMinor: string;
    try {
      const amount = nairaToKobo(price);
      if (amount <= 0n || amount > 9_223_372_036_854_775_807n) throw new RangeError();
      priceMinor = amount.toString();
    } catch {
      setProblem('Enter a positive price in naira, with up to two decimal places.');
      return;
    }
    const stockQuantity = stock.trim() === '' ? null : Number(stock);
    if (
      stockQuantity !== null &&
      (!Number.isSafeInteger(stockQuantity) || stockQuantity < 0 || stockQuantity > 2_147_483_647)
    ) {
      setProblem('Enter a whole stock quantity from 0 to 2,147,483,647, or leave it blank.');
      return;
    }
    const body = {
      title,
      description,
      category,
      priceMinor,
      stockQuantity,
      images: images.map((fileId) => ({ fileId })),
      videoFileId,
    };
    const onSuccess = () => router.push('/listings');
    const onError = (error: unknown) =>
      setProblem(problemMessage(error, 'Couldn’t save this listing. Check your connection and try again.'));
    if (id) update.mutate({ id, body }, { onSuccess, onError });
    else create.mutate(body, { onSuccess, onError });
  };

  const runStatusAction = (action: 'publish' | 'pause' | 'remove') => {
    if (!id) return;
    setProblem(undefined);
    setNotice(undefined);
    const mutation = action === 'publish' ? publish : action === 'pause' ? pause : remove;
    mutation.mutate(id, {
      onSuccess: () =>
        setNotice(
          action === 'publish'
            ? 'Listing published.'
            : action === 'pause'
              ? 'Listing paused.'
              : 'Listing removed.',
        ),
      onError: (error) => setProblem(problemMessage(error, `Couldn’t ${action} this listing.`)),
    });
  };

  return (
    <ScreenColumn>
      <ScreenHeader title={id ? 'Edit listing' : 'New listing'} backHref="/listings" backLabel="Listings" />
      {initial?.status === 'SOLD_OUT' && (
        <NoteBanner>
          This listing is sold out. Restocking and publishing again are unavailable until category
          verification requirements are configured.
        </NoteBanner>
      )}
      {problem !== undefined && (
        <p role="alert" className="mb-[12px] text-[13px] text-risk-on-soft">
          {problem}
        </p>
      )}
      {notice !== undefined && (
        <p role="status" className="mb-[12px] text-[13px] text-trust-emerald">
          {notice}
        </p>
      )}
      <form className="flex flex-col gap-[14px]" onSubmit={save}>
        <label className="flex flex-col gap-[5px] text-[12px] font-semibold text-midnight-text">
          Product photos
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            disabled={uploading || images.length >= 20}
            onChange={(event) => void handleUpload(event)}
            className="rounded-md border border-solid border-border-hairline bg-surface-primary p-[10px] text-[12px]"
          />
        </label>
        <p className="m-0 text-[11px] text-slate">Add at least 3 photos, up to 20.</p>
        {images.length > 0 && (
          <div className="grid grid-cols-3 gap-[8px]">
            {images.map((fileId, index) => (
              <div key={fileId} className="relative">
                <FileTile fileId={fileId} label={`Listing photo ${index + 1}`} />
                <button
                  type="button"
                  aria-label={`Remove photo ${index + 1}`}
                  onClick={() => setImages((current) => current.filter((id) => id !== fileId))}
                  className="absolute right-[5px] top-[5px] rounded-full border-0 bg-komtru-midnight px-[7px] py-[4px] text-[11px] text-pure-white"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
        <label className="flex flex-col gap-[5px] text-[12px] font-semibold text-midnight-text">
          Product video
          <input
            type="file"
            accept="video/mp4,video/quicktime,video/webm"
            capture="environment"
            disabled={uploading}
            onChange={(event) => void handleVideoUpload(event)}
            className="rounded-md border border-solid border-border-hairline bg-surface-primary p-[10px] text-[12px]"
          />
        </label>
        <p className="m-0 text-[11px] text-slate">
          Add one video of the item, up to the platform upload limit.
        </p>
        {videoFileId && (
          <div className="relative w-1/2">
            <FileTile fileId={videoFileId} label="Listing video" />
            <button
              type="button"
              aria-label="Remove listing video"
              onClick={() => setVideoFileId(undefined)}
              className="absolute right-[5px] top-[5px] rounded-full border-0 bg-komtru-midnight px-[7px] py-[4px] text-[11px] text-pure-white"
            >
              Remove
            </button>
          </div>
        )}
        <Field label="Title">
          <input
            required
            maxLength={160}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className={INPUT}
          />
        </Field>
        <Field label="Description">
          <textarea
            required
            maxLength={5000}
            rows={4}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            className={INPUT}
          />
        </Field>
        <Field label="Category">
          <select
            required
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className={INPUT}
          >
            <option value="" disabled>
              Choose a category
            </option>
            {standards.data.map((standard) => (
              <option key={standard.categoryCode} value={standard.categoryCode}>
                {standard.categoryName}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Price (NGN)">
          <input
            required
            inputMode="decimal"
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            className={INPUT}
            placeholder="452,000.00"
          />
        </Field>
        <Field label="Stock quantity (leave blank to not track stock)">
          <input
            type="number"
            min={0}
            max={2_147_483_647}
            step={1}
            value={stock}
            onChange={(event) => setStock(event.target.value)}
            className={INPUT}
          />
        </Field>
        <div className="flex flex-wrap gap-[8px]">
          <Button type="submit" disabled={saving || initial?.status === 'REMOVED'}>
            {saving ? 'Saving…' : id ? 'Save changes' : 'Save draft'}
          </Button>
          {initial && initial.status !== 'ACTIVE' && initial.status !== 'REMOVED' && (
            <Button
              type="button"
              variant="secondary"
              disabled={publish.isPending}
              onClick={() => runStatusAction('publish')}
            >
              Publish
            </Button>
          )}
          {initial?.status === 'ACTIVE' && (
            <Button
              type="button"
              variant="secondary"
              disabled={pause.isPending}
              onClick={() => runStatusAction('pause')}
            >
              Pause
            </Button>
          )}
          {initial && initial.status !== 'REMOVED' && (
            <Button
              type="button"
              variant="ghost"
              disabled={remove.isPending}
              onClick={() => runStatusAction('remove')}
            >
              Remove
            </Button>
          )}
        </div>
      </form>
    </ScreenColumn>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <label className="flex flex-col gap-[5px] text-[12px] font-semibold text-midnight-text">
      {label}
      {children}
    </label>
  );
}

const INPUT =
  'w-full rounded-md border border-solid border-border-hairline bg-surface-primary px-[12px] py-[10px] text-[13px] text-midnight-text focus-visible:outline-[2.5px] focus-visible:outline-trust-indigo';
