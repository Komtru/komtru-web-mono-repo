// O2 against the real database: `GET /trades/:id/terms/versions`, the read that makes a superseded
// counter-proposal visible. Two features (F-023's CWT-S02 and F-068's DX-13) could not draw what the
// previous version said, because every read was single-row by `currentTermsVersionId`.
//
// Skipped unless KOMTRU_INFRA_TESTS=1.
import { randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { NO_LOOKUP_BUDGET, skeleton } from '../../../../src/modules/identity/index.js';
import { snapshotFees } from '../../../../src/modules/config/index.js';
import type { TradeDeps, TradeStandard } from '../../../../src/modules/trades/services/ports.js';
import {
  acceptProposal,
  counterPropose,
  createProposal,
  sendProposal,
} from '../../../../src/modules/trades/services/proposal.service.js';
import { listTermsVersions } from '../../../../src/modules/trades/services/termsVersions.service.js';
import { createEncryption } from '../../../../src/platform/crypto/encryption.js';
import { createHmacHasher } from '../../../../src/platform/crypto/hmac.js';
import type { ApiError } from '../../../../src/platform/errors.js';
import { infraEnabled } from '../../../support/db-urls.js';
import { useTestDatabase } from '../../../support/db.js';
import { insertUser } from '../../identity/infrastructure/postgres/support.js';
import { testConfig, testLogger } from '../../identity/support.js';
import { insertRow } from '../support.js';

const categoryId = randomUUID();
const standard: TradeStandard = {
  versionId: randomUUID(),
  categoryId,
  categoryCode: 'PHONES',
  categoryName: 'Phones',
  versionNumber: 3,
  createdAt: new Date(),
  inspectionWindowHours: 72,
  itemSpecFields: [
    { key: 'brand', label: 'Brand', required: true },
    { key: 'notes', label: 'Notes', required: false },
  ],
  proofMedia: { minPhotos: 0, requireVideo: false },
  imeiVerification: false,
  deliveryDeadlineDays: 7,
};
const SPEC = { brand: 'Apple' };
const PRICE = 45_000_000n;
const COUNTER = 46_000_000n;
const RECOUNTER = 45_500_000n;

const failure = async (promise: Promise<unknown>): Promise<ApiError> => {
  try {
    await promise;
  } catch (error) {
    return error as ApiError;
  }
  throw new Error('expected a rejection');
};

describe.runIf(infraEnabled)('terms versions (O2)', () => {
  const t = useTestDatabase();
  /** Finished uploads by id: a seller's proposal cannot be sent without proof of the item. */
  const files = new Map<string, { contentType: string; uploaderUserId: string; visibility: string }>();

  const upload = (uploaderUserId: string) => {
    const id = randomUUID();
    files.set(id, { contentType: 'image/jpeg', uploaderUserId, visibility: 'PRIVATE_CASE' });
    return id;
  };

  const deps = (): TradeDeps => ({
    db: t.db(),
    cities: (_db, ids) => Promise.resolve(ids.map((id) => ({ id, active: true })) as never),
    party: { db: t.db(), budget: NO_LOOKUP_BUDGET },
    invitations: {
      db: t.db(),
      hasher: createHmacHasher('a-pepper-for-tests-0123456789abc'),
      encryption: createEncryption(testConfig({ ENCRYPTION_KEY: randomBytes(32).toString('hex') })),
      logger: testLogger,
    },
    standards: { current: () => Promise.resolve(standard), pinned: () => Promise.resolve(standard) },
    proofFiles: (_tx, ids) =>
      Promise.resolve(
        ids.flatMap((id) => {
          const file = files.get(id);
          return file ? [{ id, ...file, grantedUserIds: [] }] : [];
        }),
      ),
    grantProofAccess: () => Promise.resolve(),
    revokeProofAccess: () => Promise.resolve(),
    snapshotFees,
    sellLimit: () => ({ perTradeMinor: 10n ** 15n, perDayMinor: 10n ** 15n }),
    graceHours: () => Promise.resolve(48),
    paymentDeadlineHours: () => Promise.resolve(24),
    now: () => new Date(),
    displays: () => Promise.resolve(new Map()),
  });

  const person = async (username: string) => ({
    id: await insertUser(t.owner(), {
      status: 'ACTIVE',
      verification_level: 'CONTACT_VERIFIED',
      username,
      username_skeleton: skeleton(username),
    }),
    username,
  });

  const address = async (userId: string) =>
    insertRow(t.owner(), 'identity.user_addresses', {
      user_id: userId,
      label: 'Home',
      recipient_name: 'Jane Doe',
      recipient_phone: '+2348012345678',
      street_line: '14 Adeola Odeku Street',
      landmark: 'Opposite Eko Hotel',
      state_id: randomUUID(),
      city_id: randomUUID(),
    });

  /**
   * A trade the seller opened, the buyer countered and the seller countered back: three versions, so a page
   * holds a superseded version of each side's and the current one.
   */
  const threeVersions = async () => {
    const seller = await person('seller');
    const buyer = await person('buyer');
    const draft = await createProposal(deps(), {
      userId: seller.id,
      role: 'SELLER',
      categoryCode: 'PHONES',
      itemAmountMinor: PRICE,
      itemSpec: SPEC,
      addressId: await address(seller.id),
      proofFileIds: [upload(seller.id)],
    });
    const sent = await sendProposal(deps(), {
      userId: seller.id,
      tradeId: draft.id,
      counterparty: { channel: 'USERNAME', value: buyer.username },
    });
    const countered = await counterPropose(deps(), {
      userId: buyer.id,
      tradeId: draft.id,
      expectedRevision: sent.statusRevision,
      itemAmountMinor: COUNTER,
      addressId: await address(buyer.id),
    });
    const recountered = await counterPropose(deps(), {
      userId: seller.id,
      tradeId: draft.id,
      expectedRevision: countered.statusRevision,
      itemAmountMinor: RECOUNTER,
    });
    return { seller, buyer, tradeId: draft.id, recountered };
  };

  it('lists every version newest first, with the amount each side actually offered', async () => {
    const { buyer, tradeId } = await threeVersions();
    const page = await listTermsVersions(deps(), { userId: buyer.id, tradeId, limit: 20 });

    expect(page.items.map((v) => v.versionNumber)).toEqual([3, 2, 1]);
    expect(page.items.map((v) => v.itemAmountMinor)).toEqual([
      RECOUNTER.toString(),
      COUNTER.toString(),
      PRICE.toString(),
    ]);
    expect(page.items.map((v) => v.proposedByRole)).toEqual(['SELLER', 'BUYER', 'SELLER']);
    expect(page.nextCursor).toBeNull();
  });

  it('says which versions the reader wrote, from their own side', async () => {
    const { seller, buyer, tradeId } = await threeVersions();
    const mine = await listTermsVersions(deps(), { userId: buyer.id, tradeId, limit: 20 });
    expect(mine.items.map((v) => v.proposedByYou)).toEqual([false, true, false]);
    const theirs = await listTermsVersions(deps(), { userId: seller.id, tradeId, limit: 20 });
    expect(theirs.items.map((v) => v.proposedByYou)).toEqual([true, false, true]);
  });

  it('marks exactly the version the trade points at as current, and supersedes the rest', async () => {
    const { buyer, tradeId } = await threeVersions();
    const page = await listTermsVersions(deps(), { userId: buyer.id, tradeId, limit: 20 });
    expect(page.items.map((v) => v.current)).toEqual([true, false, false]);
    expect(page.items[0]?.supersededAt).toBeNull();
    expect(page.items[1]?.supersededAt).not.toBeNull();
    expect(page.items[2]?.supersededAt).not.toBeNull();
  });

  it('carries the specs and the address snapshots a comparison is drawn from', async () => {
    const { buyer, tradeId } = await threeVersions();
    const page = await listTermsVersions(deps(), { userId: buyer.id, tradeId, limit: 20 });
    const first = page.items.at(-1);
    expect(first?.itemSpec).toEqual(SPEC);
    expect(first?.inspectionWindowHours).toBe(72);
    expect(first?.deliveryGraceHours).toBe(48);
    // The seller opened it, so version 1 has a ships-from and no delivery address; the buyer's counter adds one.
    expect(first?.shipsFromAddress).toMatchObject({ street: '14 Adeola Odeku Street' });
    expect(first?.deliveryAddress).toBeNull();
    expect(page.items[1]?.deliveryAddress).toMatchObject({ street: '14 Adeola Odeku Street' });
  });

  it('pages newest first, so the first page always holds the comparison', async () => {
    const { buyer, tradeId } = await threeVersions();
    const first = await listTermsVersions(deps(), { userId: buyer.id, tradeId, limit: 2 });
    expect(first.items.map((v) => v.versionNumber)).toEqual([3, 2]);
    expect(first.nextCursor).not.toBeNull();
    const second = await listTermsVersions(deps(), {
      userId: buyer.id,
      tradeId,
      limit: 2,
      cursor: { v: 2, t: tradeId },
    });
    expect(second.items.map((v) => v.versionNumber)).toEqual([1]);
    expect(second.nextCursor).toBeNull();
  });

  /**
   * The near-miss this test exists for: a route whose scope is right but whose service does not re-check the
   * reader is on the trade hands every superseded amount to anyone holding the trade's uuid.
   */
  it('answers 404 to somebody who is not a party to the trade', async () => {
    const { tradeId } = await threeVersions();
    const stranger = await person('stranger');
    const error = await failure(listTermsVersions(deps(), { userId: stranger.id, tradeId, limit: 20 }));
    expect([error.status, error.code]).toEqual([404, 'NOT_FOUND']);
  });

  it('answers 404 for a trade that does not exist', async () => {
    const buyer = await person('nobody');
    const error = await failure(
      listTermsVersions(deps(), { userId: buyer.id, tradeId: randomUUID(), limit: 20 }),
    );
    expect(error.status).toBe(404);
  });

  it('refuses a cursor minted for another trade rather than paging the wrong one', async () => {
    const { buyer, tradeId } = await threeVersions();
    const error = await failure(
      listTermsVersions(deps(), { userId: buyer.id, tradeId, limit: 2, cursor: { v: 2, t: randomUUID() } }),
    );
    expect(error.status).toBe(422);
  });

  it('shows the agreed version as the current one once the trade is accepted', async () => {
    const { buyer, tradeId, recountered } = await threeVersions();
    await acceptProposal(deps(), {
      userId: buyer.id,
      tradeId,
      termsVersionId: recountered.terms!.versionId,
    });
    const page = await listTermsVersions(deps(), { userId: buyer.id, tradeId, limit: 20 });
    expect(page.items[0]).toMatchObject({ versionNumber: 3, current: true });
    expect(page.items.filter((v) => v.current)).toHaveLength(1);
  });
});
