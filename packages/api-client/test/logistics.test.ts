// The logistics contracts (F-065) against the backend's route table: same method, path and scope, and
// a retryable flag exactly where the route takes an Idempotency-Key. No portal body accepts a company.
import { describe, expect, it, vi } from 'vitest';
import { createApiClient } from '../src/client.js';
import {
  acceptLogisticsPackage,
  advanceLogisticsPackage,
  cancelLogisticsInvitation,
  deliverLogisticsPackage,
  getAdminLogisticsPackage,
  getLogisticsMe,
  getLogisticsPackage,
  inviteLogisticsMember,
  listAdminLogisticsPackages,
  listLogisticsCompanies,
  listLogisticsCompanyMembers,
  listLogisticsInvitations,
  listLogisticsMembers,
  listLogisticsPackages,
  onboardLogisticsCompany,
  rejectLogisticsPackage,
  updateLogisticsCompany,
  updateLogisticsMember,
} from '../src/logistics.js';

const id = '0190b0a0-0000-7000-8000-000000000001';
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('the logistics endpoints', () => {
  it('declare the method, path and scope the backend routes carry', () => {
    const table = [
      getLogisticsMe,
      listLogisticsMembers,
      inviteLogisticsMember,
      updateLogisticsMember,
      listLogisticsInvitations,
      cancelLogisticsInvitation,
      onboardLogisticsCompany,
      listLogisticsCompanies,
      updateLogisticsCompany,
      listLogisticsCompanyMembers,
    ].map((e) => `${e.method.toUpperCase()} ${e.path} ${e.scope}${e.retryable ? ' retryable' : ''}`);
    expect(table).toEqual([
      'GET /logistics/me LOGISTICS',
      'GET /logistics/members LOGISTICS',
      'POST /logistics/members LOGISTICS retryable',
      'PATCH /logistics/members/:id LOGISTICS',
      'GET /logistics/invitations LOGISTICS',
      'DELETE /logistics/invitations/:id LOGISTICS',
      'POST /admin/logistics/companies STAFF retryable',
      'GET /admin/logistics/companies STAFF',
      'PATCH /admin/logistics/companies/:id STAFF',
      'GET /admin/logistics/companies/:id/members STAFF',
    ]);
  });

  it('refuses a company id in a portal body', () => {
    const body = inviteLogisticsMember.schema.body!;
    expect(body.safeParse({ email: 'a@example.com', role: 'OPERATOR' }).success).toBe(true);
    expect(body.safeParse({ email: 'a@example.com', role: 'OPERATOR', companyId: id }).success).toBe(false);
  });

  it('sends an invite with an Idempotency-Key and reads both outcomes', async () => {
    const fetch = vi.fn(() =>
      Promise.resolve(
        json(
          {
            outcome: 'PENDING',
            invitation: {
              id,
              role: 'OPERATOR',
              channel: 'EMAIL',
              contactMasked: 'a•••@example.com',
              status: 'PENDING',
              invitedAt: '2026-11-20T00:00:00.000Z',
              expiresAt: '2026-11-27T00:00:00.000Z',
            },
          },
          201,
        ),
      ),
    );
    const client = createApiClient({ baseUrl: 'https://api.test/v1', fetch });
    const result = await client.call(inviteLogisticsMember, {
      body: { email: 'a@example.com', role: 'OPERATOR' },
    });
    expect(result.outcome).toBe('PENDING');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/v1/logistics/members');
    expect(new Headers(init.headers).get('Idempotency-Key')).toBeTruthy();
  });
});

describe('the package endpoints (T-087)', () => {
  it('declare the six routes the pipeline needs, every write keyed for retries', () => {
    const table = [
      listLogisticsPackages,
      getLogisticsPackage,
      acceptLogisticsPackage,
      rejectLogisticsPackage,
      advanceLogisticsPackage,
      deliverLogisticsPackage,
      listAdminLogisticsPackages,
      getAdminLogisticsPackage,
    ].map((e) => `${e.method.toUpperCase()} ${e.path} ${e.scope}${e.retryable ? ' retryable' : ''}`);
    expect(table).toEqual([
      'GET /logistics/packages LOGISTICS',
      'GET /logistics/packages/:id LOGISTICS',
      'POST /logistics/packages/:id/accept LOGISTICS retryable',
      'POST /logistics/packages/:id/reject LOGISTICS retryable',
      'POST /logistics/packages/:id/advance LOGISTICS retryable',
      'POST /logistics/packages/:id/deliver LOGISTICS retryable',
      'GET /admin/logistics/packages STAFF',
      'GET /admin/logistics/packages/:id STAFF',
    ]);
  });

  it('offers no way for the portal to name a company, and one for staff', () => {
    // The portal's filter is the caller's own company, always: there is no field to say otherwise.
    const portal = listLogisticsPackages.schema.query!;
    expect(portal.safeParse({ status: 'REQUESTED' }).success).toBe(true);
    expect(portal.safeParse({ status: 'REQUESTED', companyId: id }).success).toBe(false);
    // m2 §5a: the staff list spans every company, so here — and only here — one may be named.
    expect(listAdminLogisticsPackages.schema.query!.safeParse({ companyId: id }).success).toBe(true);
  });

  it('requires a reason to reject and offers a tracking number to advance', () => {
    const reject = rejectLogisticsPackage.schema.body!;
    expect(reject.safeParse({}).success).toBe(false);
    expect(reject.safeParse({ reason: 'No' }).success).toBe(false);
    expect(reject.safeParse({ reason: 'Outside our delivery area' }).success).toBe(true);

    const advance = advanceLogisticsPackage.schema.body!;
    expect(advance.safeParse({ to: 'PICKED_UP' }).success).toBe(true);
    expect(advance.safeParse({ to: 'SHIPPED', trackingNumber: 'SWD-11204' }).success).toBe(true);
    // DELIVERED is its own endpoint, not an advance target.
    expect(advance.safeParse({ to: 'DELIVERED' }).success).toBe(false);
  });

  it('reads a package detail with its status history', async () => {
    const detail = {
      id,
      tradeId: id,
      tradeCode: 'KMT-9042800-NG',
      companyId: id,
      companyName: 'Swift Couriers',
      status: 'SHIPPED',
      trackingNumber: 'SWD-11204',
      rejectionReason: null,
      assignedOperatorId: null,
      requestedAt: '2026-12-01T09:00:00.000Z',
      acceptedAt: '2026-12-01T10:00:00.000Z',
      rejectedAt: null,
      pickedUpAt: '2026-12-01T11:00:00.000Z',
      packagedAt: '2026-12-01T12:00:00.000Z',
      shippedAt: '2026-12-01T13:00:00.000Z',
      deliveredAt: null,
      updatedAt: '2026-12-01T13:00:00.000Z',
      history: [
        {
          id,
          fromStatus: 'PACKAGED',
          toStatus: 'SHIPPED',
          actorUserId: id,
          note: null,
          createdAt: '2026-12-01T13:00:00.000Z',
        },
      ],
    };
    const fetch = vi.fn(() => Promise.resolve(json(detail)));
    const client = createApiClient({ baseUrl: 'https://api.test/v1', fetch });
    const answer = await client.call(getLogisticsPackage, { params: { id } });
    expect(answer.status).toBe('SHIPPED');
    expect(answer.history[0]?.toStatus).toBe('SHIPPED');
    // Nothing about the people or the place: that disclosure is the owner's to decide (parked).
    expect(JSON.stringify(answer)).not.toMatch(/address|buyer|seller|phone|item/i);
  });

  it('keys each write so a double tap is the same move, not a second one', async () => {
    const fetch = vi.fn(() =>
      Promise.resolve(
        json({
          id,
          tradeId: id,
          tradeCode: 'KMT-9042800-NG',
          companyId: id,
          companyName: 'Swift Couriers',
          status: 'ACCEPTED',
          trackingNumber: null,
          rejectionReason: null,
          assignedOperatorId: null,
          requestedAt: '2026-12-01T09:00:00.000Z',
          acceptedAt: '2026-12-01T10:00:00.000Z',
          rejectedAt: null,
          pickedUpAt: null,
          packagedAt: null,
          shippedAt: null,
          deliveredAt: null,
          updatedAt: '2026-12-01T10:00:00.000Z',
          history: [
            {
              id,
              fromStatus: 'REQUESTED',
              toStatus: 'ACCEPTED',
              actorUserId: id,
              note: null,
              createdAt: '2026-12-01T10:00:00.000Z',
            },
          ],
        }),
      ),
    );
    const client = createApiClient({ baseUrl: 'https://api.test/v1', fetch });
    const answer = await client.call(acceptLogisticsPackage, { params: { id } });
    expect(answer.status).toBe('ACCEPTED');
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://api.test/v1/logistics/packages/${id}/accept`);
    expect(new Headers(init.headers).get('Idempotency-Key')).toBeTruthy();
  });
});
