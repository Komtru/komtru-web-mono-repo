import type { ParkAgentAssignment, ParkParcel } from '@komtru/api-client';
import { describe, expect, it } from 'vitest';
import { chipFor, findByReference, groupParcels } from '../src/hubs/dashboard';
import { canInspectParcel, canReportOnParcel, permissionsOf } from '../src/hubs/permissions';

const HUB = '0190b0a0-0000-7000-8000-000000000002';
const OTHER = '0190b0a0-0000-7000-8000-000000000003';

const assignment = (flags: Partial<ParkAgentAssignment>): ParkAgentAssignment => ({
  hub: {
    id: HUB,
    code: 'H-JIB-004',
    name: 'Jibowu Park Hub',
    branch: 'Jibowu',
    addressLine: '1 Park Road',
    landmark: null,
    operatingHours: null,
    status: 'ACTIVE',
    operatingState: 'OPEN',
  },
  roleLabel: 'STAFF',
  canReceive: false,
  canInspect: false,
  canRelease: false,
  canAddStaff: false,
  ...flags,
});

let n = 10;
const parcel = (status: ParkParcel['status'], extra: Partial<ParkParcel> = {}): ParkParcel => ({
  id: `0190b0a0-0000-7000-8000-${String(n++).padStart(12, '0')}`,
  tradeCode: `KMT-${String(n)}`,
  status,
  statusBeforeException: null,
  leg: null,
  hubId: HUB,
  originHubId: null,
  destinationHubId: HUB,
  waybill: null,
  transitCarrier: null,
  driverPhone: null,
  vehiclePlate: null,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T09:00:00.000Z',
  ...extra,
});

describe('permissions', () => {
  it('gives an agent with no flags nothing, not even an incident', () => {
    expect(permissionsOf(assignment({ canAddStaff: true }))).toEqual({
      receive: false,
      inspect: false,
      release: false,
      raiseIncident: false,
    });
    expect(permissionsOf(undefined).receive).toBe(false);
  });

  it('lets a receive-only agent report an incident but not inspect', () => {
    const can = permissionsOf(assignment({ canReceive: true }));
    expect(can.raiseIncident).toBe(true);
    expect(canInspectParcel({ status: 'AT_SOURCE_HUB' }, can)).toBe(false);
    expect(canReportOnParcel({ status: 'AT_SOURCE_HUB' }, can)).toBe(true);
  });

  it('inspects only a parcel in custody and reports on nothing already closed or on hold', () => {
    const can = permissionsOf(assignment({ canInspect: true }));
    expect(canInspectParcel({ status: 'AT_DESTINATION_HUB' }, can)).toBe(true);
    expect(canInspectParcel({ status: 'IN_TRANSIT' }, can)).toBe(false);
    expect(canReportOnParcel({ status: 'RELEASED' }, can)).toBe(false);
    expect(canReportOnParcel({ status: 'EXCEPTION' }, can)).toBe(false);
  });
});

describe('dashboard groups', () => {
  it('groups the hub on screen in the fixed order and ignores another hub', () => {
    const groups = groupParcels(
      [
        parcel('IN_TRANSIT'),
        parcel('AWAITING_SOURCE_DROPOFF'),
        parcel('AT_DESTINATION_HUB'),
        parcel('EXCEPTION'),
        parcel('RELEASED'),
        parcel('AT_DESTINATION_HUB', { hubId: OTHER }),
      ],
      HUB,
    );
    expect(Object.keys(groups)).toEqual(['arriving', 'awaitingPickup', 'exceptions', 'handoverLog']);
    expect(groups.arriving).toHaveLength(2);
    expect(groups.awaitingPickup).toHaveLength(1);
    expect(groups.exceptions).toHaveLength(1);
    expect(groups.handoverLog).toHaveLength(1);
  });

  it('lists the newest first', () => {
    const old = parcel('IN_TRANSIT', { updatedAt: '2026-12-01T07:00:00.000Z' });
    const fresh = parcel('IN_TRANSIT', { updatedAt: '2026-12-01T10:00:00.000Z' });
    expect(groupParcels([old, fresh], HUB).arriving[0]).toBe(fresh);
  });

  it('draws a chip from the status alone', () => {
    expect(chipFor(parcel('EXCEPTION')).tone).toBe('risk');
    expect(chipFor(parcel('AT_DESTINATION_HUB')).label).toBe('Awaiting pickup');
  });

  it('finds a parcel by trade code or waybill, ignoring case and spaces', () => {
    const p = parcel('AWAITING_SOURCE_DROPOFF', { tradeCode: 'KMT-7398512-NG', waybill: 'WB-55' });
    expect(findByReference([p], ' kmt-7398512-ng ')).toBe(p);
    expect(findByReference([p], 'wb-55')).toBe(p);
    expect(findByReference([p], 'KM')).toBeUndefined();
  });
});
