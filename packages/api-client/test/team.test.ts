import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/client.js';
import {
  approveTwoStep,
  cancelStaffInvitation,
  createStaffInvitation,
  getAdminUser,
  getImpersonation,
  grantStaffRole,
  listStaffInvitations,
  rejectApproval,
  revealUserPii,
  revokeStaffRole,
  STAFF_INVITATION_STATUSES,
  startImpersonation,
  stopImpersonation,
} from '../src/team.js';

const id = '0190b0a0-0000-7000-8000-000000000001';
const when = '2026-12-08T09:00:00.000Z';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const clientFor = (body: unknown, status = 200) => {
  const fetch = vi.fn(() => Promise.resolve(json(body, status)));
  return { client: createApiClient({ baseUrl: 'https://api.test/v1', fetch }), fetch };
};
const sent = (fetch: ReturnType<typeof vi.fn>) => {
  const [url, init] = fetch.mock.calls[0] as unknown as [string | URL | Request, RequestInit];
  return { url: String(url instanceof Request ? url.url : url), init };
};

describe('the team and access endpoints', () => {
  it('are all STAFF routes with the method the backend declares', () => {
    const table = [
      [getAdminUser, 'get', '/admin/users/:id'],
      [revealUserPii, 'get', '/admin/users/:id/pii'],
      [grantStaffRole, 'post', '/admin/users/:id/roles'],
      [revokeStaffRole, 'delete', '/admin/users/:id/roles/:roleCode'],
      [listStaffInvitations, 'get', '/admin/staff-invitations'],
      [createStaffInvitation, 'post', '/admin/staff-invitations'],
      [cancelStaffInvitation, 'delete', '/admin/staff-invitations/:invitationId'],
      [approveTwoStep, 'post', '/admin/approvals/:approvalId/approve'],
      [rejectApproval, 'post', '/admin/approvals/:approvalId/reject'],
      [startImpersonation, 'post', '/admin/impersonation'],
      [getImpersonation, 'get', '/admin/impersonation'],
      [stopImpersonation, 'delete', '/admin/impersonation'],
    ] as const;
    for (const [endpoint, method, path] of table) {
      expect(endpoint).toMatchObject({ method, path, scope: 'STAFF' });
    }
  });

  it('never let the invitation response, which carries a live token, be replayed from a key', () => {
    expect(createStaffInvitation.retryable).toBeFalsy();
    expect(startImpersonation.retryable).toBeFalsy();
  });

  it('send the reason as a query member on a read', async () => {
    const { client, fetch } = clientFor({
      id,
      publicId: 'KMT-U-1',
      username: 'ada',
      status: 'ACTIVE',
      verificationLevel: 'BASIC',
      createdAt: when,
      statusReason: null,
      statusChangedAt: when,
      mfaEnrolled: true,
      capabilities: [],
    });
    const user = await client.call(getAdminUser, { params: { id }, query: { reason: 'Opened a person' } });
    expect(user.mfaEnrolled).toBe(true);
    expect(sent(fetch).url).toContain('reason=Opened+a+person');
  });

  it('read a PII reveal field by field, any of which may be missing', async () => {
    const { client } = clientFor({ email: 'a@b.ng', phone: '+2348000000000' });
    const pii = await client.call(revealUserPii, { params: { id }, query: { reason: 'Ticket 4411' } });
    expect(pii).toEqual({ email: 'a@b.ng', phone: '+2348000000000' });
  });

  it('read both outcomes of a role grant', async () => {
    const granted = clientFor({ status: 'GRANTED', assignmentId: id }, 201);
    await expect(
      granted.client.call(grantStaffRole, {
        params: { id },
        body: { roleCode: 'ANALYST', reason: 'Joined the analytics team' },
      }),
    ).resolves.toMatchObject({ status: 'GRANTED' });

    const pending = clientFor({ status: 'PENDING_APPROVAL', approvalId: id, expiresAt: when }, 201);
    await expect(
      pending.client.call(grantStaffRole, {
        params: { id },
        body: { roleCode: 'FINANCE_ADMIN', reason: 'Covering settlement' },
      }),
    ).resolves.toMatchObject({ status: 'PENDING_APPROVAL', approvalId: id });
  });

  it('read the invitation list without any token or address', async () => {
    const { client } = clientFor({
      items: [
        {
          id,
          roleCode: 'ANALYST',
          maskedDestination: 'a•••@komtru.com',
          status: 'PENDING',
          invitedBy: id,
          boundUserId: null,
          claimedByUserId: null,
          grantExpiresAt: null,
          expiresAt: when,
          createdAt: when,
          secured: null,
        },
      ],
      page: 1,
      limit: 50,
      total: 1,
    });
    const answer = await client.call(listStaffInvitations, { query: { reason: 'Team page' } });
    expect(answer.items[0]?.maskedDestination).toBe('a•••@komtru.com');
    expect(answer.total).toBe(1);
  });

  // The status the platform sets when someone accepts is CLAIMED (`invitation_status` in the
  // identity schema). A client enum that said ACCEPTED instead rejected the whole page the moment
  // one person had accepted, which is every real console after the first invitation is taken up.
  it('read an invitation the platform reports as CLAIMED', async () => {
    const { client } = clientFor({
      items: [
        {
          id,
          roleCode: 'SUPER_ADMIN',
          maskedDestination: 'o•••@gmail.com',
          status: 'CLAIMED',
          invitedBy: id,
          boundUserId: null,
          claimedByUserId: id,
          grantExpiresAt: null,
          expiresAt: when,
          createdAt: when,
          secured: false,
        },
      ],
      page: 1,
      limit: 50,
      total: 1,
    });
    const answer = await client.call(listStaffInvitations, { query: { reason: 'Team page' } });
    expect(answer.items[0]?.status).toBe('CLAIMED');
    // Accepted and still stuck: the pair the Team & access row has to tell apart.
    expect(answer.items[0]?.secured).toBe(false);
  });

  it('offer exactly the four statuses the identity schema has', () => {
    expect([...STAFF_INVITATION_STATUSES].sort()).toEqual(['CANCELLED', 'CLAIMED', 'EXPIRED', 'PENDING']);
  });

  it('carry the identity challenge to the approval of an MFA reset', async () => {
    const { client, fetch } = clientFor({ approvalId: id, action: 'MFA_RESET', state: 'EXECUTED' });
    await client.call(approveTwoStep, {
      params: { approvalId: id },
      body: { reason: 'Checked on the call', identityChallengeRef: 'CALL-4411' },
    });
    const body = sent(fetch).init.body;
    expect(typeof body === 'string' ? body : '').toContain('"identityChallengeRef":"CALL-4411"');
  });

  it('read the live impersonation, or none', async () => {
    const none = clientFor({ session: null });
    await expect(none.client.call(getImpersonation, {})).resolves.toEqual({ session: null });
  });
});
