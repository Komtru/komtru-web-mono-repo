// Activation (design §7.4 step 1, TO-PA3): what approving a hub application DOES, and every part of it
// runs in the caller's transaction:
//   1. every check is resolved: identity, authority, hub details, no duplicate terminal
//   2. the hub exists, ACTIVE and OPEN, verified now, with a review date
//   3. the applicant is a Park company OPERATOR (INVITED until their first logistics sign-in)
//   4. their assignment row carries the exact permission flags
//   5. the hub's history, `park.hub.created` and `park.hub.activated` are written
// A failure at any step rolls back all of it: there is no hub with no agent, and no agent with no hub.
// No bank or payout detail is collected, because hubs are never paid through Komtru (C23).
import { sql } from 'drizzle-orm';
import { isUniqueViolation } from '../../../db/errors.js';
import { ApiError } from '../../../platform/errors.js';
import { publish, type Tx } from '../../../platform/events/publish.js';
import { addParkOperator } from '../../logistics/index.js';
import { unresolvedChecks, type UnresolvedCheck } from '../domain/evidence.js';
import { REVIEW_INTERVAL_DAYS, hubCode } from '../domain/hub.js';
import { parkHubActivated, parkHubCreated } from '../domain/events.js';
import type { ParkHubApplication } from '../infrastructure/postgres/schema/applications.js';
import { parkHubAgents } from '../infrastructure/postgres/schema/agents.js';
import { parkHubEvents, parkHubs } from '../infrastructure/postgres/schema/hubs.js';
import { PARK_AUDIT, writeParkAudit, type StaffActor } from './audit.js';
import { buildEvidence } from './evidence.service.js';
import type { ParkPorts } from './ports.js';

export interface Activated {
  hubId: string;
  code: string;
  memberId: string;
}

const CHECK_LABELS: Record<UnresolvedCheck, string> = {
  IDENTITY: 'the applicant has not completed identity verification',
  AUTHORITY: 'the proof of authorization has not been confirmed',
  HUB_DETAILS: 'the hub details are incomplete or the city is not active',
  DUPLICATE_HUB: 'another hub already claims this terminal',
};

export const checksUnresolved = (open: readonly UnresolvedCheck[]): ApiError =>
  new ApiError(
    409,
    'CONFLICT',
    'The checks are not all resolved',
    `It cannot be approved yet: ${open.map((check) => CHECK_LABELS[check]).join('; ')}.`,
    undefined,
    { unresolved: [...open] },
  );

export async function activateHub(
  tx: Tx,
  ports: Pick<ParkPorts, 'locationLabels'>,
  input: { application: ParkHubApplication; actor: StaffActor; reason: string },
): Promise<Activated> {
  const { application: app, actor, reason } = input;
  if (!app.operatorName || !app.branchName || !app.addressLine || !app.cityId) {
    throw new Error('park: an application with no operator, branch, address or city cannot be activated');
  }
  const open = unresolvedChecks(await buildEvidence(tx, ports, app));
  if (open.length > 0) throw checksUnresolved(open);

  const now = new Date();
  const reviewDueAt = new Date(now.getTime() + REVIEW_INTERVAL_DAYS * 24 * 60 * 60 * 1000);
  const sequence = (await tx.execute<{ n: string }>(sql`SELECT nextval('park.hub_code_seq')::text AS n`))
    .rows[0];
  if (!sequence) throw new Error('park: the hub code sequence returned nothing');
  const code = hubCode(app.branchName, Number(sequence.n));

  let hub: typeof parkHubs.$inferSelect | undefined;
  try {
    // A savepoint: a unique violation aborts a Postgres transaction, and the caller turns it into a 409.
    [hub] = await tx.transaction((savepoint) =>
      savepoint
        .insert(parkHubs)
        .values({
          code,
          name: app.branchName ?? '',
          operatorName: app.operatorName ?? '',
          branch: app.branchName ?? '',
          cityId: app.cityId ?? '',
          addressLine: app.addressLine ?? '',
          landmark: app.landmark,
          operatingHours: app.operatingHours,
          status: 'ACTIVE',
          operatingState: 'OPEN',
          verifiedAt: now,
          reviewDueAt,
        })
        .returning(),
    );
  } catch (error) {
    // The index decides, so two approvals for one terminal cannot both win.
    if (isUniqueViolation(error, 'park_hubs_one_live_claim')) throw checksUnresolved(['DUPLICATE_HUB']);
    throw error;
  }
  if (!hub) throw new Error('park: a hub insert returned no row');

  const operator = await addParkOperator(tx, { userId: app.applicantUserId, invitedByUserId: actor.userId });
  await tx.insert(parkHubAgents).values({
    hubId: hub.id,
    memberId: operator.memberId,
    userId: app.applicantUserId,
    // The exact flags of a primary agent. Release rights are the sensitive one, so a named TrustOps
    // approver is on the row (a CHECK refuses can_release without one).
    canReceive: true,
    canInspect: true,
    canRelease: true,
    canAddStaff: true,
    roleLabel: 'PRIMARY_AGENT',
    status: operator.status === 'ACTIVE' ? 'ACTIVE' : 'INVITED',
    releaseApprovedBy: actor.userId,
    grantedBy: actor.userId,
  });
  await tx.insert(parkHubEvents).values({
    hubId: hub.id,
    action: 'ACTIVATED',
    actorUserId: actor.userId,
    reason,
    detail: `Application ${app.id}`,
  });
  await writeParkAudit(tx, actor, PARK_AUDIT.HUB_ACTIVATED, {
    subjectUserId: app.applicantUserId,
    metadata: { hubId: hub.id, code, applicationId: app.id, cityId: app.cityId, reason },
  });

  await publish(tx, parkHubCreated, {
    payload: { hubId: hub.id, code, cityId: app.cityId, applicationId: app.id },
    aggregateType: 'park.hub',
    aggregateId: hub.id,
    actor: { type: 'STAFF', id: actor.userId },
  });
  await publish(tx, parkHubActivated, {
    payload: {
      hubId: hub.id,
      code,
      cityId: app.cityId,
      primaryAgentUserId: app.applicantUserId,
      activatedByUserId: actor.userId,
    },
    aggregateType: 'park.hub',
    aggregateId: hub.id,
    actor: { type: 'STAFF', id: actor.userId },
  });
  return { hubId: hub.id, code, memberId: operator.memberId };
}
