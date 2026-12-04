// What an agent may do at a hub, from the assignment flags `GET /park/agent/me` returns. The server re-reads
// the flags on every request and refuses what they forbid; this is only so a screen does not offer a button
// the server would refuse. A flag the screen does not know is a flag the agent does not have.
import type { ParkAgentAssignment, ParkParcel } from '@komtru/api-client';

export interface HubPermissions {
  receive: boolean;
  inspect: boolean;
  release: boolean;
  /** Any custody flag: PA10 is a safety valve, so a receive-only agent can still report a crushed box. */
  raiseIncident: boolean;
}

export const NO_PERMISSIONS: HubPermissions = {
  receive: false,
  inspect: false,
  release: false,
  raiseIncident: false,
};

export function permissionsOf(assignment: ParkAgentAssignment | undefined): HubPermissions {
  if (assignment === undefined) return NO_PERMISSIONS;
  const { canReceive, canInspect, canRelease } = assignment;
  return {
    receive: canReceive,
    inspect: canInspect,
    release: canRelease,
    raiseIncident: canReceive || canInspect || canRelease,
  };
}

/** The states a parcel can be inspected in: in the agent's hands, not gone, not already frozen. */
const INSPECTABLE: readonly ParkParcel['status'][] = ['AT_SOURCE_HUB', 'AT_DESTINATION_HUB'];

export const canInspectParcel = (parcel: Pick<ParkParcel, 'status'>, can: HubPermissions): boolean =>
  can.inspect && INSPECTABLE.includes(parcel.status);

/**
 * The states a parcel may be handed to the buyer from (U4), mirroring the server's `canRelease`.
 *
 * `AT_DESTINATION_HUB` always; `AT_SOURCE_HUB` only when one hub is both ends of the journey — a null
 * `originHubId` is the seller declining an origin hub, which leaves the destination hub holding the parcel
 * from drop-off to pickup. A parcel still in transit, or frozen, is not releasable by anyone.
 */
export const canReleaseParcel = (
  parcel: Pick<ParkParcel, 'status' | 'originHubId' | 'destinationHubId'>,
  can: HubPermissions,
): boolean => {
  if (!can.release) return false;
  if (parcel.status === 'AT_DESTINATION_HUB') return true;
  const sameHub = parcel.originHubId === null || parcel.originHubId === parcel.destinationHubId;
  return parcel.status === 'AT_SOURCE_HUB' && sameHub;
};

/** An incident can be raised on any live parcel; the server refuses one already released. */
export const canReportOnParcel = (parcel: Pick<ParkParcel, 'status'>, can: HubPermissions): boolean =>
  can.raiseIncident && parcel.status !== 'RELEASED' && parcel.status !== 'EXCEPTION';
