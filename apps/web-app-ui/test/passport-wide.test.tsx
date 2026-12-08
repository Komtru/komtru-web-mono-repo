// @vitest-environment jsdom
// F-067 / F-072 (DX-08, TX-06): the seller's public Trust Passport at a tablet's and a desktop's width.
//
// The phone drawing is F-016's and is tested in `passport-public.test.tsx`; nothing here re-tests it. What is
// tested here is the one thing the reference asks of the wide screen — "the Start a Trade panel stays in view
// while scrolling" — and the thing a width pass is most likely to break, which is the order a screen reader
// meets the page in.
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PublicPassport } from '../src/passport/PublicPassport';
import { expectNoAxeViolations } from './axe';
import { newcomer, passport, rating } from './support/passport';
import { answerWith, page, renderWithApi, type CallFn } from './support/trade';
import { setWidth, unwidth, type Width } from './support/viewport';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));

beforeEach(() => {
  api.call.mockReset();
});
afterEach(() => {
  cleanup();
  unwidth();
});

const serve = (given: Record<string, unknown> = {}) =>
  answerWith(api.call, {
    'GET /passports/:slug': passport(),
    'GET /passports/:slug/ratings': page([rating(1)]),
    ...given,
  });

describe.each([['tablet'], ['desktop']] as [Width][])('the Trust Passport at a %s', (width) => {
  beforeEach(() => setWidth(width));

  it('puts starting a trade in a rail beside the record, not under it', async () => {
    serve();
    renderWithApi(api.call, <PublicPassport slug="techedge-ng" />);
    const rail = await screen.findByRole('complementary', { name: 'Start a trade' });
    expect(
      within(rail).getByRole('link', { name: 'Start a Trade with TechEdge NG' }).getAttribute('href'),
    ).toBe('/trade/new?with=techedge-ng');
    // The reference's own promise on this panel: it is why a stranger is willing to press the button.
    expect(
      within(rail).getByText('Agree on the terms first. Nothing is paid until you accept the agreement.'),
    ).toBeDefined();
    // "Or share a Trade Code" — DX-09 is a screen that exists, so the rail may point at it.
    expect(within(rail).getByRole('link', { name: 'Enter a Trade Code' }).getAttribute('href')).toBe('/find');
  });

  /*
   * Sticking is the whole of "stays in view while scrolling", and jsdom computes no layout, so the classes are
   * the only honest thing to assert. They are asserted on the element the rail is, not on a wrapper, because a
   * sticky wrapper around a scrolling child does not stick. `md:bottom-auto` matters as much as the anchor: the
   * phone's bar sticks to the bottom, and an element left holding both offsets sticks to neither cleanly.
   */
  it('keeps the rail in view while the record scrolls', async () => {
    serve();
    renderWithApi(api.call, <PublicPassport slug="techedge-ng" />);
    const rail = await screen.findByRole('complementary', { name: 'Start a trade' });
    expect(rail.className).toContain('sticky');
    expect(rail.className).toContain('md:top-[16px]');
    expect(rail.className).toContain('md:bottom-auto');
  });

  it('still reads as one page: the record, then the reviews, then the way in', async () => {
    serve();
    const { container } = renderWithApi(api.call, <PublicPassport slug="techedge-ng" />);
    await screen.findByRole('heading', { name: 'TechEdge NG' });
    const order = [
      screen.getByRole('region', { name: 'TechEdge NG’s record' }),
      screen.getByText('From recent buyers'),
      screen.getByRole('complementary', { name: 'Start a trade' }),
    ];
    for (const [before, after] of [
      [order[0], order[1]],
      [order[1], order[2]],
    ] as [HTMLElement, HTMLElement][]) {
      // Node.DOCUMENT_POSITION_FOLLOWING: `after` comes later in the document than `before`.
      expect(before.compareDocumentPosition(after) & 4).toBe(4);
    }
    await expectNoAxeViolations(container, ['heading-order']);
  });

  it('draws the rail for someone with no history too, who needs the promise most', async () => {
    serve({ 'GET /passports/:slug': newcomer(), 'GET /passports/:slug/ratings': page([]) });
    renderWithApi(api.call, <PublicPassport slug="ada" />);
    const rail = await screen.findByRole('complementary', { name: 'Start a trade' });
    expect(within(rail).getByRole('link', { name: 'Start a Trade with Ada Obi' })).toBeDefined();
  });
});

describe('the Trust Passport on a phone', () => {
  beforeEach(() => setWidth('phone'));

  /*
   * F-016 drew the phone and it is not this pass's to change: the CTA is a bar pinned to the bottom of the
   * one column, and there is no second column to put anything in. The rail markup is the same element at
   * every width — it is the layout that changes — so the phone keeps the button it had.
   */
  it('is unchanged: the one column, with the way in at the foot of it', async () => {
    serve();
    renderWithApi(api.call, <PublicPassport slug="techedge-ng" />);
    const start = await screen.findByRole('link', { name: 'Start a Trade with TechEdge NG' });
    expect(start.getAttribute('href')).toBe('/trade/new?with=techedge-ng');
    expect(screen.getByText('From recent buyers')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Report or block' })).toBeDefined();
  });
});
