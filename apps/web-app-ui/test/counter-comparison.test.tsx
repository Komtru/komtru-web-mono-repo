// @vitest-environment jsdom
// DX-13, the counter-proposal comparison. The reference draws three columns — what you asked, what they
// countered, and what the agreement becomes if you accept — plus the version history. Until O2 the
// "Your proposal" column could not be drawn at all: the platform returned only the version the trade points
// at. These cover the pure comparison and the screen that renders it.
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TradeTermsVersion } from '@komtru/shared-types';
import { counterComparison, versionDelivery } from '../src/trade/terms/compare';
import { TradeScreen } from '../src/trade/TradeScreen';
import { expectNoAxeViolations } from './axe';
import {
  SHELL_RULES,
  address,
  answerWith,
  id,
  page,
  renderWithApi,
  standardsPage,
  tradeView,
  type CallFn,
} from './support/trade';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));

const SPEC = { brand: 'Apple', model: 'iPhone 13 Pro', condition: 'Sealed box' };
const TO = { street: '5 Adeola Odeku', landmark: 'Victoria Island', recipient: 'Amaka B.' };

const version = (n: number, over: Partial<TradeTermsVersion> = {}): TradeTermsVersion => ({
  versionId: id(40 + n),
  versionNumber: n,
  proposedByRole: 'BUYER',
  proposedByYou: false,
  currency: 'NGN',
  itemAmountMinor: '45200000',
  itemSpec: SPEC,
  inspectionWindowHours: 48,
  deliveryGraceHours: 24,
  deliveryAddress: TO,
  shipsFromAddress: null,
  current: false,
  supersededAt: '2026-11-09T09:30:00.000Z',
  createdAt: '2026-11-09T09:00:00.000Z',
  ...over,
});

/** The buyer asked ₦452,000, the seller countered ₦460,000: the reference's own numbers, as the buyer. */
const asBuyer = () => ({
  trade: tradeView({
    yourRole: 'BUYER',
    initiatorRole: 'BUYER',
    statusRevision: 3,
    terms: {
      versionId: id(42),
      versionNumber: 2,
      proposedByRole: 'SELLER',
      itemAmountMinor: '46000000',
      currency: 'NGN',
      itemSpec: SPEC,
      inspectionWindowHours: 48,
      deliveryGraceHours: 24,
      deliveryAddress: TO,
      shipsFromAddress: null,
      createdAt: '2026-11-09T09:30:00.000Z',
    },
  }),
  versions: [
    version(2, {
      proposedByRole: 'SELLER',
      proposedByYou: false,
      itemAmountMinor: '46000000',
      current: true,
      supersededAt: null,
      createdAt: '2026-11-09T09:30:00.000Z',
    }),
    version(1, { proposedByRole: 'BUYER', proposedByYou: true, itemAmountMinor: '45200000' }),
  ],
});

describe('the counter comparison (DX-13)', () => {
  it('pairs the reader’s own last version with the counter that answered it', () => {
    const { trade, versions } = asBuyer();
    const comparison = counterComparison(versions, trade);
    expect(comparison?.yours.versionNumber).toBe(1);
    expect(comparison?.theirs.versionNumber).toBe(2);
  });

  it('marks only the terms that actually changed, and leaves the rest unmarked', () => {
    const { trade, versions } = asBuyer();
    const rows = counterComparison(versions, trade)?.rows ?? [];
    expect(rows.map((row) => row.label)).toEqual(['Item price', 'Delivery', 'Inspection']);
    expect(rows[0]).toMatchObject({ before: '₦452,000', after: '₦460,000' });
    // Delivery and inspection were not touched, so nothing is struck through.
    expect(rows[1]?.before).toBeUndefined();
    expect(rows[2]?.before).toBeUndefined();
  });

  it('draws nothing to compare when the version on screen is the reader’s own', () => {
    const { trade, versions } = asBuyer();
    const mine = versions.map((v) => ({ ...v, proposedByYou: !v.proposedByYou }));
    expect(counterComparison(mine, trade)).toBeUndefined();
  });

  it('draws nothing to compare on an opening proposal, which answers nothing', () => {
    const { trade } = asBuyer();
    const first = [version(1, { current: true, supersededAt: null })];
    expect(
      counterComparison(first, { ...trade, terms: { ...trade.terms!, versionNumber: 1 } }),
    ).toBeUndefined();
  });

  it('names each version by who wrote it, from the reader’s own side, oldest first', () => {
    const { trade, versions } = asBuyer();
    const steps = counterComparison(versions, trade)?.steps ?? [];
    expect(steps.map((step) => step.title)).toEqual([
      'Version 1 · Your proposal',
      'Version 2 · Seller counter',
    ]);
    expect(steps.map((step) => step.state)).toEqual(['done', 'active']);
    expect(steps[0]?.detail).toContain('₦452,000');
    expect(steps[1]?.detail).toContain('₦460,000');
  });

  it('reads a version’s delivery from the version itself, not from the trade', () => {
    expect(versionDelivery(version(1, { itemSpec: { ...SPEC, deliveryMode: 'COURIER' } }))).toContain(
      'Courier',
    );
    expect(
      versionDelivery(version(1, { itemSpec: { ...SPEC, deliveryMode: 'PARK', parkName: 'Jos Central' } })),
    ).toBe('Park · Jos Central');
    expect(versionDelivery(version(1, { deliveryAddress: null }))).toBe('To be arranged');
  });
});

describe('the counter comparison on screen', () => {
  beforeEach(() => {
    api.call.mockReset();
    router.push.mockReset();
    window.localStorage.clear();
  });
  afterEach(cleanup);

  const withCounter = (more: Record<string, unknown> = {}) => {
    const { trade, versions } = asBuyer();
    answerWith(api.call, {
      'GET /trades/:id': trade,
      'GET /trades/:id/terms/versions': page(versions),
      'GET /me/addresses': page([address(1)]),
      'GET /config/trade-standards': standardsPage(),
      'GET /config/trade-standards/versions/:id': ({ params }: { params?: Record<string, string> }) =>
        standardsPage().items.find((item) => item.versionId === params?.id),
      'GET /trades': page([]),
      ...more,
    });
    return trade;
  };

  it('draws the three columns the reference asks for, with the version history', async () => {
    withCounter();
    renderWithApi(api.call, <TradeScreen id={id(1)} />);
    expect(await screen.findByRole('heading', { name: 'Your proposal' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Seller’s counter' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'If you accept' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Version history' })).toBeTruthy();
    // The reader's own column holds what they asked; the outcome column holds what they would be agreeing to.
    expect(within(screen.getByLabelText('Your proposal')).getByText('₦452,000')).toBeTruthy();
    expect(within(screen.getByLabelText('If you accept')).getByText('₦460,000')).toBeTruthy();
    expect(screen.getByText('Version 2 becomes the agreement.')).toBeTruthy();
  });

  it('says so while the versions are loading, and offers a retry when they cannot be read', async () => {
    withCounter({ 'GET /trades/:id/terms/versions': new Error('offline') });
    renderWithApi(api.call, <TradeScreen id={id(1)} />);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    // The terms on offer are still readable: a failed comparison never hides what is being proposed.
    expect(within(screen.getByLabelText('Terms of this trade')).getByText('₦460,000.00')).toBeTruthy();
  });

  it('falls back to the plain terms when the platform returns no earlier version', async () => {
    withCounter({ 'GET /trades/:id/terms/versions': page([asBuyer().versions[0]]) });
    renderWithApi(api.call, <TradeScreen id={id(1)} />);
    expect(await screen.findByLabelText('Terms of this trade')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Your proposal' })).toBeNull();
  });

  it('has no accessibility violations', async () => {
    withCounter();
    const { container } = renderWithApi(api.call, <TradeScreen id={id(1)} />);
    await screen.findByRole('heading', { name: 'Your proposal' });
    await expectNoAxeViolations(container, SHELL_RULES);
  });
});
