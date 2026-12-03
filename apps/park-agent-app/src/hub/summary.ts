// What the landing page says about the signed-in agent, as a plain function so it can be tested without a
// browser. Only what `GET /logistics/me` returns: there is no agent-facing hub endpoint yet, so the hub's
// own name, code and status are not shown (see the app's CLAUDE.md).
import type { LogisticsMe } from '@komtru/api-client';

export interface AgentSummary {
  heading: string;
  role: string;
  /** Whether the company is the Park company; false means this person belongs in the logistics portal. */
  isPark: boolean;
}

export function summarise(me: Pick<LogisticsMe, 'company' | 'member'>): AgentSummary {
  return {
    heading: me.company.name,
    role: me.member.role === 'ADMIN' ? 'Primary agent' : 'Agent',
    isPark: me.company.isDefault,
  };
}
