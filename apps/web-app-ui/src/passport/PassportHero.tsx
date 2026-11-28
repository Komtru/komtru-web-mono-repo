'use client';

import type { Passport } from '@komtru/api-client';
import { activeSince, fulfilmentLabel, initialsOf, subtitleOf } from './format';

const VERIFIED_CHIP =
  'inline-flex items-center gap-[6px] rounded-full bg-white/15 px-[10px] py-[5px] text-[11px] font-semibold text-pure-white';

/**
 * `.passport-hero` (I1, Customer-6): the four numbers a buyer decides on. Every one is the platform's; a rate
 * or a count that is not known yet is a dash, never a zero. The midnight card is the one dark surface on the
 * page, so what a stranger's eye lands on first is the record.
 */
export function PassportHero({
  passport,
  children,
  headingLevel = 'h1',
}: {
  passport: Passport;
  /** Customer-6's share control sits inside the card. */
  children?: React.ReactNode;
  headingLevel?: 'h1' | 'h2';
}): React.JSX.Element {
  const Heading = headingLevel;
  const verified = passport.kind === 'MERCHANT';
  const idVerified = passport.badges.includes('IDENTITY_VERIFIED');
  return (
    <section
      aria-label={`${passport.displayName}’s record`}
      className="mb-[16px] rounded-lg bg-komtru-midnight p-[20px] text-pure-white"
    >
      <div className="flex items-start justify-between">
        <div
          aria-hidden
          className="flex h-[44px] w-[44px] items-center justify-center rounded-[50%] bg-white/15 text-[15px] font-semibold text-pure-white"
        >
          {initialsOf(passport.displayName)}
        </div>
        {(verified || idVerified) && (
          <span className={VERIFIED_CHIP}>
            <i aria-hidden className="h-[6px] w-[6px] rounded-[50%] bg-trust-emerald" />
            {verified ? 'Verified Merchant' : 'Verified Identity'}
          </span>
        )}
      </div>
      <Heading className="mt-[10px] text-[16px] font-semibold">{passport.displayName}</Heading>
      <p className="mt-[2px] text-[11px] text-white/60">{subtitleOf(passport)}</p>
      <dl className="mt-[16px] grid grid-cols-2 gap-[12px]">
        <Stat value={String(passport.stats.tradesCompleted)} label="Trades completed" />
        <Stat value={fulfilmentLabel(passport.stats.fulfilmentRate)} label="Fulfilment rate" />
        <Stat value={activeSince(passport.memberSince)} label="Active since" />
        <Stat value={String(passport.stats.unresolvedDisputes)} label="Unresolved disputes" />
      </dl>
      {children}
    </section>
  );
}

function Stat({ value, label }: { value: string; label: string }): React.JSX.Element {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-[9px] uppercase text-white/55">{label}</dt>
      <dd className="m-0 font-mono text-[16px]">{value}</dd>
    </div>
  );
}
