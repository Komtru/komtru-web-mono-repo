// The hub lifecycle (T-091, TO-PA4) and the all-hubs list (OP-09), against a real database: every action
// needs a reason and keeps history, is ONE transaction, and an invalid jump is a 409 from the pure table.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../../src/db/index.js';
import {
  changePrimaryAgent,
  closeHub,
  getHubDetail,
  listHubs,
  reinstateHub,
  reopenHub,
  requestReverification,
  suspendHub,
} from '../../../src/modules/park/services/lifecycle.service.js';
import type { StaffActor } from '../../../src/modules/park/services/audit.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { outboxEventTypes, seedUser } from '../identity/support.js';
import { CITY_ID, type Row, OTHER_CITY_ID, ensureParkCompany, stubPorts, verifyIdentity } from './support.js';

const PARK = '7a3c0f00-0000-4000-8000-000000000001';

describe.runIf(infraEnabled)('the hub lifecycle (T-091)', () => {
  const t = useTestDatabase();
  const db = (): Db => createDb(t.app());
  const ports = stubPorts();
  const count = async (sql: string, params: unknown[] = []) =>
    Number((await t.owner().query<{ n: string }>(sql, params)).rows[0]?.n);
  const staff = async (): Promise<StaffActor> => ({
    userId: (await seedUser(t.app())).userId,
    roles: ['PARK_OPERATIONS'],
  });

  /** An ACTIVE, OPEN hub with a primary agent whose membership is `memberStatus`. */
  const hub = async (over: { city?: string; name?: string; memberStatus?: 'INVITED' | 'ACTIVE' } = {}) => {
    await ensureParkCompany(t.owner());
    const agent = await seedUser(t.app());
    const approver = randomUUID();
    const hubRow = (
      await t.owner().query<{ id: string }>(
        `INSERT INTO park.park_hubs (code, name, operator_name, branch, city_id, address_line, status, operating_state, verified_at)
         VALUES ($1, $2, 'Op', $2, $3, $4, 'ACTIVE', 'OPEN', now()) RETURNING id`,
        [`H-${randomUUID().slice(0, 6)}`, over.name ?? 'Jibowu', over.city ?? CITY_ID, randomUUID()],
      )
    ).rows[0]?.id as string;
    const status = over.memberStatus ?? 'ACTIVE';
    const memberId = (
      await t
        .owner()
        .query<{ id: string }>(
          `INSERT INTO logistics.logistics_company_members (company_id, user_id, role, status) VALUES ($1, $2, 'OPERATOR', $3) RETURNING id`,
          [PARK, agent.userId, status],
        )
    ).rows[0]?.id as string;
    await t.owner().query<Row>(
      `INSERT INTO park.park_hub_agents (hub_id, member_id, user_id, role_label, status, can_receive, can_inspect, can_release, can_add_staff, release_approved_by)
       VALUES ($1, $2, $3, 'PRIMARY_AGENT', $4, true, true, true, true, $5)`,
      [hubRow, memberId, agent.userId, status, approver],
    );
    return { hubId: hubRow, agentUserId: agent.userId, memberId };
  };

  const state = async (hubId: string) =>
    (
      await t
        .owner()
        .query<Row>(`SELECT status, operating_state, review_due_at FROM park.park_hubs WHERE id = $1`, [
          hubId,
        ])
    ).rows[0];
  const history = async (hubId: string) =>
    (
      await t
        .owner()
        .query<Row>(
          `SELECT action, reason, actor_user_id FROM park.park_hub_events WHERE hub_id = $1 ORDER BY created_at`,
          [hubId],
        )
    ).rows;

  describe('every action needs a reason', () => {
    it('refuses a missing or blank reason and changes nothing', async () => {
      const actor = await staff();
      const { hubId } = await hub();
      for (const run of [
        () => suspendHub(db(), { actor, hubId, reason: ' ' }),
        () => closeHub(db(), { actor, hubId, reason: '' }),
        () => requestReverification(db(), { actor, hubId, reason: '\n' }),
        () => changePrimaryAgent(db(), { actor, hubId, reason: ' ', newPrimaryUserId: randomUUID() }),
      ]) {
        await expect(run()).rejects.toMatchObject({ status: 400 });
      }
      expect(await state(hubId)).toMatchObject({ status: 'ACTIVE', operating_state: 'OPEN' });
      expect(await history(hubId)).toEqual([]);
    });

    it('answers 404 for a hub that does not exist', async () => {
      await expect(
        suspendHub(db(), { actor: await staff(), hubId: randomUUID(), reason: 'x' }),
      ).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('suspend and reinstate', () => {
    it('suspends the hub and its agents together, keeps history with the reason, and publishes park.hub.suspended', async () => {
      const actor = await staff();
      const { hubId } = await hub();
      const result = await suspendHub(db(), { actor, hubId, reason: 'Parcel handled without a PIN' });
      expect(result).toMatchObject({ status: 'SUSPENDED' });
      expect(await state(hubId)).toMatchObject({ status: 'SUSPENDED' });
      expect((await t.owner().query<Row>(`SELECT status FROM park.park_hub_agents`)).rows).toEqual([
        { status: 'SUSPENDED' },
      ]);
      expect(await history(hubId)).toEqual([
        { action: 'SUSPENDED', reason: 'Parcel handled without a PIN', actor_user_id: actor.userId },
      ]);
      expect(await outboxEventTypes(t.owner())).toContain('park.hub.suspended');
      expect(
        await count(
          `SELECT count(*) AS n FROM identity.identity_audit_log WHERE action = 'PARK_HUB_SUSPENDED'`,
        ),
      ).toBe(1);
    });

    it('answers 409 for suspending a hub that is not active, and for reinstating one that is not suspended', async () => {
      const actor = await staff();
      const { hubId } = await hub();
      await expect(reinstateHub(db(), { actor, hubId, reason: 'x' })).rejects.toMatchObject({
        status: 409,
        code: 'INVALID_TRANSITION',
      });
      await suspendHub(db(), { actor, hubId, reason: 'x' });
      await expect(suspendHub(db(), { actor, hubId, reason: 'again' })).rejects.toMatchObject({
        status: 409,
      });
      expect(await history(hubId)).toHaveLength(1);
    });

    it('reinstates: the hub is ACTIVE and each agent returns to what their membership says', async () => {
      const actor = await staff();
      const { hubId } = await hub({ memberStatus: 'INVITED' });
      await suspendHub(db(), { actor, hubId, reason: 'Review' });
      await reinstateHub(db(), { actor, hubId, reason: 'Cleared' });
      expect(await state(hubId)).toMatchObject({ status: 'ACTIVE' });
      expect((await t.owner().query<Row>(`SELECT status FROM park.park_hub_agents`)).rows).toEqual([
        { status: 'INVITED' },
      ]);
      expect((await history(hubId)).map((h) => h.action)).toEqual(['SUSPENDED', 'REINSTATED']);
    });

    it('does not bring back an agent whose Park membership ended while the hub was suspended', async () => {
      const actor = await staff();
      const { hubId, memberId } = await hub();
      await suspendHub(db(), { actor, hubId, reason: 'Review' });
      await t
        .owner()
        .query<Row>(
          `UPDATE logistics.logistics_company_members SET status = 'REMOVED', removed_at = now() WHERE id = $1`,
          [memberId],
        );
      await reinstateHub(db(), { actor, hubId, reason: 'Cleared' });
      expect(
        (await t.owner().query<Row>(`SELECT status, revoke_reason FROM park.park_hub_agents`)).rows[0],
      ).toMatchObject({ status: 'REMOVED' });
    });
  });

  describe('close and reopen', () => {
    it('closes an open hub without suspending it, and reopens it', async () => {
      const actor = await staff();
      const { hubId } = await hub();
      await closeHub(db(), { actor, hubId, reason: 'Park closed for the holiday' });
      expect(await state(hubId)).toMatchObject({ status: 'ACTIVE', operating_state: 'CLOSED' });
      await expect(closeHub(db(), { actor, hubId, reason: 'again' })).rejects.toMatchObject({ status: 409 });
      await reopenHub(db(), { actor, hubId, reason: 'Back' });
      expect(await state(hubId)).toMatchObject({ operating_state: 'OPEN' });
      await expect(reopenHub(db(), { actor, hubId, reason: 'again' })).rejects.toMatchObject({ status: 409 });
      expect((await history(hubId)).map((h) => h.action)).toEqual(['CLOSED', 'REOPENED']);
    });

    it('cannot close a suspended hub', async () => {
      const actor = await staff();
      const { hubId } = await hub();
      await suspendHub(db(), { actor, hubId, reason: 'x' });
      await expect(closeHub(db(), { actor, hubId, reason: 'y' })).rejects.toMatchObject({ status: 409 });
    });
  });

  describe('re-verification', () => {
    it('sets the review date, defaulting to now, and leaves the hub working', async () => {
      const actor = await staff();
      const { hubId } = await hub();
      const due = new Date(Date.now() + 7 * 86_400_000);
      const result = await requestReverification(db(), {
        actor,
        hubId,
        reason: 'Authorization letter is a year old',
        reviewDueAt: due,
      });
      expect(result.reviewDueAt?.toISOString()).toBe(due.toISOString());
      expect(await state(hubId)).toMatchObject({ status: 'ACTIVE', operating_state: 'OPEN' });
      const now = await requestReverification(db(), { actor, hubId, reason: 'Sooner' });
      expect(now.reviewDueAt && Date.now() - now.reviewDueAt.getTime() < 10_000).toBe(true);
      expect(await outboxEventTypes(t.owner())).toContain('park.hub.lifecycle_changed');
    });
  });

  describe('changing the primary agent', () => {
    it('promotes an existing account, demotes the old primary to receive and inspect only, and keeps exactly one primary', async () => {
      const actor = await staff();
      const { hubId, agentUserId } = await hub();
      const next = await seedUser(t.app());
      await verifyIdentity(t.owner(), next.userId);
      const result = await changePrimaryAgent(db(), {
        actor,
        hubId,
        reason: 'Agent left the terminal',
        newPrimaryUserId: next.userId,
      });
      expect(result.primaryAgentUserId).toBe(next.userId);
      const rows = (
        await t
          .owner()
          .query<Row>(
            `SELECT user_id, role_label, status, can_receive, can_inspect, can_release, can_add_staff, release_approved_by FROM park.park_hub_agents ORDER BY granted_at`,
          )
      ).rows;
      expect(rows.find((r) => r.user_id === agentUserId)).toMatchObject({
        role_label: 'STAFF',
        can_receive: true,
        can_inspect: true,
        can_release: false,
        can_add_staff: false,
      });
      expect(rows.find((r) => r.user_id === next.userId)).toMatchObject({
        role_label: 'PRIMARY_AGENT',
        status: 'INVITED',
        can_release: true,
        can_add_staff: true,
        release_approved_by: actor.userId,
      });
      expect(rows.filter((r) => r.role_label === 'PRIMARY_AGENT')).toHaveLength(1);
      expect(
        (
          await t
            .owner()
            .query<Row>(
              `SELECT company_id, role, status FROM logistics.logistics_company_members WHERE user_id = $1`,
              [next.userId],
            )
        ).rows,
      ).toEqual([{ company_id: PARK, role: 'OPERATOR', status: 'INVITED' }]);
    });

    it('can hand the role back to a former primary who is still on the hub', async () => {
      const actor = await staff();
      const { hubId, agentUserId } = await hub();
      const next = await seedUser(t.app());
      await verifyIdentity(t.owner(), next.userId);
      await verifyIdentity(t.owner(), agentUserId);
      await changePrimaryAgent(db(), { actor, hubId, reason: 'Move', newPrimaryUserId: next.userId });
      await changePrimaryAgent(db(), { actor, hubId, reason: 'Move back', newPrimaryUserId: agentUserId });
      const rows = (await t.owner().query<Row>(`SELECT user_id, role_label FROM park.park_hub_agents`)).rows;
      expect(rows.filter((r) => r.role_label === 'PRIMARY_AGENT').map((r) => r.user_id)).toEqual([
        agentUserId,
      ]);
    });

    it('refuses an account whose identity is not verified, the way activation does', async () => {
      const actor = await staff();
      const { hubId } = await hub();
      const unverified = await seedUser(t.app());
      await expect(
        changePrimaryAgent(db(), { actor, hubId, reason: 'x', newPrimaryUserId: unverified.userId }),
      ).rejects.toMatchObject({ status: 422 });
      expect(
        (await t.owner().query<Row>(`SELECT role_label, can_release FROM park.park_hub_agents`)).rows,
      ).toEqual([{ role_label: 'PRIMARY_AGENT', can_release: true }]);
    });

    it('refuses the current primary, a suspended account, and someone with a courier company', async () => {
      const actor = await staff();
      const { hubId, agentUserId } = await hub();
      await verifyIdentity(t.owner(), agentUserId);
      await expect(
        changePrimaryAgent(db(), { actor, hubId, reason: 'x', newPrimaryUserId: agentUserId }),
      ).rejects.toMatchObject({ status: 409 });
      const suspended = await seedUser(t.app());
      await t
        .owner()
        .query<Row>(`UPDATE identity.users SET status = 'SUSPENDED' WHERE id = $1`, [suspended.userId]);
      await expect(
        changePrimaryAgent(db(), { actor, hubId, reason: 'x', newPrimaryUserId: suspended.userId }),
      ).rejects.toMatchObject({ status: 422 });
      const courier = await seedUser(t.app());
      await verifyIdentity(t.owner(), courier.userId);
      await t
        .owner()
        .query<Row>(
          `INSERT INTO logistics.logistics_companies (id, name) VALUES ('11111111-1111-4111-8111-111111111111', 'Swift')`,
        );
      await t
        .owner()
        .query<Row>(
          `INSERT INTO logistics.logistics_company_members (company_id, user_id, role, status) VALUES ('11111111-1111-4111-8111-111111111111', $1, 'OPERATOR', 'ACTIVE')`,
          [courier.userId],
        );
      await expect(
        changePrimaryAgent(db(), { actor, hubId, reason: 'x', newPrimaryUserId: courier.userId }),
      ).rejects.toMatchObject({
        code: 'ALREADY_HAS_ACTIVE_COMPANY',
      });
      // A refused change leaves the old primary exactly as they were.
      expect(
        (await t.owner().query<Row>(`SELECT role_label, can_release FROM park.park_hub_agents`)).rows,
      ).toEqual([{ role_label: 'PRIMARY_AGENT', can_release: true }]);
      expect(await history(hubId)).toEqual([]);
    });
  });

  describe('all hubs', () => {
    it('lists hubs in pages with the city, state and primary agent, filtered by status, city, state and a search', async () => {
      const lagos = await hub({ name: 'Jibowu Park Hub' });
      await hub({ name: 'Ojota Terminal' });
      const jos = await hub({ city: OTHER_CITY_ID, name: 'Jos Terminus' });
      await suspendHub(db(), { actor: await staff(), hubId: jos.hubId, reason: 'x' });

      const all = await listHubs(db(), ports, { page: 1, limit: 10 });
      expect(all.total).toBe(3);
      expect(all.items.find((i) => i.name === 'Jos Terminus')).toMatchObject({
        cityName: 'Jos',
        stateName: 'Plateau',
        status: 'SUSPENDED',
        primaryAgent: { userId: jos.agentUserId, publicId: expect.stringMatching(/^KMT-/) as unknown },
      });
      expect(
        (await listHubs(db(), ports, { status: 'SUSPENDED', page: 1, limit: 10 })).items.map((i) => i.name),
      ).toEqual(['Jos Terminus']);
      expect((await listHubs(db(), ports, { cityId: CITY_ID, page: 1, limit: 10 })).total).toBe(2);
      expect(
        (
          await listHubs(db(), ports, {
            stateId: ports.cities.get(OTHER_CITY_ID)?.stateId ?? '',
            page: 1,
            limit: 10,
          })
        ).items.map((i) => i.name),
      ).toEqual(['Jos Terminus']);
      expect(
        (await listHubs(db(), ports, { q: 'ojota', page: 1, limit: 10 })).items.map((i) => i.name),
      ).toEqual(['Ojota Terminal']);
      expect((await listHubs(db(), ports, { q: '%', page: 1, limit: 10 })).total).toBe(0);
      expect(await listHubs(db(), ports, { page: 2, limit: 2 })).toMatchObject({
        page: 2,
        limit: 2,
        total: 3,
      });
      expect((await listHubs(db(), ports, { operatingState: 'CLOSED', page: 1, limit: 10 })).total).toBe(0);
      expect(lagos.hubId).toBeTruthy();
    });

    it('shows one hub with its agents, their flags and the history, newest first', async () => {
      const actor = await staff();
      const { hubId, agentUserId } = await hub();
      await closeHub(db(), { actor, hubId, reason: 'Holiday' });
      await reopenHub(db(), { actor, hubId, reason: 'Back' });
      const detail = await getHubDetail(db(), ports, hubId);
      expect(detail).toMatchObject({ id: hubId, status: 'ACTIVE', applicationId: null, cityName: 'Ikeja' });
      expect(detail.agents).toEqual([
        expect.objectContaining({
          userId: agentUserId,
          roleLabel: 'PRIMARY_AGENT',
          canRelease: true,
          canAddStaff: true,
        }),
      ]);
      expect(detail.history.map((h) => h.action)).toEqual(['REOPENED', 'CLOSED']);
      await expect(getHubDetail(db(), ports, randomUUID())).rejects.toMatchObject({ status: 404 });
    });
  });
});
