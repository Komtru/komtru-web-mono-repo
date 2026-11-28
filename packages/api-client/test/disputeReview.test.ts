// The TrustOps dispute contract (F-035), pinned against the backend's route table the same way
// disputes.test.ts pins the consumer half: by reading the route source and comparing.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as client from '../src/disputeReview.js';

const source = readFileSync(
  new URL('../../../apps/backend-api/src/modules/disputes/http/routes.ts', import.meta.url),
  'utf8',
);
const backend = [...source.matchAll(/defineRoute\(\{([\s\S]*?)\n {4}\}\)/g)].map((match) => {
  const block = match[1] ?? '';
  const field = (name: string): string | undefined => new RegExp(`\\b${name}: '([^']+)'`).exec(block)?.[1];
  return {
    key: `${(field('method') ?? '').toUpperCase()} ${field('path') ?? ''}`,
    scope: field('scope') ?? '',
    retryable: /\bretryable: true\b/.test(block),
    paginated: field('paginated'),
  };
});

const endpoints = Object.values(client as Record<string, unknown>).flatMap((value) => {
  if (typeof value !== 'object' || value === null) return [];
  const e = value as {
    method?: unknown;
    path?: unknown;
    schema?: unknown;
    scope?: string;
    retryable?: boolean;
    paginated?: string;
  };
  if (typeof e.method !== 'string' || typeof e.path !== 'string' || e.schema === undefined) return [];
  return [
    {
      key: `${e.method.toUpperCase()} ${e.path}`,
      scope: e.scope,
      retryable: e.retryable ?? false,
      paginated: e.paginated,
    },
  ];
});

describe('the TrustOps dispute client mirrors the backend', () => {
  it('finds the endpoints at all', () => {
    expect(endpoints.length).toBeGreaterThanOrEqual(7);
  });

  it('points every endpoint at a staff route that exists, with the same retry and paging', () => {
    const byKey = new Map(backend.map((route) => [route.key, route]));
    for (const endpoint of endpoints) {
      const route = byKey.get(endpoint.key);
      expect(route, `${endpoint.key} is not a backend route`).toBeDefined();
      expect(route?.scope, endpoint.key).toBe('STAFF');
      expect(endpoint.scope, endpoint.key).toBe('STAFF');
      expect(endpoint.retryable, endpoint.key).toBe(route?.retryable);
      expect(endpoint.paginated, endpoint.key).toBe(route?.paginated);
    }
  });
});

describe('the money fields', () => {
  it('reads a refund amount as a digit string and refuses a number', () => {
    const money = {
      settledJournalId: '11111111-1111-4111-8111-111111111111',
      settledAt: '2026-11-25T12:00:00.000Z',
      refund: {
        id: '22222222-2222-4222-8222-222222222222',
        status: 'REQUESTED',
        scope: 'PARTIAL',
        amountMinor: '15000000',
        requestedAt: '2026-11-25T12:00:00.000Z',
        completedAt: null,
      },
    };
    const row = client.settlementRowSchema.shape.money;
    expect(row.safeParse(money).success).toBe(true);
    expect(row.safeParse({ ...money, refund: { ...money.refund, amountMinor: 15_000_000 } }).success).toBe(
      false,
    );
  });
});
