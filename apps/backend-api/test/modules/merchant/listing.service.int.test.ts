import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  changeListingStatus,
  createListing,
  getListingForTrade,
  releaseListingStock,
  reserveListingStock,
} from '../../../src/modules/merchant/services/listing.service.js';
import { bindPorts } from '../../../src/modules/merchant/infrastructure/ports.js';
import { createEncryption } from '../../../src/platform/crypto/encryption.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { insertUser } from '../identity/infrastructure/postgres/support.js';
import { seedUser, testConfig, testLogger } from '../identity/support.js';
import { stubPorts } from './support.js';

describe.runIf(infraEnabled)('merchant listings (F-041)', () => {
  const t = useTestDatabase();

  const listingFor = async (stockQuantity: number | null, businessVerified = true) => {
    const { userId } = await seedUser(t.app());
    const ports = stubPorts();
    ports.businessVerified = businessVerified;
    const applicationRows = await t
      .owner()
      .query<{ id: string }>(
        `INSERT INTO merchant.merchant_applications (user_id) VALUES ($1) RETURNING id`,
        [userId],
      );
    const applicationId = applicationRows.rows[0]?.id;
    if (!applicationId) throw new Error('test merchant application insert returned no id');
    await t.owner().query(
      `INSERT INTO merchant.merchant_profiles
         (user_id, application_id, business_name, business_type, storefront_slug, certified_at)
       VALUES ($1, $2, 'Shop', 'REGISTERED_BUSINESS', $3, now())`,
      [userId, applicationId, `shop-${randomUUID().replaceAll('-', '').slice(0, 12)}`],
    );
    const videoFileId = randomUUID();
    ports.files.set(videoFileId, {
      id: videoFileId,
      uploaderUserId: userId,
      category: 'LISTING_VIDEO',
      status: 'ACTIVE',
      visibility: 'PUBLIC',
      uploadState: 'READY',
      contentType: 'video/mp4',
    });
    const deps = { db: t.db(), ports };
    const listing = await createListing(deps, userId, {
      title: 'Phone',
      description: 'A listed phone',
      category: 'PHONES',
      priceMinor: '45000000',
      stockQuantity,
      images: [],
      videoFileId,
    });
    return { deps, listing, userId };
  };

  it('uses the current BUSINESS_VERIFIED or higher identity level as the publish threshold', async () => {
    const config = testConfig();
    const ports = bindPorts({
      db: t.db(),
      config,
      logger: testLogger,
      queues: {} as never,
      encryption: createEncryption(config),
    });
    const identityVerified = await insertUser(t.owner(), { verification_level: 'IDENTITY_VERIFIED' });
    const businessVerified = await insertUser(t.owner(), { verification_level: 'BUSINESS_VERIFIED' });
    const enhanced = await insertUser(t.owner(), { verification_level: 'ENHANCED' });

    const level = (userId: string) => t.db().transaction((tx) => ports.isBusinessVerified(tx, userId));
    expect(await level(identityVerified)).toBe(false);
    expect(await level(businessVerified)).toBe(true);
    expect(await level(enhanced)).toBe(true);
  });

  it('requires BUSINESS_VERIFIED for every listing publish or republish', async () => {
    const { deps, listing, userId } = await listingFor(2, false);

    await expect(
      changeListingStatus(deps, { sellerUserId: userId, listingId: listing.id, toStatus: 'ACTIVE' }),
    ).rejects.toMatchObject({ status: 403, title: 'Business verification is required to publish listings' });

    deps.ports.businessVerified = true;
    expect(
      await changeListingStatus(deps, { sellerUserId: userId, listingId: listing.id, toStatus: 'ACTIVE' }),
    ).toMatchObject({ id: listing.id, status: 'ACTIVE' });
  });

  it('serializes competing reservations and releases one full-refund reservation only once', async () => {
    const { deps, listing, userId } = await listingFor(1);
    await changeListingStatus(deps, { sellerUserId: userId, listingId: listing.id, toStatus: 'ACTIVE' });
    expect(await t.db().transaction((tx) => getListingForTrade(tx, listing.id))).toMatchObject({
      id: listing.id,
      stockQuantity: 1,
    });

    const tradeIds = [randomUUID(), randomUUID()];
    const outcomes = await Promise.all(
      tradeIds.map((tradeId) =>
        t.db().transaction((tx) => reserveListingStock(tx, { listingId: listing.id, tradeId })),
      ),
    );
    expect([...outcomes].sort()).toEqual(['OUT_OF_STOCK', 'RESERVED']);
    const reservedTradeId = tradeIds[outcomes.indexOf('RESERVED')];
    expect(reservedTradeId).toBeDefined();
    if (!reservedTradeId) throw new Error('one reservation should win');

    await t.db().transaction((tx) => releaseListingStock(tx, reservedTradeId));
    await t.db().transaction((tx) => releaseListingStock(tx, reservedTradeId));
    const result = await t
      .owner()
      .query<{ stock_quantity: number; status: string }>(
        `SELECT stock_quantity, status FROM merchant.listings WHERE id = $1`,
        [listing.id],
      );
    expect(result.rows[0]).toEqual({ stock_quantity: 1, status: 'SOLD_OUT' });
  });

  it('records an untracked listing without changing its null stock quantity', async () => {
    const { deps, listing, userId } = await listingFor(null);
    await changeListingStatus(deps, { sellerUserId: userId, listingId: listing.id, toStatus: 'ACTIVE' });
    const tradeId = randomUUID();

    expect(
      await t.db().transaction((tx) => reserveListingStock(tx, { listingId: listing.id, tradeId })),
    ).toBe('UNTRACKED');
    await t.db().transaction((tx) => releaseListingStock(tx, tradeId));
    const result = await t
      .owner()
      .query<{ stock_quantity: number | null }>(
        `SELECT stock_quantity FROM merchant.listings WHERE id = $1`,
        [listing.id],
      );
    expect(result.rows[0]?.stock_quantity).toBeNull();
  });
});
