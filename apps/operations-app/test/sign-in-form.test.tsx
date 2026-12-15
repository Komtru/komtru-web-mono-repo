// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignInForm } from '../src/components/SignInForm';
import { expectNoAxeViolations } from './axe';

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const totp = { id: '0190b0a0-0000-7000-8000-000000000001', type: 'TOTP', hint: null, isDefault: true };
const sms = { id: '0190b0a0-0000-7000-8000-000000000002', type: 'SMS_OTP', hint: null, isDefault: false };
const challenge = (factors: unknown[] = [totp]) => ({
  mfaRequired: true,
  mfaToken: 'cid.secret',
  expiresAt: 4_000_000_000_000,
  factors,
});

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const enterPassword = async () => {
  type('Email, phone or username', 'amina@komtru.com');
  type('Password', 'correct horse');
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByLabelText('6-digit code');
};

describe('SignInForm', () => {
  it('asks for a password first, with no way to reach the console from it', async () => {
    const { container } = render(<SignInForm />);
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeDefined();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Continue' }).disabled).toBe(true);
    await expectNoAxeViolations(container);
  });

  it('moves to the second factor once the password buys a challenge, and forgets the password', async () => {
    fetchMock.mockResolvedValueOnce(json(challenge()));
    const { container } = render(<SignInForm />);
    await enterPassword();
    expect(screen.getByRole('heading', { name: 'Two-step sign-in' })).toBeDefined();
    expect(screen.getByText('Enter the code from your authenticator app.')).toBeDefined();
    expect(container.querySelector('input[type="password"]')).toBeNull();
    await expectNoAxeViolations(container);
  });

  it('goes to the page the person was after once the code is right', async () => {
    fetchMock.mockResolvedValueOnce(json(challenge()));
    fetchMock.mockResolvedValueOnce(
      json({ accessToken: 'at', scope: 'STAFF', expiresIn: 600, expiresAt: 1 }),
    );
    render(<SignInForm next="/disputes" />);
    await enterPassword();
    type('6-digit code', '123456');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/disputes'));
    expect(JSON.parse(fetchMock.mock.calls[1]![1]!.body as string) as unknown).toMatchObject({
      mfaToken: 'cid.secret',
      factorId: totp.id,
      code: '123456',
    });
  });

  it('will not follow a next that leaves the host', async () => {
    fetchMock.mockResolvedValueOnce(json(challenge()));
    fetchMock.mockResolvedValueOnce(json({ accessToken: 'at' }));
    render(<SignInForm next="//evil.com" />);
    await enterPassword();
    type('6-digit code', '123456');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/queue'));
  });

  it('says how many tries are left on a wrong code and clears the field', async () => {
    fetchMock.mockResolvedValueOnce(json(challenge()));
    fetchMock.mockResolvedValueOnce(json({ code: 'INVALID_CREDENTIALS', attemptsRemaining: 2 }, 401));
    render(<SignInForm />);
    await enterPassword();
    type('6-digit code', '000000');
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('That code did not work. 2 attempts left.')).toBeDefined();
    expect(screen.getByLabelText<HTMLInputElement>('6-digit code').value).toBe('');
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('shows one message for a wrong password and stays on the first step', async () => {
    fetchMock.mockResolvedValueOnce(json({ code: 'INVALID_CREDENTIALS' }, 401));
    render(<SignInForm />);
    type('Email, phone or username', 'amina@komtru.com');
    type('Password', 'nope');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('That sign-in did not match. Check it and try again.')).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeDefined();
  });

  it('sends a code for an SMS factor and lets the person switch factors', async () => {
    fetchMock.mockResolvedValueOnce(
      json(
        challenge([
          { ...sms, isDefault: true },
          { ...totp, isDefault: false },
        ]),
      ),
    );
    fetchMock.mockResolvedValueOnce(
      json({ kind: 'CODE', challengeId: null, maskedDestination: '+23480•••5567', delivered: true }),
    );
    render(<SignInForm />);
    await enterPassword();
    expect(await screen.findByText('We sent a code to +23480•••5567.')).toBeDefined();
    expect(fetchMock.mock.calls[1]![0]).toBe('/api/auth/mfa-challenge');
    fireEvent.click(screen.getByRole('button', { name: 'Use authenticator app instead' }));
    expect(await screen.findByText('Enter the code from your authenticator app.')).toBeDefined();
  });

  it('starts over from the second step', async () => {
    fetchMock.mockResolvedValueOnce(json(challenge()));
    render(<SignInForm />);
    await enterPassword();
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeDefined();
  });

  it('says so when a different kind of account was turned away', () => {
    render(<SignInForm wrongScope />);
    expect(screen.getByText(/not a team account/)).toBeDefined();
  });

  // Owner ruling, 2026-12-15. The platform refuses a staff sign-in from an admin who has not
  // finished setting up, in the same words as a wrong password — so this screen, and not an
  // emailed link, is where they finish.
  describe('an admin who has not finished setting up', () => {
    const id = (n: number) => `0190b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;

    let sent: { path: string; body: unknown }[];

    /** `/api/auth/login` refuses; everything after it is the consumer-scope fallback. */
    const routed = (extra: Record<string, () => Response> = {}) => {
      sent = [];
      vi.stubEnv('NEXT_PUBLIC_KOMTRU_APP_URL', 'https://ops.komtru.com');
      vi.stubEnv('NEXT_PUBLIC_KOMTRU_API_URL', 'https://api.komtru.com/v1');
      const routes: Record<string, () => Response> = {
        'POST /api/auth/login': () => json({ code: 'UNAUTHENTICATED' }, 401),
        'POST /api/invitation/sign-in': () => json({ accessToken: 'consumer-at' }),
        'POST /api/invitation/release': () => json({ ok: true }),
        'GET /v1/me/staff-invitations': () =>
          json({
            items: [
              {
                id: id(7),
                roleCode: 'KYC_ANALYST',
                status: 'CLAIMED',
                expiresAt: '2026-12-20T09:00:00.000Z',
              },
            ],
            page: 1,
            limit: 20,
            total: 1,
          }),
        'GET /v1/me/mfa/factors': () => json({ items: [], page: 1, limit: 50, total: 0 }),
        'POST /v1/me/mfa/totp/enroll': () =>
          json({ factorId: id(3), secret: 'JBSWY3DPEHPK3PXP', otpauthUri: 'otpauth://totp/Komtru' }),
        ...extra,
      };
      fetchMock.mockImplementation((input, init) => {
        const url = new URL(String(input), 'https://ops.komtru.com');
        sent.push({
          path: url.pathname,
          body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
        });
        const route = routes[`${init?.method ?? 'GET'} ${url.pathname}`];
        return Promise.resolve(route === undefined ? json({ title: 'Not found' }, 404) : route());
      });
    };

    const paths = (): string[] => sent.map((call) => call.path);

    const signIn = () => {
      type('Email, phone or username', 'amina@komtru.com');
      type('Password', 'correct horse');
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    };

    it('puts them on the step they stopped at instead of turning them away', async () => {
      routed();
      const { container } = render(<SignInForm />);
      signIn();

      expect(await screen.findByRole('heading', { name: 'Secure your account' })).toBeDefined();
      expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeDefined();
      // No emailed link was needed, and the password is not left on the screen.
      expect(container.querySelector('input[type="password"]')).toBeNull();
      await expectNoAxeViolations(container);
    });

    it('accepts an invitation never opened, with no token in the body', async () => {
      routed({
        'GET /v1/me/staff-invitations': () =>
          json({
            items: [
              {
                id: id(7),
                roleCode: 'KYC_ANALYST',
                status: 'PENDING',
                expiresAt: '2026-12-20T09:00:00.000Z',
              },
            ],
            page: 1,
            limit: 20,
            total: 1,
          }),
        'POST /v1/me/staff-invitations/start': () =>
          json({ challengeId: id(1), expiresAt: '2026-12-16T09:00:00.000Z' }),
      });
      render(<SignInForm />);
      signIn();

      expect(await screen.findByLabelText('6-digit code')).toBeDefined();
      // The emailed token is what this person never had. The platform finds the invitation by the
      // address their own session proves.
      expect(sent.find((call) => call.path.endsWith('/staff-invitations/start'))?.body).toEqual({});
    });

    it('tells a consumer with the right password exactly what a wrong password hears', async () => {
      routed({ 'GET /v1/me/staff-invitations': () => json({ items: [], page: 1, limit: 20, total: 0 }) });
      render(<SignInForm />);
      signIn();

      expect(await screen.findByText('That sign-in did not match. Check it and try again.')).toBeDefined();
      expect(screen.getByRole('heading', { name: 'Sign in' })).toBeDefined();
      // The consumer session opened to ask the question does not outlive it.
      expect(paths()).toContain('/api/invitation/release');
    });

    it('does not go looking when the refusal was not a 401', async () => {
      routed({ 'POST /api/auth/login': () => json({ code: 'RATE_LIMITED' }, 429) });
      render(<SignInForm />);
      signIn();

      expect(await screen.findByText('Too many attempts. Wait a minute and try again.')).toBeDefined();
      expect(paths()).not.toContain('/api/invitation/sign-in');
    });
  });
});
