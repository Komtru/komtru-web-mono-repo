// T-090's migration against a real database: the rules the schema enforces, so a code path that forgets
// one cannot write the row.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { ensureParkCompany, CITY_ID } from './support.js';

describe.runIf(infraEnabled)('park schema (migration 0062)', () => {
  const t = useTestDatabase();

  const hub = async (
    over: { op?: string; branch?: string; address?: string; city?: string; status?: string } = {},
  ) =>
    t.owner().query<{ id: string }>(
      `INSERT INTO park.park_hubs (code, name, operator_name, branch, city_id, address_line, status, verified_at)
       VALUES ($1, 'Hub', $2, $3, $4, $5, $6::park.hub_status, CASE WHEN $6 = 'PENDING' THEN NULL ELSE now() END)
       RETURNING id`,
      [
        `H-${randomUUID().slice(0, 6)}`,
        over.op ?? 'God is Good Motors',
        over.branch ?? 'Jibowu',
        over.city ?? CITY_ID,
        over.address ?? 'Jibowu Bus Terminal',
        over.status ?? 'ACTIVE',
      ],
    );

  const member = async () => {
    await ensureParkCompany(t.owner());
    return (
      await t.owner().query<{ id: string }>(
        `INSERT INTO logistics.logistics_company_members (company_id, user_id, role)
         VALUES ('7a3c0f00-0000-4000-8000-000000000001', $1, 'OPERATOR') RETURNING id`,
        [randomUUID()],
      )
    ).rows[0]?.id as string;
  };

  const agent = async (hubId: string, memberId: string, over: Record<string, unknown> = {}) => {
    const v = { role: 'STAFF', status: 'ACTIVE', release: false, approver: null, ...over };
    return t.owner().query(
      `INSERT INTO park.park_hub_agents (hub_id, member_id, user_id, role_label, status, can_release, release_approved_by,
                                         revoked_at)
       VALUES ($1, $2, $3, $4::park.agent_role_label, $5::park.agent_status, $6, $7,
               CASE WHEN $5 = 'REMOVED' THEN now() END)`,
      [hubId, memberId, randomUUID(), v.role, v.status, v.release, v.approver],
    );
  };

  describe('hubs', () => {
    it('refuses a second live hub for the same operator, branch and address, however it is spelled', async () => {
      await hub();
      await expect(
        hub({ op: '  god IS good motors', address: 'jibowu  bus terminal'.replace('  ', ' ') }),
      ).rejects.toMatchObject({
        constraint: 'park_hubs_one_live_claim',
      });
      await expect(hub({ address: 'Somewhere else entirely' })).resolves.toBeDefined();
    });

    it('uses the city, not free text, as part of the claim', async () => {
      await hub();
      await expect(hub({ city: randomUUID() })).resolves.toBeDefined();
    });

    it('refuses a hub that is live but was never verified, and a half-given GPS pin', async () => {
      await expect(
        t.owner().query(
          `INSERT INTO park.park_hubs (code, name, operator_name, branch, city_id, address_line, status)
           VALUES ('H-X', 'n', 'o', 'b', $1, 'a', 'ACTIVE')`,
          [CITY_ID],
        ),
      ).rejects.toMatchObject({ constraint: 'park_hubs_active_verified' });
      await expect(
        t.owner().query(
          `INSERT INTO park.park_hubs (code, name, operator_name, branch, city_id, address_line, gps_lat)
           VALUES ('H-Y', 'n', 'o', 'b', $1, 'a', 6.5)`,
          [CITY_ID],
        ),
      ).rejects.toMatchObject({ constraint: 'park_hubs_gps_together' });
    });

    it('keeps hub codes unique', async () => {
      await t.owner().query(
        `INSERT INTO park.park_hubs (code, name, operator_name, branch, city_id, address_line)
         VALUES ('H-JIB-001', 'n', 'o', 'b', $1, 'a')`,
        [CITY_ID],
      );
      await expect(
        t.owner().query(
          `INSERT INTO park.park_hubs (code, name, operator_name, branch, city_id, address_line)
           VALUES ('H-JIB-001', 'n2', 'o2', 'b2', $1, 'a2')`,
          [CITY_ID],
        ),
      ).rejects.toMatchObject({ constraint: 'park_hubs_code_unique' });
    });
  });

  describe('agents', () => {
    it('holds one live row per hub and member, and lets a removed one be re-added', async () => {
      const h = (await hub()).rows[0]?.id as string;
      const m = await member();
      await agent(h, m);
      await expect(agent(h, m)).rejects.toMatchObject({ constraint: 'park_hub_agents_one_live_per_member' });
      await t
        .owner()
        .query(`UPDATE park.park_hub_agents SET status = 'REMOVED', revoked_at = now() WHERE hub_id = $1`, [
          h,
        ]);
      await expect(agent(h, m)).resolves.toBeDefined();
    });

    it('holds one live primary agent per hub, and a removed primary makes room', async () => {
      const h = (await hub()).rows[0]?.id as string;
      await agent(h, await member(), { role: 'PRIMARY_AGENT' });
      await expect(agent(h, await member(), { role: 'PRIMARY_AGENT' })).rejects.toMatchObject({
        constraint: 'park_hub_agents_one_live_primary',
      });
      await t
        .owner()
        .query(`UPDATE park.park_hub_agents SET status = 'REMOVED', revoked_at = now() WHERE hub_id = $1`, [
          h,
        ]);
      await expect(agent(h, await member(), { role: 'PRIMARY_AGENT' })).resolves.toBeDefined();
    });

    it('refuses release rights with no approving staff id', async () => {
      const h = (await hub()).rows[0]?.id as string;
      await expect(agent(h, await member(), { release: true })).rejects.toMatchObject({
        constraint: 'park_hub_agents_release_approved',
      });
      await expect(
        agent(h, await member(), { release: true, approver: randomUUID() }),
      ).resolves.toBeDefined();
    });
  });

  describe('parcels and pins', () => {
    const parcel = async (
      tradeId = randomUUID(),
      status = 'AWAITING_SOURCE_DROPOFF',
      prior: string | null = null,
    ) => {
      const h = (await hub({ address: randomUUID() })).rows[0]?.id as string;
      return {
        hubId: h,
        res: await t.owner().query<{ id: string }>(
          `INSERT INTO park.park_parcels (trade_id, destination_hub_id, status, status_before_exception)
           VALUES ($1, $2, $3::park.parcel_status, $4::park.parcel_status) RETURNING id`,
          [tradeId, h, status, prior],
        ),
      };
    };

    it('allows one parcel per trade', async () => {
      const tradeId = randomUUID();
      await parcel(tradeId);
      await expect(parcel(tradeId)).rejects.toMatchObject({ constraint: 'park_parcels_trade_unique' });
    });

    it('stores the prior state exactly when the parcel is in EXCEPTION, and never EXCEPTION itself', async () => {
      await expect(parcel(randomUUID(), 'EXCEPTION', null)).rejects.toMatchObject({
        constraint: 'park_parcels_exception_prior',
      });
      await expect(parcel(randomUUID(), 'AT_SOURCE_HUB', 'IN_TRANSIT')).rejects.toMatchObject({
        constraint: 'park_parcels_exception_prior',
      });
      await expect(parcel(randomUUID(), 'EXCEPTION', 'AT_SOURCE_HUB')).resolves.toBeDefined();
    });

    it('holds one live PIN per parcel and leg, and lets a superseded one make room', async () => {
      const { res } = await parcel();
      const id = res.rows[0]?.id;
      const pin = (leg: string) =>
        t
          .owner()
          .query(
            `INSERT INTO park.park_handover_pins (parcel_id, leg, pin_hash, pin_enc) VALUES ($1, $2::park.pin_leg, 'h', 'e')`,
            [id, leg],
          );
      await pin('DROPOFF');
      await pin('PICKUP');
      await expect(pin('DROPOFF')).rejects.toMatchObject({ constraint: 'park_handover_pins_one_live' });
      await t.owner().query(`UPDATE park.park_handover_pins SET superseded_at = now() WHERE leg = 'DROPOFF'`);
      await expect(pin('DROPOFF')).resolves.toBeDefined();
    });
  });

  describe('the append-only logs', () => {
    it('refuses update and delete of a custody event, for the owner and for the app role', async () => {
      const h = (await hub()).rows[0]?.id as string;
      const parcelId = (
        await t
          .owner()
          .query<{ id: string }>(
            `INSERT INTO park.park_parcels (trade_id, destination_hub_id) VALUES ($1, $2) RETURNING id`,
            [randomUUID(), h],
          )
      ).rows[0]?.id;
      await t
        .app()
        .query(
          `INSERT INTO park.park_custody_events (parcel_id, hub_id, kind, seal_state) VALUES ($1, $2, 'INSPECTED', 'INTACT')`,
          [parcelId, h],
        );
      await expect(
        t.owner().query(`UPDATE park.park_custody_events SET seal_state = 'DAMAGED'`),
      ).rejects.toMatchObject({ code: 'KT001' });
      await expect(t.owner().query(`DELETE FROM park.park_custody_events`)).rejects.toMatchObject({
        code: 'KT001',
      });
      await expect(
        t.app().query(`UPDATE park.park_custody_events SET seal_state = 'DAMAGED'`),
      ).rejects.toMatchObject({
        code: '42501',
      });
    });

    it('refuses update and delete of a hub history row and of an application log row', async () => {
      const h = (await hub()).rows[0]?.id as string;
      await t
        .app()
        .query(
          `INSERT INTO park.park_hub_events (hub_id, action, actor_user_id, reason) VALUES ($1, 'SUSPENDED', $2, 'Because')`,
          [h, randomUUID()],
        );
      await expect(
        t.owner().query(`UPDATE park.park_hub_events SET reason = 'edited'`),
      ).rejects.toMatchObject({ code: 'KT001' });
      await expect(t.app().query(`DELETE FROM park.park_hub_events`)).rejects.toMatchObject({
        code: '42501',
      });
    });

    it('refuses a hub history row with no reason', async () => {
      const h = (await hub()).rows[0]?.id as string;
      await expect(
        t
          .app()
          .query(`INSERT INTO park.park_hub_events (hub_id, action, reason) VALUES ($1, 'CLOSED', '   ')`, [
            h,
          ]),
      ).rejects.toMatchObject({ constraint: 'park_hub_events_reason_present' });
    });
  });

  describe('applications', () => {
    const insert = (userId: string, status = 'DRAFT') =>
      t.owner().query(
        `INSERT INTO park.park_hub_applications (applicant_user_id, status, case_id, submission_count, hub_id)
         VALUES ($1, $2::park.application_status, $3, $4, NULL)`,
        [userId, status, status === 'DRAFT' ? null : randomUUID(), status === 'DRAFT' ? 0 : 1],
      );

    it('allows one live application per applicant, and lets a rejected applicant apply again', async () => {
      const user = randomUUID();
      await insert(user);
      await expect(insert(user)).rejects.toMatchObject({ constraint: 'park_applications_one_live' });
      await t
        .owner()
        .query(
          `UPDATE park.park_hub_applications SET status = 'REJECTED', case_id = $2, submission_count = 1 WHERE applicant_user_id = $1`,
          [user, randomUUID()],
        );
      await expect(insert(user)).resolves.toBeDefined();
    });

    it('refuses a submitted application with no case, an approval with no hub, and a registration with no registrar', async () => {
      await expect(
        t
          .owner()
          .query(
            `INSERT INTO park.park_hub_applications (applicant_user_id, status, submission_count) VALUES ($1, 'SUBMITTED', 1)`,
            [randomUUID()],
          ),
      ).rejects.toMatchObject({ constraint: 'park_applications_case_after_draft' });
      await expect(insert(randomUUID(), 'APPROVED')).rejects.toMatchObject({
        constraint: 'park_applications_hub_when_approved',
      });
      await expect(
        t
          .owner()
          .query(
            `INSERT INTO park.park_hub_applications (applicant_user_id, origin) VALUES ($1, 'TRUSTOPS_REGISTERED')`,
            [randomUUID()],
          ),
      ).rejects.toMatchObject({ constraint: 'park_applications_registered_by' });
    });

    it('refuses a staff decision with no reason or no policy citation', async () => {
      const user = randomUUID();
      await insert(user);
      const { rows } = await t
        .owner()
        .query<{ id: string }>(`SELECT id FROM park.park_hub_applications WHERE applicant_user_id = $1`, [
          user,
        ]);
      const log = (reason: string | null, citation: string | null) =>
        t.app().query(
          `INSERT INTO park.park_application_events (application_id, to_status, actor_type, actor_user_id, reason, policy_citation)
           VALUES ($1, 'REJECTED', 'STAFF', $2, $3, $4)`,
          [rows[0]?.id, randomUUID(), reason, citation],
        );
      await expect(log(null, 'PARK-1')).rejects.toMatchObject({
        constraint: 'park_application_events_staff_decision',
      });
      await expect(log('No authority shown', '  ')).rejects.toMatchObject({
        constraint: 'park_application_events_staff_decision',
      });
      await expect(log('No authority shown', 'PARK-1')).resolves.toBeDefined();
    });
  });
});
