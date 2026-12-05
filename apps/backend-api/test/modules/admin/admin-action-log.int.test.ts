// T-103 against the real database: the row lands, the runtime role can write it but not rewrite
// it, and impersonation is a real session with a real window.
//
// The service-level proof is in impersonation.test.ts. This file exists because three of the
// guarantees are not in TypeScript at all — the append-only trigger, the grants that keep
// `komtru_app` to INSERT and SELECT, and the CHECKs on the session row — and the only thing that
// can show those is Postgres refusing.
//
// Skipped unless KOMTRU_INFRA_TESTS=1.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb } from '../../../src/db/index.js';
import { refuseStart } from '../../../src/modules/admin/domain/impersonation.js';
import {
  endImpersonation,
  liveSessionFor,
  startImpersonation,
  type ImpersonationDeps,
} from '../../../src/modules/admin/services/impersonation.service.js';
import { writeAdminAction } from '../../../src/modules/admin/services/actionLog.service.js';
import { impersonationSubject, seedIdentityCatalogue } from '../../../src/modules/identity/index.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { seedUser } from '../identity/support.js';

describe.runIf(infraEnabled)('the admin action log and impersonation (T-103)', () => {
  const t = useTestDatabase();
  afterAll(() => undefined);

  const row = (over = {}) => ({
    actorUserId: randomUUID(),
    actorSessionId: null,
    action: 'ADMIN_USER_SUSPENDED',
    route: 'POST /admin/users/:id/suspend',
    outcome: 'SUCCESS' as const,
    reason: 'repeated chargebacks',
    subjectType: 'USER',
    subjectId: randomUUID(),
    impersonatedUserId: null,
    ip: null,
    userAgent: null,
    correlationId: null,
    metadata: { previousStatus: 'ACTIVE' },
    ...over,
  });

  describe('the log can only grow', () => {
    it('writes a row as the runtime role and reads it back', async () => {
      const written = row();
      await writeAdminAction(createDb(t.app()), written);
      const { rows } = await t
        .app()
        .query<{ action: string; reason: string; subject_id: string }>(
          `SELECT action, reason, subject_id FROM admin.admin_action_log WHERE actor_user_id = $1`,
          [written.actorUserId],
        );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        action: 'ADMIN_USER_SUSPENDED',
        reason: 'repeated chargebacks',
        subject_id: written.subjectId,
      });
    });

    // KT001 is the append-only guard's SQLSTATE (migration 0001). It fires for the OWNER too:
    // a log an administrator can edit is a log that proves nothing about administrators.
    it('refuses an UPDATE and a DELETE, even to the owner', async () => {
      const written = row();
      await writeAdminAction(createDb(t.app()), written);
      await expect(
        t.owner().query(`UPDATE admin.admin_action_log SET reason = 'something else'`),
      ).rejects.toMatchObject({ code: 'KT001' });
      await expect(t.owner().query(`DELETE FROM admin.admin_action_log`)).rejects.toMatchObject({
        code: 'KT001',
      });
    });
  });

  describe('an impersonation session', () => {
    let deps: ImpersonationDeps;
    let told: { subjectUserId: string; event: string }[];
    let clock: Date;

    beforeEach(async () => {
      // The role catalogue is reference data, and the per-test truncate takes it with everything
      // else; `isStaff` is a join onto `identity.roles`, so without this the grant has nothing to
      // point at.
      await seedIdentityCatalogue(t.db());
      told = [];
      clock = new Date('2026-12-05T09:00:00.000Z');
      deps = {
        db: createDb(t.app()),
        now: () => clock,
        windowMinutes: () => Promise.resolve(30),
        subjectFacts: impersonationSubject,
        tellTheSubject: (_tx, input) => {
          told.push({ subjectUserId: input.subjectUserId, event: input.event });
          return Promise.resolve();
        },
      };
    });

    it('starts, is live, and tells the subject in their own activity', async () => {
      const { userId: staff } = await seedUser(t.app());
      const { userId: subject } = await seedUser(t.app());

      const session = await startImpersonation(deps, {
        staffUserId: staff,
        subjectUserId: subject,
        reason: 'investigating a failed payout they reported',
        ip: null,
        userAgent: null,
      });
      expect(session.expiresAt).toBe('2026-12-05T09:30:00.000Z');
      expect(told).toEqual([{ subjectUserId: subject, event: 'STARTED' }]);
      expect(await liveSessionFor(deps.db, staff, clock)).toMatchObject({ subjectUserId: subject });
    });

    // The guarantee the whole mode rests on: nothing has to have run for it to stop working.
    it('stops being live when the window passes, with no sweep having touched the row', async () => {
      const { userId: staff } = await seedUser(t.app());
      const { userId: subject } = await seedUser(t.app());
      await startImpersonation(deps, {
        staffUserId: staff,
        subjectUserId: subject,
        reason: 'investigating a failed payout they reported',
        ip: null,
        userAgent: null,
      });

      const later = new Date('2026-12-05T09:30:01.000Z');
      expect(await liveSessionFor(deps.db, staff, later)).toBeNull();
      // And the row is still open in the table — the expiry is the clock, not a column somebody set.
      const { rows } = await t
        .app()
        .query<{ ended_at: Date | null }>(
          `SELECT ended_at FROM admin.impersonation_sessions WHERE staff_user_id = $1`,
          [staff],
        );
      expect(rows[0]?.ended_at).toBeNull();
    });

    it('refuses a second one while the first is live', async () => {
      const { userId: staff } = await seedUser(t.app());
      const { userId: first } = await seedUser(t.app());
      const { userId: second } = await seedUser(t.app());
      const start = (subjectUserId: string) =>
        startImpersonation(deps, {
          staffUserId: staff,
          subjectUserId,
          reason: 'investigating a failed payout they reported',
          ip: null,
          userAgent: null,
        });

      await start(first);
      await expect(start(second)).rejects.toMatchObject({ status: 409 });
    });

    it('ends on request, and ending again is a 404 rather than a second end', async () => {
      const { userId: staff } = await seedUser(t.app());
      const { userId: subject } = await seedUser(t.app());
      await startImpersonation(deps, {
        staffUserId: staff,
        subjectUserId: subject,
        reason: 'investigating a failed payout they reported',
        ip: null,
        userAgent: null,
      });

      const ended = await endImpersonation(deps, { staffUserId: staff });
      expect(ended.endedReason).toBe('ENDED_BY_STAFF');
      expect(told.map((t) => t.event)).toEqual(['STARTED', 'ENDED']);
      await expect(endImpersonation(deps, { staffUserId: staff })).rejects.toMatchObject({ status: 404 });
    });

    // A person pressing stop after the window ran out did not end it — the clock did, and the
    // record should say so rather than crediting them with a decision they did not make.
    it('closes a window that had already run out as EXPIRED', async () => {
      const { userId: staff } = await seedUser(t.app());
      const { userId: subject } = await seedUser(t.app());
      await startImpersonation(deps, {
        staffUserId: staff,
        subjectUserId: subject,
        reason: 'investigating a failed payout they reported',
        ip: null,
        userAgent: null,
      });

      clock = new Date('2026-12-05T10:00:00.000Z');
      const ended = await endImpersonation(deps, { staffUserId: staff });
      expect(ended.endedReason).toBe('EXPIRED');
      // Nobody is told it ended: the subject was told it started, and it stopped by itself.
      expect(told.map((t) => t.event)).toEqual(['STARTED']);
    });

    it('refuses a subject who does not exist, rather than opening a session on nobody', async () => {
      const { userId: staff } = await seedUser(t.app());
      await expect(
        startImpersonation(deps, {
          staffUserId: staff,
          subjectUserId: randomUUID(),
          reason: 'investigating a failed payout they reported',
          ip: null,
          userAgent: null,
        }),
      ).rejects.toMatchObject({ status: 404 });
    });

    // The roster is identity's (C2), so "is this person staff" has to be asked of identity — and
    // the answer has to track a LIVE grant, not any row that was ever written.
    it('reads staff-ness from a live role grant, through identity', async () => {
      const { userId } = await seedUser(t.app());
      const plain = await t.db().transaction((tx) => impersonationSubject(tx, userId));
      expect(plain).toMatchObject({ isStaff: false });

      const { userId: grantor } = await seedUser(t.app());
      const { userId: approver } = await seedUser(t.app());
      await t.app().query(
        `INSERT INTO identity.admin_role_assignments (user_id, role_code, granted_by, approved_by, reason)
         VALUES ($1, 'OPERATIONS_ADMIN', $2, $3, 'test grant')`,
        [userId, grantor, approver],
      );
      const staffed = await t.db().transaction((tx) => impersonationSubject(tx, userId));
      expect(staffed).toMatchObject({ isStaff: true });
      expect(refuseStart({ staffUserId: grantor, subject: staffed!, liveSessionCount: 0 })).toBe(
        'SUBJECT_IS_STAFF',
      );

      // Revoked is not staff: the port must read the same "live grant" rule RBAC enforces.
      await t
        .app()
        .query(`UPDATE identity.admin_role_assignments SET revoked_at = now() WHERE user_id = $1`, [userId]);
      expect(await t.db().transaction((tx) => impersonationSubject(tx, userId))).toMatchObject({
        isStaff: false,
      });
    });
  });
});
