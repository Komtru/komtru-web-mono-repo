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
  revealLogisticsPackageContact,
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

/** A package as the backend now answers it. The working set: the company has accepted the job. */
const WORKING = {
  disclosure: 'WORKING',
  pickup: {
    city: 'Ikeja',
    state: 'Lagos',
    streetLine: '12 Allen Avenue',
    landmark: 'Beside the bank',
    firstName: 'Chidi',
  },
  delivery: {
    city: 'Jos',
    state: 'Plateau',
    streetLine: '5 Rukuba Road',
    landmark: 'Near the market',
    firstName: 'Ada',
  },
  item: { size: 'Medium', description: 'Apple iPhone 15' },
};

/** The board: a package still waiting to be taken on. The city, the size, and nobody's name. */
const BOARD = {
  disclosure: 'BOARD',
  pickup: { city: 'Ikeja', state: 'Lagos', streetLine: null, landmark: null, firstName: null },
  delivery: { city: 'Jos', state: 'Plateau', streetLine: null, landmark: null, firstName: null },
  item: { size: 'Medium', description: null },
};

const packageFixture = (overrides: object) => ({
  id,
  tradeId: id,
  tradeCode: 'KMT-9042800-NG',
  companyId: id,
  companyName: 'Swift Couriers',
  status: 'REQUESTED',
  trackingNumber: null,
  rejectionReason: null,
  assignedOperatorId: null,
  requestedAt: '2026-12-01T09:00:00.000Z',
  acceptedAt: null,
  rejectedAt: null,
  pickedUpAt: null,
  packagedAt: null,
  shippedAt: null,
  deliveredAt: null,
  updatedAt: '2026-12-01T09:00:00.000Z',
  history: [],
  ...overrides,
});

describe('the package endpoints (T-087)', () => {
  it('declare the routes the pipeline needs, every write keyed for retries', () => {
    const table = [
      listLogisticsPackages,
      getLogisticsPackage,
      acceptLogisticsPackage,
      rejectLogisticsPackage,
      advanceLogisticsPackage,
      deliverLogisticsPackage,
      revealLogisticsPackageContact,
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
      // F-066's reveal is deliberately NOT retryable: the gate would store a phone number to
      // replay, and a second look at a number should leave a second line in the Trust Trail.
      'POST /logistics/packages/:id/contact LOGISTICS',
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
      ...WORKING,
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
    // The working set a courier needs (owner decision, 2026-12-05)...
    expect(answer.pickup.streetLine).toBe('12 Allen Avenue');
    expect(answer.delivery.firstName).toBe('Ada');
    expect(answer.item.description).toBe('Apple iPhone 15');
    // ...and never a number. There is no field for one; a number is its own call, one step at a time.
    // Matched as a JSON key: "iPhone 15" is a legitimate item description and is not a phone number.
    expect(JSON.stringify(answer)).not.toContain('"phone"');
  });

  it('shows a package on the board the city and the size, and nothing that names anybody', async () => {
    const fetch = vi.fn(() => Promise.resolve(json(packageFixture(BOARD))));
    const client = createApiClient({ baseUrl: 'https://api.test/v1', fetch });
    const answer = await client.call(getLogisticsPackage, { params: { id } });
    expect(answer.disclosure).toBe('BOARD');
    expect(answer.pickup.city).toBe('Ikeja');
    expect(answer.pickup.streetLine).toBeNull();
    expect(answer.item.description).toBeNull();
  });

  it('names the step a number is asked for, and answers one person and one number', async () => {
    const body = revealLogisticsPackageContact.schema.body!;
    expect(body.safeParse({ step: 'PICKUP' }).success).toBe(true);
    expect(body.safeParse({ step: 'DELIVERY' }).success).toBe(true);
    expect(body.safeParse({ step: 'BOTH' }).success).toBe(false);
    expect(body.safeParse({}).success).toBe(false);

    const fetch = vi.fn(() =>
      Promise.resolve(json({ step: 'PICKUP', firstName: 'Chidi', phone: '+2348031112222' })),
    );
    const client = createApiClient({ baseUrl: 'https://api.test/v1', fetch });
    const answer = await client.call(revealLogisticsPackageContact, {
      params: { id },
      body: { step: 'PICKUP' },
    });
    expect(answer).toEqual({ step: 'PICKUP', firstName: 'Chidi', phone: '+2348031112222' });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    // Not retryable: no key, so a second look really is a second request.
    expect(new Headers(init.headers).get('Idempotency-Key')).toBeNull();
  });

  it('keys each write so a double tap is the same move, not a second one', async () => {
    const fetch = vi.fn(() =>
      Promise.resolve(
        json({
          ...WORKING,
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
