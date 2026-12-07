// @vitest-environment jsdom
// NP1 (F-046): what Komtru may tell you, and how.
//
// The route pair has existed since M11 §4.4 and nothing on any device called it, so every account
// has run on the defaults. What these prove, in the order the feature needs them:
//   * the matrix arrives WHOLE — it paginates, and a settings screen that showed page one would be
//     hiding settings rather than shortening a list;
//   * a save sends only the pairs that moved, so one tab cannot undo another tab's change;
//   * the confirmation survives the invalidation its own save triggers — the bug F-038 and F-016
//     both shipped;
//   * the platform's refusal is said in the platform's words, which for a SECURITY opt-out is the
//     only sentence that explains itself;
//   * nothing is invented: SECURITY and IN_APP are absent because the server never sends them, and
//     the screen draws what it is given.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationsScreen } from '../src/account/notifications/NotificationsScreen';
import { preferencesProblem } from '../src/account/notifications/words';
import { expectNoAxeViolations } from './axe';
import { problem } from './support/account';
import { SHELL_RULES, answerWith, callsTo, renderWithApi, type CallFn } from './support/trade';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));

beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

type Pref = { category: string; channel: string; optedIn: boolean };

const pref = (category: string, channel: string, optedIn = true): Pref => ({ category, channel, optedIn });

const page = (items: Pref[], nextCursor: string | null = null) => ({ items, nextCursor });

/** The smallest matrix that still has two categories and two channels to tell apart. */
const MATRIX: Pref[] = [
  pref('TRADE', 'PUSH'),
  pref('TRADE', 'EMAIL'),
  pref('MARKETING', 'PUSH'),
  pref('MARKETING', 'EMAIL', false),
];

const serve = (prefs: Pref[] = MATRIX, updated = 1) =>
  answerWith(api.call, {
    'GET /notification-preferences': page(prefs),
    'PUT /notification-preferences': { updated },
  });

describe('Notifications — the preferences matrix (F-046, NP1)', () => {
  it('draws every pair the platform sent, grouped by category, and says security cannot be turned off', async () => {
    serve();
    const { container } = renderWithApi(api.call, <NotificationsScreen />);

    expect(await screen.findByText('Trades')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Notifications' })).toBeTruthy();
    expect(screen.getByText('News from Komtru')).toBeTruthy();
    await expectNoAxeViolations(container, SHELL_RULES);

    // The prose, not a locked switch: a toggle that cannot move invites "why not?" and answers it
    // with nothing. M11 D2 makes a security message bypass preferences entirely.
    expect(screen.getByText(/always sent, on every channel we have, and cannot be turned off/)).toBeTruthy();

    // Four switches for four pairs, each named for a screen reader out of its row.
    expect(screen.getByLabelText('Push for Trades')).toBeTruthy();
    expect(screen.getByLabelText('Email for News from Komtru')).toBeTruthy();
    // Nothing invented: the server sent no SMS row, so no SMS row is drawn.
    expect(screen.queryByLabelText('SMS for Trades')).toBeNull();

    // And the one the platform says is off is drawn off, not defaulted on.
    expect(
      screen.getByRole('switch', { name: 'Email for News from Komtru' }).getAttribute('aria-checked'),
    ).toBe('false');
    expect(screen.getByRole('switch', { name: 'Push for Trades' }).getAttribute('aria-checked')).toBe('true');
  });

  it('fetches the matrix to the end rather than showing a half of it', async () => {
    // Two pages: a settings screen that stopped at the cursor would silently hide the second.
    api.call.mockImplementation((endpoint, input) => {
      if (endpoint.path !== '/notification-preferences' || endpoint.method !== 'get') {
        throw new Error(`unexpected ${endpoint.method} ${endpoint.path}`);
      }
      const cursor = (input?.query as { cursor?: string } | undefined)?.cursor;
      return Promise.resolve(
        cursor === undefined
          ? page([pref('TRADE', 'PUSH')], 'TRADE|PUSH')
          : page([pref('MARKETING', 'EMAIL')]),
      );
    });
    renderWithApi(api.call, <NotificationsScreen />);

    expect(await screen.findByLabelText('Push for Trades')).toBeTruthy();
    expect(screen.getByLabelText('Email for News from Komtru')).toBeTruthy();
    expect(callsTo(api.call, 'GET', '/notification-preferences')).toHaveLength(2);
  });

  it('sends only the pairs that moved, and nothing at all until one has', async () => {
    serve();
    renderWithApi(api.call, <NotificationsScreen />);

    const save = await screen.findByRole<HTMLButtonElement>('button', { name: 'Save changes' });
    expect(save.disabled).toBe(true);

    fireEvent.click(screen.getByLabelText('Push for Trades'));
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save changes' }).disabled).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(callsTo(api.call, 'PUT', '/notification-preferences')).toHaveLength(1);
    });
    // One pair, not the whole matrix: the three untouched settings are left alone, so a save here
    // cannot overwrite a change made in another tab.
    expect(callsTo(api.call, 'PUT', '/notification-preferences')[0]).toMatchObject({
      body: { preferences: [{ category: 'TRADE', channel: 'PUSH', optedIn: false }] },
    });
  });

  it('nothing is sent when a switch is moved and moved back', async () => {
    serve();
    renderWithApi(api.call, <NotificationsScreen />);

    const push = await screen.findByLabelText('Push for Trades');
    fireEvent.click(push);
    fireEvent.click(screen.getByLabelText('Push for Trades'));

    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save changes' }).disabled).toBe(true);
    });
    expect(callsTo(api.call, 'PUT', '/notification-preferences')).toHaveLength(0);
  });

  it('confirms the save, and the confirmation survives the refetch the save itself triggers', async () => {
    serve();
    renderWithApi(api.call, <NotificationsScreen />);

    fireEvent.click(await screen.findByLabelText('Push for Trades'));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    // This is the assertion F-038's walk and F-016's walk were both written for: saving invalidates
    // the read this screen branches on, and a flag held below that branch is unmounted before
    // anybody reads it. It must still be here after the refetch has settled.
    expect(await screen.findByText('Saved')).toBeTruthy();
    await waitFor(() => {
      expect(callsTo(api.call, 'GET', '/notification-preferences').length).toBeGreaterThan(1);
    });
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('says what the platform said when it refuses, rather than a guess of its own', async () => {
    answerWith(api.call, {
      'GET /notification-preferences': page(MATRIX),
      'PUT /notification-preferences': problem('VALIDATION_FAILED', 422, {
        detail: 'OTPs and account-security alerts are always delivered (M11 D2).',
      }),
    });
    renderWithApi(api.call, <NotificationsScreen />);

    fireEvent.click(await screen.findByLabelText('Push for Trades'));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText(/always delivered \(M11 D2\)/)).toBeTruthy();
    // And the choice is still on the screen, so the person can try again rather than retype it.
    expect(screen.getByRole('switch', { name: 'Push for Trades' }).getAttribute('aria-checked')).toBe(
      'false',
    );
  });

  it('offers a way back when the matrix itself will not load', async () => {
    answerWith(api.call, { 'GET /notification-preferences': problem('INTERNAL', 500) });
    renderWithApi(api.call, <NotificationsScreen />);

    expect(await screen.findByText('Couldn’t open your notification settings')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(callsTo(api.call, 'GET', '/notification-preferences').length).toBeGreaterThan(1);
    });
  });
});

describe('preferencesProblem', () => {
  it('prefers the platform’s own sentence, because only it knows which rule fired', () => {
    expect(
      preferencesProblem(problem('VALIDATION_FAILED', 422, { detail: 'Security is always on.' }), 'fallback'),
    ).toBe('Security is always on.');
  });

  it('says what to do about the two it can answer better than the platform', () => {
    expect(preferencesProblem(problem('RATE_LIMITED', 429), 'fallback')).toMatch(/Wait a minute/);
    expect(preferencesProblem(problem('SESSION_REVOKED', 401), 'fallback')).toBe(
      'Sign in again to carry on.',
    );
  });

  it('falls back when the error is not the platform speaking', () => {
    expect(preferencesProblem(new Error('boom'), 'fallback')).toBe('fallback');
  });
});
