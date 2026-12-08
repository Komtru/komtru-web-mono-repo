// Creating a parcel and reading one party's side of it (T-093), against a real database.
//
// What matters here is what is refused: a hub in the wrong city, a hub that has stopped serving, and
// a second ship call that would re-point a parcel already in custody. The PINs are F-061's; what this
// proves is that both legs exist afterwards and that only the caller's own leg is ever read back.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../../src/db/index.js';
import {
  createParcel,
  handoverForLeg,
  ageingBucket,
  sweepAgeingParcels,
  openRedirectionCases,
} from '../../../src/modules/park/services/parcel.service.js';
import { cashHandlingFeeView } from '../../../src/modules/park/services/cashFee.js';
import { livePinFacts, revealPin, type PinDeps } from '../../../src/modules/park/services/pin.service.js';
import { createEncryption } from '../../../src/platform/crypto/encryption.js';
import { createHmacHasher } from '../../../src/platform/crypto/hmac.js';
import type { ApiError } from '../../../src/platform/errors.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { seedUser, testConfig } from '../identity/support.js';
import { CITY_ID, OTHER_CITY_ID, moneyKeys, seedHubWithAgent, seedParcel, type Row } from './support.js';

const refusal = async (promise: Promise<unknown>): Promise<ApiError> => {
  try {
    await promise;
  } catch (error) {
    return error as ApiError;
  }
  throw new Error('expected a rejection');
};

describe.runIf(infraEnabled)('park parcels (T-093)', () => {
  const t = useTestDatabase();
  const db = (): Db => createDb(t.app());
  // Built ONCE: `testConfig()` mints a fresh encryption key each call, so a second PinDeps cannot
  // read the PIN the first one sealed — which is how this suite first failed.
  let pinDeps: PinDeps | undefined;
  const pins = (): PinDeps => {
    if (!pinDeps) {
      const config = testConfig();
      if (!config.identity.hmacPepper) throw new Error('the test config lost its pepper');
      pinDeps = {
        hasher: createHmacHasher(config.identity.hmacPepper),
        encryption: createEncryption(config),
      };
    }
    return pinDeps;
  };

  /** A hub in each city, each covering it. */
  const twoHubs = async () => {
    const lagos = await seedHubWithAgent(t.owner(), (await seedUser(t.app())).userId, { cityId: CITY_ID });
    const jos = await seedHubWithAgent(t.owner(), (await seedUser(t.app())).userId, {
      cityId: OTHER_CITY_ID,
    });
    return { lagos, jos };
  };

  it('creates the parcel awaiting the drop-off, with both PINs live', async () => {
    const { lagos, jos } = await twoHubs();
    const tradeId = randomUUID();
    const result = await db().transaction((tx) =>
      createParcel(tx, pins(), {
        tradeId,
        destinationHubId: lagos.hubId,
        originHubId: jos.hubId,
        deliveryCityId: CITY_ID,
        shipsFromCityId: OTHER_CITY_ID,
        waybill: 'GIG-55-2211',
      }),
    );

    expect(result.status).toBe('AWAITING_SOURCE_DROPOFF');
    expect(result.dropoffPin).toMatch(/^[0-9]{4}$/);
    expect(result.dropoffHub.id).toBe(jos.hubId);
    expect(result.collectionHub.id).toBe(lagos.hubId);

    const legs = (
      await t
        .owner()
        .query<Row>(
          `SELECT leg, verified_at, superseded_at FROM park.park_handover_pins WHERE parcel_id = $1 ORDER BY leg`,
          [result.parcelId],
        )
    ).rows;
    expect(legs.map((row) => row.leg)).toEqual(['DROPOFF', 'PICKUP']);
    expect(legs.every((row) => row.verified_at === null && row.superseded_at === null)).toBe(true);

    const row = (
      await t
        .owner()
        .query<Row>(`SELECT waybill, origin_hub_id FROM park.park_parcels WHERE id = $1`, [result.parcelId])
    ).rows[0];
    expect(row?.waybill).toBe('GIG-55-2211');
    expect(row?.origin_hub_id).toBe(jos.hubId);
  });

  it('stores one hub at both ends as a null origin, never as a duplicate id', async () => {
    const { lagos } = await twoHubs();
    const result = await db().transaction((tx) =>
      createParcel(tx, pins(), {
        tradeId: randomUUID(),
        destinationHubId: lagos.hubId,
        // The seller names the same hub for both ends; F-061 reads a null origin as "one hub", and
        // `canTransition` skips IN_TRANSIT for it.
        originHubId: lagos.hubId,
        deliveryCityId: CITY_ID,
        shipsFromCityId: CITY_ID,
      }),
    );
    const row = (
      await t
        .owner()
        .query<Row>(`SELECT origin_hub_id FROM park.park_parcels WHERE id = $1`, [result.parcelId])
    ).rows[0];
    expect(row?.origin_hub_id).toBeNull();
    expect(result.dropoffHub.id).toBe(lagos.hubId);
  });

  it('refuses a collection hub that is not in the delivery city', async () => {
    const { lagos, jos } = await twoHubs();
    const error = await refusal(
      db().transaction((tx) =>
        createParcel(tx, pins(), {
          tradeId: randomUUID(),
          destinationHubId: jos.hubId,
          originHubId: lagos.hubId,
          deliveryCityId: CITY_ID,
          shipsFromCityId: OTHER_CITY_ID,
        }),
      ),
    );
    expect(error.status).toBe(422);
    expect(error.fieldErrors?.[0]?.path).toBe('destinationHubId');
  });

  it('refuses a hub that has stopped serving, even though the screen offered it', async () => {
    const { lagos } = await twoHubs();
    await t.owner().query(`UPDATE park.park_hubs SET operating_state = 'FULL' WHERE id = $1`, [lagos.hubId]);
    const error = await refusal(
      db().transaction((tx) =>
        createParcel(tx, pins(), {
          tradeId: randomUUID(),
          destinationHubId: lagos.hubId,
          originHubId: null,
          deliveryCityId: CITY_ID,
          shipsFromCityId: CITY_ID,
        }),
      ),
    );
    expect(error.status).toBe(409);
    expect(error.code).toBe('PARK_NOT_AVAILABLE_IN_CITY');
  });

  it('answers a retry with the same parcel and the same PIN, and refuses a different route', async () => {
    const { lagos, jos } = await twoHubs();
    const tradeId = randomUUID();
    const input = {
      tradeId,
      destinationHubId: lagos.hubId,
      originHubId: null,
      deliveryCityId: CITY_ID,
      shipsFromCityId: CITY_ID,
    };
    const first = await db().transaction((tx) => createParcel(tx, pins(), input));
    const again = await db().transaction((tx) => createParcel(tx, pins(), input));
    expect(again.replayed).toBe(true);
    expect(again.parcelId).toBe(first.parcelId);
    expect(again.dropoffPin).toBe(first.dropoffPin);

    const error = await refusal(
      db().transaction((tx) =>
        createParcel(tx, pins(), { ...input, originHubId: jos.hubId, shipsFromCityId: OTHER_CITY_ID }),
      ),
    );
    expect(error.status).toBe(409);
    expect(error.code).toBe('CONFLICT');

    const count = (
      await t
        .owner()
        .query<Row>(`SELECT count(*)::int AS n FROM park.park_parcels WHERE trade_id = $1`, [tradeId])
    ).rows[0];
    expect(count?.n).toBe(1);
  });

  describe('the handover view (AB1, AB2)', () => {
    const scene = async () => {
      const { lagos, jos } = await twoHubs();
      const tradeId = randomUUID();
      const created = await db().transaction((tx) =>
        createParcel(tx, pins(), {
          tradeId,
          destinationHubId: lagos.hubId,
          originHubId: jos.hubId,
          deliveryCityId: CITY_ID,
          shipsFromCityId: OTHER_CITY_ID,
        }),
      );
      return { tradeId, created, lagos, jos };
    };

    it('shows the seller their drop-off PIN and the hub they take it to', async () => {
      const { tradeId, created, jos } = await scene();
      const view = await handoverForLeg(db(), pins(), { tradeId, leg: 'DROPOFF' });
      expect(view?.leg).toBe('DROPOFF');
      expect(view?.pin).toBe(created.dropoffPin);
      expect(view?.dropoffHub.id).toBe(jos.hubId);
      expect(view?.attemptsRemaining).toBe(3);
      expect(view?.sameHub).toBe(false);
    });

    it('shows the buyer a different PIN, and the hub they collect from', async () => {
      const { tradeId, created, lagos } = await scene();
      const view = await handoverForLeg(db(), pins(), { tradeId, leg: 'PICKUP' });
      expect(view?.leg).toBe('PICKUP');
      expect(view?.pin).toMatch(/^[0-9]{4}$/);
      expect(view?.collectionHub.id).toBe(lagos.hubId);
      expect(view?.collectionHub.addressLine.length).toBeGreaterThan(0);
      // The two legs are separate secrets. (One pair in ten thousand matches by chance, which is why
      // the real guarantee is the separate row, asserted below.)
      const dropoff = await revealPin(db(), pins(), { parcelId: created.parcelId, leg: 'DROPOFF' });
      expect(dropoff).toBe(created.dropoffPin);
      const rows = (
        await t
          .owner()
          .query<Row>(`SELECT DISTINCT pin_hash FROM park.park_handover_pins WHERE parcel_id = $1`, [
            created.parcelId,
          ])
      ).rows;
      expect(rows).toHaveLength(2);
    });

    it('carries money only as the display-only cash handling fee, and nowhere else (C23, T-094)', async () => {
      const { tradeId } = await scene();
      const view = await handoverForLeg(db(), pins(), { tradeId, leg: 'PICKUP' });
      const { cashHandlingFee, ...rest } = view ?? {};
      expect(moneyKeys(rest)).toEqual([]);
      expect(cashHandlingFee).toEqual(cashHandlingFeeView());
      expect(cashHandlingFee?.paidTo).toBe('AGENT_IN_CASH');
      expect(cashHandlingFee?.notice).toMatch(/not through Komtru/i);
    });

    it('shows the same fee notice to the seller, whose leg is the drop-off', async () => {
      const { tradeId } = await scene();
      const view = await handoverForLeg(db(), pins(), { tradeId, leg: 'DROPOFF' });
      expect(view?.cashHandlingFee).toEqual(cashHandlingFeeView());
    });

    it('stops showing a PIN once it is locked, because there is nothing to do with it', async () => {
      const { tradeId, created } = await scene();
      await t
        .owner()
        .query(
          `UPDATE park.park_handover_pins SET locked_at = now() WHERE parcel_id = $1 AND leg = 'PICKUP'`,
          [created.parcelId],
        );
      const view = await handoverForLeg(db(), pins(), { tradeId, leg: 'PICKUP' });
      expect(view?.pinLocked).toBe(true);
      expect(view?.pin).toBeNull();
      // The row itself is untouched: TrustOps still needs the attempt history (TO-PA5).
      expect(await livePinFacts(db(), { parcelId: created.parcelId, leg: 'PICKUP' })).toBeDefined();
    });

    it('stops showing a PIN once it has been used, because it is spent', async () => {
      const { tradeId, created } = await scene();
      await t
        .owner()
        .query(
          `UPDATE park.park_handover_pins SET verified_at = now() WHERE parcel_id = $1 AND leg = 'DROPOFF'`,
          [created.parcelId],
        );
      const view = await handoverForLeg(db(), pins(), { tradeId, leg: 'DROPOFF' });
      expect(view?.pinVerified).toBe(true);
      // Server-side, not a screen's decision: the handover this PIN opened has happened, and the
      // answer should not carry four digits that would let anyone repeat it.
      expect(view?.pin).toBeNull();
      // The buyer's leg is untouched by the seller's: they still have a PIN to use.
      expect((await handoverForLeg(db(), pins(), { tradeId, leg: 'PICKUP' }))?.pin).toMatch(/^[0-9]{4}$/);
    });

    it('is undefined for a trade with no parcel', async () => {
      expect(await handoverForLeg(db(), pins(), { tradeId: randomUUID(), leg: 'PICKUP' })).toBeUndefined();
    });
  });

  describe('ageing and hubs that stop serving', () => {
    it('buckets by how long the parcel has sat at this step', () => {
      expect(ageingBucket(5)).toBe('24h');
      expect(ageingBucket(30)).toBe('48h');
      expect(ageingBucket(50)).toBe('72h');
      expect(ageingBucket(100)).toBe('7d');
      expect(ageingBucket(400)).toBe('over7d');
    });

    it('opens one custody case per aged parcel, and only one however often it runs', async () => {
      const { lagos } = await twoHubs();
      const parcelId = await seedParcel(t.owner(), {
        destinationHubId: lagos.hubId,
        status: 'AT_DESTINATION_HUB',
      });
      await t
        .owner()
        .query(`UPDATE park.park_parcels SET updated_at = now() - interval '50 hours' WHERE id = $1`, [
          parcelId,
        ]);

      const first = await sweepAgeingParcels(db(), { ageingHours: 48, now: new Date() });
      expect(first).toEqual({ found: 1, flagged: 1 });
      // The hour after: the parcel is still aged, so it is still FOUND, but nothing was opened. A
      // `flagged` that counted parcels would say 1 here every hour for as long as the parcel sits.
      const second = await sweepAgeingParcels(db(), { ageingHours: 48, now: new Date() });
      expect(second).toEqual({ found: 1, flagged: 0 });

      const cases = (
        await t
          .owner()
          .query<Row>(`SELECT id, type, facts FROM cases.cases WHERE subject_id = $1`, [parcelId])
      ).rows;
      expect(cases).toHaveLength(1);
      expect(cases[0]?.type).toBe('CUSTODY');
      expect((cases[0]?.facts as Record<string, unknown>).reason).toBe('AGEING');
    });

    it('leaves a parcel inside the window alone', async () => {
      const { lagos } = await twoHubs();
      await seedParcel(t.owner(), { destinationHubId: lagos.hubId, status: 'AT_DESTINATION_HUB' });
      expect(await sweepAgeingParcels(db(), { ageingHours: 48, now: new Date() })).toEqual({
        found: 0,
        flagged: 0,
      });
    });

    it('does not age a parcel the seller has not dropped off yet, but does redirect it', async () => {
      const { lagos } = await twoHubs();
      const parcelId = await seedParcel(t.owner(), {
        destinationHubId: lagos.hubId,
        status: 'AWAITING_SOURCE_DROPOFF',
      });
      await t
        .owner()
        .query(`UPDATE park.park_parcels SET updated_at = now() - interval '200 hours' WHERE id = $1`, [
          parcelId,
        ]);

      // Park is holding nothing: the seller still has the item, and a slow seller is the trade's
      // dispatch clock to chase, not a custody incident for TrustOps.
      expect(await sweepAgeingParcels(db(), { ageingHours: 48, now: new Date() })).toEqual({
        found: 0,
        flagged: 0,
      });

      // The hub closing is a different matter: that seller must not be sent to a shut terminal.
      const affected = await db().transaction((tx) =>
        openRedirectionCases(tx, { hubId: lagos.hubId, reason: 'Hub H-X suspended: flooding' }),
      );
      expect(affected).toBe(1);
      const subjects = (
        await t.owner().query<Row>(`SELECT subject_id FROM cases.cases WHERE type = 'CUSTODY'`)
      ).rows.map((row) => row.subject_id);
      expect(subjects).toEqual([parcelId]);
    });

    it('opens a redirection case for every live parcel headed to a hub that stops serving', async () => {
      const { lagos } = await twoHubs();
      const live = await seedParcel(t.owner(), {
        destinationHubId: lagos.hubId,
        status: 'AT_DESTINATION_HUB',
      });
      const gone = await seedParcel(t.owner(), { destinationHubId: lagos.hubId, status: 'RELEASED' });

      const affected = await db().transaction((tx) =>
        openRedirectionCases(tx, { hubId: lagos.hubId, reason: 'Hub H-X suspended: flooding' }),
      );
      expect(affected).toBe(1);

      const subjects = (
        await t.owner().query<Row>(`SELECT subject_id FROM cases.cases WHERE type = 'CUSTODY'`)
      ).rows.map((row) => row.subject_id);
      expect(subjects).toContain(live);
      expect(subjects).not.toContain(gone);
    });
  });
});
