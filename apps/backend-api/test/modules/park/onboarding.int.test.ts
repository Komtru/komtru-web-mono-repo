// T-091 against a real database: the applicant's flow, the staff queue and detail, taking the case, the
// reviewer's own authority check, the three decisions, and that approval is activation, ONE transaction.
import { describe, expect, it } from 'vitest';
import { createDb, type Db } from '../../../src/db/index.js';
import {
  getMyApplication,
  saveDraft,
  submitApplication,
  type ApplicationDeps,
} from '../../../src/modules/park/services/application.service.js';
import {
  registerDraft,
  saveRegistrationDraft,
  submitRegistration,
} from '../../../src/modules/park/services/registration.service.js';
import {
  assignApplication,
  confirmAuthority,
  countAwaitingReview,
  decideApplication,
  getApplicationDetail,
  listApplications,
  viewDocument,
} from '../../../src/modules/park/services/review.service.js';
import { onMemberActivated } from '../../../src/modules/park/services/subscribers.js';
import type { StaffActor } from '../../../src/modules/park/services/audit.js';
import { infraEnabled } from '../../support/db-urls.js';
import { useTestDatabase } from '../../support/db.js';
import { outboxEventTypes, seedUser } from '../identity/support.js';
import {
  CITY_ID,
  type Row,
  OTHER_CITY_ID,
  OTHER_STATE_ID,
  STATE_ID,
  addFile,
  completeDraft,
  ensureParkCompany,
  logger,
  stubPorts,
  verifyIdentity,
  type StubPorts,
} from './support.js';

describe.runIf(infraEnabled)('hub onboarding (T-091)', () => {
  const t = useTestDatabase();
  const db = (): Db => createDb(t.app());
  const count = async (sql: string, params: unknown[] = []) =>
    Number((await t.owner().query<{ n: string }>(sql, params)).rows[0]?.n);
  const deps = (ports: StubPorts): ApplicationDeps => ({ db: db(), ports, logger });
  const staff = async (): Promise<StaffActor> => ({
    userId: (await seedUser(t.app())).userId,
    roles: ['PARK_OPERATIONS'],
  });

  const submitted = async (ports: StubPorts, over: Partial<ReturnType<typeof completeDraft>> = {}) => {
    await ensureParkCompany(t.owner());
    const { userId } = await seedUser(t.app());
    const saved = await saveDraft(deps(ports), userId, { ...completeDraft(ports, userId), ...over });
    await submitApplication(deps(ports), { userId, applicationId: saved.id, mode: 'SUBMIT' });
    return { userId, applicationId: saved.id };
  };

  /** Taken, identity verified, authority confirmed: everything an approval needs. */
  const ready = async (
    ports: StubPorts,
    reviewer: StaffActor,
    over: Partial<ReturnType<typeof completeDraft>> = {},
  ) => {
    const sub = await submitted(ports, over);
    await verifyIdentity(t.owner(), sub.userId);
    await assignApplication(db(), { actor: reviewer, applicationId: sub.applicationId });
    await confirmAuthority(deps(ports), {
      actor: reviewer,
      applicationId: sub.applicationId,
      reason: 'Letter read',
    });
    return sub;
  };

  const approve = (ports: StubPorts, actor: StaffActor, applicationId: string) =>
    decideApplication(deps(ports), {
      actor,
      applicationId,
      decision: { outcome: 'APPROVE' },
      reason: 'Authorization confirmed',
      policyCitation: 'PARK-POL-1.2',
    });

  describe('the applicant', () => {
    it('reads null before starting, saves a draft a screen at a time, and reads it back with the city named', async () => {
      const ports = stubPorts();
      const { userId } = await seedUser(t.app());
      expect(await getMyApplication(deps(ports), userId)).toBeNull();

      const first = await saveDraft(deps(ports), userId, {
        operatorName: ' God is Good Motors ',
        branchName: 'Jibowu',
      });
      expect(first).toMatchObject({
        status: 'DRAFT',
        canEdit: true,
        form: { operatorName: 'God is Good Motors' },
      });
      const second = await saveDraft(deps(ports), userId, { stateId: STATE_ID, cityId: CITY_ID });
      expect(second.id).toBe(first.id);
      expect(second).toMatchObject({
        form: { operatorName: 'God is Good Motors', branchName: 'Jibowu', cityId: CITY_ID },
        location: { stateName: 'Lagos', cityName: 'Ikeja' },
      });
      expect(await count(`SELECT count(*) AS n FROM park.park_hub_applications`)).toBe(1);
    });

    it('refuses a city that is not in the chosen state, and a file that is not the applicant’s own', async () => {
      const ports = stubPorts();
      const { userId } = await seedUser(t.app());
      const stranger = await seedUser(t.app());
      await expect(
        saveDraft(deps(ports), userId, { stateId: STATE_ID, cityId: OTHER_CITY_ID }),
      ).rejects.toMatchObject({
        status: 422,
        fieldErrors: [{ path: 'cityId' }],
      });
      await expect(
        saveDraft(deps(ports), userId, {
          documents: [{ docType: 'IDENTITY_DOCUMENT', fileId: addFile(ports, stranger.userId) }],
        }),
      ).rejects.toMatchObject({ status: 422, fieldErrors: [{ path: 'documents.IDENTITY_DOCUMENT.1' }] });
      await expect(
        saveDraft(deps(ports), userId, {
          documents: [
            { docType: 'IDENTITY_DOCUMENT', fileId: addFile(ports, userId, { category: 'PROFILE_PHOTO' }) },
          ],
        }),
      ).rejects.toMatchObject({ status: 422 });
      expect(OTHER_STATE_ID).toBeTruthy();
    });

    it('blocks submit without authorization evidence, naming it, and without identity evidence', async () => {
      const ports = stubPorts();
      const { userId } = await seedUser(t.app());
      const draft = completeDraft(ports, userId);
      const saved = await saveDraft(deps(ports), userId, {
        ...draft,
        documents: [draft.documents[0] as never],
      });
      await expect(
        submitApplication(deps(ports), { userId, applicationId: saved.id, mode: 'SUBMIT' }),
      ).rejects.toMatchObject({
        status: 422,
        title: 'Evidence is required before you can submit',
        fieldErrors: [{ path: 'documents.AUTHORIZATION_EVIDENCE' }],
      });
      await saveDraft(deps(ports), userId, {
        documents: [draft.documents[1] as never],
        removeDocuments: [{ docType: 'IDENTITY_DOCUMENT', slot: 1 }],
      });
      await expect(
        submitApplication(deps(ports), { userId, applicationId: saved.id, mode: 'SUBMIT' }),
      ).rejects.toMatchObject({ status: 422, fieldErrors: [{ path: 'documents.IDENTITY_DOCUMENT' }] });
      expect(await count(`SELECT count(*) AS n FROM cases.cases`)).toBe(0);
    });

    it('lists every missing field when the form is incomplete', async () => {
      const ports = stubPorts();
      const { userId } = await seedUser(t.app());
      const saved = await saveDraft(deps(ports), userId, { operatorName: 'Only this' });
      const error = await submitApplication(deps(ports), {
        userId,
        applicationId: saved.id,
        mode: 'SUBMIT',
      }).then(
        () => undefined,
        (e: unknown) => e as { status: number; fieldErrors: { path: string }[] },
      );
      if (!error) throw new Error('expected a 422');
      expect(error.status).toBe(422);
      expect(error.fieldErrors.map((f) => f.path)).toEqual(
        expect.arrayContaining(['branchName', 'addressLine', 'cityId', 'contactPhone', 'applicantFullName']),
      );
    });

    it('submits a complete application: SUBMITTED, a case, an event, the reviewers’ read of the files', async () => {
      const ports = stubPorts();
      const { userId, applicationId } = await submitted(ports);
      const view = await getMyApplication(deps(ports), userId);
      expect(view).toMatchObject({
        id: applicationId,
        status: 'SUBMITTED',
        canEdit: false,
        submissionCount: 1,
      });
      expect(await count(`SELECT count(*) AS n FROM cases.cases WHERE type = 'PARK_HUB_APPLICATION'`)).toBe(
        1,
      );
      expect(await outboxEventTypes(t.owner())).toContain('park.application.submitted');
      expect(ports.granted).toHaveLength(2);
      // The case index holds scalars, never the form.
      const { rows } = await t.owner().query<Row>(`SELECT facts, title FROM cases.cases`);
      expect(JSON.stringify(rows[0]?.facts)).not.toMatch(/Jibowu|0803|Ngozi/);
    });

    it('refuses to edit or to submit twice while the application is with staff', async () => {
      const ports = stubPorts();
      const { userId, applicationId } = await submitted(ports);
      await expect(saveDraft(deps(ports), userId, { branchName: 'Moved' })).rejects.toMatchObject({
        status: 409,
      });
      await expect(
        submitApplication(deps(ports), { userId, applicationId, mode: 'SUBMIT' }),
      ).rejects.toMatchObject({
        status: 409,
        code: 'INVALID_TRANSITION',
      });
      await expect(
        submitApplication(deps(ports), { userId, applicationId, mode: 'RESUBMIT' }),
      ).rejects.toMatchObject({
        status: 409,
      });
    });

    it('does not let one person submit another’s application', async () => {
      const ports = stubPorts();
      const { applicationId } = await submitted(ports);
      const other = await seedUser(t.app());
      await expect(
        submitApplication(deps(ports), { userId: other.userId, applicationId, mode: 'SUBMIT' }),
      ).rejects.toMatchObject({ status: 404 });
    });

    it('lets a member of a courier company not apply', async () => {
      const ports = stubPorts();
      const { userId } = await seedUser(t.app());
      await t
        .owner()
        .query<Row>(
          `INSERT INTO logistics.logistics_companies (id, name) VALUES ('11111111-1111-4111-8111-111111111111', 'Swift')`,
        );
      await t.owner().query<Row>(
        `INSERT INTO logistics.logistics_company_members (company_id, user_id, role, status)
         VALUES ('11111111-1111-4111-8111-111111111111', $1, 'ADMIN', 'ACTIVE')`,
        [userId],
      );
      await expect(saveDraft(deps(ports), userId, { branchName: 'x' })).rejects.toMatchObject({
        code: 'ALREADY_HAS_ACTIVE_COMPANY',
      });
    });
  });

  describe('the queue and the detail', () => {
    it('lists submitted applications by SLA risk, never drafts, filtered by state and city, in pages', async () => {
      const ports = stubPorts();
      const lagos = await submitted(ports);
      const jos = await submitted(ports, {
        stateId: OTHER_STATE_ID,
        cityId: OTHER_CITY_ID,
        branchName: 'Jos Terminal',
        addressLine: 'Terminus',
      });
      await saveDraft(deps(ports), (await seedUser(t.app())).userId, { branchName: 'Draft only' });
      await t
        .owner()
        .query<Row>(`UPDATE cases.cases SET sla_due_at = now() + interval '1 hour' WHERE subject_id = $1`, [
          jos.applicationId,
        ]);

      const all = await listApplications(deps(ports), { show: 'open', page: 1, limit: 10 });
      expect(all.total).toBe(2);
      expect(all.items.map((i) => i.branchName)).toEqual(['Jos Terminal', 'Jibowu Park Hub']);
      expect(all.items[0]).toMatchObject({
        cityName: 'Jos',
        stateName: 'Plateau',
        origin: 'SELF_SERVE',
        status: 'SUBMITTED',
      });

      expect(
        (
          await listApplications(deps(ports), { show: 'open', stateId: STATE_ID, page: 1, limit: 10 })
        ).items.map((i) => i.applicationId),
      ).toEqual([lagos.applicationId]);
      expect(
        (await listApplications(deps(ports), { show: 'open', cityId: OTHER_CITY_ID, page: 1, limit: 10 }))
          .total,
      ).toBe(1);
      expect(await listApplications(deps(ports), { show: 'open', page: 2, limit: 1 })).toMatchObject({
        page: 2,
        limit: 1,
        total: 2,
      });
      expect(await countAwaitingReview(db())).toEqual({ awaitingReview: 2 });
    });

    it('shows the evidence matrix and the advisory, signs nothing on open, and signs one file on request', async () => {
      const ports = stubPorts();
      const reviewer = await staff();
      const { applicationId, userId } = await submitted(ports);
      const detail = await getApplicationDetail(deps(ports), { applicationId });
      expect(detail).toMatchObject({
        form: { operatorName: 'God is Good Motors', contactPhone: '0803 123 4567' },
        evidence: {
          identity: { verified: false, documentSubmitted: true },
          authority: { evidenceSubmitted: true, confirmed: false },
          hubDetails: { complete: true, duplicateOf: null, cityActive: true },
        },
        unresolved: ['IDENTITY', 'AUTHORITY'],
        applicant: { userId },
      });
      expect(detail.advisory.label).toMatch(/not a decision/);
      expect(detail.documents.every((d) => d.viewable)).toBe(true);
      expect(JSON.stringify(detail)).not.toContain('files.test');
      expect(ports.signed).toHaveLength(0);

      const view = await viewDocument(deps(ports), {
        applicationId,
        docType: 'AUTHORIZATION_EVIDENCE',
        slot: 1,
        viewer: reviewer,
      });
      expect(view.url).toMatch(/^https:\/\/files\.test\//);
      expect(ports.signed).toHaveLength(1);
      await expect(
        viewDocument(deps(ports), {
          applicationId,
          docType: 'AUTHORIZATION_EVIDENCE',
          slot: 2,
          viewer: reviewer,
        }),
      ).rejects.toMatchObject({ status: 404 });
    });

    it('does not show a draft to staff', async () => {
      const ports = stubPorts();
      const { userId } = await seedUser(t.app());
      const draft = await saveDraft(deps(ports), userId, { branchName: 'x' });
      await expect(getApplicationDetail(deps(ports), { applicationId: draft.id })).rejects.toMatchObject({
        status: 404,
      });
    });

    it('flags a duplicate terminal before anyone approves', async () => {
      const ports = stubPorts();
      const reviewer = await staff();
      const first = await ready(ports, reviewer);
      await approve(ports, reviewer, first.applicationId);
      const second = await submitted(ports, {
        operatorName: ' GOD is good motors ',
        addressLine: 'jibowu bus terminal, lagos mainland',
      });
      const detail = await getApplicationDetail(deps(ports), { applicationId: second.applicationId });
      expect(detail.evidence.hubDetails.duplicateOf).toMatch(/^H-JIB-/);
      expect(detail.unresolved).toContain('DUPLICATE_HUB');
    });

    it('treats internal runs of whitespace as the same terminal, in the comparison and in the index', async () => {
      const ports = stubPorts();
      const reviewer = await staff();
      const first = await ready(ports, reviewer);
      await approve(ports, reviewer, first.applicationId);
      const second = await submitted(ports, {
        operatorName: 'GOD  is   good motors',
        addressLine: 'jibowu   bus terminal, lagos mainland',
      });
      const detail = await getApplicationDetail(deps(ports), { applicationId: second.applicationId });
      expect(detail.evidence.hubDetails.duplicateOf).toMatch(/^H-JIB-/);
      await expect(
        t.owner().query(
          `INSERT INTO park.park_hubs (code, name, operator_name, branch, city_id, address_line, status)
           SELECT 'H-ZZZ-001', name, regexp_replace(operator_name, ' ', '   ', 'g'), branch, city_id, address_line, 'PENDING'
           FROM park.park_hubs LIMIT 1`,
        ),
      ).rejects.toMatchObject({ constraint: 'park_hubs_one_live_claim' });
    });
  });

  describe('deciding', () => {
    it('refuses to review your own application, and an application you registered', async () => {
      const ports = stubPorts();
      const own = await submitted(ports);
      await expect(
        assignApplication(db(), {
          actor: { userId: own.userId, roles: [] },
          applicationId: own.applicationId,
        }),
      ).rejects.toMatchObject({ status: 403 });

      const registrar = await staff();
      const agent = await seedUser(t.app());
      const draft = completeDraft(ports, registrar.userId);
      const reg = await registerDraft(deps(ports), { actor: registrar, agentUserId: agent.userId, draft });
      await submitRegistration(deps(ports), { actor: registrar, applicationId: reg.id });
      await expect(
        assignApplication(db(), { actor: registrar, applicationId: reg.id }),
      ).rejects.toMatchObject({ status: 403 });
    });

    it('keeps a TrustOps-registered draft away from the agent: no edit, no submit, until staff submit it', async () => {
      const ports = stubPorts();
      await ensureParkCompany(t.owner());
      const registrar = await staff();
      const agent = await seedUser(t.app());
      const draft = completeDraft(ports, registrar.userId);
      const reg = await registerDraft(deps(ports), { actor: registrar, agentUserId: agent.userId, draft });
      await expect(
        saveDraft(deps(ports), agent.userId, { operatorName: 'Agent edit' }),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        submitApplication(deps(ports), { userId: agent.userId, applicationId: reg.id, mode: 'SUBMIT' }),
      ).rejects.toMatchObject({ status: 409 });
      expect(await count(`SELECT count(*) AS n FROM park.park_hub_applications WHERE status = 'DRAFT'`)).toBe(
        1,
      );
      await submitRegistration(deps(ports), { actor: registrar, applicationId: reg.id });
      expect(
        await count(`SELECT count(*) AS n FROM park.park_hub_applications WHERE status = 'SUBMITTED'`),
      ).toBe(1);
    });

    it('answers an assignment with the real status when the application is already in review', async () => {
      const ports = stubPorts();
      const { applicationId } = await submitted(ports);
      const first = await assignApplication(db(), { actor: await staff(), applicationId });
      expect(first.status).toBe('IN_REVIEW');
      await t
        .owner()
        .query(`UPDATE park.park_hub_applications SET status = 'REJECTED' WHERE id = $1`, [applicationId]);
      await expect(assignApplication(db(), { actor: await staff(), applicationId })).rejects.toMatchObject({
        status: 409,
      });
    });

    it('requires a reason and a policy citation, and the case to be taken by the decider', async () => {
      const ports = stubPorts();
      const reviewer = await staff();
      const { applicationId } = await submitted(ports);
      const decide = (over: { reason?: string; policyCitation?: string }) =>
        decideApplication(deps(ports), {
          actor: reviewer,
          applicationId,
          decision: { outcome: 'REJECT' },
          reason: over.reason ?? 'No authority shown',
          policyCitation: over.policyCitation ?? 'PARK-POL-1',
        });
      await expect(decide({ reason: ' ' })).rejects.toMatchObject({ status: 422 });
      await expect(decide({ policyCitation: '' })).rejects.toMatchObject({ status: 422 });
      // Nobody has taken it: a reviewer who has not cannot decide it.
      await expect(decide({})).rejects.toBeDefined();
      expect(
        await count(`SELECT count(*) AS n FROM park.park_hub_applications WHERE status = 'REJECTED'`),
      ).toBe(0);
    });

    it('refuses an approval while any check is unresolved, naming them, and changes nothing', async () => {
      const ports = stubPorts();
      const reviewer = await staff();
      const { applicationId } = await submitted(ports);
      await assignApplication(db(), { actor: reviewer, applicationId });
      const error = await approve(ports, reviewer, applicationId).catch(
        (e: unknown) => e as { status: number; extensions: { unresolved: string[] } },
      );
      expect(error).toMatchObject({ status: 409, extensions: { unresolved: ['IDENTITY', 'AUTHORITY'] } });
      expect(await count(`SELECT count(*) AS n FROM park.park_hubs`)).toBe(0);
      expect(
        await count(`SELECT count(*) AS n FROM park.park_hub_applications WHERE status = 'IN_REVIEW'`),
      ).toBe(1);
      expect(await count(`SELECT count(*) AS n FROM cases.cases WHERE state = 'DECIDED'`)).toBe(0);
    });

    it('confirms authority only on an application awaiting review, with a reason, and clears it when evidence changes', async () => {
      const ports = stubPorts();
      const reviewer = await staff();
      const { applicationId, userId } = await submitted(ports);
      await expect(
        confirmAuthority(deps(ports), { actor: reviewer, applicationId, reason: ' ' }),
      ).rejects.toMatchObject({ status: 400 });
      await confirmAuthority(deps(ports), {
        actor: reviewer,
        applicationId,
        reason: 'Letter matches the park’s letterhead',
      });
      expect((await getApplicationDetail(deps(ports), { applicationId })).evidence.authority.confirmed).toBe(
        true,
      );

      // Changes requested, the applicant swaps the evidence: the confirmation no longer stands.
      await assignApplication(db(), { actor: reviewer, applicationId });
      await decideApplication(deps(ports), {
        actor: reviewer,
        applicationId,
        decision: {
          outcome: 'REQUEST_CHANGES',
          requested: [{ kind: 'DOCUMENT', key: 'AUTHORIZATION_EVIDENCE' }],
        },
        reason: 'The letter is cut off',
        policyCitation: 'PARK-POL-2',
      });
      await saveDraft(deps(ports), userId, {
        documents: [{ docType: 'AUTHORIZATION_EVIDENCE', slot: 1, fileId: addFile(ports, userId) }],
      });
      expect(
        await count(
          `SELECT count(*) AS n FROM park.park_hub_applications WHERE id = $1 AND authority_confirmed_at IS NULL`,
          [applicationId],
        ),
      ).toBe(1);
    });

    it('approves: ONE transaction makes the hub, the Park membership, the assignment and the events', async () => {
      const ports = stubPorts();
      const reviewer = await staff();
      const { applicationId, userId } = await ready(ports, reviewer);
      const result = await approve(ports, reviewer, applicationId);
      expect(result).toMatchObject({
        status: 'APPROVED',
        hubCode: expect.stringMatching(/^H-JIB-\d{3}$/) as unknown,
      });

      const hub = (
        await t
          .owner()
          .query<Row & { verified_at: Date; review_due_at: Date }>(`SELECT * FROM park.park_hubs`)
      ).rows[0];
      expect(hub).toMatchObject({
        status: 'ACTIVE',
        operating_state: 'OPEN',
        name: 'Jibowu Park Hub',
        operator_name: 'God is Good Motors',
        city_id: CITY_ID,
        landmark: 'Opposite the overhead bridge',
      });
      if (!hub) throw new Error('no hub');
      expect(hub.verified_at).toBeInstanceOf(Date);
      expect(hub.review_due_at.getTime()).toBeGreaterThan(hub.verified_at.getTime());

      const member = (
        await t
          .owner()
          .query<Row & { id: string }>(
            `SELECT * FROM logistics.logistics_company_members WHERE user_id = $1`,
            [userId],
          )
      ).rows[0];
      if (!member) throw new Error('no member');
      expect(member).toMatchObject({
        role: 'OPERATOR',
        status: 'INVITED',
        company_id: '7a3c0f00-0000-4000-8000-000000000001',
      });

      const agent = (await t.owner().query<Row>(`SELECT * FROM park.park_hub_agents`)).rows[0];
      expect(agent).toMatchObject({
        user_id: userId,
        member_id: member.id,
        role_label: 'PRIMARY_AGENT',
        status: 'INVITED',
        can_receive: true,
        can_inspect: true,
        can_release: true,
        can_add_staff: true,
        release_approved_by: reviewer.userId,
      });

      expect(await outboxEventTypes(t.owner())).toEqual(
        expect.arrayContaining([
          'park.hub.created',
          'park.hub.activated',
          'park.application.decided',
          'logistics.member.invited',
        ]),
      );
      expect(
        await count(
          `SELECT count(*) AS n FROM park.park_hub_events WHERE action = 'ACTIVATED' AND reason <> ''`,
        ),
      ).toBe(1);
      expect(
        await count(
          `SELECT count(*) AS n FROM identity.identity_audit_log WHERE action = 'PARK_HUB_ACTIVATED'`,
        ),
      ).toBe(1);
      // The case closes, the reviewers' read of the files ends, and the applicant sees the hub.
      expect(await count(`SELECT count(*) AS n FROM cases.cases WHERE state IN ('DECIDED', 'CLOSED')`)).toBe(
        1,
      );
      expect(ports.revoked).toHaveLength(2);
      expect(await getMyApplication(deps(ports), userId)).toMatchObject({
        status: 'APPROVED',
        hub: { code: result.hubCode },
      });
    });

    it('collects no bank or payout detail and posts nothing to the ledger', async () => {
      const ports = stubPorts();
      const reviewer = await staff();
      const { applicationId } = await ready(ports, reviewer);
      await approve(ports, reviewer, applicationId);
      expect(await count(`SELECT count(*) AS n FROM ledger.ledger_journal_entries`)).toBe(0);
    });

    it('rolls ALL of it back when the last step fails: no hub, no membership, no assignment, no event', async () => {
      const ports = stubPorts();
      const reviewer = await staff();
      const { applicationId, userId } = await ready(ports, reviewer);
      ports.revokeReviewerAccess = () => Promise.reject(new Error('files down'));
      await expect(approve(ports, reviewer, applicationId)).rejects.toThrow('files down');
      expect(await count(`SELECT count(*) AS n FROM park.park_hubs`)).toBe(0);
      expect(await count(`SELECT count(*) AS n FROM park.park_hub_agents`)).toBe(0);
      expect(
        await count(`SELECT count(*) AS n FROM logistics.logistics_company_members WHERE user_id = $1`, [
          userId,
        ]),
      ).toBe(0);
      expect(
        await count(`SELECT count(*) AS n FROM park.park_hub_applications WHERE status = 'IN_REVIEW'`),
      ).toBe(1);
      expect(await outboxEventTypes(t.owner())).not.toContain('park.hub.activated');
    });

    it('refuses to approve for an applicant whose account is no longer active', async () => {
      const ports = stubPorts();
      const reviewer = await staff();
      const { applicationId, userId } = await ready(ports, reviewer);
      await t.owner().query<Row>(`UPDATE identity.users SET status = 'SUSPENDED' WHERE id = $1`, [userId]);
      await expect(approve(ports, reviewer, applicationId)).rejects.toMatchObject({ status: 409 });
      expect(await count(`SELECT count(*) AS n FROM park.park_hubs`)).toBe(0);
    });

    it('refuses to approve for someone who already belongs to a courier company, and changes nothing', async () => {
      const ports = stubPorts();
      const reviewer = await staff();
      const { applicationId, userId } = await ready(ports, reviewer);
      await t
        .owner()
        .query<Row>(
          `INSERT INTO logistics.logistics_companies (id, name) VALUES ('11111111-1111-4111-8111-111111111111', 'Swift')`,
        );
      await t.owner().query<Row>(
        `INSERT INTO logistics.logistics_company_members (company_id, user_id, role, status)
         VALUES ('11111111-1111-4111-8111-111111111111', $1, 'OPERATOR', 'ACTIVE')`,
        [userId],
      );
      await expect(approve(ports, reviewer, applicationId)).rejects.toMatchObject({
        code: 'ALREADY_HAS_ACTIVE_COMPANY',
      });
      expect(await count(`SELECT count(*) AS n FROM park.park_hubs`)).toBe(0);
    });

    it('lets two approvals for one terminal race: exactly one hub exists, the other is told why', async () => {
      const ports = stubPorts();
      const reviewer = await staff();
      const one = await ready(ports, reviewer);
      const two = await ready(ports, reviewer, { operatorName: 'God is Good Motors ' });
      const results = await Promise.allSettled([
        approve(ports, reviewer, one.applicationId),
        approve(ports, reviewer, two.applicationId),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(failed.reason).toMatchObject({ status: 409, extensions: { unresolved: ['DUPLICATE_HUB'] } });
      expect(await count(`SELECT count(*) AS n FROM park.park_hubs`)).toBe(1);
      expect(await count(`SELECT count(*) AS n FROM park.park_hub_agents`)).toBe(1);
    });

    it('requests changes naming what to fix, lets the applicant resubmit, and reviews the resubmission as a new case', async () => {
      const ports = stubPorts();
      const reviewer = await staff();
      const { applicationId, userId } = await submitted(ports);
      await assignApplication(db(), { actor: reviewer, applicationId });
      await decideApplication(deps(ports), {
        actor: reviewer,
        applicationId,
        decision: {
          outcome: 'REQUEST_CHANGES',
          requested: [
            { kind: 'DOCUMENT', key: 'AUTHORIZATION_EVIDENCE', note: 'Cut off' },
            { kind: 'FIELD', key: 'landmark' },
          ],
        },
        reason: 'The letter is cut off',
        policyCitation: 'PARK-POL-2',
      });
      const view = await getMyApplication(deps(ports), userId);
      expect(view).toMatchObject({
        status: 'CHANGES_REQUESTED',
        canEdit: true,
        lastDecision: { outcome: 'CHANGES_REQUESTED', reason: 'The letter is cut off' },
      });
      expect(view?.changesRequested.map((c) => c.key)).toEqual(['AUTHORIZATION_EVIDENCE', 'landmark']);
      expect(JSON.stringify(view)).not.toContain('PARK-POL-2');
      expect(await outboxEventTypes(t.owner())).toContain('park.application.decided');

      await saveDraft(deps(ports), userId, { landmark: 'By the bridge' });
      await submitApplication(deps(ports), { userId, applicationId, mode: 'RESUBMIT' });
      const after = await getMyApplication(deps(ports), userId);
      expect(after).toMatchObject({ status: 'SUBMITTED', submissionCount: 2, changesRequested: [] });
      expect(await count(`SELECT count(*) AS n FROM cases.cases WHERE type = 'PARK_HUB_APPLICATION'`)).toBe(
        2,
      );
    });

    it('refuses a change request that names something the form does not have', async () => {
      const ports = stubPorts();
      const reviewer = await staff();
      const { applicationId } = await submitted(ports);
      await assignApplication(db(), { actor: reviewer, applicationId });
      await expect(
        decideApplication(deps(ports), {
          actor: reviewer,
          applicationId,
          decision: { outcome: 'REQUEST_CHANGES', requested: [{ kind: 'FIELD', key: 'bankName' }] },
          reason: 'x',
          policyCitation: 'y',
        }),
      ).rejects.toMatchObject({ status: 422 });
    });

    it('rejects with the reason the applicant is shown, and lets them apply again afterwards', async () => {
      const ports = stubPorts();
      const reviewer = await staff();
      const { applicationId, userId } = await submitted(ports);
      await assignApplication(db(), { actor: reviewer, applicationId });
      await decideApplication(deps(ports), {
        actor: reviewer,
        applicationId,
        decision: { outcome: 'REJECT' },
        reason: 'No authority shown',
        policyCitation: 'PARK-POL-3',
      });
      expect(await getMyApplication(deps(ports), userId)).toMatchObject({
        status: 'REJECTED',
        canEdit: false,
        lastDecision: { outcome: 'REJECTED', reason: 'No authority shown' },
      });
      await expect(
        decideApplication(deps(ports), {
          actor: reviewer,
          applicationId,
          decision: { outcome: 'APPROVE' },
          reason: 'x',
          policyCitation: 'y',
        }),
      ).rejects.toMatchObject({ status: 409, code: 'INVALID_TRANSITION' });
      const again = await saveDraft(deps(ports), userId, { branchName: 'Second try' });
      expect(again.id).not.toBe(applicationId);
      expect(again.status).toBe('DRAFT');
    });
  });

  describe('TrustOps-led registration', () => {
    it('starts a draft for an existing account, fills it in with staff-uploaded evidence, and submits it for review by someone else', async () => {
      await ensureParkCompany(t.owner());
      const ports = stubPorts();
      const registrar = await staff();
      const reviewer = await staff();
      const agent = await seedUser(t.app());
      await verifyIdentity(t.owner(), agent.userId);

      const started = await registerDraft(deps(ports), {
        actor: registrar,
        agentUserId: agent.userId,
        draft: { operatorName: 'God is Good Motors', branchName: 'Jibowu Park Hub' },
      });
      expect(started).toMatchObject({ status: 'DRAFT', origin: 'TRUSTOPS_REGISTERED' });
      const { documents, ...fields } = completeDraft(ports, registrar.userId);
      await saveRegistrationDraft(deps(ports), {
        actor: registrar,
        applicationId: started.id,
        draft: { ...fields, documents },
      });
      // Someone else's draft is not yours to fill in.
      await expect(
        saveRegistrationDraft(deps(ports), {
          actor: reviewer,
          applicationId: started.id,
          draft: { landmark: 'x' },
        }),
      ).rejects.toMatchObject({ status: 404 });
      await submitRegistration(deps(ports), { actor: registrar, applicationId: started.id });

      await assignApplication(db(), { actor: reviewer, applicationId: started.id });
      await confirmAuthority(deps(ports), {
        actor: reviewer,
        applicationId: started.id,
        reason: 'Seen in person',
      });
      const result = await approve(ports, reviewer, started.id);
      expect(result.hubCode).toBeDefined();
      expect(
        (await t.owner().query<Row>(`SELECT registered_by_user_id, origin FROM park.park_hub_applications`))
          .rows[0],
      ).toEqual({ registered_by_user_id: registrar.userId, origin: 'TRUSTOPS_REGISTERED' });
      expect(
        await count(
          `SELECT count(*) AS n FROM identity.identity_audit_log WHERE action = 'PARK_APPLICATION_REGISTERED'`,
        ),
      ).toBe(1);
    });

    it('refuses a second live application for the same person, and registering a hub for yourself', async () => {
      const ports = stubPorts();
      const registrar = await staff();
      const agent = await seedUser(t.app());
      await registerDraft(deps(ports), { actor: registrar, agentUserId: agent.userId, draft: {} });
      await expect(
        registerDraft(deps(ports), { actor: registrar, agentUserId: agent.userId, draft: {} }),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        registerDraft(deps(ports), { actor: registrar, agentUserId: registrar.userId, draft: {} }),
      ).rejects.toMatchObject({ status: 403 });
    });

    it('needs the same evidence as a self-serve application, and takes no NIN or BVN field at all', async () => {
      const ports = stubPorts();
      const registrar = await staff();
      const agent = await seedUser(t.app());
      const started = await registerDraft(deps(ports), {
        actor: registrar,
        agentUserId: agent.userId,
        draft: { branchName: 'x' },
      });
      await expect(
        submitRegistration(deps(ports), { actor: registrar, applicationId: started.id }),
      ).rejects.toMatchObject({ status: 422 });
      const columns = (
        await t
          .owner()
          .query<{ column_name: string }>(
            `SELECT column_name FROM information_schema.columns WHERE table_schema = 'park'`,
          )
      ).rows.map((r) => r.column_name);
      expect(columns.filter((c) => /nin|bvn/i.test(c))).toEqual([]);
    });
  });

  describe('first sign-in', () => {
    it('moves the agent’s assignment from INVITED to ACTIVE when their Park membership is activated, and not before', async () => {
      const ports = stubPorts();
      const reviewer = await staff();
      const { applicationId, userId } = await ready(ports, reviewer);
      await approve(ports, reviewer, applicationId);
      const memberId = (
        await t
          .owner()
          .query<{ id: string }>(`SELECT id FROM logistics.logistics_company_members WHERE user_id = $1`, [
            userId,
          ])
      ).rows[0]?.id as string;

      await onMemberActivated(db() as never, { memberId: '00000000-0000-4000-8000-000000000000' });
      expect(await count(`SELECT count(*) AS n FROM park.park_hub_agents WHERE status = 'INVITED'`)).toBe(1);
      await db().transaction((tx) => onMemberActivated(tx, { memberId }));
      expect(await count(`SELECT count(*) AS n FROM park.park_hub_agents WHERE status = 'ACTIVE'`)).toBe(1);
      // Delivered twice, it is still ACTIVE.
      await db().transaction((tx) => onMemberActivated(tx, { memberId }));
      expect(await count(`SELECT count(*) AS n FROM park.park_hub_agents WHERE status = 'ACTIVE'`)).toBe(1);
    });
  });
});
