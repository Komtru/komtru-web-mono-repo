// What a custody event does to the trade behind the parcel (T-093), against real trades in a real
// database.
//
// These four are the criteria F-062 exists for, so none of them is asserted against a stub: the
// release goes through the real delivery-signal consumer and really does leave the trade in
// INSPECTION with its clock running, and the hold is a real row under the real partial unique index.
// On F-061 three of five escaped defects were invisible from inside the module that owned them.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../../src/db/index.js';
import {
  onParcelException,
  onParcelExceptionCleared,
  onParcelReceived,
  onParcelReleased,
} from '../../../src/modules/park/services/tradeLink.js';
import {
  activeTradeHolds,
  lockTradeForRelease,
} from '../../../src/modules/ledger/infrastructure/postgres/tradeRelease.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { seedUser } from '../identity/support.js';
import { statusOf, tradeAt } from '../trades/services/fulfilment-support.js';
import { seedHubWithAgent, seedParcel, type Row } from './support.js';

describe.runIf(infraEnabled)('park and the trade (T-093)', () => {
  const t = useTestDatabase();
  const db = (): Db => createDb(t.app());
  const clock = () => new Date();

  /** A funded trade with a parcel bound for one hub. */
  const scene = async (status = 'FUNDED', parcel: { origin?: boolean; status?: string } = {}) => {
    const trade = await tradeAt(t, status);
    const agent = (await seedUser(t.app())).userId;
    const hub = await seedHubWithAgent(t.owner(), agent);
    const parcelId = await seedParcel(t.owner(), {
      tradeId: trade.tradeId,
      destinationHubId: hub.hubId,
      originHubId: parcel.origin === false ? null : hub.hubId,
      status: parcel.status ?? 'AWAITING_SOURCE_DROPOFF',
    });
    return { ...trade, agent, hub, parcelId };
  };

  const holds = async (tradeId: string): Promise<Row[]> =>
    (
      await t
        .owner()
        .query<Row>(
          `SELECT source, reason, released_at, release_reason FROM trade.trade_holds WHERE trade_id = $1`,
          [tradeId],
        )
    ).rows;

  describe('a drop-off ships the trade', () => {
    it('moves FUNDED to SHIPPED on the source leg and clears the waiting substate', async () => {
      const s = await scene();
      await t
        .owner()
        .query(`UPDATE trade.trades SET fulfilment_substate = 'AWAITING_SHIPMENT' WHERE id = $1`, [
          s.tradeId,
        ]);

      const outcome = await db().transaction((tx) =>
        onParcelReceived(tx, {
          tradeId: s.tradeId,
          parcelId: s.parcelId,
          hubId: s.hub.hubId,
          leg: 'SOURCE',
          receivedByUserId: s.agent,
        }),
      );

      expect(outcome).toBe('SHIPPED');
      expect(await statusOf(t.owner(), s.tradeId)).toBe('SHIPPED');
      const row = (
        await t.owner().query<Row>(`SELECT fulfilment_substate FROM trade.trades WHERE id = $1`, [s.tradeId])
      ).rows[0];
      expect(row?.fulfilment_substate).toBeNull();
    });

    it('ships a one-hub parcel too: its single SOURCE receipt is the whole journey', async () => {
      const s = await scene('FUNDED', { origin: false });
      const outcome = await db().transaction((tx) =>
        onParcelReceived(tx, {
          tradeId: s.tradeId,
          parcelId: s.parcelId,
          hubId: s.hub.hubId,
          leg: 'SOURCE',
          receivedByUserId: s.agent,
        }),
      );
      expect(outcome).toBe('SHIPPED');
      expect(await statusOf(t.owner(), s.tradeId)).toBe('SHIPPED');
    });

    it('moves nothing on the destination leg: that receipt is the buyer’s notice, not a transition', async () => {
      const s = await scene('SHIPPED', { status: 'IN_TRANSIT' });
      const outcome = await db().transaction((tx) =>
        onParcelReceived(tx, {
          tradeId: s.tradeId,
          parcelId: s.parcelId,
          hubId: s.hub.hubId,
          leg: 'DESTINATION',
          receivedByUserId: s.agent,
        }),
      );
      expect(outcome).toBe('IGNORED');
      expect(await statusOf(t.owner(), s.tradeId)).toBe('SHIPPED');
    });

    it('is safe to receive twice: the second says already shipped and writes no second transition', async () => {
      const s = await scene();
      const payload = {
        tradeId: s.tradeId,
        parcelId: s.parcelId,
        hubId: s.hub.hubId,
        leg: 'SOURCE' as const,
        receivedByUserId: s.agent,
      };
      await db().transaction((tx) => onParcelReceived(tx, payload));
      expect(await db().transaction((tx) => onParcelReceived(tx, payload))).toBe('ALREADY_SHIPPED');

      const changes = (
        await t
          .owner()
          .query<Row>(
            `SELECT count(*)::int AS n FROM trade.trade_state_changes WHERE trade_id = $1 AND action = 'BEGIN_CUSTODY'`,
            [s.tradeId],
          )
      ).rows[0];
      expect(changes?.n).toBe(1);
    });

    it('reports rather than retries a trade that is no longer FUNDED', async () => {
      const s = await scene('INSPECTION');
      expect(
        await db().transaction((tx) =>
          onParcelReceived(tx, {
            tradeId: s.tradeId,
            parcelId: s.parcelId,
            hubId: s.hub.hubId,
            leg: 'SOURCE',
            receivedByUserId: s.agent,
          }),
        ),
      ).toBe('NOT_FUNDED');
      expect(await statusOf(t.owner(), s.tradeId)).toBe('INSPECTION');
    });

    it('answers an unknown trade without throwing, so the event is not retried forever', async () => {
      expect(
        await db().transaction((tx) =>
          onParcelReceived(tx, {
            tradeId: randomUUID(),
            parcelId: randomUUID(),
            hubId: randomUUID(),
            leg: 'SOURCE',
            receivedByUserId: randomUUID(),
          }),
        ),
      ).toBe('UNKNOWN_TRADE');
    });
  });

  describe('a release is a delivery signal', () => {
    it('takes a SHIPPED trade to INSPECTION, with the signal recorded as PARK_CUSTODY', async () => {
      const s = await scene('SHIPPED', { status: 'AT_DESTINATION_HUB' });
      const outcome = await db().transaction((tx) =>
        onParcelReleased(tx, clock, {
          tradeId: s.tradeId,
          parcelId: s.parcelId,
          hubId: s.hub.hubId,
          releasedByUserId: s.agent,
          releasedAt: new Date().toISOString(),
        }),
      );

      expect(outcome).toEqual({ outcome: 'MOVED', from: 'SHIPPED', to: 'INSPECTION' });
      expect(await statusOf(t.owner(), s.tradeId)).toBe('INSPECTION');

      const signals = (
        await t
          .owner()
          .query<Row>(
            `SELECT source, shipment_event_id, evidence FROM trade.delivery_signals WHERE trade_id = $1`,
            [s.tradeId],
          )
      ).rows;
      expect(signals).toHaveLength(1);
      expect(signals[0]?.source).toBe('PARK_CUSTODY');
      expect(signals[0]?.shipment_event_id).toBe(s.parcelId);
      expect((signals[0]?.evidence as Record<string, unknown>).hubId).toBe(s.hub.hubId);

      // The inspection clock really did start: this is what "the trade moves on because of it" means.
      const trade = (
        await t
          .owner()
          .query<Row>(`SELECT inspection_deadline_at FROM trade.trades WHERE id = $1`, [s.tradeId])
      ).rows[0];
      expect(trade?.inspection_deadline_at).not.toBeNull();
      const deadline = (
        await t
          .owner()
          .query<Row>(
            `SELECT status FROM trade.trade_deadlines WHERE trade_id = $1 AND kind = 'INSPECTION'`,
            [s.tradeId],
          )
      ).rows[0];
      expect(deadline?.status).toBe('PENDING');
    });

    it('posts nothing to the ledger: the cash handling fee never passes through Komtru (C23, T-094)', async () => {
      const postings = async () =>
        (
          await t.owner().query<Row>(
            `SELECT (SELECT count(*) FROM ledger.ledger_journal_entries)::int AS journals,
                    (SELECT count(*) FROM ledger.ledger_entries)::int AS lines`,
          )
        ).rows[0];
      const s = await scene('SHIPPED', { status: 'AT_DESTINATION_HUB' });
      const before = await postings();
      const payload = {
        tradeId: s.tradeId,
        parcelId: s.parcelId,
        hubId: s.hub.hubId,
        releasedByUserId: s.agent,
        releasedAt: new Date().toISOString(),
      };
      expect((await db().transaction((tx) => onParcelReleased(tx, clock, payload))).outcome).toBe('MOVED');
      // Delivered twice, as a bus may: still nothing.
      await db().transaction((tx) => onParcelReleased(tx, clock, payload));
      expect(await postings()).toEqual(before);
    });

    it('is one signal however many times the event is delivered', async () => {
      const s = await scene('SHIPPED', { status: 'AT_DESTINATION_HUB' });
      const payload = {
        tradeId: s.tradeId,
        parcelId: s.parcelId,
        hubId: s.hub.hubId,
        releasedByUserId: s.agent,
        releasedAt: new Date().toISOString(),
      };
      await db().transaction((tx) => onParcelReleased(tx, clock, payload));
      expect(await db().transaction((tx) => onParcelReleased(tx, clock, payload))).toEqual({
        outcome: 'DUPLICATE',
      });
      const count = (
        await t
          .owner()
          .query<Row>(`SELECT count(*)::int AS n FROM trade.delivery_signals WHERE trade_id = $1`, [
            s.tradeId,
          ])
      ).rows[0];
      expect(count?.n).toBe(1);
    });

    it('records but does not move a trade the signal has no arrow for', async () => {
      const s = await scene('FUNDED');
      const outcome = await db().transaction((tx) =>
        onParcelReleased(tx, clock, {
          tradeId: s.tradeId,
          parcelId: s.parcelId,
          hubId: s.hub.hubId,
          releasedByUserId: s.agent,
          releasedAt: new Date().toISOString(),
        }),
      );
      expect(outcome).toEqual({ outcome: 'RECORDED', why: 'NOT_AWAITING_DELIVERY' });
      expect(await statusOf(t.owner(), s.tradeId)).toBe('FUNDED');
    });

    it('corroborates a later seller self-report, because a hub vouched for the parcel', async () => {
      // M7 §6: PARK_CUSTODY is in PARTNER_HISTORY_SOURCES, so a trade that has one is not sent to
      // UNCONFIRMED_DELIVERY by the seller's own word afterwards. Asserted here because the park
      // side is what puts that history there.
      const s = await scene('SHIPPED', { status: 'AT_DESTINATION_HUB' });
      await db().transaction((tx) =>
        onParcelReleased(tx, clock, {
          tradeId: s.tradeId,
          parcelId: s.parcelId,
          hubId: s.hub.hubId,
          releasedByUserId: s.agent,
          releasedAt: new Date().toISOString(),
        }),
      );
      const sources = (
        await t
          .owner()
          .query<Row>(`SELECT source FROM trade.delivery_signals WHERE trade_id = $1`, [s.tradeId])
      ).rows.map((row) => row.source);
      expect(sources).toEqual(['PARK_CUSTODY']);
    });
  });

  describe('an exception holds the trade, and clearing lifts it', () => {
    it('places one PARK_EXCEPTION hold carrying the agent’s own words', async () => {
      const s = await scene('SHIPPED', { status: 'AT_DESTINATION_HUB' });
      const outcome = await db().transaction((tx) =>
        onParcelException(tx, {
          tradeId: s.tradeId,
          parcelId: s.parcelId,
          reason: 'SEAL',
          note: 'Seal tampered when the parcel was received',
          raisedByUserId: s.agent,
        }),
      );
      expect(outcome).toBe('PLACED');

      const [hold] = await holds(s.tradeId);
      expect(hold?.source).toBe('PARK_EXCEPTION');
      expect(hold?.reason).toContain('Seal tampered');
      expect(hold?.released_at).toBeNull();
      // The hold freezes money and auto-transitions; it does not hide where the trade is (§6.2).
      expect(await statusOf(t.owner(), s.tradeId)).toBe('SHIPPED');
    });

    it('is one hold however many times the event arrives', async () => {
      const s = await scene('SHIPPED', { status: 'AT_DESTINATION_HUB' });
      const payload = {
        tradeId: s.tradeId,
        parcelId: s.parcelId,
        reason: 'INCIDENT' as const,
        note: 'Box crushed on the lorry',
        raisedByUserId: s.agent,
      };
      expect(await db().transaction((tx) => onParcelException(tx, payload))).toBe('PLACED');
      expect(await db().transaction((tx) => onParcelException(tx, payload))).toBe('ALREADY_HELD');
      expect(await holds(s.tradeId)).toHaveLength(1);
    });

    it('lifts the hold when the incident is cleared, and can be held again afterwards', async () => {
      const s = await scene('SHIPPED', { status: 'AT_DESTINATION_HUB' });
      const staff = (await seedUser(t.app())).userId;
      await db().transaction((tx) =>
        onParcelException(tx, {
          tradeId: s.tradeId,
          parcelId: s.parcelId,
          reason: 'SEAL',
          note: 'Seal damaged',
          raisedByUserId: s.agent,
        }),
      );

      expect(
        await db().transaction((tx) =>
          onParcelExceptionCleared(tx, {
            tradeId: s.tradeId,
            reason: 'Reviewed the photo; the box is fine',
            clearedByUserId: staff,
          }),
        ),
      ).toBe('RELEASED');

      const after = await holds(s.tradeId);
      expect(after).toHaveLength(1);
      expect(after[0]?.released_at).not.toBeNull();
      expect(after[0]?.release_reason).toContain('Reviewed the photo');

      // A released hold must not block the next one: `trade_holds_one_active` only covers live rows.
      expect(
        await db().transaction((tx) =>
          onParcelException(tx, {
            tradeId: s.tradeId,
            parcelId: s.parcelId,
            reason: 'INCIDENT',
            note: 'It happened again',
            raisedByUserId: s.agent,
          }),
        ),
      ).toBe('PLACED');
      expect(await holds(s.tradeId)).toHaveLength(2);
    });

    it('answers a clear with nothing to lift honestly, rather than throwing', async () => {
      const s = await scene('SHIPPED', { status: 'AT_DESTINATION_HUB' });
      expect(
        await db().transaction((tx) =>
          onParcelExceptionCleared(tx, {
            tradeId: s.tradeId,
            reason: 'Nothing to do',
            clearedByUserId: null,
          }),
        ),
      ).toBe('NO_ACTIVE_HOLD');
    });

    it('leaves another source’s hold exactly where it is', async () => {
      const s = await scene('SHIPPED', { status: 'AT_DESTINATION_HUB' });
      await t.owner().query(
        `INSERT INTO trade.trade_holds (trade_id, source, reason, placed_by_actor_type, placed_by_actor_id)
         VALUES ($1, 'RISK', 'Under review', 'STAFF', $2)`,
        [s.tradeId, (await seedUser(t.app())).userId],
      );
      await db().transaction((tx) =>
        onParcelException(tx, {
          tradeId: s.tradeId,
          parcelId: s.parcelId,
          reason: 'SEAL',
          note: 'Seal damaged',
          raisedByUserId: s.agent,
        }),
      );
      await db().transaction((tx) =>
        onParcelExceptionCleared(tx, { tradeId: s.tradeId, reason: 'Cleared', clearedByUserId: null }),
      );

      const live = (await holds(s.tradeId)).filter((row) => row.released_at === null);
      expect(live.map((row) => row.source)).toEqual(['RISK']);
    });
  });

  // The contract `lockTradeForRelease` states for anyone writing `trade_holds`, as a test rather than a
  // comment. Delete the `FOR UPDATE` in `hold.service.ts` (or in the two handlers above) and this goes red:
  // the hold commits while a release is already reading the trade, and the escrow pays out on a held trade.
  describe('a hold and a release cannot cross', () => {
    const gate = () => {
      let open!: () => void;
      const waited = new Promise<void>((resolve) => {
        open = resolve;
      });
      return { waited, open };
    };
    const settled = <T>(promise: Promise<T>) => {
      let done = false;
      const tracked = promise.then(
        (value) => {
          done = true;
          return value;
        },
        (error: unknown) => {
          done = true;
          throw error;
        },
      );
      return { tracked, isDone: () => done };
    };

    it('makes the hold wait for a release that is already reading the trade', async () => {
      const s = await scene('SHIPPED', { status: 'AT_DESTINATION_HUB' });
      const reading = gate();
      const finish = gate();
      let sawHolds: string[] = ['not read yet'];

      // A release in flight: the ledger's own two steps, with the transaction held open in between.
      const release = db().transaction(async (tx) => {
        await lockTradeForRelease(tx, s.tradeId);
        sawHolds = await activeTradeHolds(tx, s.tradeId);
        reading.open();
        await finish.waited;
      });

      await reading.waited;
      const hold = settled(
        db().transaction((tx) =>
          onParcelException(tx, {
            tradeId: s.tradeId,
            parcelId: s.parcelId,
            reason: 'SEAL',
            note: 'Seal tampered',
            raisedByUserId: s.agent,
          }),
        ),
      );

      await new Promise((resolve) => setTimeout(resolve, 400));
      // The release read no hold, and the hold must not have landed behind its back.
      expect(sawHolds).toEqual([]);
      expect(hold.isDone()).toBe(false);

      finish.open();
      await release;
      expect(await hold.tracked).toBe('PLACED');
      expect(await activeTradeHolds(db(), s.tradeId)).toEqual(['PARK_EXCEPTION']);
    }, 20_000);

    it('makes lifting a hold wait for the same read', async () => {
      const s = await scene('SHIPPED', { status: 'AT_DESTINATION_HUB' });
      await db().transaction((tx) =>
        onParcelException(tx, {
          tradeId: s.tradeId,
          parcelId: s.parcelId,
          reason: 'SEAL',
          note: 'Seal tampered',
          raisedByUserId: s.agent,
        }),
      );
      const reading = gate();
      const finish = gate();

      const release = db().transaction(async (tx) => {
        await lockTradeForRelease(tx, s.tradeId);
        expect(await activeTradeHolds(tx, s.tradeId)).toEqual(['PARK_EXCEPTION']);
        reading.open();
        await finish.waited;
      });

      await reading.waited;
      const lift = settled(
        db().transaction((tx) =>
          onParcelExceptionCleared(tx, { tradeId: s.tradeId, reason: 'Cleared', clearedByUserId: null }),
        ),
      );
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(lift.isDone()).toBe(false);

      finish.open();
      await release;
      expect(await lift.tracked).toBe('RELEASED');
      expect(await activeTradeHolds(db(), s.tradeId)).toEqual([]);
    }, 20_000);
  });
});
