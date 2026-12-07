'use client';

// F-016's missing half: the screen that gives an account a handle.
//
// The Trust Passport has been built and checked since T-114, and no real seller could have one, because
// `/passports/:slug` resolves by username or storefront slug and NOTHING in this app ever called
// `POST /me/username`. Every account on staging had `username = NULL`, so every passport URL was
// unopenable by anyone. The backend has had the four routes since M1 §10.3; this is the device half.
//
// Two states, and they are different things rather than two modes of one form. Claiming is free and
// reversible-ish — nobody has your handle yet, nothing links to it. Changing is governed by §6.4: once
// every 30 days, three times in a lifetime, never while a trade is in progress, and a verified seller
// with completed trades needs support. So the change form asks for a reason, states the rules before
// the press, and never pretends the platform will allow it — the platform decides, and its sentence is
// what the screen shows when it refuses.
import type { UsernameAvailability } from '@komtru/api-client';
import {
  useChangeUsername,
  useClaimUsername,
  useMe,
  useUsernameAvailability,
  useUsernameHistory,
} from '@komtru/api-client/react';
import {
  ActionStack,
  Button,
  LoadingScreen,
  NoteBanner,
  ReadyBanner,
  RiskBanner,
  ScreenHeader,
  SectionLabel,
  TextArea,
  TextField,
} from '@komtru/ui-kit';
import { useEffect, useState } from 'react';
import { AccountPage } from '../AccountPage';
import { passportHref } from '../../passport/links';
import { availabilityWords, handleProblem } from './words';

export const HANDLE_HREF = '/account/handle';

const REASON_MAX = 500;

/** §6.4, said once so the two forms cannot disagree about it. */
const CHANGE_RULES =
  'You can change your handle once every 30 days, and three times in all. Your old handle is held for 90 days before anyone else can take it, and links to it stop working.';

/**
 * How long to wait after the last keystroke before asking the platform.
 *
 * The check is rate-limited at 20 a minute, and a request per keystroke would spend that on a handle
 * nobody has finished typing. It is also what stops the helper flickering a refusal under a word in
 * progress — but the hook's own `enabled` is what actually guarantees that, because a handle under
 * three characters is never asked about at all.
 */
const DEBOUNCE_MS = 400;

function useDebounced(value: string, ms: number): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(value);
    }, ms);
    return () => {
      clearTimeout(timer);
    };
  }, [value, ms]);
  return settled;
}

/** The helper under the field: the platform's answer, or nothing while there is no question. */
function availabilityHelper(
  typed: string,
  settled: string,
  answer: UsernameAvailability | undefined,
  checking: boolean,
): { text: string; tone: 'error' | undefined } {
  const asked = settled.trim().replace(/^@/, '');
  if (asked.length < 3) return { text: 'At least 3 characters, starting with a letter.', tone: undefined };
  // Mid-flight, or the box has moved on from what was asked: say nothing rather than something stale.
  if (checking || typed.trim().replace(/^@/, '') !== asked || answer === undefined)
    return { text: 'Checking…', tone: undefined };
  return { text: availabilityWords(answer), tone: answer.available ? undefined : 'error' };
}

/**
 * Which of the two screens, and — before either — whether this person has just set a handle.
 *
 * `settled` lives HERE for the reason F-038's walk found on the review screen and F-016's walk found
 * again on this one: claiming invalidates `GET /me`, `username` stops being null, and this component
 * swaps `Claim` for `Change`. With the confirmation's state inside `Claim`, that swap unmounted it,
 * and somebody who had just claimed a handle was shown the ordinary "this is your handle" screen
 * rather than being told their claim worked and here is the passport link it just created.
 */
export function HandleScreen(): React.JSX.Element {
  const me = useMe();
  const [settled, setSettled] = useState<{ username: string; previous: string | null } | null>(null);

  if (settled !== null) return <Settled settled={settled} />;
  if (me.isPending) {
    return (
      <AccountPage header={<Header />}>
        <LoadingScreen label="Loading your account" />
      </AccountPage>
    );
  }
  if (me.isError) {
    return (
      <AccountPage header={<Header />}>
        <RiskBanner title="Couldn’t open your handle">
          {handleProblem(me.error, 'Check your connection and try again.')}
        </RiskBanner>
        <ActionStack>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              void me.refetch();
            }}
          >
            Try again
          </Button>
        </ActionStack>
      </AccountPage>
    );
  }

  const current = me.data.username;
  return current === null ? (
    <Claim onSettled={setSettled} />
  ) : (
    <Change current={current} onSettled={setSettled} />
  );
}

/** The confirmation, drawn above the branch so that invalidating `GET /me` cannot take it away. */
function Settled({ settled }: { settled: { username: string; previous: string | null } }): React.JSX.Element {
  return (
    <AccountPage header={<Header />}>
      <ReadyBanner title={`@${settled.username} is yours`}>
        {settled.previous === null
          ? 'Your Trust Passport can be opened by anyone you share it with.'
          : `@${settled.previous} is held for 90 days, and links to it no longer work.`}
      </ReadyBanner>
      <PassportLink username={settled.username} />
      <ActionStack>
        <Button asChild variant="secondary">
          <a href="/account">Back to your account</a>
        </Button>
      </ActionStack>
    </AccountPage>
  );
}

const Header = (): React.JSX.Element => (
  <ScreenHeader title="Your Handle" backHref="/account" backLabel="Back to your account" />
);

/** No handle yet. This is the state every account on the platform was stuck in. */
function Claim({
  onSettled,
}: {
  onSettled: (settled: { username: string; previous: string | null }) => void;
}): React.JSX.Element {
  const [typed, setTyped] = useState('');
  const settled = useDebounced(typed, DEBOUNCE_MS);
  const check = useUsernameAvailability(settled);
  const claim = useClaimUsername();

  const helper = availabilityHelper(typed, settled, check.data, check.isFetching);
  const free = check.data?.available === true && check.data.username === settled.trim().replace(/^@/, '');
  const suggestions = check.data?.available === true ? [] : (check.data?.suggestions ?? []);

  return (
    <AccountPage header={<Header />}>
      <NoteBanner>
        Your handle is how people find you and how your Trust Passport is linked. Without one, nobody can open
        your passport — not a buyer you are trading with, and not a link you share.
      </NoteBanner>

      <TextField
        label="Choose your handle"
        value={typed}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={31}
        disabled={claim.isPending}
        helper={helper.text}
        {...(helper.tone === undefined ? {} : { helperTone: helper.tone, invalid: true })}
        onChange={(event) => {
          setTyped(event.target.value);
        }}
      />

      {suggestions.length > 0 && (
        <div className="mt-[12px]">
          <SectionLabel>Free instead</SectionLabel>
          <div className="mt-[8px] flex flex-wrap gap-[8px]">
            {suggestions.map((suggestion) => (
              <Button
                key={suggestion}
                type="button"
                variant="secondary"
                onClick={() => {
                  setTyped(suggestion);
                }}
              >
                @{suggestion}
              </Button>
            ))}
          </div>
        </div>
      )}

      <p className="mt-[14px] text-[11px] leading-[1.5] text-slate">{CHANGE_RULES}</p>

      {claim.isError && (
        <p role="alert" className="mt-[12px] text-[12px] text-risk-on-soft">
          {handleProblem(claim.error, 'We couldn’t claim that handle. Try again.')}
        </p>
      )}

      <ActionStack>
        <Button
          disabled={!free || claim.isPending}
          onClick={() => {
            const asked = settled.trim().replace(/^@/, '');
            if (!free || claim.isPending) return;
            claim.mutate(
              { username: asked },
              {
                onSuccess: (result) => {
                  onSettled({ username: result.username, previous: null });
                },
              },
            );
          }}
        >
          {claim.isPending ? 'Claiming…' : 'Claim this handle'}
        </Button>
      </ActionStack>
    </AccountPage>
  );
}

function PassportLink({ username }: { username: string }): React.JSX.Element {
  return (
    <div className="mt-[14px] rounded-md border border-solid border-border-hairline bg-surface-primary p-[14px]">
      <SectionLabel>Your Trust Passport</SectionLabel>
      <p className="mt-[6px] mb-[12px] break-all text-[12.5px] text-midnight-text">
        {passportHref(username)}
      </p>
      <Button asChild variant="secondary">
        <a href={passportHref(username)}>Open it</a>
      </Button>
    </div>
  );
}

/** Has a handle. §6.4 governs what happens next, and the platform is what enforces it. */
function Change({
  current,
  onSettled,
}: {
  current: string;
  onSettled: (settled: { username: string; previous: string | null }) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const settled = useDebounced(typed, DEBOUNCE_MS);
  const check = useUsernameAvailability(settled);
  const change = useChangeUsername();
  const history = useUsernameHistory();
  const helper = availabilityHelper(typed, settled, check.data, check.isFetching);
  const free = check.data?.available === true && check.data.username === settled.trim().replace(/^@/, '');
  // The platform requires a reason and will refuse an empty one; the button says so by staying off.
  const ready = free && reason.trim() !== '' && !change.isPending;
  const used = history.data?.items.length ?? 0;

  return (
    <AccountPage header={<Header />}>
      <NoteBanner title={`@${current}`}>
        This is how people find you, and what links your Trust Passport.
      </NoteBanner>
      <PassportLink username={current} />

      {!open && (
        <ActionStack className="mt-[14px]">
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setOpen(true);
            }}
          >
            Change my handle
          </Button>
        </ActionStack>
      )}

      {open && (
        <div className="mt-[18px]">
          <SectionLabel>Change your handle</SectionLabel>
          <p className="mt-[6px] mb-[12px] text-[11.5px] leading-[1.6] text-slate">
            {CHANGE_RULES}
            {used > 0 && ` You have used ${String(used)} of 3.`}
          </p>

          <TextField
            label="New handle"
            value={typed}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={31}
            disabled={change.isPending}
            helper={helper.text}
            {...(helper.tone === undefined ? {} : { helperTone: helper.tone, invalid: true })}
            onChange={(event) => {
              setTyped(event.target.value);
            }}
          />

          <div className="mt-[14px]">
            <TextArea
              label="Why are you changing it?"
              placeholder="So support can see why, if it is ever queried"
              maxLength={REASON_MAX}
              value={reason}
              disabled={change.isPending}
              helper={`${String(REASON_MAX - reason.length)} characters left. Kept on your account, not shown publicly.`}
              onChange={(event) => {
                setReason(event.target.value);
              }}
            />
          </div>

          {change.isError && (
            <p role="alert" className="mt-[12px] text-[12px] text-risk-on-soft">
              {handleProblem(change.error, 'We couldn’t change your handle. Try again.')}
            </p>
          )}

          <ActionStack>
            <Button
              disabled={!ready}
              onClick={() => {
                if (!ready) return;
                change.mutate(
                  { username: settled.trim().replace(/^@/, ''), reason: reason.trim() },
                  {
                    onSuccess: (result) => {
                      onSettled({ username: result.username, previous: result.previous });
                    },
                  },
                );
              }}
            >
              {change.isPending ? 'Changing…' : 'Change my handle'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setOpen(false);
              }}
            >
              Not now
            </Button>
          </ActionStack>
        </div>
      )}
    </AccountPage>
  );
}
