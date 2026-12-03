// T-090 without a database: the schema as written, and the migration as generated. The C23 line (no price,
// fee or payout anywhere in the park schema) is held here, where it fails in CI without any infrastructure.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import * as schema from '../../../src/modules/park/infrastructure/postgres/schema/index.js';

const tables = [
  schema.parkHubs,
  schema.parkHubEvents,
  schema.parkHubApplications,
  schema.parkApplicationDocuments,
  schema.parkApplicationEvents,
  schema.parkHubAgents,
  schema.parkParcels,
  schema.parkCustodyEvents,
  schema.parkHandoverPins,
];
const config = tables.map((table) => getTableConfig(table));
const migration = readFileSync(
  join(
    import.meta.dirname,
    '../../../drizzle',
    readdirSync(join(import.meta.dirname, '../../../drizzle')).find((f) => f.endsWith('_park_schema.sql')) ??
      '',
  ),
  'utf8',
);

describe('the park schema', () => {
  it('has the six tables the design names, plus its application documents, application log and hub history', () => {
    expect(config.map((t) => t.name).sort()).toEqual([
      'park_application_documents',
      'park_application_events',
      'park_custody_events',
      'park_handover_pins',
      'park_hub_agents',
      'park_hub_applications',
      'park_hub_events',
      'park_hubs',
      'park_parcels',
    ]);
    for (const table of config) expect(table.schema).toBe('park');
  });

  it('has no price, fee, payout, bank or earnings column anywhere (design C23)', () => {
    const forbidden = /price|fee|payout|bank|earning|amount|balance|withdraw|naira|kobo/i;
    for (const table of config) {
      for (const column of table.columns) expect(`${table.name}.${column.name}`).not.toMatch(forbidden);
    }
    for (const statement of migration
      .split('--> statement-breakpoint')
      .filter((s) => /CREATE (TABLE|TYPE)/.test(s))) {
      expect(statement).not.toMatch(forbidden);
    }
  });

  it('carries exactly the four permission flags, and not the dropped payout one', () => {
    const agents = config.find((t) => t.name === 'park_hub_agents');
    const flags = agents?.columns
      .filter((c) => c.name.startsWith('can_'))
      .map((c) => c.name)
      .sort();
    expect(flags).toEqual(['can_add_staff', 'can_inspect', 'can_receive', 'can_release']);
  });

  it('references across a module boundary with a plain uuid, and inside the schema with a hard FK', () => {
    for (const table of config) {
      for (const fk of table.foreignKeys) {
        const target = getTableConfig(fk.reference().foreignTable);
        expect(target.schema, `${table.name} -> ${target.name}`).toBe('park');
        expect(['restrict', 'no action', 'cascade', 'set null']).toContain(fk.onDelete);
      }
    }
    expect(migration).not.toMatch(/REFERENCES "(identity|trade|trades|logistics|geo|files|cases)"\./);
  });

  it('stores the hub’s city and an index for the active, open hubs of a city', () => {
    const hubs = config.find((t) => t.name === 'park_hubs');
    expect(hubs?.columns.map((c) => c.name)).toEqual(
      expect.arrayContaining([
        'city_id',
        'address_line',
        'landmark',
        'gps_lat',
        'gps_lng',
        'operating_hours',
      ]),
    );
    expect(migration).toMatch(/CREATE INDEX "park_hubs_serving_city_idx"[^;]*WHERE[^;]*'ACTIVE'[^;]*'OPEN'/);
  });

  it('declares the partial unique indexes the invariants rest on', () => {
    expect(migration).toMatch(/park_hub_agents_one_live_per_member[^;]*"hub_id","member_id"\) WHERE/);
    expect(migration).toMatch(/park_hub_agents_one_live_primary[^;]*WHERE[^;]*PRIMARY_AGENT/);
    expect(migration).toMatch(/park_handover_pins_one_live[^;]*"parcel_id","leg"\) WHERE/);
    expect(migration).toMatch(/UNIQUE INDEX "park_parcels_trade_unique"[^;]*\("trade_id"\)/);
    expect(migration).toMatch(
      /park_hubs_one_live_claim[^;]*lower\(btrim\(regexp_replace\("operator_name", '\\s\+'[^;]*"city_id"[^;]*WHERE/,
    );
    expect(migration).toMatch(/park_applications_one_live[^;]*WHERE/);
  });

  it('makes the three logs append-only by trigger and by grants', () => {
    for (const table of ['park_hub_events', 'park_application_events', 'park_custody_events']) {
      expect(migration).toContain(`BEFORE UPDATE OR DELETE ON "park"."${table}"`);
      expect(migration).toContain(`GRANT INSERT, SELECT ON "park"."${table}" TO komtru_app`);
    }
  });
});
