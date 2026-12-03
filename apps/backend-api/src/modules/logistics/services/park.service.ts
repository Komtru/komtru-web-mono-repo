// What the park module asks of logistics when a hub is activated (design §7.4 step 1): make the hub's
// agent a member of the Park company, at `INVITED` until their first logistics sign-in accepts it.
//
// A function of its own rather than `inviteMember`: Park's team is managed by Komtru staff
// (`PARK_TEAM_MANAGED_BY_STAFF`), not from the portal, and the person is already a verified account, so
// there is nothing to invite by address. It takes the caller's transaction, so the membership commits or
// rolls back with the activation that asked for it.
import { and, eq, inArray } from 'drizzle-orm';
import { ApiError } from '../../../platform/errors.js';
import { publish, type Tx } from '../../../platform/events/publish.js';
import { logisticsMemberInvited } from '../domain/events.js';
import { PARK_COMPANY_ID, PARK_COMPANY_NAME } from '../domain/company.js';
import { LIVE_MEMBER_STATUSES } from '../domain/membership.js';
import { logisticsCompanyMembers } from '../infrastructure/postgres/schema/index.js';

export interface ParkOperator {
  memberId: string;
  /** False when the person already held a live Park membership, which is kept as it is. */
  created: boolean;
  status: 'INVITED' | 'ACTIVE';
}

export async function addParkOperator(
  tx: Tx,
  input: { userId: string; invitedByUserId: string },
): Promise<ParkOperator> {
  const live = await tx
    .select({
      id: logisticsCompanyMembers.id,
      companyId: logisticsCompanyMembers.companyId,
      status: logisticsCompanyMembers.status,
    })
    .from(logisticsCompanyMembers)
    .where(
      and(
        eq(logisticsCompanyMembers.userId, input.userId),
        inArray(logisticsCompanyMembers.status, [...LIVE_MEMBER_STATUSES]),
      ),
    )
    .for('update');

  const inPark = live.find((row) => row.companyId === PARK_COMPANY_ID);
  if (inPark) {
    return { memberId: inPark.id, created: false, status: inPark.status === 'ACTIVE' ? 'ACTIVE' : 'INVITED' };
  }
  // One logistics company per person at a time: a courier's POC cannot also run a hub, so it is for
  // staff to settle with the person, not for an approval to resolve by itself.
  if (live.length > 0) {
    throw new ApiError(
      409,
      'ALREADY_HAS_ACTIVE_COMPANY',
      'Already with another logistics company',
      'This person is a member of a courier company, so they cannot run a Park hub until that ends.',
    );
  }

  const [member] = await tx
    .insert(logisticsCompanyMembers)
    .values({
      companyId: PARK_COMPANY_ID,
      userId: input.userId,
      role: 'OPERATOR',
      status: 'INVITED',
      invitedByUserId: input.invitedByUserId,
    })
    .returning({ id: logisticsCompanyMembers.id });
  if (!member) throw new Error('logistics: a Park membership insert returned no row');

  await publish(tx, logisticsMemberInvited, {
    payload: {
      memberId: member.id,
      companyId: PARK_COMPANY_ID,
      companyName: PARK_COMPANY_NAME,
      userId: input.userId,
      role: 'OPERATOR',
      via: 'LINKED',
    },
    aggregateType: 'logistics.member',
    aggregateId: member.id,
    actor: { type: 'STAFF', id: input.invitedByUserId },
  });
  return { memberId: member.id, created: true, status: 'INVITED' };
}
