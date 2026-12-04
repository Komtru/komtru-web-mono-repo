/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access -- raw `pg` rows are untyped in assertions */
// The ship step's Park branch (T-093) end to end, over the REAL park module.
//
// Deliberately not a stub. The two halves of F-062 meet at this port — the trades module asks, the
// park module answers out of its own schema — and a stub on either side would agree with itself about
// the one thing that matters: that a seller choosing Park ends up with a parcel, a drop-off PIN of
// their own, and a buyer who can be shown a different PIN and the hub's address.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createDb } from '../../../../src/db/index.js';
import { createParkFulfilmentPort } from '../../../../src/modules/park/index.js';
import {
  getParkHandover,
  shipSelfArranged,
  shipViaPark,
} from '../../../../src/modules/trades/services/fulfilment.service.js';
import { infraEnabled } from '../../../support/db-urls.js';
import { useTestDatabase } from '../../../support/db.js';
import { seedUser, testConfig } from '../../identity/support.js';
import { keyPaths, moneyKeys, seedHubWithAgent } from '../../park/support.js';
import { ADDRESS } from '../support.js';
import { failure, fulfilmentDeps, newWorld, person, statusOf, tradeAt } from './fulfilment-support.js';

describe.runIf(infraEnabled)('ship through Park (T-093)', () => {
  const t = useTestDatabase();
  const world = newWorld();
  // One port for the suite: `testConfig()` mints a fresh encryption key per call, and a second port
  // could not read the PIN the first one sealed.
  const config = testConfig();
  const park = () => createParkFulfilmentPort({ db: createDb(t.app()), config });
  const deps = () => ({ ...fulfilmentDeps(t, world), park: park() });

  /** A hub covering the city both of the fixture trade's addresses are in. */
  const hubHere = async () =>
    seedHubWithAgent(t.owner(), (await seedUser(t.app())).userId, { cityId: ADDRESS.city_id });

  it('creates the parcel, hands the seller their PIN and parks the trade at AWAITING_SHIPMENT', async () => {
    const hub = await hubHere();
    const trade = await tradeAt(t, 'FUNDED');

    const result = await shipViaPark(deps(), {
      userId: trade.seller,
      tradeId: trade.tradeId,
      shipment: { destinationHubId: hub.hubId },
    });

    expect(result.parcel.status).toBe('AWAITING_SOURCE_DROPOFF');
    expect(result.parcel.dropoffPin).toMatch(/^[0-9]{4}$/);
    expect(result.parcel.collectionHub.id).toBe(hub.hubId);

    // The trade has NOT shipped: the seller still has the item. Custody begins at the counter.
    expect(await statusOf(t.owner(), trade.tradeId)).toBe('FUNDED');
    const row = (
      await t.owner().query(`SELECT fulfilment_substate FROM trade.trades WHERE id = $1`, [trade.tradeId])
    ).rows[0];
    expect(row.fulfilment_substate).toBe('AWAITING_SHIPMENT');

    const parcels = (
      await t
        .owner()
        .query(`SELECT id, status, origin_hub_id FROM park.park_parcels WHERE trade_id = $1`, [trade.tradeId])
    ).rows;
    expect(parcels).toHaveLength(1);
    expect(parcels[0].origin_hub_id).toBeNull();
  });

  it('shows no money anywhere in its answer (C23)', async () => {
    const hub = await hubHere();
    const trade = await tradeAt(t, 'FUNDED');
    const result = await shipViaPark(deps(), {
      userId: trade.seller,
      tradeId: trade.tradeId,
      shipment: { destinationHubId: hub.hubId },
    });
    expect(moneyKeys(result.parcel)).toEqual([]);
  });

  it('refuses the buyer, who is not the one shipping', async () => {
    const hub = await hubHere();
    const trade = await tradeAt(t, 'FUNDED');
    const error = await failure(
      shipViaPark(deps(), {
        userId: trade.buyer,
        tradeId: trade.tradeId,
        shipment: { destinationHubId: hub.hubId },
      }),
    );
    expect(error.status).toBe(403);
  });

  it('refuses a stranger with the same answer as a missing trade', async () => {
    const hub = await hubHere();
    const trade = await tradeAt(t, 'FUNDED');
    const error = await failure(
      shipViaPark(deps(), {
        userId: await person(t),
        tradeId: trade.tradeId,
        shipment: { destinationHubId: hub.hubId },
      }),
    );
    expect(error.status).toBe(404);
  });

  it('applies the X1 dispatch guard before anything is created', async () => {
    const hub = await hubHere();
    const trade = await tradeAt(t, 'PENDING_PAYMENT');
    const error = await failure(
      shipViaPark(deps(), {
        userId: trade.seller,
        tradeId: trade.tradeId,
        shipment: { destinationHubId: hub.hubId },
      }),
    );
    expect(error.status).toBe(409);
    expect(error.extensions?.reason).toBe('DISPATCH_LOCKED');
    const parcels = (
      await t.owner().query(`SELECT id FROM park.park_parcels WHERE trade_id = $1`, [trade.tradeId])
    ).rows;
    expect(parcels).toHaveLength(0);
  });

  it('answers X1 first, even when the hub the seller named is also wrong', async () => {
    // Park is asked nothing until the trade is shippable: a seller whose escrow has not funded is
    // told the dispatch is locked, not that their hub is in the wrong city. The lock is the fact
    // that matters, and the hub choice may be perfectly good by the time it is unlocked.
    const elsewhere = await seedHubWithAgent(t.owner(), (await seedUser(t.app())).userId, {
      cityId: randomUUID(),
      operatingState: 'CLOSED',
    });
    const trade = await tradeAt(t, 'PENDING_PAYMENT');
    const error = await failure(
      shipViaPark(deps(), {
        userId: trade.seller,
        tradeId: trade.tradeId,
        shipment: { destinationHubId: elsewhere.hubId },
      }),
    );
    expect(error.status).toBe(409);
    expect(error.extensions?.reason).toBe('DISPATCH_LOCKED');
  });

  it('refuses a hub in a city Park does not serve, with the §7.8 code', async () => {
    const elsewhere = await seedHubWithAgent(t.owner(), (await seedUser(t.app())).userId, {
      cityId: randomUUID(),
      operatingState: 'CLOSED',
    });
    const trade = await tradeAt(t, 'FUNDED');
    const error = await failure(
      shipViaPark(deps(), {
        userId: trade.seller,
        tradeId: trade.tradeId,
        shipment: { destinationHubId: elsewhere.hubId },
      }),
    );
    // Wrong city is caught first: it is the more specific mistake, and it names the field.
    expect(error.status).toBe(422);
    expect(error.fieldErrors?.[0]?.path).toBe('destinationHubId');
  });

  it('refuses a hub that exists but has stopped serving its own city', async () => {
    const hub = await hubHere();
    await t
      .owner()
      .query(`UPDATE park.park_hubs SET operating_state = 'UNABLE_TO_RECEIVE' WHERE id = $1`, [hub.hubId]);
    const trade = await tradeAt(t, 'FUNDED');
    const error = await failure(
      shipViaPark(deps(), {
        userId: trade.seller,
        tradeId: trade.tradeId,
        shipment: { destinationHubId: hub.hubId },
      }),
    );
    expect(error.status).toBe(409);
    expect(error.code).toBe('PARK_NOT_AVAILABLE_IN_CITY');
  });

  it('answers a retried ship call with the same parcel and the same PIN', async () => {
    const hub = await hubHere();
    const trade = await tradeAt(t, 'FUNDED');
    const first = await shipViaPark(deps(), {
      userId: trade.seller,
      tradeId: trade.tradeId,
      shipment: { destinationHubId: hub.hubId },
    });
    const again = await shipViaPark(deps(), {
      userId: trade.seller,
      tradeId: trade.tradeId,
      shipment: { destinationHubId: hub.hubId },
    });
    expect(again.parcel.id).toBe(first.parcel.id);
    expect(again.parcel.dropoffPin).toBe(first.parcel.dropoffPin);
  });

  it('refuses a self-arranged shipment once the item is inside Park', async () => {
    const hub = await hubHere();
    const trade = await tradeAt(t, 'FUNDED');
    await shipViaPark(deps(), {
      userId: trade.seller,
      tradeId: trade.tradeId,
      shipment: { destinationHubId: hub.hubId },
    });

    // One item, one shipment. The parcel is sitting at a counter with a PIN the buyer is being
    // shown; a waybill filed now would mark the trade SHIPPED by a route that knows nothing about it.
    const error = await failure(
      shipSelfArranged(deps(), {
        userId: trade.seller,
        tradeId: trade.tradeId,
        shipment: {
          waybillNumber: 'WB-998877',
          receiptFileId: randomUUID(),
          driverPhone: '08031234567',
          vehiclePlate: 'ABC-123 DE',
        },
      }),
    );
    expect(error.status).toBe(409);
    expect(error.extensions?.reason).toBe('PARK_PARCEL_IN_FLIGHT');
    const shipments = (
      await t
        .owner()
        .query(`SELECT id FROM trade.self_arranged_shipments WHERE trade_id = $1`, [trade.tradeId])
    ).rows;
    expect(shipments).toHaveLength(0);
  });

  describe('the handover read (AB1, AB2)', () => {
    const shipped = async () => {
      const hub = await hubHere();
      const trade = await tradeAt(t, 'FUNDED');
      const result = await shipViaPark(deps(), {
        userId: trade.seller,
        tradeId: trade.tradeId,
        shipment: { destinationHubId: hub.hubId },
      });
      return { hub, trade, result };
    };

    it('gives the seller the drop-off PIN', async () => {
      const { trade, result } = await shipped();
      const view = await getParkHandover(deps(), { userId: trade.seller, tradeId: trade.tradeId });
      expect(view.yourRole).toBe('SELLER');
      expect(view.leg).toBe('DROPOFF');
      expect(view.pin).toBe(result.parcel.dropoffPin);
    });

    it('gives the buyer the pickup PIN and the hub to collect from, never the seller’s leg', async () => {
      const { hub, trade } = await shipped();
      const view = await getParkHandover(deps(), { userId: trade.buyer, tradeId: trade.tradeId });
      expect(view.yourRole).toBe('BUYER');
      expect(view.leg).toBe('PICKUP');
      expect(view.pin).toMatch(/^[0-9]{4}$/);
      expect(view.collectionHub.id).toBe(hub.hubId);
      expect(view.collectionHub.addressLine.length).toBeGreaterThan(0);
      // The buyer's answer carries exactly one PIN, their own: there is no field the seller's could ride
      // in. Asserted by key rather than by looking for the digits, which collide one time in ten thousand.
      expect(keyPaths(view).filter((path) => /pin/i.test(path))).toEqual(['pin', 'pinLocked', 'pinVerified']);
      expect(view.pin).not.toBe('');
      expect(view.sameHub).toBe(true);
    });

    it('refuses a stranger', async () => {
      const { trade } = await shipped();
      const error = await failure(
        getParkHandover(deps(), { userId: await person(t), tradeId: trade.tradeId }),
      );
      expect(error.status).toBe(404);
    });

    it('is a 404 on a trade that is not going through Park', async () => {
      const trade = await tradeAt(t, 'FUNDED');
      const error = await failure(getParkHandover(deps(), { userId: trade.buyer, tradeId: trade.tradeId }));
      expect(error.status).toBe(404);
      expect(error.detail).toContain('no Park parcel');
    });
  });
});
