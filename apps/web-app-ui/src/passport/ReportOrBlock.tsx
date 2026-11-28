'use client';

import { ProblemError } from '@komtru/api-client';
import type { ReportReason } from '@komtru/api-client';
import {
  useBlockUser,
  usePassport,
  useRelationship,
  useReportUser,
  useUnblockUser,
} from '@komtru/api-client/react';
import {
  Banner,
  Button,
  EmptyState,
  OptionCard,
  ScreenColumn,
  ScreenHeader,
  SectionLabel,
  TextArea,
} from '@komtru/ui-kit';
import { useState } from 'react';
import { REPORT_OPTIONS } from './format';
import { passportHref } from './links';
import { PassportFailed, PassportLoading } from './PassportStates';

const INFO = (
  <svg viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeWidth="2" aria-hidden>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 16v-4M12 8h.01" />
  </svg>
);

type Choice = 'BLOCK' | ReportReason;
type Done = { kind: 'blocked' } | { kind: 'reported' } | { kind: 'unblocked' };

/**
 * I4: block someone or report them from their profile, before any Trade exists. It needs a signed-in person (a
 * stranger's session ending sends them to sign in and brings them back here). Nothing is sent until Submit.
 */
export function ReportOrBlock({ slug }: { slug: string }): React.JSX.Element {
  const passport = usePassport(slug);
  const relationship = useRelationship(slug);
  const block = useBlockUser(slug);
  const unblock = useUnblockUser(slug);
  const report = useReportUser(slug);
  const [picked, setPicked] = useState<Choice | null>(null);
  const [details, setDetails] = useState('');
  const [done, setDone] = useState<Done | null>(null);

  if (passport.isPending || relationship.isPending) return <PassportLoading />;
  if (passport.data === undefined || relationship.data === undefined) {
    const error = passport.error ?? relationship.error;
    return (
      <PassportFailed
        error={error}
        onRetry={() => {
          void passport.refetch();
          void relationship.refetch();
        }}
      />
    );
  }
  const name = passport.data.displayName;
  // Block is the first option, unless it is already done: then the first report reason.
  const choice: Choice = picked ?? (relationship.data.blocked ? 'IMPERSONATION' : 'BLOCK');
  const back = passportHref(slug);

  if (done !== null) {
    return (
      <ScreenColumn>
        <ScreenHeader title="Report or Block" backHref={back} backLabel="Back to Trust Passport" />
        <EmptyState
          title={
            done.kind === 'blocked'
              ? `${name} is blocked`
              : done.kind === 'unblocked'
                ? `${name} is unblocked`
                : 'Report sent to TrustOps'
          }
          body={
            done.kind === 'blocked'
              ? 'They can’t propose Trades to you. You can unblock them here at any time.'
              : done.kind === 'unblocked'
                ? 'They can propose Trades to you again.'
                : 'TrustOps will look into it. They won’t tell this person it was you.'
          }
          action={
            <Button asChild>
              <a href={back}>Back to Trust Passport</a>
            </Button>
          }
        />
      </ScreenColumn>
    );
  }

  const pending = block.isPending || report.isPending || unblock.isPending;
  const failed = block.error ?? report.error ?? unblock.error;
  const submit = () => {
    if (choice === 'BLOCK') {
      block.mutate(undefined, {
        onSuccess: () => {
          setDone({ kind: 'blocked' });
        },
      });
      return;
    }
    report.mutate(
      { reason: choice, ...(details.trim() === '' ? {} : { details: details.trim() }) },
      {
        onSuccess: () => {
          setDone({ kind: 'reported' });
        },
      },
    );
  };

  return (
    <ScreenColumn>
      <ScreenHeader title="Report or Block" backHref={back} backLabel="Back to Trust Passport" />
      <Banner tone="info" icon={INFO} className="mb-[16px]">
        This doesn’t need an active Trade. If something about this profile looks like a scam attempt, report
        it before anyone risks money.
      </Banner>

      {relationship.data.blocked && (
        <Banner tone="warning" className="mb-[16px]">
          You’ve blocked {name}.{' '}
          <button
            type="button"
            disabled={pending}
            className="cursor-pointer border-0 bg-transparent p-0 font-bold underline"
            onClick={() => {
              unblock.mutate(undefined, {
                onSuccess: () => {
                  setDone({ kind: 'unblocked' });
                },
              });
            }}
          >
            Unblock
          </button>
        </Banner>
      )}

      <fieldset className="m-0 border-0 p-0">
        <SectionLabel as="p">
          <legend className="contents">What would you like to do?</legend>
        </SectionLabel>
        {REPORT_OPTIONS.filter((option) => option.id !== 'BLOCK' || !relationship.data.blocked).map(
          (option) => (
            <OptionCard
              key={option.id}
              name="action"
              value={option.id}
              checked={choice === option.id}
              onChange={() => {
                setPicked(option.id);
              }}
            >
              {option.label}
            </OptionCard>
          ),
        )}
      </fieldset>

      {choice !== 'BLOCK' && (
        <TextArea
          label="Details (optional)"
          placeholder="Anything that would help TrustOps look into this"
          maxLength={1000}
          value={details}
          onChange={(event) => {
            setDetails(event.target.value);
          }}
        />
      )}

      {failed !== null && (
        <p role="alert" className="mt-[10px] text-[12px] text-risk-on-soft">
          {failed instanceof ProblemError && failed.status === 429
            ? 'You’ve sent a lot of reports. Try again in a while.'
            : 'That didn’t go through. Check your connection and try again.'}
        </p>
      )}

      <div className="sticky bottom-0 mt-auto bg-[linear-gradient(to_top,var(--color-surface-primary)_70%,transparent)] py-[14px]">
        <Button
          type="button"
          disabled={pending || (choice === 'BLOCK' && relationship.data.blocked)}
          onClick={submit}
        >
          {pending ? 'Sending' : 'Submit'}
        </Button>
      </div>
    </ScreenColumn>
  );
}
