// @vitest-environment jsdom
// F-016's missing half: claiming and changing the handle a Trust Passport URL is built from.
//
// What these prove, in the order the feature needs them:
//   * an account with no handle is offered one, and told why it matters — this is the state every
//     account on staging was stuck in, which is why no passport could be opened by anyone;
//   * the platform decides whether a handle may be had, and its refusal is said in its own terms;
//   * a handle cannot be claimed while the box and the answer disagree, so an "available" read of
//     a handle someone has since typed past cannot be submitted;
//   * §6.4's change needs a reason, and the platform's rule — not the screen's guess — is what
//     refuses when it refuses.
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HandleScreen } from '../src/account/handle/HandleScreen';
import { availabilityWords, handleProblem } from '../src/account/handle/words';
import { expectNoAxeViolations } from './axe';
import { me, paged, problem } from './support/account';
import { SHELL_RULES, answerWith, callsTo, renderWithApi, type CallFn } from './support/trade';

const api = vi.hoisted(() => ({ call: vi.fn<CallFn>() }));

beforeEach(() => {
  api.call.mockReset();
});
afterEach(cleanup);

/** `support/account`'s `problem` takes the detail in `extra`; the detail is what this screen shows. */
const refusal = (code: string, detail?: string, status = 409) =>
  problem(code, status, detail === undefined ? {} : { detail });

const free = (username: string) => ({ username, available: true, suggestions: [] });
const taken = (username: string, suggestions: string[] = []) => ({
  username,
  available: false,
  reason: 'TAKEN' as const,
  suggestions,
});

/** The whole claim journey: no handle, type one, the platform says it is free, claim it. */
const serveClaim = (availability: unknown, claimed = 'bolao') =>
  answerWith(api.call, {
    'GET /me': me({}, { username: null }),
    'GET /usernames/availability': availability,
    'POST /me/username': { username: claimed },
    'GET /me/username/history': paged([]),
  });

describe('Your handle — claiming the first one (F-016)', () => {
  it('tells an account with no handle what it is missing, and claims one the platform says is free', async () => {
    serveClaim(free('bolao'));
    const { container } = renderWithApi(api.call, <HandleScreen />);

    // Awaited on the BANNER, not the heading: the heading is drawn by the loading state too, so
    // asserting it first would pass against a skeleton.
    expect(await screen.findByText(/nobody can open your passport/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Your Handle' })).toBeTruthy();
    await expectNoAxeViolations(container, SHELL_RULES);

    // Nothing may be claimed before the platform has answered about what is in the box.
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Claim this handle' }).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Choose your handle'), { target: { value: 'bolao' } });
    expect(await screen.findByText('@bolao is free.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Claim this handle' }));
    expect(await screen.findByText('@bolao is yours')).toBeTruthy();
    expect(callsTo(api.call, 'POST', '/me/username')[0]).toMatchObject({ body: { username: 'bolao' } });
  });

  /**
   * The regression F-016's own local walk found: claiming invalidates `GET /me`, `username` stops
   * being null, and `HandleScreen` swaps `Claim` for `Change`. With the confirmation's state inside
   * `Claim`, that swap unmounted it and somebody who had just claimed a handle was shown the
   * ordinary "this is your handle" screen instead. The fixture has to CHANGE after the claim, the
   * way the server does, or the swap never happens and the test proves nothing.
   */
  it('still confirms the claim when the read it invalidates comes back with the handle set', async () => {
    let claimed = false;
    answerWith(api.call, {
      'GET /me': () => (claimed ? me({}, { username: 'bolao' }) : me({}, { username: null })),
      'GET /usernames/availability': free('bolao'),
      'POST /me/username': () => {
        claimed = true;
        return { username: 'bolao' };
      },
      'GET /me/username/history': paged([]),
    });
    renderWithApi(api.call, <HandleScreen />);
    fireEvent.change(await screen.findByLabelText('Choose your handle'), { target: { value: 'bolao' } });
    await screen.findByText('@bolao is free.');
    fireEvent.click(screen.getByRole('button', { name: 'Claim this handle' }));

    expect(await screen.findByText('@bolao is yours')).toBeTruthy();
    // And it STAYS: the refetch the claim triggered lands after it and must not replace it.
    await waitFor(() => {
      expect(callsTo(api.call, 'GET', '/me').length).toBeGreaterThan(1);
    });
    expect(screen.getByText('@bolao is yours')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Change my handle' })).toBeNull();
  });

  it('shows the passport URL the claim just created, which is the whole point of having one', async () => {
    serveClaim(free('bolao'));
    renderWithApi(api.call, <HandleScreen />);
    fireEvent.change(await screen.findByLabelText('Choose your handle'), { target: { value: 'bolao' } });
    await screen.findByText('@bolao is free.');
    fireEvent.click(screen.getByRole('button', { name: 'Claim this handle' }));

    expect(await screen.findByText('Your Trust Passport')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open it' }).getAttribute('href')).toContain('bolao');
  });

  it('says why a handle cannot be had, offers what is free instead, and will not claim it', async () => {
    serveClaim(taken('bolao', ['bola.o', 'bolao1']));
    renderWithApi(api.call, <HandleScreen />);
    fireEvent.change(await screen.findByLabelText('Choose your handle'), { target: { value: 'bolao' } });

    expect(await screen.findByText('That handle is already in use.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Claim this handle' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: '@bola.o' })).toBeTruthy();

    // A suggestion is a handle to try, not a handle that has been claimed.
    fireEvent.click(screen.getByRole('button', { name: '@bola.o' }));
    expect(screen.getByLabelText<HTMLInputElement>('Choose your handle').value).toBe('bola.o');
    expect(callsTo(api.call, 'POST', '/me/username')).toHaveLength(0);
  });

  it('never claims a handle the answer on screen is not about', async () => {
    // The platform answered about `bolao`; the box has since moved on. Claiming here would send a
    // handle nobody checked, on the strength of a tick drawn for a different one.
    serveClaim(free('bolao'));
    renderWithApi(api.call, <HandleScreen />);
    const field = await screen.findByLabelText('Choose your handle');
    fireEvent.change(field, { target: { value: 'bolao' } });
    await screen.findByText('@bolao is free.');

    fireEvent.change(field, { target: { value: 'bolaoo' } });
    await waitFor(() => {
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Claim this handle' }).disabled).toBe(
        true,
      );
    });
  });

  it('says the platform’s own sentence when the claim is refused', async () => {
    answerWith(api.call, {
      'GET /me': me({}, { username: null }),
      'GET /usernames/availability': free('bolao'),
      'POST /me/username': refusal('CONFLICT', 'That handle is already in use.'),
      'GET /me/username/history': paged([]),
    });
    renderWithApi(api.call, <HandleScreen />);
    fireEvent.change(await screen.findByLabelText('Choose your handle'), { target: { value: 'bolao' } });
    await screen.findByText('@bolao is free.');
    fireEvent.click(screen.getByRole('button', { name: 'Claim this handle' }));

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'That handle is already in use.');
  });
});

describe('Your handle — changing one (§6.4)', () => {
  const serveChange = (over: Record<string, unknown> = {}) =>
    answerWith(api.call, {
      'GET /me': me({}, { username: 'amaka' }),
      'GET /usernames/availability': free('amakab'),
      'PATCH /me/username': { username: 'amakab', previous: 'amaka' },
      'GET /me/username/history': paged([]),
      ...over,
    });

  it('shows the handle and its passport, and states §6.4 before offering the change', async () => {
    serveChange();
    const { container } = renderWithApi(api.call, <HandleScreen />);
    expect(await screen.findByText('@amaka')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open it' }).getAttribute('href')).toContain('amaka');
    await expectNoAxeViolations(container, SHELL_RULES);

    fireEvent.click(screen.getByRole('button', { name: 'Change my handle' }));
    expect(screen.getByText(/once every 30 days, and three times in all/)).toBeTruthy();
  });

  it('will not send a change without the reason the platform requires', async () => {
    serveChange();
    renderWithApi(api.call, <HandleScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change my handle' }));
    fireEvent.change(screen.getByLabelText('New handle'), { target: { value: 'amakab' } });
    await screen.findByText('@amakab is free.');

    const submit = () => screen.getAllByRole<HTMLButtonElement>('button', { name: 'Change my handle' })[0];
    expect(submit()?.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Why are you changing it?'), {
      target: { value: 'Rebranding my shop' },
    });
    await waitFor(() => {
      expect(submit()?.disabled).toBe(false);
    });
    fireEvent.click(submit()!);

    expect(await screen.findByText('@amakab is yours')).toBeTruthy();
    expect(callsTo(api.call, 'PATCH', '/me/username')[0]).toMatchObject({
      body: { username: 'amakab', reason: 'Rebranding my shop' },
    });
  });

  it('says which of §6.4’s rules refused, in the platform’s words and not the screen’s guess', async () => {
    serveChange({
      'PATCH /me/username': refusal('CONFLICT', 'A handle can be changed once every 30 days.'),
    });
    renderWithApi(api.call, <HandleScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change my handle' }));
    fireEvent.change(screen.getByLabelText('New handle'), { target: { value: 'amakab' } });
    await screen.findByText('@amakab is free.');
    fireEvent.change(screen.getByLabelText('Why are you changing it?'), { target: { value: 'Rebrand' } });

    const submit = () => screen.getAllByRole<HTMLButtonElement>('button', { name: 'Change my handle' })[0];
    await waitFor(() => {
      expect(submit()?.disabled).toBe(false);
    });
    fireEvent.click(submit()!);

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'A handle can be changed once every 30 days.',
    );
  });
});

describe('how the handle screen words what the platform said', () => {
  it('names the format rule that fired rather than saying the handle is wrong', () => {
    expect(
      availabilityWords({
        username: 'ab',
        available: false,
        reason: 'INVALID',
        problem: 'TOO_SHORT',
        suggestions: [],
      }),
    ).toBe('A handle is at least 3 characters.');
    expect(
      availabilityWords({
        username: 'a__b',
        available: false,
        reason: 'INVALID',
        problem: 'INVALID_FORMAT',
        suggestions: [],
      }),
    ).toContain('only between them');
  });

  it('distinguishes taken from too close to taken, because they need different answers', () => {
    expect(availabilityWords(taken('bolao'))).toBe('That handle is already in use.');
    expect(
      availabilityWords({ username: 'bola0', available: false, reason: 'CONFUSABLE', suggestions: [] }),
    ).toBe('That handle is too close to one already in use.');
  });

  /**
   * The trap this function exists to avoid. `problemMessage` answers a bare CONFLICT with "The terms
   * changed while you were looking", which is a sentence about a trade's terms and would be nonsense
   * under a handle field — so this screen must not use it.
   */
  it('shows the platform’s sentence on a conflict, never the trade-terms one', () => {
    expect(
      handleProblem(
        refusal('CONFLICT', 'You cannot change your handle while a trade is still in progress.'),
        'fallback',
      ),
    ).toBe('You cannot change your handle while a trade is still in progress.');
    expect(handleProblem(refusal('CONFLICT'), 'fallback')).toBe('fallback');
    expect(handleProblem(refusal('RATE_LIMITED', 'whatever', 429), 'fallback')).toBe(
      'Too many tries. Wait a minute and try again.',
    );
  });
});
