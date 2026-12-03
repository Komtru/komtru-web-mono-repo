import { describe, expect, it } from 'vitest';
import { destinationFor } from '../src/auth/destination.js';
import { summarise } from '../src/hub/summary.js';

const me = (isDefault: boolean, role: 'ADMIN' | 'OPERATOR' = 'OPERATOR') => ({
  company: {
    id: '0190b0a0-0000-7000-8000-000000000001',
    name: isDefault ? 'Park' : 'Swift Couriers',
    status: 'ENABLED' as const,
    isDefault,
    createdAt: '2026-11-01T00:00:00.000Z',
  },
  member: { id: '0190b0a0-0000-7000-8000-000000000010', role },
});

describe('destinationFor', () => {
  it('keeps a Park member in the app, honouring a same-site next', () => {
    expect(destinationFor(me(true), '/x', '/', undefined)).toEqual({ kind: 'agent', path: '/x' });
    expect(destinationFor(me(true), '//evil.com', '/', undefined)).toEqual({ kind: 'agent', path: '/' });
  });

  it('sends a courier operator to the logistics portal, with a production fallback', () => {
    expect(destinationFor(me(false), undefined, '/', 'http://localhost:3003')).toEqual({
      kind: 'logistics',
      url: 'http://localhost:3003',
    });
    expect(destinationFor(me(false), undefined, '/', undefined)).toEqual({
      kind: 'logistics',
      url: 'https://logistics.komtru.com',
    });
  });
});

describe('summarise', () => {
  it('names the company and the role in an agent s words', () => {
    expect(summarise(me(true, 'ADMIN'))).toEqual({ heading: 'Park', role: 'Primary agent', isPark: true });
    expect(summarise(me(true)).role).toBe('Agent');
  });
});
