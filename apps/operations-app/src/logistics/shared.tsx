'use client';

// The Logistics section's chrome (T-149): the two tabs m2 §9 names, the back link, and the offline
// banner every screen here draws. All of it sits under one rail item and one permission,
// `logistics.manage` — `ConsoleFrame` already refuses the body to anyone without it, so no screen in
// this folder repeats that check.
import { ProblemError } from '@komtru/api-client';
import { Banner, OfflineBanner, TabNav } from '@komtru/ui-kit';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ConsoleFrame } from '../shell/ConsoleFrame';

export const COMPANIES_HREF = '/logistics';
export const ONBOARD_HREF = '/logistics/new';
export const PACKAGES_HREF = '/logistics/packages';
export const companyHref = (id: string): string => `${COMPANIES_HREF}/${id}`;
export const packageHref = (id: string): string => `${PACKAGES_HREF}/${id}`;
export const companyPackagesHref = (id: string): string =>
  `${PACKAGES_HREF}?companyId=${encodeURIComponent(id)}`;

export const LINK_BUTTON =
  'inline-block rounded-md border-[1.5px] border-solid border-border-hairline bg-surface-elevated px-[16px] py-[8px] text-[13px] font-semibold text-midnight-text';

/**
 * Whether the browser thinks there is a line out. Starts `true` and only then reads the browser, so
 * the server-rendered markup and the first client render agree; an offline reader sees the banner a
 * tick later rather than seeing React throw away the page.
 */
export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const read = (): void => setOnline(window.navigator.onLine);
    read();
    window.addEventListener('online', read);
    window.addEventListener('offline', read);
    return () => {
      window.removeEventListener('online', read);
      window.removeEventListener('offline', read);
    };
  }, []);
  return online;
}

/**
 * The warning above the content while the connection is gone. It matters more here than on most
 * screens: a package moves in the courier's portal, so a stale Logistics screen is not merely old,
 * it is quietly wrong about where somebody's goods are.
 */
export function OfflineNotice(): React.JSX.Element | null {
  const online = useOnline();
  return online ? null : (
    <OfflineBanner>
      Nothing here is live. What you can see was loaded before the connection dropped, and a package may have
      moved since. No change you make will reach the platform until you are back.
    </OfflineBanner>
  );
}

export type LogisticsTab = 'companies' | 'packages';

export function LogisticsFrame({
  tab,
  title,
  description,
  actions,
  children,
}: {
  tab: LogisticsTab;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <ConsoleFrame
      current="logistics"
      title={title}
      {...(description === undefined ? {} : { description })}
      {...(actions === undefined ? {} : { actions })}
    >
      <TabNav
        aria-label="Logistics"
        current={tab}
        items={[
          { id: 'companies', label: 'Companies', href: COMPANIES_HREF },
          { id: 'packages', label: 'Packages', href: PACKAGES_HREF },
        ]}
      />
      <OfflineNotice />
      {children}
    </ConsoleFrame>
  );
}

/**
 * What went wrong, in the words of what the person was doing. A company write is not a case
 * decision, so this does not reuse `cases/format`'s message — "the case was not changed" is the
 * wrong sentence under a rename.
 */
export function Failure({ error, what }: { error: unknown; what: string }): React.JSX.Element | null {
  if (error === null || error === undefined) return null;
  const status = error instanceof ProblemError ? error.status : undefined;
  let message: string;
  if (status === 403) {
    message = `You cannot ${what}: that needs the logistics permission. Ask your team lead to review your access.`;
  } else if (status === 409) {
    message = `The platform refused: another company already uses that name. Nothing was changed.`;
  } else if (status === 422 || status === 400) {
    message = `The platform refused what was sent, so nothing was changed. Check the details and try again.`;
  } else {
    message = `We could not ${what}. Nothing was changed; try again.`;
  }
  return (
    <Banner tone="risk" className="mt-[10px]">
      {message}
    </Banner>
  );
}

export function BackLink({ href, label }: { href: string; label: string }): React.JSX.Element {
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
