// @vitest-environment jsdom
// F-016 (Customer-6): My Trust Passport.
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MyPassport } from '../src/passport/MyPassport';
import { expectNoAxeViolations } from './axe';
import { newcomer, passport, rating } from './support/passport';
import { answerWith, page, renderWithApi, type CallFn } from './support/trade';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));
const writeText = vi.fn(() => Promise.resolve());
beforeEach(() => {
  api.call.mockReset();
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(cleanup);

const serve = (given: Record<string, unknown> = {}) =>
  answerWith(api.call, {
    'GET /me/passport': passport({ displayName: 'Amaka Balogun', kind: 'MEMBER', merchant: null }),
    'GET /me/passport/ratings': page([rating(1)]),
    ...given,
  });

describe('My Trust Passport (Customer-6)', () => {
  it('shows your own record and the reviews you have received', async () => {
    serve();
    const { container } = renderWithApi(api.call, <MyPassport />);
    expect(await screen.findByRole('heading', { name: 'Amaka Balogun' })).toBeDefined();
    expect(screen.getByRole('heading', { level: 1, name: 'My Trust Passport' })).toBeDefined();
    expect(await screen.findByText(/Item matched the listing exactly/)).toBeDefined();
    await expectNoAxeViolations(container);
  });

  it('copies the link you would send', async () => {
    serve();
    renderWithApi(api.call, <MyPassport />);
    fireEvent.click(await screen.findByRole('button', { name: 'Share your Trust Passport' }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/passport/techedge-ng'));
    expect(await screen.findByRole('button', { name: 'Link copied' })).toBeDefined();
  });

  /* No username, no link: the screen says what to do instead of drawing a button with nothing to share. */
  it('does not offer to share a link you do not have yet', async () => {
    serve({ 'GET /me/passport': newcomer({ slug: null, username: null }) });
    renderWithApi(api.call, <MyPassport />);
    expect(await screen.findByText(/Choose a username/)).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Share your Trust Passport' })).toBeNull();
  });

  it('says so when there are no reviews yet', async () => {
    serve({ 'GET /me/passport/ratings': page([]) });
    renderWithApi(api.call, <MyPassport />);
    expect(await screen.findByText(/No reviews yet/)).toBeDefined();
  });

  it('offers a retry when the passport could not be read', async () => {
    serve({ 'GET /me/passport': new Error('down') });
    renderWithApi(api.call, <MyPassport />);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeDefined();
  });
});
