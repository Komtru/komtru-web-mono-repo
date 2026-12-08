// T-094: "your parcel has arrived at the hub", with the hub address and the cash-fee notice, against a real
// trade in a real database. A two-hub parcel's first receipt tells the buyer nothing; only the hub they collect
// from does.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../../src/db/index.js';
import { CATALOGUE } from '../../../src/modules/notify/domain/catalogue.js';
import { BINDINGS } from '../../../src/modules/notify/domain/binding.js';
import { arrivalAudience } from '../../../src/modules/park/services/arrivalNotice.js';
import { cashHandlingFeeView } from '../../../src/modules/park/services/cashFee.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { seedUser } from '../identity/support.js';
import { tradeAt } from '../trades/services/fulfilment-support.js';
import { seedHubWithAgent } from './support.js';

const LINKS = { appUrl: 'https://staging.komtru.com' };

describe('the arrival notice is wired', () => {
  it('has a binding, a template per channel and no variable the audience does not fill', () => {
    const binding = BINDINGS.find((b) => b.event.eventType === 'park.parcel.received');
    expect(binding?.templateKey).toBe('park.parcel.arrived');
    expect(binding?.audience).toBeDefined();
    const templates = CATALOGUE.templates.filter((t) => t.templateKey === 'park.parcel.arrived');
    expect(templates.map((t) => t.channel).sort()).toEqual(['EMAIL', 'IN_APP', 'PUSH']);
    for (const template of templates) {
      expect(template.body).toContain('{{hubAddress}}');
      expect(template.body).toContain('{{feeNotice}}');
    }
  });
});

describe.runIf(infraEnabled)('the parcel-arrived notification (T-094)', () => {
  const t = useTestDatabase();
  const db = (): Db => createDb(t.app());

  const scene = async () => {
    const trade = await tradeAt(t, 'SHIPPED');
    const agent = (await seedUser(t.app())).userId;
    const hub = await seedHubWithAgent(t.owner(), agent);
    const code = (
      await t
        .owner()
        .query<{ trade_code: string }>(`SELECT trade_code FROM trade.trades WHERE id = $1`, [trade.tradeId])
    ).rows[0]?.trade_code;
    return { ...trade, agent, hub, code };
  };

  it('tells the buyer, and only the buyer, with the hub address and the cash-fee notice', async () => {
    const s = await scene();
    const recipients = await db().transaction((tx) =>
      arrivalAudience(tx, { tradeId: s.tradeId, hubId: s.hub.hubId, finalHub: true }, LINKS),
    );
    expect(recipients).toHaveLength(1);
    const [buyer] = recipients;
    expect(buyer?.userId).toBe(s.buyer);
    const vars = buyer?.variables ?? {};
    expect(vars.tradeCode).toBe(s.code);
    expect(vars.hubName).toBe('Jibowu Park Hub');
    expect(vars.hubAddress).toContain('Ikorodu Road');
    expect(vars.feeNotice).toBe(cashHandlingFeeView().notice);
    expect(vars.feeNotice).toMatch(/cash to the agent at pickup, not through Komtru/);
    expect(vars.link).toBe(`https://staging.komtru.com/trades/${s.code}`);
  });

  it('says nothing for the first hub of a two-hub parcel', async () => {
    const s = await scene();
    expect(
      await db().transaction((tx) =>
        arrivalAudience(tx, { tradeId: s.tradeId, hubId: s.hub.hubId, finalHub: false }, LINKS),
      ),
    ).toEqual([]);
  });

  it('says nothing for a trade that is gone', async () => {
    const s = await scene();
    expect(
      await db().transaction((tx) =>
        arrivalAudience(tx, { tradeId: randomUUID(), hubId: s.hub.hubId, finalHub: true }, LINKS),
      ),
    ).toEqual([]);
  });
});
