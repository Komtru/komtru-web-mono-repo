// What the park module listens to. One thing so far: login is acceptance (m2 §2), so the agent's first
// logistics sign-in moves their Park membership INVITED -> ACTIVE, and their hub assignment follows it.
// Runs inside the bus's claim transaction, so a redelivery is a no-op.
import { and, eq } from 'drizzle-orm';
import type { Tx } from '../../../platform/events/publish.js';
import { parkHubAgents } from '../infrastructure/postgres/schema/agents.js';

/**
 * Activates the hub assignments behind a Park membership, and says which hubs changed.
 *
 * The hub ids matter to the caller: a hub with a `can_release` agent who had not signed in yet was not
 * serviceable (§7.8 counts ACTIVE assignments only), and becomes serviceable on this very update. The
 * coverage cache answers for 300 seconds, so the module's subscriber forgets each returned hub's city —
 * which it can only do if this function reports them. A redelivery updates nothing and returns `[]`,
 * so the cache is not thrashed by a replayed event either.
 */
export async function onMemberActivated(tx: Tx, input: { memberId: string }): Promise<string[]> {
  // Only INVITED: a SUSPENDED assignment (its hub is suspended) stays suspended until the hub is reinstated.
  const activated = await tx
    .update(parkHubAgents)
    .set({ status: 'ACTIVE', updatedAt: new Date() })
    .where(and(eq(parkHubAgents.memberId, input.memberId), eq(parkHubAgents.status, 'INVITED')))
    .returning({ hubId: parkHubAgents.hubId });
  return [...new Set(activated.map((row) => row.hubId))];
}
