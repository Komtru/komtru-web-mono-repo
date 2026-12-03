// A hub's life after activation (T-091, TO-PA4, OP-09): suspend custody rights, reinstate, request
// re-verification (the authorization review date), change the primary agent, temporarily close.
//
// Every action is ONE transaction holding the hub row (locked), its append-only history row, identity's
// audit row and the outbox event, and every one needs a reason. Nothing here takes the hub's money,
// because there is none (C23). The lifecycle never deletes: a suspended agent's row is kept, and so is a
// replaced primary agent's.
import { and, asc, count, desc, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import { ApiError } from '../../../platform/errors.js';
import { publish, type Tx } from '../../../platform/events/publish.js';
import { users, VERIFICATION_LEVELS } from '../../identity/index.js';
import { addParkOperator, logisticsCompanyMembers } from '../../logistics/index.js';
import { IDENTITY_VERIFIED_LEVEL } from '../domain/evidence.js';
import { parkHubLifecycleChanged, parkHubSuspended } from '../domain/events.js';
import {
  canTransitionHub,
  type HubStatus,
  type LifecycleAction,
  type OperatingState,
} from '../domain/hub.js';
import { parkHubApplications } from '../infrastructure/postgres/schema/applications.js';
import { parkHubAgents, type ParkHubAgent } from '../infrastructure/postgres/schema/agents.js';
import { parkHubEvents, parkHubs, type ParkHub } from '../infrastructure/postgres/schema/hubs.js';
import { PARK_AUDIT, writeParkAudit, type ParkAuditAction, type StaffActor } from './audit.js';
import type { ParkPorts } from './ports.js';

const notFound = () => new ApiError(404, 'NOT_FOUND', 'No such hub');

const invalid = (hub: Pick<ParkHub, 'status' | 'operatingState'>, title: string) =>
  new ApiError(409, 'INVALID_TRANSITION', title, undefined, undefined, {
    status: hub.status,
    operatingState: hub.operatingState,
  });

export interface LifecycleInput {
  actor: StaffActor;
  hubId: string;
  reason: string;
}

export interface HubResult {
  hubId: string;
  code: string;
  status: HubStatus;
  operatingState: OperatingState;
  reviewDueAt: Date | null;
}

const resultOf = (hub: ParkHub): HubResult => ({
  hubId: hub.id,
  code: hub.code,
  status: hub.status,
  operatingState: hub.operatingState,
  reviewDueAt: hub.reviewDueAt,
});

/** Locks the hub, runs the change, and writes the history and audit rows with the reason. */
async function act(
  db: Db,
  input: LifecycleInput,
  audit: ParkAuditAction,
  action: LifecycleAction,
  change: (
    tx: Tx,
    hub: ParkHub,
  ) => Promise<{ hub: ParkHub; detail?: string; metadata?: Record<string, unknown> }>,
): Promise<HubResult> {
  const reason = input.reason.trim();
  if (reason.length === 0) {
    throw new ApiError(400, 'VALIDATION_FAILED', 'A reason is required', 'Say why you are doing this', [
      { path: 'reason', message: 'Required' },
    ]);
  }
  return db.transaction(async (tx) => {
    const [locked] = await tx.select().from(parkHubs).where(eq(parkHubs.id, input.hubId)).for('update');
    if (!locked) throw notFound();
    const changed = await change(tx, locked);
    await tx.insert(parkHubEvents).values({
      hubId: locked.id,
      action,
      actorUserId: input.actor.userId,
      reason,
      ...(changed.detail === undefined ? {} : { detail: changed.detail }),
    });
    await writeParkAudit(tx, input.actor, audit, {
      metadata: { hubId: locked.id, code: locked.code, reason, ...changed.metadata },
    });
    return resultOf(changed.hub);
  });
}

const touch = async (
  tx: Tx,
  hubId: string,
  values: Partial<typeof parkHubs.$inferInsert>,
): Promise<ParkHub> => {
  const [hub] = await tx
    .update(parkHubs)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(parkHubs.id, hubId))
    .returning();
  if (!hub) throw notFound();
  return hub;
};

/**
 * Suspension takes custody rights away: the hub is SUSPENDED and every live agent assignment with it, in
 * one transaction. It is not offered to customers (it is no longer ACTIVE and OPEN), and an agent's next
 * request finds the assignment SUSPENDED.
 */
export async function suspendHub(db: Db, input: LifecycleInput): Promise<HubResult> {
  return act(db, input, PARK_AUDIT.HUB_SUSPENDED, 'SUSPENDED', async (tx, hub) => {
    if (!canTransitionHub(hub.status, 'SUSPENDED')) throw invalid(hub, 'Only an active hub can be suspended');
    const suspended = await tx
      .update(parkHubAgents)
      .set({ status: 'SUSPENDED', updatedAt: new Date() })
      .where(and(eq(parkHubAgents.hubId, hub.id), inArray(parkHubAgents.status, ['INVITED', 'ACTIVE'])))
      .returning({ id: parkHubAgents.id });
    const updated = await touch(tx, hub.id, { status: 'SUSPENDED' });
    await publish(tx, parkHubSuspended, {
      payload: { hubId: hub.id, code: hub.code, cityId: hub.cityId, reason: input.reason.trim() },
      aggregateType: 'park.hub',
      aggregateId: hub.id,
      actor: { type: 'STAFF', id: input.actor.userId },
    });
    return { hub: updated, metadata: { agentsSuspended: suspended.length } };
  });
}

/** The reverse: the hub is ACTIVE again and its suspended agents return to what their membership says. */
export async function reinstateHub(db: Db, input: LifecycleInput): Promise<HubResult> {
  return act(db, input, PARK_AUDIT.HUB_REINSTATED, 'REINSTATED', async (tx, hub) => {
    if (!canTransitionHub(hub.status, 'ACTIVE') || hub.status !== 'SUSPENDED') {
      throw invalid(hub, 'Only a suspended hub can be reinstated');
    }
    const agents = await tx
      .select({ agent: parkHubAgents, memberStatus: logisticsCompanyMembers.status })
      .from(parkHubAgents)
      .innerJoin(logisticsCompanyMembers, eq(logisticsCompanyMembers.id, parkHubAgents.memberId))
      .where(and(eq(parkHubAgents.hubId, hub.id), eq(parkHubAgents.status, 'SUSPENDED')));
    for (const { agent, memberStatus } of agents) {
      // A member removed from Park while the hub was suspended does not come back through the hub.
      const status =
        memberStatus === 'ACTIVE' ? 'ACTIVE' : memberStatus === 'INVITED' ? 'INVITED' : 'REMOVED';
      await tx
        .update(parkHubAgents)
        .set(
          status === 'REMOVED'
            ? {
                status,
                revokedAt: new Date(),
                revokedBy: input.actor.userId,
                revokeReason: 'The Park membership ended while the hub was suspended',
                updatedAt: new Date(),
              }
            : { status, updatedAt: new Date() },
        )
        .where(eq(parkHubAgents.id, agent.id));
    }
    const updated = await touch(tx, hub.id, { status: 'ACTIVE' });
    await publish(tx, parkHubLifecycleChanged, {
      payload: {
        hubId: hub.id,
        code: hub.code,
        cityId: hub.cityId,
        action: 'REINSTATED',
        reason: input.reason.trim(),
      },
      aggregateType: 'park.hub',
      aggregateId: hub.id,
      actor: { type: 'STAFF', id: input.actor.userId },
    });
    return { hub: updated, metadata: { agentsRestored: agents.length } };
  });
}

/** Sets the authorization review date. Nothing else changes: the hub keeps working while it is re-verified. */
export async function requestReverification(
  db: Db,
  input: LifecycleInput & { reviewDueAt?: Date | undefined },
): Promise<HubResult> {
  return act(
    db,
    input,
    PARK_AUDIT.HUB_REVERIFICATION_REQUESTED,
    'REVERIFICATION_REQUESTED',
    async (tx, hub) => {
      if (hub.status === 'PENDING')
        throw invalid(hub, 'A hub that is not yet active has nothing to re-verify');
      const due = input.reviewDueAt ?? new Date();
      const updated = await touch(tx, hub.id, { reviewDueAt: due });
      await publish(tx, parkHubLifecycleChanged, {
        payload: {
          hubId: hub.id,
          code: hub.code,
          cityId: hub.cityId,
          action: 'REVERIFICATION_REQUESTED',
          reason: input.reason.trim(),
        },
        aggregateType: 'park.hub',
        aggregateId: hub.id,
        actor: { type: 'STAFF', id: input.actor.userId },
      });
      return {
        hub: updated,
        detail: `Review due ${due.toISOString()}`,
        metadata: { reviewDueAt: due.toISOString() },
      };
    },
  );
}

/** Temporarily close an ACTIVE hub: it stays verified, but is not taking parcels (and is not offered). */
export async function closeHub(db: Db, input: LifecycleInput): Promise<HubResult> {
  return act(db, input, PARK_AUDIT.HUB_CLOSED, 'CLOSED', async (tx, hub) => {
    if (hub.status !== 'ACTIVE' || hub.operatingState === 'CLOSED') {
      throw invalid(hub, 'Only an open, active hub can be closed');
    }
    const updated = await touch(tx, hub.id, { operatingState: 'CLOSED' });
    await publish(tx, parkHubLifecycleChanged, {
      payload: {
        hubId: hub.id,
        code: hub.code,
        cityId: hub.cityId,
        action: 'CLOSED',
        reason: input.reason.trim(),
      },
      aggregateType: 'park.hub',
      aggregateId: hub.id,
      actor: { type: 'STAFF', id: input.actor.userId },
    });
    return { hub: updated };
  });
}

export async function reopenHub(db: Db, input: LifecycleInput): Promise<HubResult> {
  return act(db, input, PARK_AUDIT.HUB_REOPENED, 'REOPENED', async (tx, hub) => {
    if (hub.status !== 'ACTIVE' || hub.operatingState === 'OPEN') {
      throw invalid(hub, 'Only a closed, active hub can be reopened');
    }
    const updated = await touch(tx, hub.id, { operatingState: 'OPEN' });
    await publish(tx, parkHubLifecycleChanged, {
      payload: {
        hubId: hub.id,
        code: hub.code,
        cityId: hub.cityId,
        action: 'REOPENED',
        reason: input.reason.trim(),
      },
      aggregateType: 'park.hub',
      aggregateId: hub.id,
      actor: { type: 'STAFF', id: input.actor.userId },
    });
    return { hub: updated };
  });
}

/**
 * Change the primary agent. The new one gets the full set of flags, with this staff member as the release
 * approver; the old one stays on the hub as STAFF with receive and inspect only (least privilege: release
 * and adding staff are what made them primary). A person who is not yet at the hub is made a Park
 * operator first (INVITED until their first sign-in). Exactly one live primary agent remains, which the
 * partial unique index would refuse to let be otherwise.
 */
export async function changePrimaryAgent(
  db: Db,
  input: LifecycleInput & { newPrimaryUserId: string },
): Promise<HubResult & { primaryAgentUserId: string }> {
  const result = await act(
    db,
    input,
    PARK_AUDIT.HUB_PRIMARY_AGENT_CHANGED,
    'PRIMARY_AGENT_CHANGED',
    async (tx, hub) => {
      if (hub.status === 'PENDING')
        throw invalid(hub, 'A hub that is not yet active has no agents to change');
      const [target] = await tx
        .select({ status: users.status, level: users.verificationLevel })
        .from(users)
        .where(eq(users.id, input.newPrimaryUserId));
      if (target?.status !== 'ACTIVE') {
        throw new ApiError(422, 'VALIDATION_FAILED', 'That account cannot run a hub', undefined, [
          { path: 'newPrimaryUserId', message: 'must be an active account' },
        ]);
      }
      // The same identity gate activation applies: release rights over custody never go to an unverified account.
      if (Math.max(VERIFICATION_LEVELS.indexOf(target.level), 0) < IDENTITY_VERIFIED_LEVEL) {
        throw new ApiError(422, 'VALIDATION_FAILED', 'That account cannot run a hub', undefined, [
          { path: 'newPrimaryUserId', message: 'must have a verified identity' },
        ]);
      }
      const live = await tx
        .select()
        .from(parkHubAgents)
        .where(and(eq(parkHubAgents.hubId, hub.id), ne(parkHubAgents.status, 'REMOVED')))
        .for('update');
      const current = live.find((agent) => agent.roleLabel === 'PRIMARY_AGENT');
      if (current?.userId === input.newPrimaryUserId) {
        throw new ApiError(409, 'CONFLICT', 'That person is already the primary agent');
      }
      if (current) {
        await tx
          .update(parkHubAgents)
          .set({ roleLabel: 'STAFF', canRelease: false, canAddStaff: false, updatedAt: new Date() })
          .where(eq(parkHubAgents.id, current.id));
      }
      const operator = await addParkOperator(tx, {
        userId: input.newPrimaryUserId,
        invitedByUserId: input.actor.userId,
      });
      const status: ParkHubAgent['status'] =
        hub.status === 'SUSPENDED' ? 'SUSPENDED' : operator.status === 'ACTIVE' ? 'ACTIVE' : 'INVITED';
      const flags = {
        canReceive: true,
        canInspect: true,
        canRelease: true,
        canAddStaff: true,
        roleLabel: 'PRIMARY_AGENT' as const,
        releaseApprovedBy: input.actor.userId,
        grantedBy: input.actor.userId,
        grantedAt: new Date(),
        status,
        updatedAt: new Date(),
      };
      const existing = live.find((agent) => agent.userId === input.newPrimaryUserId);
      if (existing) {
        await tx.update(parkHubAgents).set(flags).where(eq(parkHubAgents.id, existing.id));
      } else {
        await tx.insert(parkHubAgents).values({
          hubId: hub.id,
          memberId: operator.memberId,
          userId: input.newPrimaryUserId,
          ...flags,
        });
      }
      await publish(tx, parkHubLifecycleChanged, {
        payload: {
          hubId: hub.id,
          code: hub.code,
          cityId: hub.cityId,
          action: 'PRIMARY_AGENT_CHANGED',
          reason: input.reason.trim(),
        },
        aggregateType: 'park.hub',
        aggregateId: hub.id,
        actor: { type: 'STAFF', id: input.actor.userId },
      });
      return {
        hub: await touch(tx, hub.id, {}),
        detail: `From ${current?.userId ?? 'nobody'} to ${input.newPrimaryUserId}`,
        metadata: { fromUserId: current?.userId ?? null, toUserId: input.newPrimaryUserId },
      };
    },
  );
  return { ...result, primaryAgentUserId: input.newPrimaryUserId };
}

// --- reads (OP-09) ----------------------------------------------------------------------------------

export interface HubListInput {
  status?: HubStatus | undefined;
  operatingState?: OperatingState | undefined;
  cityId?: string | undefined;
  stateId?: string | undefined;
  q?: string | undefined;
  page: number;
  limit: number;
}

export interface HubListItem {
  id: string;
  code: string;
  name: string;
  operatorName: string;
  cityId: string;
  cityName: string | null;
  stateName: string | null;
  status: HubStatus;
  operatingState: OperatingState;
  verifiedAt: Date | null;
  reviewDueAt: Date | null;
  primaryAgent: { userId: string; publicId: string; status: string } | null;
  createdAt: Date;
}

const escapeLike = (value: string): string => value.replace(/[\\%_]/g, '\\$&');

async function itemsFor(
  db: Db,
  ports: Pick<ParkPorts, 'locationLabels'>,
  rows: ParkHub[],
): Promise<HubListItem[]> {
  const labels = await ports.locationLabels(rows.map((row) => row.cityId));
  const primaries =
    rows.length === 0
      ? []
      : await db
          .select({
            hubId: parkHubAgents.hubId,
            userId: parkHubAgents.userId,
            status: parkHubAgents.status,
            publicId: users.publicId,
          })
          .from(parkHubAgents)
          .innerJoin(users, eq(users.id, parkHubAgents.userId))
          .where(
            and(
              inArray(
                parkHubAgents.hubId,
                rows.map((row) => row.id),
              ),
              eq(parkHubAgents.roleLabel, 'PRIMARY_AGENT'),
              ne(parkHubAgents.status, 'REMOVED'),
            ),
          );
  return rows.map((hub) => {
    const label = labels.find((entry) => entry.cityId === hub.cityId);
    const primary = primaries.find((entry) => entry.hubId === hub.id);
    return {
      id: hub.id,
      code: hub.code,
      name: hub.name,
      operatorName: hub.operatorName,
      cityId: hub.cityId,
      cityName: label?.cityName ?? null,
      stateName: label?.stateName ?? null,
      status: hub.status,
      operatingState: hub.operatingState,
      verifiedAt: hub.verifiedAt,
      reviewDueAt: hub.reviewDueAt,
      primaryAgent: primary
        ? { userId: primary.userId, publicId: primary.publicId, status: primary.status }
        : null,
      createdAt: hub.createdAt,
    };
  });
}

export async function listHubs(
  db: Db,
  ports: Pick<ParkPorts, 'locationLabels' | 'cityIdsOfState'>,
  input: HubListInput,
): Promise<{ items: HubListItem[]; page: number; limit: number; total: number }> {
  const stateCities = input.stateId ? await ports.cityIdsOfState(input.stateId) : undefined;
  const pattern = input.q ? `%${escapeLike(input.q.trim())}%` : undefined;
  const where = and(
    input.status ? eq(parkHubs.status, input.status) : undefined,
    input.operatingState ? eq(parkHubs.operatingState, input.operatingState) : undefined,
    input.cityId ? eq(parkHubs.cityId, input.cityId) : undefined,
    stateCities ? (stateCities.length > 0 ? inArray(parkHubs.cityId, stateCities) : sql`false`) : undefined,
    pattern
      ? or(
          ilike(parkHubs.name, pattern),
          ilike(parkHubs.code, pattern),
          ilike(parkHubs.operatorName, pattern),
        )
      : undefined,
  );
  const rows = await db
    .select()
    .from(parkHubs)
    .where(where)
    .orderBy(desc(parkHubs.createdAt), asc(parkHubs.id))
    .limit(input.limit)
    .offset((input.page - 1) * input.limit);
  const [total] = await db.select({ n: count() }).from(parkHubs).where(where);

  return {
    items: await itemsFor(db, ports, rows),
    page: input.page,
    limit: input.limit,
    total: total?.n ?? 0,
  };
}

export interface HubDetail extends HubListItem {
  branch: string;
  addressLine: string;
  landmark: string | null;
  operatingHours: string | null;
  applicationId: string | null;
  agents: {
    id: string;
    userId: string;
    publicId: string;
    username: string | null;
    verificationLevelName: string;
    roleLabel: string;
    status: string;
    canReceive: boolean;
    canInspect: boolean;
    canRelease: boolean;
    canAddStaff: boolean;
    grantedAt: Date;
  }[];
  history: {
    action: LifecycleAction;
    actorUserId: string | null;
    reason: string;
    detail: string | null;
    createdAt: Date;
  }[];
}

export async function getHubDetail(
  db: Db,
  ports: Pick<ParkPorts, 'locationLabels' | 'cityIdsOfState'>,
  hubId: string,
): Promise<HubDetail> {
  const [hub] = await db.select().from(parkHubs).where(eq(parkHubs.id, hubId));
  if (!hub) throw notFound();
  const [item] = await itemsFor(db, ports, [hub]);
  if (!item) throw notFound();
  const agents = await db
    .select({
      agent: parkHubAgents,
      publicId: users.publicId,
      username: users.username,
      level: users.verificationLevel,
    })
    .from(parkHubAgents)
    .innerJoin(users, eq(users.id, parkHubAgents.userId))
    .where(and(eq(parkHubAgents.hubId, hub.id), ne(parkHubAgents.status, 'REMOVED')))
    .orderBy(asc(parkHubAgents.grantedAt));
  const history = await db
    .select()
    .from(parkHubEvents)
    .where(eq(parkHubEvents.hubId, hub.id))
    .orderBy(desc(parkHubEvents.createdAt));
  const [application] = await db
    .select({ id: parkHubApplications.id })
    .from(parkHubApplications)
    .where(eq(parkHubApplications.hubId, hub.id));
  return {
    ...item,
    branch: hub.branch,
    addressLine: hub.addressLine,
    landmark: hub.landmark,
    operatingHours: hub.operatingHours,
    applicationId: application?.id ?? null,
    agents: agents.map(({ agent, publicId, username, level }) => ({
      id: agent.id,
      userId: agent.userId,
      publicId,
      username,
      verificationLevelName: VERIFICATION_LEVELS.includes(level) ? level : 'UNVERIFIED',
      roleLabel: agent.roleLabel,
      status: agent.status,
      canReceive: agent.canReceive,
      canInspect: agent.canInspect,
      canRelease: agent.canRelease,
      canAddStaff: agent.canAddStaff,
      grantedAt: agent.grantedAt,
    })),
    history: history.map((entry) => ({
      action: entry.action,
      actorUserId: entry.actorUserId,
      reason: entry.reason,
      detail: entry.detail,
      createdAt: entry.createdAt,
    })),
  };
}
