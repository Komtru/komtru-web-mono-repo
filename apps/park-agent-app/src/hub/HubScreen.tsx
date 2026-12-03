'use client';

import { EmptyState } from '@komtru/ui-kit';
import type { LogisticsMe } from '@komtru/api-client';
import { summarise } from './summary';

/**
 * The signed-in landing page. It names the agent's company and role from `GET /logistics/me` and says
 * plainly that arrivals, inspection and handover are not here yet: the backend has no agent-facing hub
 * endpoint (the hub reads are TrustOps', behind `park.view`), so this draws nothing it cannot back.
 */
export function HubScreen({ me }: { me: LogisticsMe }): React.JSX.Element {
  const summary = summarise(me);
  return (
    <section aria-label="Your hub" className="flex flex-col gap-[12px]">
      <p className="text-[14px] font-bold text-midnight-text">{summary.heading}</p>
      <p className="text-[12px] text-slate">You are signed in as {summary.role}.</p>
      <EmptyState
        title="Your hub's custody tools are coming"
        body="Logging arrivals, inspecting parcels and handing over with a PIN arrive in later releases."
      />
    </section>
  );
}
