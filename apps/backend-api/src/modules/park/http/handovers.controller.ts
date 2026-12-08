// PE1's read: the handover log. Thin, like the rest of the agent half: the hub is the caller's own
// assignment and the response carries no money (C23).
import type { z } from 'zod';
import { requireUserId, type Actor } from '../../../platform/http/principal.js';
import { handoverLog } from '../services/handovers.service.js';
import type { AgentHttpDeps } from './agent.controller.js';
import type { handoversQuery } from './validations.js';

export const handoversHandler = async (
  deps: AgentHttpDeps,
  ctx: { actor: Actor },
  query: z.output<typeof handoversQuery>,
) => {
  const custody = deps.custody();
  const log = await handoverLog(custody.db, {
    userId: requireUserId(ctx.actor, 'Sign in to the Park agent app'),
    ...(query.hubId === undefined ? {} : { hubId: query.hubId }),
    now: new Date(),
    limit: query.limit,
    offset: (query.page - 1) * query.limit,
  });
  const codes = await custody.ports.tradeCodes(log.items.map((item) => item.tradeId));
  return {
    hub: log.hub,
    counts: log.counts,
    items: log.items.map((item) => ({
      parcelId: item.parcelId,
      tradeCode: codes.get(item.tradeId) ?? null,
      hubId: item.hubId,
      releasedAt: item.releasedAt,
    })),
    page: query.page,
    limit: query.limit,
    total: log.total,
  };
};
