// @vitest-environment jsdom
// F-016 (I2): the profile's Listings, Reviews and About.
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PassportTabs } from '../src/passport/PassportTabs';
import { tabOf } from '../src/passport/tabs';
import { expectNoAxeViolations } from './axe';
import { newcomer, passport, rating } from './support/passport';
import { answerWith, callsTo, page, renderWithApi, type CallFn } from './support/trade';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

const serve = (given: Record<string, unknown> = {}) =>
  answerWith(api.call, {
    'GET /passports/:slug': passport(),
    'GET /passports/:slug/ratings': page([rating(1), rating(2, { stars: 4, comment: null })]),
    ...given,
  });

describe('the seller profile tabs (I2)', () => {
  it('reads the tab from the address and defaults to Listings', () => {
    expect(tabOf(undefined)).toBe('listings');
    expect(tabOf('reviews')).toBe('reviews');
    expect(tabOf('about')).toBe('about');
    expect(tabOf(['about', 'x'])).toBe('listings');
    expect(tabOf('anything')).toBe('listings');
  });

  it('marks the current tab and counts the reviews in its name', async () => {
    serve();
    const { container } = renderWithApi(api.call, <PassportTabs slug="techedge-ng" tab="listings" />);
    const current = await screen.findByRole('link', { name: 'Listings' });
    expect(current.getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Reviews (120)' }).getAttribute('href')).toBe(
      '/passport/techedge-ng/listings?tab=reviews',
    );
    await expectNoAxeViolations(container, ['heading-order']);
  });

  /* Listings are a storefront this release does not have: the tab says so, and offers what does exist. */
  it('says plainly that there are no listings to browse, and offers a Trade instead', async () => {
    serve();
    renderWithApi(api.call, <PassportTabs slug="techedge-ng" tab="listings" />);
    expect(await screen.findByText('No listings to browse yet')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Start a Trade with TechEdge NG' })).toBeDefined();
  });

  it('shows the reviews with their average, and a reply under the one that has it', async () => {
    serve({
      'GET /passports/:slug/ratings': page([
        rating(1, { response: { body: 'Thank you Bola', createdAt: '2026-11-27T10:00:00.000Z' } }),
        rating(2, { stars: 4, comment: null }),
      ]),
    });
    renderWithApi(api.call, <PassportTabs slug="techedge-ng" tab="reviews" />);
    expect(await screen.findByText('Thank you Bola')).toBeDefined();
    expect(screen.getByText('4.8')).toBeDefined();
    expect(screen.getAllByRole('img', { name: /out of 5 stars/ })).toHaveLength(2);
  });

  it('asks for the next page of reviews when there is one', async () => {
    let calls = 0;
    serve({
      'GET /passports/:slug/ratings': () => {
        calls += 1;
        return calls === 1
          ? { items: [rating(1)], nextCursor: 'next' }
          : { items: [rating(2, { comment: 'Second page' })], nextCursor: null };
      },
    });
    renderWithApi(api.call, <PassportTabs slug="techedge-ng" tab="reviews" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Show more reviews' }));
    expect(await screen.findByText(/Second page/)).toBeDefined();
    expect(callsTo(api.call, 'GET', '/passports/:slug/ratings')[1]?.query).toMatchObject({ cursor: 'next' });
  });

  it('says there are no reviews yet, instead of drawing an empty list', async () => {
    serve({ 'GET /passports/:slug': newcomer(), 'GET /passports/:slug/ratings': page([]) });
    renderWithApi(api.call, <PassportTabs slug="ada" tab="reviews" />);
    expect(await screen.findByText('No reviews yet')).toBeDefined();
  });

  it('explains the behaviour score on About, and what it starts at', async () => {
    serve();
    renderWithApi(api.call, <PassportTabs slug="techedge-ng" tab="about" />);
    expect(await screen.findByText(/out of 100/)).toBeDefined();
    expect(screen.getByText(/It starts at 50/)).toBeDefined();
    expect(screen.getByText('Verified Business')).toBeDefined();
  });
});
