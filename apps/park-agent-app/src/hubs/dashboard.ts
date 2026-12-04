// The dashboard's four groups, in the order the epic fixes: Arriving, Awaiting pickup, Exceptions, then the
// handover log. Grouped from the parcel list the agent is already allowed to read, at the hub on screen.
import type { ParkParcel } from '@komtru/api-client';

export interface DashboardGroups {
  arriving: ParkParcel[];
  awaitingPickup: ParkParcel[];
  exceptions: ParkParcel[];
  handoverLog: ParkParcel[];
}

const newestFirst = (a: ParkParcel, b: ParkParcel): number => b.updatedAt.localeCompare(a.updatedAt);

export function groupParcels(parcels: readonly ParkParcel[], hubId: string): DashboardGroups {
  const here = parcels.filter((parcel) => parcel.hubId === hubId).sort(newestFirst);
  return {
    arriving: here.filter((p) => p.status === 'AWAITING_SOURCE_DROPOFF' || p.status === 'IN_TRANSIT'),
    awaitingPickup: here.filter((p) => p.status === 'AT_SOURCE_HUB' || p.status === 'AT_DESTINATION_HUB'),
    exceptions: here.filter((p) => p.status === 'EXCEPTION'),
    handoverLog: here.filter((p) => p.status === 'RELEASED'),
  };
}

export interface StatusChip {
  label: string;
  tone: 'awaiting' | 'protected' | 'risk' | 'verifying';
}

/** The chip a parcel row carries. Says only what the status says: nothing about inspection, which it does not carry. */
export function chipFor(parcel: ParkParcel): StatusChip {
  switch (parcel.status) {
    case 'AWAITING_SOURCE_DROPOFF':
      return { label: 'Expecting drop-off', tone: 'verifying' };
    case 'IN_TRANSIT':
      return { label: 'On its way here', tone: 'verifying' };
    case 'AT_SOURCE_HUB':
      return { label: 'In your custody', tone: 'awaiting' };
    case 'AT_DESTINATION_HUB':
      return { label: 'Awaiting pickup', tone: 'awaiting' };
    case 'EXCEPTION':
      return { label: 'On hold', tone: 'risk' };
    case 'RELEASED':
      return { label: 'Handed over', tone: 'protected' };
  }
}

/** A trade code is what the agent types or scans; compare it the way the server does, ignoring case and spaces. */
export const normaliseReference = (reference: string): string => reference.trim().toUpperCase();

export function findByReference(parcels: readonly ParkParcel[], reference: string): ParkParcel | undefined {
  const wanted = normaliseReference(reference);
  if (wanted.length < 3) return undefined;
  return parcels.find(
    (parcel) =>
      (parcel.tradeCode !== null && normaliseReference(parcel.tradeCode) === wanted) ||
      (parcel.waybill !== null && normaliseReference(parcel.waybill) === wanted),
  );
}
