'use client';

// The Disputes section's chrome, shared by the queue, the case and the settlements list.
import Link from 'next/link';
import { ConsoleFrame } from '../shell/ConsoleFrame';
import { DISPUTES_HREF } from './format';

/** The reference's secondary button, as a link. */
export const LINK_BUTTON =
  'inline-block rounded-md border-[1.5px] border-solid border-border-hairline bg-surface-elevated px-[20px] py-[10px] text-[13px] font-semibold text-midnight-text';

export interface DisputesFrameProps {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  /** Draws the reference's "← Cases" back row above the title. */
  back?: boolean;
  children: React.ReactNode;
}

export function DisputesFrame({ title, description, actions, back = false, children }: DisputesFrameProps) {
  return (
    <ConsoleFrame
      current="disputes"
      title={title}
      {...(description === undefined ? {} : { description })}
      {...(actions === undefined ? {} : { actions })}
    >
      {back && (
        <p className="mb-[12px] text-[12.5px] font-semibold text-slate">
          <Link href={DISPUTES_HREF}>← Disputes</Link>
        </p>
      )}
      {children}
    </ConsoleFrame>
  );
}
