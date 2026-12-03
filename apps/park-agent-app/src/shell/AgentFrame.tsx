'use client';

import { Button, ConsoleShell, EmptyState, type NavItem } from '@komtru/ui-kit';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { appSpec } from '../app-config';
import { destinationFor, logisticsUrl } from '../auth/destination';
import { HUB_ICON, SIGN_OUT_ICON } from './icons';
import { SECTIONS, type SectionId } from './nav';
import { signOut } from './sign-out';
import { useLogisticsViewer, type LogisticsViewer } from './viewer';

const ICONS: Record<SectionId, React.ReactNode> = { hub: HUB_ICON };

const FOOTER_ITEM =
  'flex min-h-[36px] w-full items-center justify-center gap-[10px] rounded-[7px] border-none bg-transparent px-0 py-0 text-[10px] whitespace-nowrap text-slate hover:bg-surface-secondary lg:justify-start lg:px-[10px]';

export interface AgentFrameProps {
  current: SectionId;
  title: string;
  description?: string;
  children: (viewer: LogisticsViewer & { me: NonNullable<LogisticsViewer['me']> }) => React.ReactNode;
}

/**
 * The agent app's chrome. The body is drawn only once the platform has said who this is, and only for a
 * member of Park: an operator of any other company who already held a session is sent to the logistics
 * portal here, as at sign-in. Never the client's choice of company: `GET /logistics/me` resolves it.
 */
export function AgentFrame({ current, title, description, children }: AgentFrameProps): React.JSX.Element {
  const viewer = useLogisticsViewer();
  const router = useRouter();
  const queries = useQueryClient();

  const operator = viewer.me !== undefined && !viewer.me.company.isDefault;
  useEffect(() => {
    if (!operator || viewer.me === undefined) return;
    const destination = destinationFor(viewer.me, undefined, appSpec.homePath, logisticsUrl());
    if (destination.kind === 'logistics') {
      void signOut().finally(() => window.location.assign(destination.url));
    }
  }, [operator, viewer.me]);

  const nav = SECTIONS.map<NavItem>((section) => ({
    label: section.label,
    href: section.href,
    icon: ICONS[section.id],
    ...(section.id === current ? { current: true } : {}),
  }));

  const leave = (): void => {
    void signOut().finally(() => {
      // Everything cached belonged to the person who just left.
      queries.clear();
      router.replace(appSpec.signInPath);
    });
  };

  const footer = (
    <button type="button" title="Sign out" aria-label="Sign out" onClick={leave} className={FOOTER_ITEM}>
      <span aria-hidden className="inline-flex h-[16px] w-[16px] min-w-[16px] stroke-current">
        {SIGN_OUT_ICON}
      </span>
      <span className="hidden lg:inline">Sign out</span>
    </button>
  );

  let body: React.ReactNode;
  if (viewer.loading || operator) {
    body = (
      <p role="status" className="text-[12px] text-slate">
        {operator ? 'Taking you to the logistics portal…' : 'Checking your access…'}
      </p>
    );
  } else if (viewer.me === undefined) {
    body = (
      <EmptyState
        tone="error"
        title="This account isn't a Park Agent"
        body="A Park hub has not added you as an agent, or you were removed. Ask your hub's primary agent or Komtru support, or sign in with another account."
        action={
          <Button type="button" onClick={leave}>
            Sign in again
          </Button>
        }
      />
    );
  } else {
    body = children({ ...viewer, me: viewer.me });
  }

  return (
    <ConsoleShell
      brandLabel="Komtru Park"
      nav={nav}
      navLabel="Agent"
      navFooter={footer}
      title={title}
      {...(description === undefined ? {} : { description })}
    >
      {body}
    </ConsoleShell>
  );
}
