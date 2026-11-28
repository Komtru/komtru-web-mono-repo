'use client';

import type { PassportBadge } from '@komtru/api-client';
import { Sheet, Button } from '@komtru/ui-kit';
import { useState } from 'react';
import { BADGE_COPY } from './format';

const TICK = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeWidth="2"
    aria-hidden
  >
    <path d="M4.5 12.5l4.5 4.5L20 6" />
  </svg>
);

/** `.badge-mini`: the checks Komtru has actually run, and nothing it has not. */
export function BadgeList({ badges }: { badges: readonly PassportBadge[] }): React.JSX.Element {
  if (badges.length === 0) {
    return <p className="text-[12px] text-slate">No verification badges yet.</p>;
  }
  return (
    <ul className="m-0 flex list-none flex-wrap p-0">
      {badges.map((badge) => (
        <li
          key={badge}
          className="mb-[6px] mr-[6px] inline-flex items-center gap-[5px] rounded-full border border-solid border-border-hairline bg-surface-primary px-[10px] py-[5px] text-[10px] font-semibold"
        >
          <span className="h-[11px] w-[11px] text-trust-emerald">{TICK}</span>
          {BADGE_COPY[badge].label}
        </li>
      ))}
    </ul>
  );
}

/** "What do these badges mean?": a sheet, so the page behind it stays where the reader left it. */
export function BadgeMeaning({ badges }: { badges: readonly PassportBadge[] }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
        }}
        className="mb-[4px] mt-[14px] cursor-pointer border-0 bg-transparent p-0 text-[12px] font-bold text-info-on-soft"
      >
        What do these badges mean?
      </button>
      <Sheet
        open={open}
        title="What the badges mean"
        onClose={() => {
          setOpen(false);
        }}
        footer={
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setOpen(false);
            }}
          >
            Close
          </Button>
        }
      >
        <dl className="m-0">
          {(badges.length === 0 ? (Object.keys(BADGE_COPY) as PassportBadge[]) : badges).map((badge) => (
            <div key={badge} className="mb-[12px]">
              <dt className="text-[12.5px] font-semibold">{BADGE_COPY[badge].label}</dt>
              <dd className="m-0 mt-[2px] text-[12px] leading-[1.5] text-slate">{BADGE_COPY[badge].means}</dd>
            </div>
          ))}
        </dl>
        <p className="text-[11.5px] leading-[1.5] text-slate">
          Badges say who someone is. Their record above says how they trade. Komtru shows both, and never one
          in place of the other.
        </p>
      </Sheet>
    </>
  );
}
