'use client';

import type { ParkAgentAssignment } from '@komtru/api-client';
import { FOCUS_RING, cx } from '@komtru/ui-kit';
import Link from 'next/link';

const ROLE: Record<ParkAgentAssignment['roleLabel'], string> = {
  PRIMARY_AGENT: 'Primary agent',
  STAFF: 'Staff',
};

const SIGN_OUT = (
  <svg viewBox="0 0 24 24" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" />
  </svg>
);

export interface HubBarProps {
  assignment: ParkAgentAssignment;
  assignments: readonly ParkAgentAssignment[];
  onSelect: (hubId: string) => void;
  onSignOut: () => void;
  pending: number;
}

/**
 * `.scr-logo-row` for the agent: the hub's name and code, on every screen, because every action an agent takes
 * is a claim of custody at one hub and they must always be able to see which. An agent at several hubs switches
 * here; an agent at one sees no control that does nothing. The queue indicator rides beside it, so a handover
 * waiting for signal is never out of sight.
 */
export function HubBar({
  assignment,
  assignments,
  onSelect,
  onSignOut,
  pending,
}: HubBarProps): React.JSX.Element {
  const { hub } = assignment;
  return (
    <div className="flex items-center justify-between gap-[12px] bg-surface-primary pt-[16px] pr-[16px] pb-[10px] pl-[16px]">
      <div className="min-w-0">
        <Link href="/hub" className="block truncate text-[14px] font-bold text-midnight-text no-underline">
          {hub.name}
        </Link>
        <div className="text-[10.5px] text-slate">
          <span>{hub.code}</span>
          <span aria-hidden> · </span>
          <span>{ROLE[assignment.roleLabel]}</span>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-[8px]">
        {pending > 0 && (
          <span
            role="status"
            className="rounded-full bg-warning-soft px-[10px] py-[5px] text-[11px] font-semibold text-warning-on-soft"
          >
            {pending} waiting to send
          </span>
        )}
        {assignments.length > 1 && (
          <select
            aria-label="Switch hub"
            value={hub.id}
            onChange={(event) => {
              onSelect(event.target.value);
            }}
            className="max-w-[140px] rounded-sm border-[1.5px] border-solid border-border-hairline bg-surface-secondary px-[8px] py-[6px] text-[11px] text-midnight-text"
          >
            {assignments.map((candidate) => (
              <option key={candidate.hub.id} value={candidate.hub.id}>
                {candidate.hub.name}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          aria-label="Sign out"
          onClick={onSignOut}
          className={cx(
            FOCUS_RING,
            'flex h-[32px] w-[32px] items-center justify-center rounded-[50%] border-none bg-surface-secondary',
          )}
        >
          <span aria-hidden className="h-[16px] w-[16px] stroke-midnight-text">
            {SIGN_OUT}
          </span>
        </button>
      </div>
    </div>
  );
}
