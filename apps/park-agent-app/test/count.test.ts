import { describe, expect, it } from 'vitest';
import {
  type CountState,
  EXPLANATIONS,
  scan,
  startCount,
  summarise,
  explain,
  isHeld,
} from '../src/hubs/count';
import type { ParkParcel } from '@komtru/api-client';

const p = (n: number, status: ParkParcel['status'], extra: Partial<ParkParcel> = {}): ParkParcel => ({
  id: `0190b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`,
  tradeCode: `KMT-${String(88000 + n)}`,
  status,
  statusBeforeException: null,
  leg: null,
  hubId: 'hub',
  originHubId: null,
  destinationHubId: 'hub',
  waybill: `WB-${String(n)}`,
  transitCarrier: null,
  driverPhone: null,
  vehiclePlate: null,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T09:00:00.000Z',
  ...extra,
});

const expected = [p(1, 'AT_DESTINATION_HUB'), p(2, 'AT_SOURCE_HUB'), p(3, 'EXCEPTION')];

describe('what the hub is expected to hold', () => {
  it('is every parcel in custody, frozen ones included, and nothing on its way or already handed over', () => {
    expect(
      [
        p(1, 'AT_DESTINATION_HUB'),
        p(2, 'AT_SOURCE_HUB'),
        p(3, 'EXCEPTION'),
        p(4, 'IN_TRANSIT'),
        p(5, 'RELEASED'),
        p(6, 'AWAITING_SOURCE_DROPOFF'),
      ].filter(isHeld),
    ).toHaveLength(3);
  });
});

describe('counting', () => {
  const fresh = (): CountState => startCount('hub', expected);

  it('starts with the expected list as a snapshot and nothing found', () => {
    const state = fresh();
    expect(state.expected.map((e) => e.tradeCode)).toEqual(['KMT-88001', 'KMT-88002', 'KMT-88003']);
    expect(state.found).toEqual([]);
    expect(state.extras).toEqual([]);
  });

  it('matches a scan by trade code or waybill, ignoring case and spaces', () => {
    let state = scan(fresh(), ' kmt-88001 ');
    expect(state.found).toEqual([expected[0]?.id]);
    state = scan(state, 'wb-2');
    expect(state.found).toHaveLength(2);
  });

  it('counts a parcel once, however many times it is scanned', () => {
    const once = scan(fresh(), 'KMT-88001');
    expect(scan(once, 'KMT-88001').found).toEqual(once.found);
  });

  it('puts a code the hub does not expect in "not on our list", once', () => {
    const state = scan(scan(fresh(), 'PKG-50012'), 'pkg-50012');
    expect(state.extras).toEqual(['PKG-50012']);
    expect(state.found).toEqual([]);
  });

  it('ignores an empty or one-character scan rather than calling it an extra', () => {
    expect(scan(fresh(), '  ')).toEqual(fresh());
    expect(scan(fresh(), 'A').extras).toEqual([]);
  });

  it('summarises matched, missing, extra and frozen — a frozen parcel found is matched AND counted frozen', () => {
    let state = scan(scan(scan(fresh(), 'KMT-88001'), 'KMT-88003'), 'PKG-50012');
    const summary = summarise(state);
    expect(summary).toMatchObject({ expected: 3, matched: 2, extra: 1, frozen: 1 });
    expect(summary.missing.map((m) => m.tradeCode)).toEqual(['KMT-88002']);
    expect(summary.allMatched).toBe(false);
    state = scan(state, 'KMT-88002');
    expect(summarise({ ...state, extras: [] }).allMatched).toBe(true);
  });

  it('keeps one explanation per missing parcel, and only the ones it knows', () => {
    const state = fresh();
    const id = expected[1]?.id ?? '';
    const answered = explain(state, id, 'CANT_FIND');
    expect(answered.explanations[id]).toBe('CANT_FIND');
    expect(Object.keys(EXPLANATIONS)).toEqual(['COURIER_TOOK_IT', 'CANT_FIND', 'OTHER']);
    expect(explain(state, 'not-a-parcel', 'OTHER').explanations).toEqual({});
  });
});
