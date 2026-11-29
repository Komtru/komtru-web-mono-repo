'use client';

// The Fraud & Risk section's chrome, shared by the signals queue, a case, the watchlists and the compliance
// view: the page frame, the strip of views, and the way a refusal is worded.
import { ProblemError } from '@komtru/api-client';
import { Banner, TabNav } from '@komtru/ui-kit';
import Link from 'next/link';
import { ConsoleFrame } from '../shell/ConsoleFrame';
import { useStaffViewer } from '../shell/viewer';
import { COMPLIANCE_HREF, RISK_HREF, WATCHLISTS_HREF } from './format';

/** The reference's secondary button, as a link. */
export const LINK_BUTTON =
  'inline-block rounded-md border-[1.5px] border-solid border-border-hairline bg-surface-elevated px-[20px] py-[10px] text-[13px] font-semibold text-midnight-text';

export type RiskView = 'signals' | 'watchlists' | 'compliance';

export interface RiskFrameProps {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  /** Which view this is, so the strip can mark it. Omitted for a case, which sits under Signals. */
  view?: RiskView;
  /** Draws the reference's "← Risk signals" back row above the title. */
  back?: boolean;
  children: React.ReactNode;
}

export function RiskFrame({ title, description, actions, view, back = false, children }: RiskFrameProps) {
  const { permissions } = useStaffViewer();
  const items = [
    { id: 'signals', label: 'Risk signals', href: RISK_HREF },
    { id: 'watchlists', label: 'Watchlists & blocklists', href: WATCHLISTS_HREF },
    ...(permissions.has('compliance.view')
      ? [{ id: 'compliance', label: 'Compliance & legal', href: COMPLIANCE_HREF }]
      : []),
  ];
  return (
    <ConsoleFrame
      current="risk"
      title={title}
      {...(description === undefined ? {} : { description })}
      {...(actions === undefined ? {} : { actions })}
    >
      {back ? (
        <p className="mb-[12px] text-[12.5px] font-semibold text-slate">
          <Link href={RISK_HREF}>← Risk signals</Link>
        </p>
      ) : (
        <TabNav aria-label="Fraud and risk views" items={items} current={view ?? 'signals'} />
      )}
      {children}
    </ConsoleFrame>
  );
}

/** The platform's own words on a refusal; a 403 or 409 here is about who may decide, not a broken page. */
export function Refusal({ error }: { error: unknown }): React.JSX.Element | null {
  if (error === null || error === undefined) return null;
  const text =
    error instanceof ProblemError
      ? [error.problem.title, (error.problem as { detail?: string }).detail].filter(Boolean).join('. ')
      : 'That did not go through. Nothing was recorded; try again.';
  return (
    <Banner tone="risk" className="mt-[10px]">
      {text}
    </Banner>
  );
}
