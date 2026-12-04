'use client';

import {
  Button,
  EmptyState,
  MobileShell,
  Skeleton,
  StickyFooter,
  TopBar,
  type TopBarAction,
} from '@komtru/ui-kit';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { appSpec } from '../app-config';
import { destinationFor, logisticsUrl } from '../auth/destination';
import { HubProvider, useAgentHubs, useHub } from '../hubs/HubProvider';
import { useActionSnapshot, useActions } from '../queue/ActionProvider';
import { FooterSlotContext } from '../components/ScreenFooter';
import { ConnectionBanner } from './ConnectionBanner';
import { HubBar } from './HubBar';
import { signOut } from './sign-out';
import { useLogisticsViewer } from './viewer';

export interface AgentFrameProps {
  /** A screen inside a flow carries a title and a way back; the dashboard, the root, carries neither. */
  title?: string;
  back?: Omit<TopBarAction, 'badge'>;
  /** The screen's real actions, pinned to the foot of the viewport. */
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * The agent app's chrome, drawn only once the platform has said who this is. A member of any other company is
 * sent to the logistics portal (`GET /logistics/me` is what tells the two apart), a Park member with no active
 * hub assignment is told so, and an agent with one sees their hub named at the top of every screen. Never the
 * client's choice of company or hub: the server resolves both on every call.
 */
export function AgentFrame(props: AgentFrameProps): React.JSX.Element {
  const viewer = useLogisticsViewer();
  const router = useRouter();
  const queries = useQueryClient();
  const hubs = useAgentHubs();
  const actions = useActions();
  const { pending } = useActionSnapshot();

  const operator = viewer.me !== undefined && !viewer.me.company.isDefault;
  useEffect(() => {
    if (!operator || viewer.me === undefined) return;
    const destination = destinationFor(viewer.me, undefined, appSpec.homePath, logisticsUrl());
    if (destination.kind === 'logistics') {
      void signOut().finally(() => window.location.assign(destination.url));
    }
  }, [operator, viewer.me]);

  const leave = (): void => {
    // Unsent work belongs to this agent's session. Say so rather than send it out as the next person's.
    if (
      pending > 0 &&
      !window.confirm(
        `${String(pending)} ${pending === 1 ? 'action has' : 'actions have'} not reached Komtru. Signing out discards ${pending === 1 ? 'it' : 'them'}. Sign out anyway?`,
      )
    ) {
      return;
    }
    void actions.clear().finally(() => {
      void signOut().finally(() => {
        queries.clear();
        router.replace(appSpec.signInPath);
      });
    });
  };

  const bare = (body: React.ReactNode): React.JSX.Element => (
    <MobileShell>
      <Column>{body}</Column>
    </MobileShell>
  );

  if (viewer.loading || operator) {
    return bare(
      <p role="status" className="text-[12px] text-slate">
        {operator ? 'Taking you to the logistics portal…' : 'Checking your access…'}
      </p>,
    );
  }
  if (viewer.me === undefined) {
    return bare(
      <EmptyState
        tone="error"
        title="This account isn't a Park Agent"
        body="A Park hub has not added you as an agent, or you were removed. Ask your hub's primary agent or Komtru support, or sign in with another account."
        action={
          <Button type="button" onClick={leave}>
            Sign in again
          </Button>
        }
      />,
    );
  }
  if (hubs.isPending) {
    return bare(
      <div role="status" aria-label="Loading your hub">
        <Skeleton width="w60" />
        <Skeleton lines={3} />
      </div>,
    );
  }
  if (hubs.isError) {
    return bare(
      <EmptyState
        tone="error"
        title="We couldn't load your hub"
        body="Check your connection and try again. Nothing you have logged is lost."
        action={
          <Button
            type="button"
            onClick={() => {
              void hubs.refetch();
            }}
          >
            Try again
          </Button>
        }
      />,
    );
  }
  if (hubs.data.length === 0) {
    return bare(
      <EmptyState
        tone="error"
        title="You are not assigned to a hub"
        body="Your hub's primary agent assigns you, and Komtru approves release rights. Ask them, or contact Komtru support."
        action={
          <Button type="button" onClick={leave}>
            Sign out
          </Button>
        }
      />,
    );
  }

  return (
    <HubProvider assignments={hubs.data}>
      <Framed {...props} onSignOut={leave} pending={pending} />
    </HubProvider>
  );
}

function Column({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <div className="mx-auto w-full max-w-[480px]">{children}</div>;
}

function Framed({
  title,
  back,
  footer,
  children,
  onSignOut,
  pending,
}: AgentFrameProps & { onSignOut: () => void; pending: number }): React.JSX.Element {
  const { assignment, assignments, select } = useHub();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <MobileShell
      header={
        <>
          <HubBar
            assignment={assignment}
            assignments={assignments}
            onSelect={select}
            onSignOut={onSignOut}
            pending={pending}
          />
          {title !== undefined && <TopBar title={title} {...(back === undefined ? {} : { back })} />}
        </>
      }
      footer={
        <div ref={setSlot} className="sticky bottom-0 z-[5] mt-auto empty:hidden">
          {footer === undefined ? null : <StickyFooter>{footer}</StickyFooter>}
        </div>
      }
    >
      <FooterSlotContext.Provider value={slot}>
        <Column>
          <ConnectionBanner />
          {children}
        </Column>
      </FooterSlotContext.Provider>
    </MobileShell>
  );
}
