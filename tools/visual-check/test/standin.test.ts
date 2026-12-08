// The canned platform API and the session seeder, end to end over HTTP and against the app's own sealer.
// No browser and no backend: the stand-in is started on an ephemeral port and the apps' contracts are
// checked by the same schemas the apps parse with.
import { DISPUTE_CASE_IDS } from '../src/standin/disputesOps.ts';
import { RISK_CASE_IDS } from '../src/standin/riskOps.ts';
import { createSessionSealer, subjectDigest } from '@komtru/app-kit';
import { tradeListResponseSchema, viewerFactsSchema } from '@komtru/shared-types';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

import { checkFixtures } from '../src/standin/contracts.ts';
import {
  comparisonSchema,
  disputeDetailSchema,
  listTradeRefunds,
  listTradeTermsVersions,
  disputeSchema,
  merchantApplicationSchema,
  meSchema,
  tradeViewSchema,
} from '@komtru/api-client';
import {
  disputeEvidenceFor,
  disputesFor,
  disputeTimelineFor,
  evidenceComparisonFor,
  inspectionFor,
  merchantApplicationFor,
  paymentStatusFor,
  TRADE_IDS,
  tradeFor,
  tradesFor,
} from '../src/standin/fixtures.ts';
import {
  getInspection,
  getTradeRating,
  paymentStatusSchema,
  payoutAccountSchema,
  tradeStandardSchema,
  verificationStatusSchema,
} from '@komtru/api-client';
import { addressSchema } from '@komtru/shared-types';
import { PERSONAS, type PersonaId, type ScenarioId } from '../src/standin/personas.ts';
import { accessTokenFor, readBearer, readRefreshToken } from '../src/standin/identity.ts';
import { startStandin } from '../src/standin/server.ts';
import { sessionCookiesFor, STANDIN_NOW_MS, STANDIN_SESSION_SECRET } from '../src/standin/session.ts';

describe('the fixtures', () => {
  it('match the shared contracts the apps parse against', () => {
    expect(() => checkFixtures()).not.toThrow();
  });

  it('charge the buyer protection fee config/fees.yaml sets, on the trades the funding screens draw', () => {
    // A screen is only checked against the reference honestly if the money on it is money the platform
    // could produce. These three are DX-15, DX-16 and DX-17; their totals are read straight off the
    // documented rate, never invented, and never borrowed from the reference's delivery line.
    const yaml = readFileSync(new URL('../../../config/fees.yaml', import.meta.url), 'utf8');
    const bps = BigInt(/buyer_protection_fee:[\s\S]*?rate_bps:\s*(\d+)/.exec(yaml)?.[1] ?? '-1');
    expect(bps).toBeGreaterThan(0n);
    for (const id of [TRADE_IDS.buyerPending, TRADE_IDS.buyerVerifying, TRADE_IDS.buyerFunded]) {
      const fees = tradeFor('buyer', 'with-trades', id)?.fees;
      const item = BigInt(fees?.itemAmountMinor ?? '0');
      expect(fees?.buyerProtectionFeeMinor).toBe(((item * bps) / 10_000n).toString());
      expect(fees?.buyerTotalMinor).toBe((item + (item * bps) / 10_000n).toString());
    }
  });
});

describe('identity', () => {
  it('reads back the persona and scenario a refresh token names', () => {
    expect(readRefreshToken('vc.buyer.no-trades')).toEqual({
      persona: PERSONAS.buyer,
      scenario: 'no-trades',
    });
    expect(readRefreshToken('vc.buyer.elsewhere')).toBeNull();
    expect(readRefreshToken('a-real-looking-token')).toBeNull();
    expect(readRefreshToken(undefined)).toBeNull();
  });

  it('reads back the persona and scenario an access token names, and refuses anything else', () => {
    const token = accessTokenFor(PERSONAS.seller, 'with-trades', STANDIN_NOW_MS);
    expect(readBearer(`Bearer ${token}`)).toEqual({ persona: PERSONAS.seller, scenario: 'with-trades' });
    expect(readBearer(undefined)).toBeNull();
    expect(readBearer(`Bearer ${token}x`)).toBeNull();
    expect(readBearer('Bearer not.a.token')).toBeNull();
  });
});

describe('the stand-in over HTTP', () => {
  it('answers the routes the apps call, from fixtures typed against the contracts', async () => {
    const logged: string[] = [];
    const standin = await startStandin({ port: 0, log: (line) => logged.push(line) });
    try {
      const refresh = await fetch(`${standin.apiUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: 'vc.buyer.with-trades' }),
      });
      expect(refresh.status).toBe(200);
      const session = (await refresh.json()) as { accessToken: string; scope: string };
      expect(session.scope).toBe('CONSUMER');
      const auth = { authorization: `Bearer ${session.accessToken}` };

      const viewer = await fetch(`${standin.apiUrl}/me/viewer`, { headers: auth });
      expect(viewerFactsSchema.parse(await viewer.json())).toEqual(PERSONAS.buyer.facts);

      const trades = await fetch(`${standin.apiUrl}/trades?state=ALL`, { headers: auth });
      const list = tradeListResponseSchema.parse(await trades.json());
      expect(list.items.length).toBeGreaterThan(0);
      expect(list.nextCursor).toBeNull();

      const unsigned = await fetch(`${standin.apiUrl}/trades`);
      expect(unsigned.status).toBe(401);
      const unknown = await fetch(`${standin.apiUrl}/trades/0190b0a0-0000-7000-8000-000000000999`, {
        headers: auth,
      });
      expect(unknown.status).toBe(404);
      const unserved = await fetch(`${standin.apiUrl}/wallets/me`, { headers: auth });
      expect(unserved.status).toBe(404);
      expect(logged.some((line) => line.startsWith('UNMATCHED GET /v1/wallets/me'))).toBe(true);
    } finally {
      await standin.close();
    }
  });

  it('refuses a staff session on a consumer route, as the backend does', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const refresh = await fetch(`${standin.apiUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: 'vc.staff.with-trades' }),
      });
      const { accessToken } = (await refresh.json()) as { accessToken: string };
      const viewer = await fetch(`${standin.apiUrl}/me/viewer`, {
        headers: { authorization: `Bearer ${accessToken}` },
      });
      expect(viewer.status).toBe(403);
    } finally {
      await standin.close();
    }
  });
});

describe('the logistics portal (F-065)', () => {
  const tokenFor = async (apiUrl: string, persona: string): Promise<string> => {
    const refresh = await fetch(`${apiUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: `vc.${persona}.with-trades` }),
    });
    return ((await refresh.json()) as { accessToken: string }).accessToken;
  };

  it('answers a courier on the portal routes and refuses them every consumer route', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const auth = { authorization: `Bearer ${await tokenFor(standin.apiUrl, 'courier-operator')}` };
      const me = await fetch(`${standin.apiUrl}/logistics/me`, { headers: auth });
      expect(me.status).toBe(200);
      expect(await me.json()).toMatchObject({
        company: { name: 'Swift Couriers' },
        member: { role: 'OPERATOR' },
      });
      expect((await fetch(`${standin.apiUrl}/logistics/members`, { headers: auth })).status).toBe(200);
      expect((await fetch(`${standin.apiUrl}/me/viewer`, { headers: auth })).status).toBe(403);
    } finally {
      await standin.close();
    }
  });

  it('refuses a consumer session on the portal routes', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const auth = { authorization: `Bearer ${await tokenFor(standin.apiUrl, 'buyer')}` };
      expect((await fetch(`${standin.apiUrl}/logistics/me`, { headers: auth })).status).toBe(403);
    } finally {
      await standin.close();
    }
  });

  it('serves the pipeline at every stage, and only the caller’s own company’s (T-162)', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const auth = { authorization: `Bearer ${await tokenFor(standin.apiUrl, 'courier-operator')}` };
      const list = (await (
        await fetch(`${standin.apiUrl}/logistics/packages`, { headers: auth })
      ).json()) as { items: { id: string; status: string; companyName: string }[] };
      // Every stage the portal draws a chip for, and nobody else's company.
      expect(new Set(list.items.map((item) => item.status))).toEqual(
        new Set(['REQUESTED', 'ACCEPTED', 'PICKED_UP', 'PACKAGED', 'SHIPPED', 'DELIVERED', 'REJECTED']),
      );
      expect(new Set(list.items.map((item) => item.companyName))).toEqual(new Set(['Swift Couriers']));

      const requested = (await (
        await fetch(`${standin.apiUrl}/logistics/packages?status=REQUESTED`, { headers: auth })
      ).json()) as { items: unknown[] };
      expect(requested.items).toHaveLength(2);

      const shipped = list.items.find((item) => item.status === 'SHIPPED')!;
      const detail = (await (
        await fetch(`${standin.apiUrl}/logistics/packages/${shipped.id}`, { headers: auth })
      ).json()) as { history: { toStatus: string }[] };
      expect(detail.history.map((event) => event.toStatus)).toEqual([
        'REQUESTED',
        'ACCEPTED',
        'PICKED_UP',
        'PACKAGED',
        'SHIPPED',
      ]);

      // Another company's package reads as missing, exactly as the real route answers it.
      const theirs = '0190b0a0-0000-7000-8000-0000000' + (0xb00 + 9).toString(16).padStart(5, '0');
      expect((await fetch(`${standin.apiUrl}/logistics/packages/${theirs}`, { headers: auth })).status).toBe(
        404,
      );
    } finally {
      await standin.close();
    }
  });
});

describe('the console’s Logistics tab (T-149)', () => {
  const staffAuth = async (apiUrl: string) => {
    const refresh = await fetch(`${apiUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: 'vc.staff.with-trades' }),
    });
    const token = ((await refresh.json()) as { accessToken: string }).accessToken;
    return { authorization: `Bearer ${token}` };
  };

  it('serves the partners, a roster and every company’s packages, narrowable to one', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const headers = await staffAuth(standin.apiUrl);
      const companies = (await (
        await fetch(`${standin.apiUrl}/admin/logistics/companies`, { headers })
      ).json()) as { items: { id: string; name: string; status: string; isDefault: boolean }[] };
      expect(companies.items.map((item) => item.name)).toEqual([
        'Swift Couriers',
        'Kwik Delivery NG',
        'Park',
      ]);
      // A disabled partner and the one default company: the two states the console draws apart.
      expect(companies.items.filter((item) => item.status === 'DISABLED')).toHaveLength(1);
      expect(companies.items.filter((item) => item.isDefault)).toHaveLength(1);

      const swift = companies.items[0]!;
      const roster = (await (
        await fetch(`${standin.apiUrl}/admin/logistics/companies/${swift.id}/members`, { headers })
      ).json()) as { items: unknown[] };
      expect(roster.items.length).toBeGreaterThan(0);

      const all = (await (await fetch(`${standin.apiUrl}/admin/logistics/packages`, { headers })).json()) as {
        items: { companyName: string }[];
      };
      expect(new Set(all.items.map((item) => item.companyName)).size).toBe(3);

      const mine = (await (
        await fetch(`${standin.apiUrl}/admin/logistics/packages?companyId=${swift.id}`, { headers })
      ).json()) as { items: { companyName: string }[] };
      expect(new Set(mine.items.map((item) => item.companyName))).toEqual(new Set(['Swift Couriers']));

      // The staff read reaches a package no courier of Swift Couriers may see.
      const theirs = all.items.length;
      expect(theirs).toBeGreaterThan(mine.items.length);
    } finally {
      await standin.close();
    }
  });

  it('refuses a courier the staff reads', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const refresh = await fetch(`${standin.apiUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: 'vc.courier-admin.with-trades' }),
      });
      const token = ((await refresh.json()) as { accessToken: string }).accessToken;
      const response = await fetch(`${standin.apiUrl}/admin/logistics/packages`, {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(response.status).toBe(403);
    } finally {
      await standin.close();
    }
  });
});

describe('the console’s Team & access screens (F-054)', () => {
  const staffAuth = async (apiUrl: string): Promise<Record<string, string>> => {
    const refresh = await fetch(`${apiUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: 'vc.staff.with-trades' }),
    });
    const token = ((await refresh.json()) as { accessToken: string }).accessToken;
    return { authorization: `Bearer ${token}` };
  };
  const read = async <T>(apiUrl: string, path: string): Promise<T> =>
    (await (await fetch(`${apiUrl}${path}`, { headers: await staffAuth(apiUrl) })).json()) as T;

  it('gives the staff persona the permissions the screens look for', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const me = await read<{ permissions: string[] }>(standin.apiUrl, '/admin/me');
      for (const code of ['role.view', 'role.grant', 'user.search', 'user.view_pii', 'user.impersonate']) {
        expect(me.permissions).toContain(code);
      }
    } finally {
      await standin.close();
    }
  });

  it('serves a directory it can narrow, one person, and 404s a stranger', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const all = await read<{ items: { id: string }[] }>(standin.apiUrl, '/admin/users?reason=Looking');
      expect(all.items).toHaveLength(3);
      const narrowed = await read<{ items: { username: string }[] }>(
        standin.apiUrl,
        '/admin/users?q=amina&reason=Looking',
      );
      expect(narrowed.items.map((item) => item.username)).toEqual(['amina.yusuf']);
      const one = await read<{ mfaEnrolled: boolean }>(standin.apiUrl, `/admin/users/${all.items[0]!.id}`);
      expect(one.mfaEnrolled).toBe(true);
      const missing = await fetch(`${standin.apiUrl}/admin/users/0190b0a0-0000-7000-8000-000000000000`, {
        headers: await staffAuth(standin.apiUrl),
      });
      expect(missing.status).toBe(404);
    } finally {
      await standin.close();
    }
  });

  it('answers 400 to a search with no reason, as the platform does, and does not certify a call that would fail', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const headers = await staffAuth(standin.apiUrl);
      expect((await fetch(`${standin.apiUrl}/admin/users?q=amina`, { headers })).status).toBe(400);
      expect((await fetch(`${standin.apiUrl}/admin/users?q=amina&reason=%20%20`, { headers })).status).toBe(
        400,
      );
      expect((await fetch(`${standin.apiUrl}/admin/users?q=amina&reason=Looking`, { headers })).status).toBe(
        200,
      );
    } finally {
      await standin.close();
    }
  });

  it('serves invitations in three states and the pending approvals, one asked for by the persona', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const invitations = await read<{ items: { status: string }[] }>(
        standin.apiUrl,
        '/admin/staff-invitations',
      );
      expect(invitations.items.map((item) => item.status)).toEqual(['PENDING', 'ACCEPTED', 'EXPIRED']);
      const approvals = await read<{ items: { requestedBy: string }[] }>(standin.apiUrl, '/admin/approvals');
      expect(approvals.items).toHaveLength(2);
      const me = await read<{ user: { id: string } }>(standin.apiUrl, '/admin/me');
      expect(approvals.items.filter((item) => item.requestedBy === me.user.id)).toHaveLength(1);
    } finally {
      await standin.close();
    }
  });
});

describe('the Park Agent app (F-061)', () => {
  it('answers a park agent on the custody reads, as a Park member, with no PIN and no money', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const refresh = await fetch(`${standin.apiUrl}/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: 'vc.park-agent.with-trades' }),
      });
      const auth = {
        authorization: `Bearer ${((await refresh.json()) as { accessToken: string }).accessToken}`,
      };
      const me = await fetch(`${standin.apiUrl}/logistics/me`, { headers: auth });
      expect(await me.json()).toMatchObject({ company: { name: 'Park', isDefault: true } });
      const hubs = (await (await fetch(`${standin.apiUrl}/park/agent/me`, { headers: auth })).json()) as {
        items: { hub: { code: string } }[];
      };
      expect(hubs.items[0]?.hub.code).toBe('H-JIB-004');
      const parcels = await fetch(`${standin.apiUrl}/park/agent/parcels`, { headers: auth });
      const text = await parcels.text();
      expect(text).toContain('KMT-88213');
      expect(text).not.toMatch(/"pin"|price|₦/);
      expect(
        (await fetch(`${standin.apiUrl}/park/agent/parcels/not-a-parcel`, { headers: auth })).status,
      ).toBe(404);
      expect((await fetch(`${standin.apiUrl}/me/viewer`, { headers: auth })).status).toBe(403);
      const frozen = await fetch(`${standin.apiUrl}/park/agent/arrivals`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        body: JSON.stringify({ reference: 'KMT-88304' }),
      });
      expect(await frozen.json()).toMatchObject({ status: 'EXCEPTION', finalHub: true });
    } finally {
      await standin.close();
    }
  });

  it('answers the handover by the PIN: the reference’s own releases, anything else is U5’s refusal (F-062)', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const release = (pin: string) =>
        fetch(`${standin.apiUrl}/park/agent/parcels/0190b0a0-0000-7000-8000-000000002849/release`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ pin }),
        });
      const good = await release('4471');
      expect(good.status).toBe(200);
      expect(await good.json()).toMatchObject({ status: 'RELEASED', replayed: false });

      const bad = await release('0000');
      expect(bad.status).toBe(422);
      expect(await bad.json()).toMatchObject({ code: 'PARK_PIN_INVALID', attemptsRemaining: 2 });
    } finally {
      await standin.close();
    }
  });
});

describe('the TrustOps dispute screens (F-035)', () => {
  const tokenFor = async (apiUrl: string, persona: string): Promise<string> => {
    const refresh = await fetch(`${apiUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: `vc.${persona}.with-trades` }),
    });
    return ((await refresh.json()) as { accessToken: string }).accessToken;
  };

  it('answers the staff persona on the dispute reads and refuses a consumer', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const staff = { authorization: `Bearer ${await tokenFor(standin.apiUrl, 'staff')}` };
      expect((await fetch(`${standin.apiUrl}/admin/me`, { headers: staff })).status).toBe(200);
      expect((await fetch(`${standin.apiUrl}/admin/disputes/queue`, { headers: staff })).status).toBe(200);
      const list = await fetch(`${standin.apiUrl}/admin/disputes/settlements`, { headers: staff });
      expect(((await list.json()) as { items: unknown[] }).items.length).toBeGreaterThan(0);
      const one = await fetch(`${standin.apiUrl}/admin/disputes/${DISPUTE_CASE_IDS.decide}`, {
        headers: staff,
      });
      expect(await one.json()).toMatchObject({ code: 'DIS-088213', status: 'UNDER_REVIEW' });

      const buyer = { authorization: `Bearer ${await tokenFor(standin.apiUrl, 'buyer')}` };
      expect((await fetch(`${standin.apiUrl}/admin/disputes/queue`, { headers: buyer })).status).toBe(403);
    } finally {
      await standin.close();
    }
  });
});

describe('the TrustOps risk screens (F-052)', () => {
  const tokenFor = async (apiUrl: string, persona: string): Promise<string> => {
    const refresh = await fetch(`${apiUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: `vc.${persona}.with-trades` }),
    });
    return ((await refresh.json()) as { accessToken: string }).accessToken;
  };

  it('answers the staff persona on the risk reads, carries no score, and refuses a consumer', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const staff = { authorization: `Bearer ${await tokenFor(standin.apiUrl, 'staff')}` };
      const me = (await (await fetch(`${standin.apiUrl}/admin/me`, { headers: staff })).json()) as {
        permissions: string[];
      };
      expect(me.permissions).toEqual(
        expect.arrayContaining(['risk.view', 'risk.resolve', 'compliance.view']),
      );
      const queue = await fetch(`${standin.apiUrl}/admin/risk/cases`, { headers: staff });
      expect(((await queue.json()) as { counts: { open: number } }).counts.open).toBe(7);
      const one = await fetch(`${standin.apiUrl}/admin/risk/cases/${RISK_CASE_IDS.cancellations}`, {
        headers: staff,
      });
      const body = JSON.stringify(await one.json());
      expect(body).toContain('RSK-002210');
      expect(body).not.toMatch(/score/i);
      expect((await fetch(`${standin.apiUrl}/admin/risk/watchlist`, { headers: staff })).status).toBe(200);
      expect((await fetch(`${standin.apiUrl}/admin/risk/compliance`, { headers: staff })).status).toBe(200);
      expect(
        (
          await fetch(`${standin.apiUrl}/admin/risk/cases/0190b0a0-0000-7000-8000-000000000001`, {
            headers: staff,
          })
        ).status,
      ).toBe(404);

      const buyer = { authorization: `Bearer ${await tokenFor(standin.apiUrl, 'buyer')}` };
      expect((await fetch(`${standin.apiUrl}/admin/risk/cases`, { headers: buyer })).status).toBe(403);
    } finally {
      await standin.close();
    }
  });
});

describe('the session seeder', () => {
  it('seals a session the app sealer opens, with the persona facts and the access token digest', async () => {
    const cookies = await sessionCookiesFor('merchant', 'with-trades', 'localhost');
    const sealed = cookies.find((cookie) => cookie.name === 'komtru_session');
    const refresh = cookies.find((cookie) => cookie.name === 'komtru_rt');
    expect(sealed?.path).toBe('/');
    expect(refresh?.path).toBe('/api/auth');
    expect(refresh?.value).toBe('vc.merchant.with-trades');

    const hint = await createSessionSealer(STANDIN_SESSION_SECRET).open(sealed?.value, STANDIN_NOW_MS);
    expect(hint?.scope).toBe('CONSUMER');
    expect(hint?.facts).toEqual(PERSONAS.merchant.facts);
    expect(hint?.subject).toBe(
      await subjectDigest(accessTokenFor(PERSONAS.merchant, 'with-trades', STANDIN_NOW_MS)),
    );
  });

  it('is deterministic: the same persona seals the same cookie on every run', async () => {
    const first = await sessionCookiesFor('buyer', 'no-trades');
    const second = await sessionCookiesFor('buyer', 'no-trades');
    expect(second).toEqual(first);
  });

  it('refuses a session sealed with any other secret', async () => {
    const [sealed] = await sessionCookiesFor('buyer', 'no-trades');
    const forged = await createSessionSealer('some-other-secret-that-is-long-enough').open(
      sealed?.value,
      STANDIN_NOW_MS,
    );
    expect(forged).toBeNull();
  });
});

/** Signs in as a persona in a scenario over HTTP, the way the app does with its refresh token. */
async function signedIn(
  apiUrl: string,
  persona: PersonaId,
  scenario: ScenarioId,
): Promise<Record<string, string>> {
  const refresh = await fetch(`${apiUrl}/auth/refresh`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ refreshToken: `vc.${persona}.${scenario}` }),
  });
  const { accessToken } = (await refresh.json()) as { accessToken: string };
  return { authorization: `Bearer ${accessToken}` };
}

describe('the trade, account and dispute routes over HTTP', () => {
  it('serves each trade the list shows, at its own id, parsed against the single-trade contract', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const auth = await signedIn(standin.apiUrl, 'buyer', 'with-trades');
      for (const item of tradesFor('buyer', 'with-trades')) {
        const response = await fetch(`${standin.apiUrl}/trades/${item.id}`, { headers: auth });
        expect(response.status).toBe(200);
        const trade = tradeViewSchema.parse(await response.json());
        expect(trade.tradeCode).toBe(item.tradeCode);
        expect(trade.status).toBe(item.status);
      }
    } finally {
      await standin.close();
    }
  });

  it('covers the statuses the trade screens differ by, across the two personas', () => {
    const buyerStatuses = tradesFor('buyer', 'with-trades').map((trade) => trade.status);
    const sellerStatuses = tradesFor('seller', 'with-trades').map((trade) => trade.status);
    // A proposal awaiting an answer, an accepted trade awaiting funding, funded, delivered in inspection, disputed.
    expect(sellerStatuses).toContain('AWAITING_ACCEPTANCE');
    expect(buyerStatuses).toContain('PENDING_PAYMENT');
    expect(buyerStatuses).toContain('FUNDED');
    expect(buyerStatuses).toContain('INSPECTION');
    expect(buyerStatuses).toContain('DISPUTED');
  });

  it('serves the superseded terms versions DX-13 compares, newest first, and 404s a trade not yours', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const auth = await signedIn(standin.apiUrl, 'buyer', 'with-trades');
      const url = `${standin.apiUrl}/trades/${TRADE_IDS.buyerCountered}/terms/versions`;
      const response = await fetch(url, { headers: auth });
      expect(response.status).toBe(200);
      const body = listTradeTermsVersions.schema.response.parse(await response.json());
      expect(body.items.map((v) => v.versionNumber)).toEqual([2, 1]);
      // The seller countered the buyer's own proposal, so only version 1 is the reader's own.
      expect(body.items.map((v) => v.proposedByYou)).toEqual([false, true]);
      expect(body.items.map((v) => v.current)).toEqual([true, false]);
      expect(BigInt(body.items[1]?.itemAmountMinor ?? '0')).toBeLessThan(
        BigInt(body.items[0]?.itemAmountMinor ?? '0'),
      );

      const stranger = await signedIn(standin.apiUrl, 'seller', 'with-trades');
      const notTheirs = await fetch(url, { headers: stranger });
      expect(notTheirs.status).toBe(404);
    } finally {
      await standin.close();
    }
  });

  it('holds one payment at VERIFYING, on a trade that is still awaiting payment (DX-16)', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const auth = await signedIn(standin.apiUrl, 'buyer', 'with-trades');
      const url = `${standin.apiUrl}/trades/${TRADE_IDS.buyerVerifying}/payment/status`;
      const status = paymentStatusSchema.parse(await (await fetch(url, { headers: auth })).json());
      expect(status.displayState).toBe('VERIFYING');
      expect(status.attempt?.confirmedAt).toBeNull();
      const trade = tradesFor('buyer', 'with-trades').find((t) => t.id === TRADE_IDS.buyerVerifying);
      expect(trade?.status).toBe('PENDING_PAYMENT');
    } finally {
      await standin.close();
    }
  });

  it('answers a trade the person cannot see as not found, and an empty account with no trades', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const buyerTrade = tradesFor('buyer', 'with-trades')[0];
      const auth = await signedIn(standin.apiUrl, 'buyer', 'no-trades');
      const gone = await fetch(`${standin.apiUrl}/trades/${buyerTrade?.id ?? ''}`, { headers: auth });
      expect(gone.status).toBe(404);
      const me = meSchema.parse(await (await fetch(`${standin.apiUrl}/me`, { headers: auth })).json());
      expect(me.account.openTrades).toBe(false);
      expect(me.account.canClose).toBe(true);
    } finally {
      await standin.close();
    }
  });

  it('serves the open case on the disputed trade, its timeline, evidence and Y1 comparison', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const auth = await signedIn(standin.apiUrl, 'buyer', 'with-trades');
      const disputed = tradesFor('buyer', 'with-trades').find((trade) => trade.status === 'DISPUTED');
      const onTrade = await fetch(`${standin.apiUrl}/trades/${disputed?.id ?? ''}/dispute`, {
        headers: auth,
      });
      const dispute = disputeSchema.parse(await onTrade.json());
      expect(dispute.tradeId).toBe(disputed?.id);
      const detail = disputeDetailSchema.parse(
        await (await fetch(`${standin.apiUrl}/disputes/${dispute.id}`, { headers: auth })).json(),
      );
      expect(detail.yourRole).toBe('BUYER');
      const comparison = comparisonSchema.parse(
        await (
          await fetch(`${standin.apiUrl}/disputes/${dispute.id}/evidence-comparison`, { headers: auth })
        ).json(),
      );
      expect(comparison.seller.fromDispute.length).toBeGreaterThan(0);
      expect(comparison.buyer.fromDispute.length).toBeGreaterThan(0);
      const timeline = (await (
        await fetch(`${standin.apiUrl}/disputes/${dispute.id}/timeline`, { headers: auth })
      ).json()) as { items: unknown[] };
      expect(timeline.items.length).toBeGreaterThan(0);
    } finally {
      await standin.close();
    }
  });

  it('draws the case in mediation and after a decision, for the buyer and for the seller', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const cases = [
        ['buyer', 'dispute-mediation', 'MEDIATION', 'BUYER', 0],
        ['seller', 'dispute-mediation', 'MEDIATION', 'SELLER', 0],
        ['buyer', 'dispute-decided', 'DECIDED', 'BUYER', 1],
        ['seller', 'dispute-decided', 'DECIDED', 'SELLER', 1],
      ] as const;
      for (const [persona, scenario, status, role, decisions] of cases) {
        const auth = await signedIn(standin.apiUrl, persona, scenario);
        const disputed = tradesFor(persona, scenario).find((trade) => trade.status === 'DISPUTED');
        expect(disputed?.yourRole).toBe(role);
        const onTrade = disputeSchema.parse(
          await (
            await fetch(`${standin.apiUrl}/trades/${disputed?.id ?? ''}/dispute`, { headers: auth })
          ).json(),
        );
        expect(onTrade.status).toBe(status);
        const detail = disputeDetailSchema.parse(
          await (await fetch(`${standin.apiUrl}/disputes/${onTrade.id}`, { headers: auth })).json(),
        );
        expect(detail.yourRole).toBe(role);
        expect(detail.decisions).toHaveLength(decisions);
      }
      // The seller sees the disputed trade only in a dispute scenario.
      expect(tradesFor('seller', 'with-trades').some((trade) => trade.status === 'DISPUTED')).toBe(false);
    } finally {
      await standin.close();
    }
  });

  it('settles the returned case by agreement, with the buyer’s dispute refund on the trade (F-033)', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      for (const persona of ['buyer', 'seller'] as const) {
        const auth = await signedIn(standin.apiUrl, persona, 'dispute-returned');
        const disputed = tradesFor(persona, 'dispute-returned').find((trade) => trade.status === 'DISPUTED');
        const tradeId = disputed?.id ?? '';
        const onTrade = disputeSchema.parse(
          await (await fetch(`${standin.apiUrl}/trades/${tradeId}/dispute`, { headers: auth })).json(),
        );
        const detail = disputeDetailSchema.parse(
          await (await fetch(`${standin.apiUrl}/disputes/${onTrade.id}`, { headers: auth })).json(),
        );
        expect(detail.decisions[0]).toMatchObject({
          decisionType: 'MEDIATED',
          outcome: 'REFUND_BUYER_FULL',
          agreedNote: 'Full refund; the item goes back, return shipping self-arranged.',
        });
        const refunds = listTradeRefunds.schema.response.parse(
          await (await fetch(`${standin.apiUrl}/trades/${tradeId}/refunds`, { headers: auth })).json(),
        );
        expect(refunds.refunds.map((refund) => [refund.reason, refund.status])).toEqual([
          ['DISPUTE_DECISION', 'PROCESSED'],
        ]);
      }
      // Any other scenario has no refund on the trade, and a trade that is not theirs is not found.
      const buyer = await signedIn(standin.apiUrl, 'buyer', 'dispute-decided');
      const disputedId = tradesFor('buyer', 'dispute-decided').find((t) => t.status === 'DISPUTED')?.id ?? '';
      const none = (await (
        await fetch(`${standin.apiUrl}/trades/${disputedId}/refunds`, { headers: buyer })
      ).json()) as { refunds: unknown[] };
      expect(none.refunds).toEqual([]);
      const stranger = await signedIn(standin.apiUrl, 'seller', 'with-trades');
      expect(
        (await fetch(`${standin.apiUrl}/trades/${disputedId}/refunds`, { headers: stranger })).status,
      ).toBe(404);
    } finally {
      await standin.close();
    }
  });

  it('shapes the timeline, evidence and comparison to the case state', () => {
    const caseId = disputesFor('buyer', 'with-trades')[0]?.id ?? '';
    expect(caseId).not.toBe('');

    // In mediation: only the opening step, only the buyer's evidence, and a running mediation clock.
    const opening = disputeTimelineFor('buyer', 'dispute-mediation', caseId) ?? [];
    expect(opening.map((entry) => entry.toStatus)).toEqual(['MEDIATION']);
    expect(disputeEvidenceFor('buyer', 'dispute-mediation', caseId)).toHaveLength(1);
    const open = evidenceComparisonFor('seller', 'dispute-mediation', caseId);
    expect(open?.seller.fromDispute).toEqual([]);
    expect(open?.buyer.fromDispute.length).toBeGreaterThan(0);
    expect(open?.mediation?.remaining.expired).toBe(false);

    // Decided: the decision step comes first, both sides have evidence, and no mediation clock runs.
    const decided = disputeTimelineFor('seller', 'dispute-decided', caseId) ?? [];
    expect(decided[0]?.toStatus).toBe('DECIDED');
    expect(decided.length).toBeGreaterThan(opening.length);
    expect(disputeEvidenceFor('seller', 'dispute-decided', caseId)).toHaveLength(2);
    expect(evidenceComparisonFor('buyer', 'dispute-decided', caseId)?.mediation).toBeNull();

    // A case that is not theirs answers null in every scenario.
    expect(disputeTimelineFor('seller', 'with-trades', caseId)).toBeNull();
    expect(disputeEvidenceFor('seller', 'with-trades', caseId)).toBeNull();
    expect(evidenceComparisonFor('seller', 'with-trades', caseId)).toBeNull();
  });

  it('answers no case on a trade without one, and no dispute to a seller who is not a party to it', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const auth = await signedIn(standin.apiUrl, 'buyer', 'with-trades');
      const funded = tradesFor('buyer', 'with-trades').find((trade) => trade.status === 'FUNDED');
      const none = await fetch(`${standin.apiUrl}/trades/${funded?.id ?? ''}/dispute`, { headers: auth });
      expect(none.status).toBe(200);
      expect(await none.json()).toBeNull();
      expect(disputesFor('seller', 'with-trades')).toEqual([]);
    } finally {
      await standin.close();
    }
  });

  it('draws the merchant application in each state, and none for a person who has not started one', () => {
    expect(merchantApplicationFor('buyer', 'with-trades')).toBeNull();
    expect(merchantApplicationFor('seller', 'no-trades')).toBeNull();
    // A certified merchant with no state named is approved.
    expect(merchantApplicationFor('merchant', 'with-trades')?.status).toBe('APPROVED');
    const states = [
      ['application-draft', 'DRAFT'],
      ['application-in-review', 'IN_REVIEW'],
      ['application-changes-requested', 'CHANGES_REQUESTED'],
      ['application-rejected', 'REJECTED'],
      ['application-approved', 'APPROVED'],
    ] as const;
    for (const [scenario, status] of states) {
      const application = merchantApplicationFor('seller', scenario);
      expect(merchantApplicationSchema.parse(application).status).toBe(status);
    }
    expect(merchantApplicationFor('seller', 'application-changes-requested')?.changesRequested.length).toBe(
      2,
    );
  });
});

describe('the funding, inspection, standard and account reads over HTTP', () => {
  it('shows a trade awaiting funding with no attempt, and a funded trade with its confirmed attempt', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const auth = await signedIn(standin.apiUrl, 'buyer', 'with-trades');
      const pending = tradesFor('buyer', 'with-trades').find((trade) => trade.status === 'PENDING_PAYMENT');
      const awaiting = paymentStatusSchema.parse(
        await (
          await fetch(`${standin.apiUrl}/trades/${pending?.id ?? ''}/payment/status`, { headers: auth })
        ).json(),
      );
      expect(awaiting.displayState).toBe('NONE');
      expect(awaiting.attempt).toBeNull();
      const funded = tradesFor('buyer', 'with-trades').find((trade) => trade.status === 'FUNDED');
      expect(paymentStatusFor('buyer', 'with-trades', funded?.id ?? '')?.displayState).toBe('CONFIRMED');
    } finally {
      await standin.close();
    }
  });

  it('opens the inspection window on the trade in inspection, and closes it elsewhere', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const auth = await signedIn(standin.apiUrl, 'buyer', 'with-trades');
      const inspecting = tradesFor('buyer', 'with-trades').find((trade) => trade.status === 'INSPECTION');
      const open = getInspection.schema.response.parse(
        await (
          await fetch(`${standin.apiUrl}/trades/${inspecting?.id ?? ''}/inspection`, { headers: auth })
        ).json(),
      );
      expect(open.window.deadlineAt).not.toBeNull();
      const funded = tradesFor('buyer', 'with-trades').find((trade) => trade.status === 'FUNDED');
      const closed = getInspection.schema.response.parse(
        await (
          await fetch(`${standin.apiUrl}/trades/${funded?.id ?? ''}/inspection`, { headers: auth })
        ).json(),
      );
      expect(closed.window.deadlineAt).toBeNull();
    } finally {
      await standin.close();
    }
  });

  // F-038: the three review screens draw their whole state from this one read.
  it('offers the rating on a finished trade only, and carries the review SR2 answers', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const auth = await signedIn(standin.apiUrl, 'seller', 'with-trades');
      const settled = tradesFor('seller', 'with-trades').find((trade) => trade.status === 'SETTLED');
      const offered = getTradeRating.schema.response.parse(
        await (await fetch(`${standin.apiUrl}/trades/${settled?.id ?? ''}/rating`, { headers: auth })).json(),
      );
      expect(offered.canRate).toBe(true);
      expect(offered.windowClosesAt).not.toBeNull();
      // SR2 needs a review to answer, and one that has not been answered.
      expect(offered.received?.raterName).toBe('Tunde A.');
      expect(offered.received?.response).toBeNull();

      const shipped = tradesFor('seller', 'with-trades').find((trade) => trade.status === 'SHIPPED');
      const closed = getTradeRating.schema.response.parse(
        await (await fetch(`${standin.apiUrl}/trades/${shipped?.id ?? ''}/rating`, { headers: auth })).json(),
      );
      expect(closed.canRate).toBe(false);
      expect(closed.refusal).toBe('NOT_COMPLETED');
      expect(closed.windowClosesAt).toBeNull();
    } finally {
      await standin.close();
    }
  });

  it('serves the trade standard a trade pinned, to anyone, and says so when it is not one of ours', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const auth = await signedIn(standin.apiUrl, 'buyer', 'with-trades');
      const pinned = tradesFor('buyer', 'with-trades')[0];
      const trade = (await (
        await fetch(`${standin.apiUrl}/trades/${pinned?.id ?? ''}`, { headers: auth })
      ).json()) as {
        standardVersionId: string;
      };
      // No session: a published standard is public.
      const standard = await fetch(
        `${standin.apiUrl}/config/trade-standards/versions/${trade.standardVersionId}`,
      );
      expect(standard.status).toBe(200);
      expect(tradeStandardSchema.parse(await standard.json()).versionId).toBe(trade.standardVersionId);
      const unknown = await fetch(
        `${standin.apiUrl}/config/trade-standards/versions/0190b0a0-0000-7000-8000-000000000999`,
      );
      expect(unknown.status).toBe(404);
    } finally {
      await standin.close();
    }
  });

  it('answers the account reads a verified seller and merchant have, and a buyer with none', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const sellerAuth = await signedIn(standin.apiUrl, 'seller', 'with-trades');
      const verification = verificationStatusSchema.parse(
        await (await fetch(`${standin.apiUrl}/verification/status`, { headers: sellerAuth })).json(),
      );
      expect(verification.level).toBe('IDENTITY_VERIFIED');
      const payouts = (await (
        await fetch(`${standin.apiUrl}/me/payout-accounts`, { headers: sellerAuth })
      ).json()) as {
        accounts: unknown[];
      };
      expect(payoutAccountSchema.parse(payouts.accounts[0]).status).toBe('VERIFIED');
      const addresses = (await (
        await fetch(`${standin.apiUrl}/me/addresses`, { headers: sellerAuth })
      ).json()) as {
        items: unknown[];
      };
      expect(addressSchema.parse(addresses.items[0]).isDefault).toBe(true);

      const buyerAuth = await signedIn(standin.apiUrl, 'buyer', 'with-trades');
      const buyerPayouts = (await (
        await fetch(`${standin.apiUrl}/me/payout-accounts`, { headers: buyerAuth })
      ).json()) as {
        accounts: unknown[];
      };
      expect(buyerPayouts.accounts).toEqual([]);
    } finally {
      await standin.close();
    }
  });
});

// F-069/F-073 deliver & inspect: the reads behind the workspace and the evidence screens.
describe('the trade workspace and evidence reads', () => {
  it('has a buyer trade in transit and a settled one, each with the single-trade view', () => {
    const statuses = tradesFor('buyer', 'with-trades').map((trade) => trade.status);
    expect(statuses).toContain('SHIPPED');
    expect(statuses).toContain('SETTLED');
  });

  it('serves the delivery deadline, the activity, the evidence by event and a file', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const auth = await signedIn(standin.apiUrl, 'buyer', 'with-trades');
      const shipped = tradesFor('buyer', 'with-trades').find((trade) => trade.status === 'SHIPPED');
      const base = `${standin.apiUrl}/trades/${shipped?.id ?? ''}`;

      const deadline = (await (await fetch(`${base}/delivery-deadline`, { headers: auth })).json()) as {
        deadline: { status: string } | null;
      };
      expect(deadline.deadline?.status).toBe('PENDING');

      const activity = await fetch(`${base}/activity`, { headers: auth });
      expect(activity.status).toBe(200);

      const all = (await (await fetch(`${base}/evidence`, { headers: auth })).json()) as { items: unknown[] };
      const dispatch = (await (await fetch(`${base}/evidence?event=DISPATCH`, { headers: auth })).json()) as {
        items: { event: string; fileId: string }[];
      };
      expect(dispatch.items.length).toBeGreaterThan(0);
      expect(dispatch.items.every((item) => item.event === 'DISPATCH')).toBe(true);
      expect(all.items.length).toBe(dispatch.items.length);

      const file = (await (
        await fetch(`${standin.apiUrl}/files/${dispatch.items[0]?.fileId ?? ''}`, { headers: auth })
      ).json()) as { url: string };
      expect(file.url.startsWith('data:image/')).toBe(true);

      const stranger = await fetch(`${standin.apiUrl}/trades/0190b0a0-0000-7000-8000-000000000999/evidence`, {
        headers: auth,
      });
      expect(stranger.status).toBe(404);
    } finally {
      await standin.close();
    }
  });

  it('only lists the evidence a trade has reached: no inspection photos before inspection, none before shipping', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const auth = await signedIn(standin.apiUrl, 'buyer', 'with-trades');
      const events = async (status: string): Promise<string[]> => {
        const trade = tradesFor('buyer', 'with-trades').find((candidate) => candidate.status === status);
        const read = (await (
          await fetch(`${standin.apiUrl}/trades/${trade?.id ?? ''}/evidence`, { headers: auth })
        ).json()) as { items: { event: string }[] };
        return [...new Set(read.items.map((item) => item.event))];
      };
      expect(await events('SHIPPED')).toEqual(['DISPATCH']);
      expect(await events('INSPECTION')).toEqual(['DISPATCH', 'INSPECTION']);
      expect(await events('FUNDED')).toEqual([]);
    } finally {
      await standin.close();
    }
  });

  it('answers the lists the merchant application forms read: states, cities and banks', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const states = (await (await fetch(`${standin.apiUrl}/geo/states`)).json()) as {
        items: { id: string; name: string }[];
      };
      const lagos = states.items.find((state) => state.name === 'Lagos');
      expect(lagos).toBeDefined();
      const cities = (await (
        await fetch(`${standin.apiUrl}/geo/states/${lagos?.id ?? ''}/cities`)
      ).json()) as {
        items: { name: string }[];
      };
      expect(cities.items.map((city) => city.name)).toEqual(['Lekki', 'Ikeja']);

      const auth = await signedIn(standin.apiUrl, 'buyer', 'application-draft');
      const banks = (await (await fetch(`${standin.apiUrl}/payouts/banks`, { headers: auth })).json()) as {
        banks: { code: string }[];
      };
      expect(banks.banks.map((bank) => bank.code)).toContain('058');
      const unsigned = await fetch(`${standin.apiUrl}/payouts/banks`);
      expect(unsigned.status).toBe(401);
    } finally {
      await standin.close();
    }
  });
});

describe('the F-031 lifecycle fixtures', () => {
  it('serves the notification feed, and nothing to a person with no trades', async () => {
    const standin = await startStandin({ port: 0, log: () => undefined });
    try {
      const auth = await signedIn(standin.apiUrl, 'buyer', 'with-trades');
      const feed = (await (await fetch(`${standin.apiUrl}/notifications`, { headers: auth })).json()) as {
        items: { readAt: string | null }[];
      };
      expect(feed.items.length).toBeGreaterThan(2);
      expect(feed.items.some((item) => item.readAt === null)).toBe(true);
      const none = await signedIn(standin.apiUrl, 'buyer', 'no-trades');
      const empty = (await (await fetch(`${standin.apiUrl}/notifications`, { headers: none })).json()) as {
        items: unknown[];
      };
      expect(empty.items).toEqual([]);
    } finally {
      await standin.close();
    }
  });

  it('carries a withdrawn proposal and a request for more inspection time only in the lifecycle scenario', () => {
    expect(tradesFor('buyer', 'lifecycle').some((trade) => trade.status === 'CANCELLED')).toBe(true);
    expect(tradesFor('buyer', 'with-trades').some((trade) => trade.status === 'CANCELLED')).toBe(false);
    const inspecting = tradesFor('seller', 'lifecycle').find((trade) => trade.status === 'INSPECTION');
    expect(inspectionFor('seller', 'lifecycle', inspecting?.id ?? '')?.canRespondToRequest).toBe(true);
    expect(inspectionFor('seller', 'with-trades', inspecting?.id ?? '')?.canRespondToRequest).toBe(false);
  });
});
