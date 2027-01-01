import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import { ApiError } from '../../../platform/errors.js';
import { publish, type Tx } from '../../../platform/events/publish.js';
import { listingStatusChanged, merchantListingCreated, merchantListingUpdated } from '../domain/events.js';
import {
  canTransitionListing,
  type ListingStatus,
  type ListingStatusSource,
} from '../domain/listing-status.js';
import {
  listings,
  listingImages,
  listingStockReservations,
  listingStatusChanges,
  merchantProfiles,
} from '../infrastructure/postgres/schema/index.js';
import type { MerchantPorts } from './ports.js';

const notFound = () => new ApiError(404, 'NOT_FOUND', 'Listing not found');
const certificationRequired = () =>
  new ApiError(403, 'FORBIDDEN', 'Merchant certification is required to manage listings');
const businessVerificationRequired = () =>
  new ApiError(403, 'FORBIDDEN', 'Business verification is required to publish listings');
const invalidTransition = (from: ListingStatus, to: ListingStatus) =>
  new ApiError(409, 'CONFLICT', 'That listing status change is not allowed', `${from} cannot move to ${to}.`);
const stockUnavailable = () =>
  new ApiError(409, 'CONFLICT', 'This listing is out of stock', 'Add stock before publishing it.');
const priceOutOfRange = () =>
  new ApiError(422, 'VALIDATION_FAILED', 'The listing price is invalid', 'Enter a positive price in kobo.');

const MAX_BIGINT = 9_223_372_036_854_775_807n;

export interface ListingImageInput {
  fileId: string;
}

export interface ListingInput {
  title: string;
  description: string;
  category: string;
  priceMinor: string;
  stockQuantity: number | null;
  images: ListingImageInput[];
  videoFileId: string;
}

export type ListingPatch = Partial<ListingInput>;

export interface ListingView {
  id: string;
  sellerUserId: string;
  title: string;
  description: string;
  category: string;
  priceMinor: string;
  currency: string;
  status: ListingStatus;
  stockQuantity: number | null;
  pausedReason: string | null;
  images: { fileId: string; sortOrder: number }[];
  videoFileId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListingDeps {
  db: Db;
  ports: Pick<MerchantPorts, 'findFile' | 'categoryCodes' | 'isBusinessVerified'>;
}

export interface ListingTradeFacts {
  id: string;
  sellerUserId: string;
  category: string;
  priceMinor: string;
  stockQuantity: number | null;
}

export type ListingStockReservationOutcome =
  'RESERVED' | 'UNTRACKED' | 'OUT_OF_STOCK' | 'LISTING_NOT_FOUND' | 'ALREADY_RELEASED';

const view = (
  row: typeof listings.$inferSelect,
  images: { fileId: string; sortOrder: number }[],
): ListingView => ({
  id: row.id,
  sellerUserId: row.sellerUserId,
  title: row.title,
  description: row.description,
  category: row.category,
  priceMinor: row.priceMinor.toString(),
  currency: row.currency,
  status: row.status,
  stockQuantity: row.stockQuantity,
  pausedReason: row.pausedReason,
  images,
  videoFileId: row.videoFileRefId,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const imageRows = async (db: Pick<Db, 'select'>, listingIds: string[]) => {
  if (listingIds.length === 0) return [];
  return db
    .select({
      listingId: listingImages.listingId,
      fileId: listingImages.fileRefId,
      sortOrder: listingImages.sortOrder,
    })
    .from(listingImages)
    .where(inArray(listingImages.listingId, listingIds))
    .orderBy(asc(listingImages.sortOrder), asc(listingImages.id));
};

const imagesByListing = (rows: Awaited<ReturnType<typeof imageRows>>) => {
  const grouped = new Map<string, { fileId: string; sortOrder: number }[]>();
  for (const row of rows) {
    const items = grouped.get(row.listingId) ?? [];
    items.push({ fileId: row.fileId, sortOrder: row.sortOrder });
    grouped.set(row.listingId, items);
  }
  return grouped;
};

async function assertCertified(db: Pick<Db, 'select'>, userId: string): Promise<void> {
  const [profile] = await db
    .select({ status: merchantProfiles.certificationStatus })
    .from(merchantProfiles)
    .where(eq(merchantProfiles.userId, userId))
    .limit(1);
  if (profile?.status !== 'CERTIFIED') throw certificationRequired();
}

async function assertBusinessVerified(ports: ListingDeps['ports'], tx: Tx, userId: string): Promise<void> {
  if (!(await ports.isBusinessVerified(tx, userId))) throw businessVerificationRequired();
}

async function assertCategory(ports: ListingDeps['ports'], category: string): Promise<void> {
  if (!(await ports.categoryCodes()).includes(category)) {
    throw new ApiError(422, 'VALIDATION_FAILED', 'Choose an active trade category', undefined, [
      { path: 'category', message: `${category} is not an active category` },
    ]);
  }
}

async function assertImages(
  ports: ListingDeps['ports'],
  sellerUserId: string,
  images: ListingImageInput[],
): Promise<void> {
  const ids = images.map(({ fileId }) => fileId);
  if (new Set(ids).size !== ids.length) {
    throw new ApiError(422, 'VALIDATION_FAILED', 'A photo can only be added once', undefined, [
      { path: 'images', message: 'Remove duplicate file ids' },
    ]);
  }
  for (const { fileId } of images) {
    const file = await ports.findFile(fileId);
    if (
      !file ||
      file.uploaderUserId !== sellerUserId ||
      file.category !== 'LISTING_IMAGE' ||
      file.status !== 'ACTIVE' ||
      file.uploadState !== 'READY' ||
      file.visibility !== 'PUBLIC'
    ) {
      throw new ApiError(422, 'VALIDATION_FAILED', 'A listing photo is unavailable', undefined, [
        { path: 'images', message: 'Use your own completed listing photo uploads' },
      ]);
    }
  }
}

async function assertVideo(
  ports: ListingDeps['ports'],
  sellerUserId: string,
  videoFileId: string,
): Promise<void> {
  const file = await ports.findFile(videoFileId);
  if (
    !file ||
    file.uploaderUserId !== sellerUserId ||
    file.category !== 'LISTING_VIDEO' ||
    file.status !== 'ACTIVE' ||
    file.uploadState !== 'READY' ||
    file.visibility !== 'PUBLIC'
  ) {
    throw new ApiError(422, 'VALIDATION_FAILED', 'The listing video is unavailable', undefined, [
      { path: 'videoFileId', message: 'Use your own completed listing video upload' },
    ]);
  }
}

function assertDistinctMedia(images: ListingImageInput[], videoFileId: string): void {
  if (images.some(({ fileId }) => fileId === videoFileId)) {
    throw new ApiError(422, 'VALIDATION_FAILED', 'A file can only be used once in listing media', undefined, [
      { path: 'videoFileId', message: 'Choose a different file for the video' },
    ]);
  }
}

const toPrice = (value: string): bigint => {
  if (!/^[1-9]\d*$/.test(value)) throw priceOutOfRange();
  const amount = BigInt(value);
  if (amount > MAX_BIGINT) throw priceOutOfRange();
  return amount;
};

async function ownedListing(db: Pick<Db, 'select'>, sellerUserId: string, listingId: string, lock = false) {
  const query = db
    .select()
    .from(listings)
    .where(and(eq(listings.id, listingId), eq(listings.sellerUserId, sellerUserId)))
    .limit(1);
  const [row] = lock ? await query.for('update') : await query;
  if (!row) throw notFound();
  return row;
}

export async function listMyListings(
  db: Db,
  input: { sellerUserId: string; page: number; limit: number; status?: ListingStatus },
): Promise<{ items: ListingView[]; page: number; limit: number; total: number }> {
  const where = input.status
    ? and(eq(listings.sellerUserId, input.sellerUserId), eq(listings.status, input.status))
    : eq(listings.sellerUserId, input.sellerUserId);
  const rows = await db
    .select()
    .from(listings)
    .where(where)
    .orderBy(sql`${listings.updatedAt} DESC`, sql`${listings.id} DESC`)
    .limit(input.limit)
    .offset((input.page - 1) * input.limit);
  const [total] = await db.select({ value: count() }).from(listings).where(where);
  const images = imagesByListing(
    await imageRows(
      db,
      rows.map(({ id }) => id),
    ),
  );
  return {
    items: rows.map((row) => view(row, images.get(row.id) ?? [])),
    page: input.page,
    limit: input.limit,
    total: total?.value ?? 0,
  };
}

export async function getMyListing(
  db: Db,
  input: { sellerUserId: string; listingId: string },
): Promise<ListingView> {
  const row = await ownedListing(db, input.sellerUserId, input.listingId);
  const images = imagesByListing(await imageRows(db, [row.id]));
  return view(row, images.get(row.id) ?? []);
}

export async function createListing(
  deps: ListingDeps,
  sellerUserId: string,
  input: ListingInput,
): Promise<ListingView> {
  const priceMinor = toPrice(input.priceMinor);
  await assertCertified(deps.db, sellerUserId);
  await assertCategory(deps.ports, input.category);
  await assertImages(deps.ports, sellerUserId, input.images);
  await assertVideo(deps.ports, sellerUserId, input.videoFileId);
  assertDistinctMedia(input.images, input.videoFileId);

  return deps.db.transaction(async (tx) => {
    await assertCertified(tx, sellerUserId);
    const [created] = await tx
      .insert(listings)
      .values({
        sellerUserId,
        title: input.title,
        description: input.description,
        category: input.category,
        priceMinor,
        stockQuantity: input.stockQuantity,
        videoFileRefId: input.videoFileId,
      })
      .returning();
    if (!created) throw new Error('merchant: listing insert returned no row');

    if (input.images.length > 0) {
      await tx.insert(listingImages).values(
        input.images.map(({ fileId }, sortOrder) => ({
          listingId: created.id,
          fileRefId: fileId,
          sortOrder,
        })),
      );
    }
    await tx.insert(listingStatusChanges).values({
      listingId: created.id,
      fromStatus: null,
      toStatus: 'DRAFT',
      source: 'SELLER',
    });
    await publish(tx, merchantListingCreated, {
      payload: { listingId: created.id, sellerUserId, category: created.category },
      aggregateType: 'merchant.listing',
      aggregateId: created.id,
      actor: { type: 'CONSUMER', id: sellerUserId },
    });
    return view(
      created,
      input.images.map(({ fileId }, sortOrder) => ({ fileId, sortOrder })),
    );
  });
}

export async function updateListing(
  deps: ListingDeps,
  input: { sellerUserId: string; listingId: string; patch: ListingPatch },
): Promise<ListingView> {
  const { db, ports } = deps;
  await assertCertified(db, input.sellerUserId);
  const priceMinor = input.patch.priceMinor === undefined ? undefined : toPrice(input.patch.priceMinor);
  if (input.patch.category !== undefined) await assertCategory(ports, input.patch.category);
  if (input.patch.images !== undefined) await assertImages(ports, input.sellerUserId, input.patch.images);
  if (input.patch.videoFileId !== undefined) {
    await assertVideo(ports, input.sellerUserId, input.patch.videoFileId);
  }

  return db.transaction(async (tx) => {
    await assertCertified(tx, input.sellerUserId);
    const current = await ownedListing(tx, input.sellerUserId, input.listingId, true);
    if (current.status === 'REMOVED') {
      throw new ApiError(409, 'CONFLICT', 'A removed listing cannot be edited');
    }
    const videoFileId = input.patch.videoFileId ?? current.videoFileRefId;
    if (input.patch.images !== undefined && videoFileId !== null) {
      assertDistinctMedia(input.patch.images, videoFileId);
    }
    if (input.patch.videoFileId !== undefined && input.patch.images === undefined) {
      const currentImages = await imageRows(tx, [current.id]);
      if (currentImages.some(({ fileId }) => fileId === input.patch.videoFileId)) {
        assertDistinctMedia(currentImages, input.patch.videoFileId);
      }
    }
    let status = current.status;
    if (input.patch.stockQuantity === 0 && current.status === 'ACTIVE') status = 'SOLD_OUT';
    if (
      input.patch.stockQuantity !== undefined &&
      input.patch.stockQuantity !== 0 &&
      current.status === 'SOLD_OUT'
    ) {
      throw new ApiError(
        409,
        'CONFLICT',
        'This listing needs to be published again',
        'Publish it again after adding stock.',
      );
    }
    const changes: Partial<typeof listings.$inferInsert> = {};
    if (input.patch.title !== undefined) changes.title = input.patch.title;
    if (input.patch.description !== undefined) changes.description = input.patch.description;
    if (input.patch.category !== undefined) changes.category = input.patch.category;
    if (priceMinor !== undefined) changes.priceMinor = priceMinor;
    if (input.patch.stockQuantity !== undefined) changes.stockQuantity = input.patch.stockQuantity;
    if (input.patch.videoFileId !== undefined) changes.videoFileRefId = input.patch.videoFileId;

    const [updated] = await tx
      .update(listings)
      .set({ ...changes, status, updatedAt: sql`now()` })
      .where(eq(listings.id, current.id))
      .returning();
    if (!updated) throw new Error('merchant: listing update returned no row');

    if (status !== current.status) {
      await recordStatusChange(tx, {
        listingId: current.id,
        sellerUserId: input.sellerUserId,
        fromStatus: current.status,
        toStatus: status,
        source: 'SELLER',
      });
    }

    if (input.patch.images !== undefined) {
      await tx.delete(listingImages).where(eq(listingImages.listingId, current.id));
      if (input.patch.images.length > 0) {
        await tx.insert(listingImages).values(
          input.patch.images.map(({ fileId }, sortOrder) => ({
            listingId: current.id,
            fileRefId: fileId,
            sortOrder,
          })),
        );
      }
    }
    await publish(tx, merchantListingUpdated, {
      payload: {
        listingId: current.id,
        sellerUserId: input.sellerUserId,
        fields: Object.keys(input.patch),
      },
      aggregateType: 'merchant.listing',
      aggregateId: current.id,
      actor: { type: 'CONSUMER', id: input.sellerUserId },
    });
    const images = input.patch.images?.map(({ fileId }, sortOrder) => ({ fileId, sortOrder }));
    if (images) return view(updated, images);
    const rows = await imageRows(tx, [current.id]);
    return view(
      updated,
      rows.map(({ fileId, sortOrder }) => ({ fileId, sortOrder })),
    );
  });
}

export async function setListingStock(
  deps: ListingDeps,
  input: { sellerUserId: string; listingId: string; stockQuantity: number | null },
): Promise<ListingView> {
  const { db } = deps;
  await assertCertified(db, input.sellerUserId);
  return db.transaction(async (tx) => {
    await assertCertified(tx, input.sellerUserId);
    const current = await ownedListing(tx, input.sellerUserId, input.listingId, true);
    if (current.status === 'REMOVED')
      throw new ApiError(409, 'CONFLICT', 'A removed listing cannot be restocked');
    let status = current.status;
    if (input.stockQuantity === 0 && current.status === 'ACTIVE') status = 'SOLD_OUT';
    if (input.stockQuantity !== 0 && current.status === 'SOLD_OUT') {
      throw new ApiError(
        409,
        'CONFLICT',
        'This listing needs to be published again',
        'Publish it again after adding stock.',
      );
    }
    if (status !== current.status && !canTransitionListing(current.status, status)) {
      throw invalidTransition(current.status, status);
    }
    const [updated] = await tx
      .update(listings)
      .set({ stockQuantity: input.stockQuantity, status, updatedAt: sql`now()` })
      .where(eq(listings.id, current.id))
      .returning();
    if (!updated) throw new Error('merchant: stock update returned no row');

    if (status !== current.status) {
      await recordStatusChange(tx, {
        listingId: current.id,
        sellerUserId: input.sellerUserId,
        fromStatus: current.status,
        toStatus: status,
        source: 'SELLER',
      });
    }
    if (input.stockQuantity !== current.stockQuantity) {
      await publish(tx, merchantListingUpdated, {
        payload: { listingId: current.id, sellerUserId: input.sellerUserId, fields: ['stockQuantity'] },
        aggregateType: 'merchant.listing',
        aggregateId: current.id,
        actor: { type: 'CONSUMER', id: input.sellerUserId },
      });
    }
    const rows = await imageRows(tx, [current.id]);
    return view(
      updated,
      rows.map(({ fileId, sortOrder }) => ({ fileId, sortOrder })),
    );
  });
}

async function recordStatusChange(
  tx: Tx,
  input: {
    listingId: string;
    sellerUserId: string;
    fromStatus: ListingStatus;
    toStatus: ListingStatus;
    source: ListingStatusSource;
  },
): Promise<void> {
  const { sellerUserId, ...statusChange } = input;
  await tx.insert(listingStatusChanges).values(statusChange);
  await publish(tx, listingStatusChanged, {
    payload: input,
    aggregateType: 'merchant.listing',
    aggregateId: input.listingId,
    ...(input.source === 'SELLER' ? { actor: { type: 'CONSUMER' as const, id: sellerUserId } } : {}),
  });
}

export async function changeListingStatus(
  deps: ListingDeps,
  input: {
    sellerUserId: string;
    listingId: string;
    toStatus: ListingStatus;
    source?: ListingStatusSource;
  },
): Promise<ListingView> {
  const { db } = deps;
  await assertCertified(db, input.sellerUserId);
  return db.transaction(async (tx) => {
    await assertCertified(tx, input.sellerUserId);
    const current = await ownedListing(tx, input.sellerUserId, input.listingId, true);
    if (current.status === input.toStatus) {
      const rows = await imageRows(tx, [current.id]);
      return view(
        current,
        rows.map(({ fileId, sortOrder }) => ({ fileId, sortOrder })),
      );
    }
    if (!canTransitionListing(current.status, input.toStatus)) {
      throw invalidTransition(current.status, input.toStatus);
    }
    if (input.toStatus === 'ACTIVE') {
      await assertBusinessVerified(deps.ports, tx, input.sellerUserId);
      if (current.stockQuantity === 0) throw stockUnavailable();
      await assertCategory(deps.ports, current.category);
    }
    const [updated] = await tx
      .update(listings)
      .set({
        status: input.toStatus,
        pausedReason: input.toStatus === 'PAUSED' ? 'SELLER_PAUSED' : null,
        updatedAt: sql`now()`,
      })
      .where(eq(listings.id, current.id))
      .returning();
    if (!updated) throw new Error('merchant: listing status update returned no row');
    await recordStatusChange(tx, {
      listingId: current.id,
      sellerUserId: input.sellerUserId,
      fromStatus: current.status,
      toStatus: input.toStatus,
      source: input.source ?? 'SELLER',
    });
    const rows = await imageRows(tx, [current.id]);
    return view(
      updated,
      rows.map(({ fileId, sortOrder }) => ({ fileId, sortOrder })),
    );
  });
}

export async function pauseListingsForSeller(
  tx: Tx,
  input: {
    sellerUserId: string;
    source: Exclude<ListingStatusSource, 'SELLER'>;
    reason: string;
  },
): Promise<number> {
  const active = await tx
    .select({ id: listings.id, status: listings.status })
    .from(listings)
    .where(and(eq(listings.sellerUserId, input.sellerUserId), eq(listings.status, 'ACTIVE')))
    .for('update');
  for (const listing of active) {
    const [updated] = await tx
      .update(listings)
      .set({ status: 'PAUSED', pausedReason: input.reason, updatedAt: sql`now()` })
      .where(and(eq(listings.id, listing.id), eq(listings.status, 'ACTIVE')))
      .returning({ id: listings.id });
    if (!updated) continue;
    await recordStatusChange(tx, {
      listingId: listing.id,
      sellerUserId: input.sellerUserId,
      fromStatus: listing.status,
      toStatus: 'PAUSED',
      source: input.source,
    });
  }
  return active.length;
}

/** A buyer may start a listing trade only from a currently published listing. */
export async function getListingForTrade(tx: Tx, listingId: string): Promise<ListingTradeFacts | undefined> {
  const [row] = await tx
    .select({
      id: listings.id,
      sellerUserId: listings.sellerUserId,
      category: listings.category,
      priceMinor: listings.priceMinor,
      stockQuantity: listings.stockQuantity,
    })
    .from(listings)
    .where(and(eq(listings.id, listingId), eq(listings.status, 'ACTIVE')))
    .for('update');
  return row ? { ...row, priceMinor: row.priceMinor.toString() } : undefined;
}

/**
 * Reserves one tracked unit when escrow is funded. The listing row lock serializes separate trades
 * competing for the last unit; the reservation row makes retries idempotent.
 */
export async function reserveListingStock(
  tx: Tx,
  input: { listingId: string; tradeId: string },
): Promise<ListingStockReservationOutcome> {
  const [existing] = await tx
    .select({ status: listingStockReservations.status })
    .from(listingStockReservations)
    .where(eq(listingStockReservations.tradeId, input.tradeId))
    .for('update');
  if (existing?.status === 'RESERVED' || existing?.status === 'UNTRACKED') return existing.status;
  if (existing) return 'ALREADY_RELEASED';

  const [listing] = await tx.select().from(listings).where(eq(listings.id, input.listingId)).for('update');
  if (!listing) return 'LISTING_NOT_FOUND';

  if (listing.stockQuantity === null) {
    await tx.insert(listingStockReservations).values({
      tradeId: input.tradeId,
      listingId: input.listingId,
      status: 'UNTRACKED',
    });
    return 'UNTRACKED';
  }
  if (listing.stockQuantity < 1) return 'OUT_OF_STOCK';

  const stockQuantity = listing.stockQuantity - 1;
  const status = listing.status === 'ACTIVE' && stockQuantity === 0 ? 'SOLD_OUT' : listing.status;
  await tx
    .update(listings)
    .set({ stockQuantity, status, updatedAt: sql`now()` })
    .where(eq(listings.id, listing.id));
  if (status !== listing.status) {
    await recordStatusChange(tx, {
      listingId: listing.id,
      sellerUserId: listing.sellerUserId,
      fromStatus: listing.status,
      toStatus: status,
      source: 'SYSTEM_STOCK_RESERVATION',
    });
  }
  await tx.insert(listingStockReservations).values({
    tradeId: input.tradeId,
    listingId: input.listingId,
    status: 'RESERVED',
  });
  return 'RESERVED';
}

/** A full cancellation/refund returns a reserved unit once; partial dispute refunds do not call this. */
export async function releaseListingStock(tx: Tx, tradeId: string): Promise<void> {
  const [reservation] = await tx
    .select()
    .from(listingStockReservations)
    .where(eq(listingStockReservations.tradeId, tradeId))
    .for('update');
  if (!reservation || reservation.status === 'RELEASED') return;

  if (reservation.status === 'RESERVED') {
    const [listing] = await tx
      .select()
      .from(listings)
      .where(eq(listings.id, reservation.listingId))
      .for('update');
    if (!listing) throw new Error(`merchant: reserved listing ${reservation.listingId} is missing`);
    if (listing.stockQuantity !== null) {
      await tx
        .update(listings)
        .set({ stockQuantity: listing.stockQuantity + 1, updatedAt: sql`now()` })
        .where(eq(listings.id, listing.id));
    }
  }
  await tx
    .update(listingStockReservations)
    .set({ status: 'RELEASED', releasedAt: sql`now()` })
    .where(eq(listingStockReservations.tradeId, tradeId));
}
