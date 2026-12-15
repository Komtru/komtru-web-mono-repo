'use client';

import {
  acceptStaffInvitation,
  activateTotp,
  createApiClient,
  createTokenStore,
  enrolTotp,
  listFactors,
  listMyStaffInvitations,
  startStaffAcceptance,
  type ApiClient,
} from '@komtru/api-client';
import { publicEnv, readAppConfig } from '@komtru/app-kit';
import { Banner, Button, TextField } from '@komtru/ui-kit';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { appSpec } from '../app-config';
import {
  invitationCode,
  invitationLogin,
  releaseInvitationSession,
  type InvitationLoginResult,
} from '../auth/invitation';
import {
  defaultFactor,
  needsSend,
  sendCode,
  usableFactors,
  type Challenge,
  type Factor,
} from '../auth/sign-in';
import { isTerminalAcceptError, messageForError, stepLabel, stepsFor } from '../auth/welcome';
import { OnboardingTimeline } from './OnboardingTimeline';

type Phase =
  | { name: 'sign-in' }
  /** A session the caller opened for us; the first thing this flow does is find out what is left. */
  | { name: 'resuming' }
  | { name: 'second-factor'; challenge: Challenge; factor: Factor; sentTo: string | null }
  | { name: 'code'; challengeId: string }
  | { name: 'secure'; factorId: string; secret: string; otpauthUri: string }
  | { name: 'recovery'; codes: readonly string[] }
  /** `reused`: the account already had a second factor, so nothing was set up here. */
  | { name: 'done'; reused?: boolean };

const PENDING = Symbol('pending');

/** `#token=…`, read and then taken out of the address bar. */
function takeFragmentToken(): string | null {
  const found = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token');
  if (window.location.hash !== '') {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  }
  return found === null || found === '' ? null : found;
}

const OTHER_NAMES: Record<Factor['type'], string> = {
  TOTP: 'authenticator app',
  SMS_OTP: 'text message',
  EMAIL_OTP: 'email',
  PASSKEY: 'passkey',
  RECOVERY_CODE: 'recovery code',
};

const PANEL = 'rounded-md border border-solid border-border-hairline bg-surface-primary p-[20px]';

/**
 * OP-28, the new team member's first day, and the staff invitation acceptance that has no reference
 * screen of its own: the two live in one page because they happen in one sitting, signed in as the
 * same account.
 *
 * That account is a consumer one (T-038), so nothing here is a console session. The access token
 * comes from `/api/invitation/sign-in`, lives in this component's memory and dies with the tab. It
 * is what lets the invitee accept the invitation and set up the second factor that staff sign-in
 * will demand.
 */
export interface WelcomeFlowProps {
  /**
   * A consumer sign-in the caller already made — the console's own sign-in page, after the platform
   * refused a staff session because this person has not finished setting up. Given one, the flow
   * skips its own sign-in step and picks up at whatever is left to do.
   */
  begin?: Exclude<InvitationLoginResult, { kind: 'error' }> | undefined;
  /**
   * Called instead of showing a message when the signed-in account has no invitation outstanding.
   * `/sign-in` uses it to say exactly what a wrong password says: someone who is simply not staff
   * must not learn that their password was right from the shape of the refusal.
   */
  onNothingOutstanding?: (() => void) | undefined;
}

export function WelcomeFlow({ begin, onNothingOutstanding }: WelcomeFlowProps = {}): React.JSX.Element {
  // The invitation token is in the URL fragment (`#token=…`), which a browser never sends to a
  // server. It is read once, then removed from the address bar so it is not left in history, a
  // screenshot or a copied link. Server render and hydration see `PENDING`, so the first paint does
  // not claim there is no token.
  const [fragment] = useState(() => {
    let read: string | null | typeof PENDING = PENDING;
    return {
      subscribe: () => () => undefined,
      server: (): typeof PENDING => PENDING,
      snapshot: (): string | null | typeof PENDING => {
        if (read === PENDING) read = takeFragmentToken();
        return read;
      },
    };
  });
  const found = useSyncExternalStore(fragment.subscribe, fragment.snapshot, fragment.server);
  const ready = found !== PENDING;
  const token = found === PENDING || found === null ? undefined : found;

  const [phase, setPhase] = useState<Phase>(begin === undefined ? { name: 'sign-in' } : { name: 'resuming' });
  const [pendingApproval, setPendingApproval] = useState<string | null>(null);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const api = useRef<ApiClient | null>(null);
  const bearer = useRef<string | null>(null);

  /**
   * Ends the consumer session behind the bearer token and forgets it. The flow is the only thing
   * that needed the token, so it does not outlive the flow: after the second factor is on, or
   * when the invitation fails for good.
   */
  const release = (): void => {
    const held = bearer.current;
    bearer.current = null;
    api.current = null;
    if (held !== null) void releaseInvitationSession(held);
  };

  /**
   * Step one of acceptance: ask the platform to send the code to the invited address.
   *
   * The token is optional. With one, it names the invitation; without, the platform finds the live
   * invitation for this session's own verified address. Either way the address is what proves the
   * invitation is theirs, and the code that follows is what proves the address.
   */
  const startAcceptance = async (accessToken: string): Promise<void> => {
    bearer.current = accessToken;
    api.current = client(accessToken);
    const started = await api.current.call(startStaffAcceptance, {
      body: token === undefined ? {} : { token },
    });
    setPhase({ name: 'code', challengeId: started.challengeId });
  };

  /**
   * Coming back with no link, which since 2026-12-15 is the ordinary way in: an admin who was added
   * to the console signs in there and is put on whatever step is left. The session is the only
   * thing that says who this is — `GET /me/staff-invitations` answers for the signed-in account
   * alone — and it answers with both halves:
   *
   *   PENDING   invited, never accepted. Straight into acceptance, no token needed.
   *   CLAIMED   accepted, never secured. Back to the second factor they fell out of.
   *
   * Nothing outstanding means this account is not mid-onboarding. On `/sign-in` that has to read
   * exactly like a wrong password, which is what `onNothingOutstanding` is for.
   */
  const resume = async (accessToken: string): Promise<void> => {
    bearer.current = accessToken;
    api.current = client(accessToken);
    const mine = await api.current.call(listMyStaffInvitations, { query: {} });
    if (mine.items.some((item) => item.status === 'PENDING')) {
      await startAcceptance(accessToken);
      return;
    }
    if (!mine.items.some((item) => item.status === 'CLAIMED')) {
      release();
      if (onNothingOutstanding === undefined) {
        setMessage('There is nothing to finish on this account. Ask your team lead to invite you.');
      } else onNothingOutstanding();
      return;
    }
    await secureStep();
  };

  /**
   * The second step, reached from an acceptance just made or from a return visit: enrol a factor,
   * or stop when the account already has one.
   */
  const secureStep = async (): Promise<void> => {
    if (api.current === null) return;
    const held = await api.current.call(listFactors, { query: {} }).catch(() => undefined);
    if (held?.items.some((factor) => factor.type !== 'RECOVERY_CODE') === true) {
      release();
      setPhase({ name: 'done', reused: true });
      return;
    }
    const enrolled = await api.current.call(enrolTotp, {});
    setPhase({ name: 'secure', ...enrolled });
  };

  const presentFactor = async (challenge: Challenge, factor: Factor): Promise<void> => {
    setCode('');
    let sentTo: string | null = null;
    if (needsSend(factor)) {
      const sent = await sendCode(
        { mfaToken: challenge.mfaToken, factorId: factor.id },
        fetch,
        '/api/invitation/mfa-challenge',
      );
      if (sent.kind === 'sent') sentTo = sent.destination;
      else setMessage(sent.message);
    }
    setPhase({ name: 'second-factor', challenge, factor, sentTo });
  };

  const accepted = phase.name === 'secure' || phase.name === 'recovery' || phase.name === 'done';
  const secured = phase.name === 'recovery' || phase.name === 'done';
  const steps = stepsFor({ accepted, secured });

  const client = (accessToken: string): ApiClient => {
    const config = readAppConfig(appSpec, publicEnv());
    // No refresh: this token has no cookie behind it, so a 401 is the end of it.
    const tokens = createTokenStore({ refresh: () => Promise.resolve(null) });
    tokens.set({ accessToken, scope: 'CONSUMER' });
    return createApiClient({ baseUrl: config.apiUrl, tokens });
  };

  const guarded = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
    } catch (error) {
      setMessage(messageForError(error));
    } finally {
      setBusy(false);
    }
  };

  /**
   * What a consumer sign-in buys, whether this screen made it or the console's sign-in page handed
   * it over: a session goes to the next outstanding step, a challenge asks for the second factor
   * the account already has.
   */
  const afterLogin = async (result: Exclude<InvitationLoginResult, { kind: 'error' }>): Promise<void> => {
    setPassword('');
    if (result.kind === 'session') {
      await (token === undefined ? resume(result.accessToken) : startAcceptance(result.accessToken));
      return;
    }
    const first = defaultFactor(result.challenge.factors);
    if (first === undefined) {
      setMessage(
        'This account has no second factor this screen can use. Sign in through the Komtru app first.',
      );
      return;
    }
    await presentFactor(result.challenge, first);
  };

  // A handed-over sign-in is picked up once, on mount. `begun` survives the re-render that the
  // first `setPhase` causes, so a flow already under way is never restarted from the top.
  const begun = useRef(false);
  useEffect(() => {
    if (begin === undefined || begun.current) return;
    begun.current = true;
    void guarded(() => afterLogin(begin));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once for the session handed in
  }, [begin]);

  const signIn = (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    return guarded(async () => {
      const result = await invitationLogin({
        identifier: identifier.trim(),
        password,
        ...(token === undefined ? {} : { invitationToken: token }),
      });
      if (result.kind === 'error') {
        setMessage(result.message);
        return;
      }
      await afterLogin(result);
    });
  };

  const verifyFactor = (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    return guarded(async () => {
      if (phase.name !== 'second-factor') return;
      const result = await invitationCode({
        mfaToken: phase.challenge.mfaToken,
        factorId: phase.factor.id,
        code: code.trim(),
      });
      if (result.kind !== 'session') {
        setMessage(result.message);
        setCode('');
        return;
      }
      setCode('');
      await startAcceptance(result.accessToken);
    });
  };

  const accept = (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    return guarded(async () => {
      if (token === undefined || api.current === null || phase.name !== 'code') return;
      let result;
      try {
        result = await api.current.call(acceptStaffInvitation, {
          body: { token, challengeId: phase.challengeId, code: code.trim() },
        });
      } catch (error) {
        // A wrong code with tries left stays on this step. Anything else — an exhausted code, a used
        // or expired invitation, a lapsed sign-in — is the end of the line, so the session goes too.
        if (isTerminalAcceptError(error)) {
          release();
          setCode('');
          setPhase({ name: 'sign-in' });
        }
        throw error;
      }
      if (result.status === 'PENDING_APPROVAL') setPendingApproval(result.roleCode);
      setCode('');

      // Someone invited to the console is often already a Komtru user with two-step sign-in on.
      // Theirs is the factor staff sign-in will ask for, so setting up a second authenticator app
      // would be busywork. Recovery codes do not count, which is the platform's own rule
      // (`isSecondFactor`): ten printed codes are the way back in when the phone is gone.
      //
      // A lookup that fails falls through to enrolment. It is a convenience, not a gate, and the
      // platform is the one that decides whether a factor is good enough — the worst this costs is
      // an authenticator app the person did not need, against a dead end on their first day.
      await secureStep();
    });
  };

  const turnOn = (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    return guarded(async () => {
      if (api.current === null || phase.name !== 'secure') return;
      const result = await api.current.call(activateTotp, {
        body: { factorId: phase.factorId, code: code.trim() },
      });
      setCode('');
      // The second factor is on: nothing further needs the consumer session.
      release();
      setPhase(
        result.recoveryCodes === null ? { name: 'done' } : { name: 'recovery', codes: result.recoveryCodes },
      );
    });
  };

  return (
    <div className="grid gap-[16px] md:grid-cols-[250px_minmax(0,1fr)]">
      <OnboardingTimeline steps={steps} />

      <div className="min-w-0">
        <h1 className="m-0 font-display text-[24px] leading-[1.15] font-semibold tracking-[-.01em]">
          {phase.name === 'sign-in' || phase.name === 'code' || phase.name === 'resuming'
            ? 'Accept your invitation'
            : 'Secure your account'}
        </h1>
        <p className="mt-[4px] mb-[18px] max-w-[620px] text-[12.5px] leading-[1.5] text-slate">
          {stepLabel(steps)} · takes about 3 minutes.
        </p>

        {message !== null && <Banner tone="risk">{message}</Banner>}

        {phase.name === 'resuming' && message === null && (
          <p className={`${PANEL} m-0 text-[12.5px] leading-[1.6] text-slate`}>
            Checking what is left to finish…
          </p>
        )}

        {phase.name === 'sign-in' && ready && (
          <>
            <form onSubmit={(event) => void signIn(event)} noValidate className={PANEL}>
              <h2 className="m-0 mb-[8px] text-[14px] font-semibold">Sign in to confirm it is you</h2>
              <p className="m-0 mb-[14px] text-[12px] leading-[1.6] text-slate">
                Use the Komtru account that has the email address the invitation was sent to.
              </p>
              <TextField
                label="Email, phone or username"
                name="identifier"
                autoComplete="username"
                value={identifier}
                onChange={(event) => setIdentifier(event.target.value)}
              />
              <TextField
                label="Password"
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <Button type="submit" disabled={busy || identifier.trim() === '' || password === ''}>
                {busy ? 'Checking…' : 'Send me a code'}
              </Button>
            </form>
            {token === undefined && (
              <p className="m-0 mt-[10px] text-[12px] leading-[1.6] text-slate">
                Signing in is enough: the link in your invitation email is a shortcut, not a requirement. Use
                the account the invitation was sent to and we will pick up wherever you left off.
              </p>
            )}
          </>
        )}

        {phase.name === 'second-factor' && (
          <form onSubmit={(event) => void verifyFactor(event)} noValidate className={PANEL}>
            <h2 className="m-0 mb-[8px] text-[14px] font-semibold">Two-step sign-in</h2>
            <p className="m-0 mb-[14px] text-[12px] leading-[1.6] text-slate">
              {phase.factor.type === 'TOTP'
                ? 'This account already uses two-step sign-in. Enter the code from your authenticator app.'
                : phase.factor.type === 'RECOVERY_CODE'
                  ? 'Enter one of your recovery codes. Each works once.'
                  : phase.sentTo === null
                    ? 'We are sending you a code.'
                    : `We sent a code to ${phase.sentTo}.`}
            </p>
            <TextField
              label={phase.factor.type === 'RECOVERY_CODE' ? 'Recovery code' : '6-digit code'}
              name="code"
              mono={phase.factor.type !== 'RECOVERY_CODE'}
              inputMode={phase.factor.type === 'RECOVERY_CODE' ? 'text' : 'numeric'}
              autoComplete="one-time-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
            <Button type="submit" disabled={busy || code.trim() === ''}>
              {busy ? 'Checking…' : 'Continue'}
            </Button>
            <div className="mt-[14px] flex flex-wrap gap-[14px]">
              {usableFactors(phase.challenge.factors)
                .filter((other) => other.id !== phase.factor.id)
                .map((other) => (
                  <Button
                    key={other.id}
                    type="button"
                    variant="ghost"
                    onClick={() => void presentFactor(phase.challenge, other)}
                  >
                    Use {OTHER_NAMES[other.type]} instead
                  </Button>
                ))}
            </div>
          </form>
        )}

        {phase.name === 'code' && (
          <form onSubmit={(event) => void accept(event)} noValidate className={PANEL}>
            <h2 className="m-0 mb-[8px] text-[14px] font-semibold">Enter the code we sent</h2>
            <p className="m-0 mb-[14px] text-[12px] leading-[1.6] text-slate">
              We sent a 6-digit code to the email address on the invitation.
            </p>
            <TextField
              label="6-digit code"
              name="code"
              mono
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
            <Button type="submit" disabled={busy || !/^\d{6}$/.test(code.trim())}>
              {busy ? 'Checking…' : 'Accept invitation'}
            </Button>
          </form>
        )}

        {phase.name === 'secure' && (
          <div className="grid items-start gap-[16px] lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <form onSubmit={(event) => void turnOn(event)} noValidate className={PANEL}>
              <h2 className="m-0 mb-[8px] text-[14px] font-semibold">Two-step sign-in</h2>
              <p className="m-0 mb-[8px] text-[12.5px] leading-[1.5]">
                <b>1</b> Add this account to an authenticator app
              </p>
              <p className="m-0 mb-[4px] text-[11px] text-slate">Setup key</p>
              <code className="mb-[6px] block rounded-sm border border-solid border-border-hairline bg-surface-secondary p-[10px] font-mono text-[13px] tracking-[.06em] break-all">
                {phase.secret}
              </code>
              <a
                href={phase.otpauthUri}
                className="mb-[14px] inline-block text-[12px] text-info-on-soft underline"
              >
                Open in an authenticator app on this device
              </a>
              <p className="m-0 mb-[8px] text-[12.5px] leading-[1.5]">
                <b>2</b> Enter the code it shows
              </p>
              <TextField
                label="Enter the 6-digit code"
                name="code"
                mono
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
              <Button type="submit" className="w-auto px-[20px]" disabled={busy || code.trim() === ''}>
                {busy ? 'Checking…' : 'Turn on two-step sign-in'}
              </Button>
            </form>
            <aside className={PANEL} aria-label="Why we ask">
              <h2 className="m-0 mb-[8px] text-[14px] font-semibold">Why we ask</h2>
              <Banner tone="info">
                You can see people’s personal and financial details. Two-step sign-in makes sure it’s really
                you.
              </Banner>
              {pendingApproval !== null && (
                <Banner tone="warning" title="A second person has to approve your role">
                  The {pendingApproval} role needs a second approver. You can finish setting up now; the role
                  opens once they confirm.
                </Banner>
              )}
            </aside>
          </div>
        )}

        {phase.name === 'recovery' && (
          <div className={PANEL}>
            <h2 className="m-0 mb-[8px] text-[14px] font-semibold">Save your recovery codes</h2>
            <p className="m-0 mb-[12px] text-[12px] leading-[1.6] text-slate">
              Each code works once, if you lose your phone. They are shown only now.
            </p>
            <ul className="m-0 mb-[14px] grid list-none grid-cols-2 gap-[6px] p-0 font-mono text-[13px]">
              {phase.codes.map((recovery) => (
                <li key={recovery}>{recovery}</li>
              ))}
            </ul>
            <Button type="button" className="w-auto px-[20px]" onClick={() => setPhase({ name: 'done' })}>
              I have saved them
            </Button>
          </div>
        )}

        {phase.name === 'done' && (
          <div className={PANEL}>
            <Banner
              tone="success"
              title={phase.reused === true ? 'Two-step sign-in is already on' : 'Two-step sign-in is on'}
            >
              {phase.reused === true
                ? 'Your account already had it, so there was nothing to set up. '
                : 'Your account is secured. '}
              Your access opens once the remaining steps are done and your team lead signs you off.
            </Banner>
            <Button asChild className="w-auto px-[20px]">
              <a href={appSpec.signInPath}>Go to sign-in</a>
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
