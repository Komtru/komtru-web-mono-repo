'use client';

// The Park screens' chrome, shared by the queue, the review and the hubs. The application queue and review
// live under Parcels / Custody (the Living Master's own paths), the hub list under Park Hubs.
import Link from 'next/link';
import type { SectionId } from '../shell/nav';
import { ConsoleFrame } from '../shell/ConsoleFrame';
import { useStaffViewer } from '../shell/viewer';

export const PARK_APPLICATIONS_HREF = '/custody/applications';
export const parkApplicationHref = (id: string): string => `${PARK_APPLICATIONS_HREF}/${id}`;
export const REGISTER_HUB_HREF = '/custody/applications/new';
export const PARK_HUBS_HREF = '/hubs';
export const parkHubHref = (id: string): string => `${PARK_HUBS_HREF}/${id}`;

const LINK =
  'inline-block rounded-md border-[1.5px] border-solid border-border-hairline bg-surface-elevated px-[16px] py-[8px] text-[13px] font-semibold text-midnight-text';
const PRIMARY_LINK =
  'inline-block rounded-md border-[1.5px] border-solid border-trust-indigo bg-trust-indigo px-[16px] py-[8px] text-[13px] font-semibold text-pure-white';

export function ParkFrame({
  current,
  title,
  description,
  children,
}: {
  current: Extract<SectionId, 'custody' | 'hubs'>;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  // Registering is a write, so the way in is drawn only for a role that holds the write. A control
  // that exists only to come back with a 403 is worse than no control.
  const canRegister = useStaffViewer().permissions.has('park.manage');
  return (
    <ConsoleFrame
      current={current}
      title={title}
      {...(description === undefined ? {} : { description })}
      actions={
        <nav aria-label="Park network" className="flex gap-[8px]">
          <Link href={PARK_APPLICATIONS_HREF} className={LINK}>
            Applications
          </Link>
          <Link href={PARK_HUBS_HREF} className={LINK}>
            All hubs
          </Link>
          {canRegister && (
            <Link href={REGISTER_HUB_HREF} className={PRIMARY_LINK}>
              Register a hub
            </Link>
          )}
        </nav>
      }
    >
      {children}
    </ConsoleFrame>
  );
}

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      aria-label={`Back to ${label}`}
      className="mb-[12px] inline-flex items-center gap-[10px] text-[12.5px] font-semibold text-slate"
    >
      <span
        aria-hidden
        className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-full border border-solid border-border-hairline bg-surface-primary"
      >
        ‹
      </span>
      {label}
    </Link>
  );
}
