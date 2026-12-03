// What the park module listens to. One thing so far: login is acceptance (m2 §2), so the agent's first
// logistics sign-in moves their Park membership INVITED -> ACTIVE, and their hub assignment follows it.
// Runs inside the bus's claim transaction, so a redelivery is a no-op.
import { and, eq } from 'drizzle-orm';
import type { Tx } from '../../../platform/events/publish.js';
import { parkHubAgents } from '../infrastructure/postgres/schema/agents.js';

export async function onMemberActivated(tx: Tx, input: { memberId: string }): Promise<void> {
  // Only INVITED: a SUSPENDED assignment (its hub is suspended) stays suspended until the hub is reinstated.
  await tx
    .update(parkHubAgents)
    .set({ status: 'ACTIVE', updatedAt: new Date() })
    .where(and(eq(parkHubAgents.memberId, input.memberId), eq(parkHubAgents.status, 'INVITED')));
}
