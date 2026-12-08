// T-094's acceptance test: a Park release moves NO money through Komtru (C23).
//
// The shape matters. A funded trade with real escrow journals gives a non-zero baseline, so "nothing changed" is
// a claim a posting could break; the REAL `releaseParcel` runs (the PIN match, the custody write, the outbox
// event); and then every subscriber park registers for `park.parcel.released` is run on that event, exactly as
// the bus would. Rows, amounts and per-account balances are compared whole, not counted.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../../src/db/index.js';
import { fundingJournalLines, postJournal } from '../../../src/modules/ledger/index.js';
import { createParkModule } from '../../../src/modules/park/module.js';
import { parkParcelReleased } from '../../../src/modules/park/domain/events.js';
import { releaseParcel } from '../../../src/modules/park/services/custody.service.js';
import { issuePin } from '../../../src/modules/park/services/pin.service.js';
import type { EventBus, EventSubscription } from '../../../src/platform/events/bus.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { createTestRedis, redisReady, seedUser, testConfig } from '../identity/support.js';
import { statusOf, tradeAt } from '../trades/services/fulfilment-support.js';
import {
  custodyDeps,
  logger as parkLogger,
  seedHubWithAgent,
  seedParcel,
  stubPorts,
  type Row,
} from './support.js';

const ITEM = 45_000_000n;
const FEE = 675_000n;

describe.runIf(infraEnabled)('a release posts nothing to the ledger (T-094, C23)', () => {
  const t = useTestDatabase();
  const db = (): Db => createDb(t.app());

  /** Every journal row, every line and every account's net, as they stand. */
  const ledgerState = async () => {
    const owner = t.owner();
    return {
      journals: (
        await owner.query<Row>(
          `SELECT id, idempotency_key, trade_id, line_count, description FROM ledger.ledger_journal_entries ORDER BY id`,
        )
      ).rows,
      lines: (
        await owner.query<Row>(
          `SELECT journal_entry_id, account_id, direction, amount_minor::text AS amount_minor
             FROM ledger.ledger_entries ORDER BY journal_entry_id, account_id, direction`,
        )
      ).rows,
      balances: (
        await owner.query<Row>(
          `SELECT account_id,
                  sum(CASE direction WHEN 'CREDIT' THEN amount_minor ELSE -amount_minor END)::text AS net
             FROM ledger.ledger_entries GROUP BY account_id ORDER BY account_id`,
        )
      ).rows,
    };
  };

  it('leaves every journal row, line amount and account balance exactly as the funding left them', async () => {
    const redis = createTestRedis();
    await redisReady(redis);
    try {
      const trade = await tradeAt(t, 'SHIPPED');
      await db().transaction((tx) =>
        postJournal(tx, {
          idempotencyKey: `charge:fund-${randomUUID()}`,
          description: 'escrow funded',
          tradeId: trade.tradeId,
          lines: fundingJournalLines(trade.tradeId, {
            currency: 'NGN',
            feeScheduleVersion: 'test-fee-schedule',
            itemAmountMinor: ITEM,
            buyerProtectionFeeMinor: FEE,
            totalMinor: ITEM + FEE,
          }),
        }),
      );

      const agent = await seedUser(t.app());
      const hub = await seedHubWithAgent(t.owner(), agent.userId);
      const parcelId = await seedParcel(t.owner(), {
        tradeId: trade.tradeId,
        originHubId: hub.hubId,
        destinationHubId: hub.hubId,
        status: 'AT_DESTINATION_HUB',
      });
      const custody = custodyDeps(db(), stubPorts());
      const { pin } = await custody.db.transaction((tx) =>
        issuePin(tx, custody, { parcelId, leg: 'PICKUP' }),
      );

      const before = await ledgerState();
      // A real baseline: the funding posted one journal of three lines. Without this, "unchanged" is 0 == 0.
      expect(before.journals).toHaveLength(1);
      expect(before.lines).toHaveLength(3);
      expect(before.balances.length).toBeGreaterThanOrEqual(3);

      // The real release: PIN match, custody event, outbox event.
      const result = await releaseParcel(custody, { userId: agent.userId }, { parcelId, pin });
      expect(result.outcome).toBe('RELEASED');
      const events = (
        await t
          .owner()
          .query<Row>(`SELECT event_id, payload FROM platform.outbox WHERE event_type = $1 ORDER BY seq`, [
            parkParcelReleased.eventType,
          ])
      ).rows;
      expect(events).toHaveLength(1);

      // Every park subscriber of that event, as the bus would deliver it.
      const subscriptions: EventSubscription[] = [];
      const recorder = { subscribe: (s: EventSubscription) => subscriptions.push(s) } as unknown as EventBus;
      const module = createParkModule();
      await module.start?.({
        db: db(),
        redis,
        config: testConfig(),
        logger: parkLogger,
        events: recorder,
        emitter: {} as never,
        queues: {} as never,
      });
      const listening = subscriptions.filter((s) => s.event.eventType === parkParcelReleased.eventType);
      expect(listening.length).toBeGreaterThan(0);
      for (const subscription of listening) {
        await db().transaction((tx) =>
          subscription.handler(
            {
              eventId: String(events[0]?.event_id),
              eventType: parkParcelReleased.eventType,
              payload: events[0]?.payload,
            } as never,
            tx,
          ),
        );
      }
      await module.stop?.();

      // The subscribers really ran: the trade moved on because of the release.
      expect(await statusOf(t.owner(), trade.tradeId)).toBe('INSPECTION');
      // And not one row, line or balance moved.
      expect(await ledgerState()).toEqual(before);
    } finally {
      await redis.quit();
    }
  });
});
