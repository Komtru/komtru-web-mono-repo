// The risk route table's own invariants, without a database, plus who may call what and what is never returned.
import { describe, expect, it } from 'vitest';
import { isAllowed, isKnownPermission } from '../../../src/modules/identity/index.js';
import { riskRoutes } from '../../../src/modules/risk/http/routes.js';
import {
  addEntryBody,
  restrictBody,
  reviewDetailResponse,
  reviewItem,
  reviewListResponse,
} from '../../../src/modules/risk/http/validations.js';
import { assertRouteInvariants } from '../../../src/platform/http/route.js';

const routes = riskRoutes({
  db: () => {
    throw new Error('the route table must be buildable without a database');
  },
  ports: () => ({}),
  singleReviewerMaxHours: () => Promise.resolve(24),
});
const find = (method: string, path: string) => routes.find((r) => r.method === method && r.path === path);

describe('the risk route table', () => {
  it('satisfies every invariant the platform checks at boot', () => {
    expect(() => assertRouteInvariants(routes)).not.toThrow();
  });

  it('declares the console routes, and no internal one a member could reach', () => {
    expect(routes.map((r) => `${r.method.toUpperCase()} ${r.path}`).sort()).toEqual(
      [
        'GET /admin/risk/cases',
        'POST /admin/risk/cases',
        'GET /admin/risk/cases/:id',
        'POST /admin/risk/cases/:id/take',
        'POST /admin/risk/cases/:id/restrictions',
        'POST /admin/risk/cases/:id/resolve',
        'POST /admin/risk/restrictions/:id/approve',
        'POST /admin/risk/restrictions/:id/reject',
        'POST /admin/risk/restrictions/:id/lift',
        'GET /admin/risk/watchlist',
        'POST /admin/risk/watchlist',
        'POST /admin/risk/watchlist/:id/approve',
        'POST /admin/risk/watchlist/:id/reject',
        'POST /admin/risk/watchlist/:id/remove',
        'GET /admin/risk/compliance',
      ].sort(),
    );
  });

  it('is staff only, every route behind a permission the catalogue knows', () => {
    for (const route of routes) {
      expect(route.scope).toBe('STAFF');
      expect(route.permission && isKnownPermission(route.permission)).toBe(true);
    }
  });

  it('reads with risk.view, writes with risk.resolve, and opens the compliance view to compliance.view alone', () => {
    for (const route of routes) {
      if (route.path === '/admin/risk/compliance') {
        expect(route.permission).toBe('compliance.view');
      } else {
        expect(route.permission).toBe(route.method === 'get' ? 'risk.view' : 'risk.resolve');
      }
    }
  });

  it('paginates every list', () => {
    for (const path of ['/admin/risk/cases', '/admin/risk/watchlist', '/admin/risk/compliance']) {
      expect(find('get', path)?.paginated).toBe('page');
    }
  });

  it('marks every write retryable and rate limited', () => {
    for (const route of routes.filter((r) => r.method !== 'get')) {
      expect(route.retryable).toBe(true);
      expect(route.rateLimit?.points).toBeLessThanOrEqual(30);
    }
  });

  /* The roles that can look cannot all decide: a fraud analyst decides, compliance only reads the queue. */
  it('lets a fraud analyst decide, and compliance read the queue and the screening hits but not decide', () => {
    expect(isAllowed(['FRAUD_ANALYST'], 'risk.resolve')).toBe(true);
    expect(isAllowed(['COMPLIANCE_OFFICER'], 'risk.view')).toBe(true);
    expect(isAllowed(['COMPLIANCE_OFFICER'], 'risk.resolve')).toBe(false);
    expect(isAllowed(['COMPLIANCE_OFFICER'], 'compliance.view')).toBe(true);
    expect(isAllowed(['FRAUD_ANALYST'], 'compliance.view')).toBe(false);
  });
});

describe('what the risk routes send and take', () => {
  /* D4: the score is a routing number. Strict schemas strip a field that is not declared, so none can leak. */
  it('declares no score anywhere a response could carry one', () => {
    const shape = JSON.stringify([reviewItem.shape, reviewDetailResponse.shape, reviewListResponse.shape]);
    expect(shape).not.toMatch(/score/i);
    expect(Object.keys(reviewDetailResponse.shape)).not.toContain('riskScore');
  });

  it('takes whole hours inside the ceiling, or null for indefinite', () => {
    expect(restrictBody.safeParse({ type: 'TRADE_HOLD', hours: 24 }).success).toBe(true);
    expect(restrictBody.safeParse({ type: 'FULL_FREEZE', hours: null }).success).toBe(true);
    for (const hours of [0, -1, 1.5, 24 * 90 + 1]) {
      expect(restrictBody.safeParse({ type: 'TRADE_HOLD', hours }).success).toBe(false);
    }
    expect(restrictBody.safeParse({ type: 'BAN', hours: 24 }).success).toBe(false);
  });

  it('wants an end date on every watchlist entry, inside a year', () => {
    const entry = { kind: 'DEVICE', value: 'abcdef0123456789', effect: 'REVIEW' };
    expect(addEntryBody.safeParse({ ...entry, expiresInDays: 30 }).success).toBe(true);
    expect(addEntryBody.safeParse(entry).success).toBe(false);
    expect(addEntryBody.safeParse({ ...entry, expiresInDays: 366 }).success).toBe(false);
  });
});
