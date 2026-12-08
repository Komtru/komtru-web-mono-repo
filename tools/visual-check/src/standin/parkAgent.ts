// F-061: what the Park Agent app reads, for the `park-agent` persona. One hub, Jibowu Park Hub, with the
// parcels the dashboard groups (arriving, awaiting pickup, an exception and a handover) and the detail and
// timeline of one parcel held in custody. No money and no PIN: the contract carries neither.
import {
  getLogisticsMe,
  getParkAgentHubs,
  getParkAgentParcel,
  getParkHandoverLog,
  logParkArrival,
  releaseParkParcel,
  listParkAgentParcelEvents,
  listParkAgentParcels,
  type LogisticsMe,
  type ParkAgentAssignment,
  type ParkCustodyEvent,
  type ParkParcel,
  type ParkParcelDetail,
} from '@komtru/api-client';

const id = (n: number): string => `0190b0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;

const PARK_COMPANY = {
  id: id(0xb01),
  name: 'Park',
  status: 'ENABLED' as const,
  isDefault: true,
  createdAt: '2026-10-01T09:00:00.000Z',
};

export const PARK_HUB_ID = id(0xb11);
export const PARK_PARCEL_IDS = {
  awaiting: id(0xb21),
  inspect: id(0xb22),
  arriving: id(0xb23),
  held: id(0xb24),
  handedOver: id(0xb25),
} as const;

const HUB = {
  id: PARK_HUB_ID,
  code: 'H-JIB-004',
  name: 'Jibowu Park Hub',
  branch: 'Jibowu',
  addressLine: '12 Ikorodu Road, Jibowu',
  landmark: 'Beside the bus terminal',
  operatingHours: 'Mon to Sat, 7am to 7pm',
  status: 'ACTIVE' as const,
  operatingState: 'OPEN' as const,
};

const ASSIGNMENT: ParkAgentAssignment = {
  hub: HUB,
  roleLabel: 'PRIMARY_AGENT',
  canReceive: true,
  canInspect: true,
  canRelease: true,
  canAddStaff: true,
};

const parcel = (
  key: keyof typeof PARK_PARCEL_IDS,
  tradeCode: string,
  status: ParkParcel['status'],
  leg: ParkParcel['leg'],
  updatedAt: string,
): ParkParcel => ({
  id: PARK_PARCEL_IDS[key],
  tradeCode,
  status,
  statusBeforeException: status === 'EXCEPTION' ? 'AT_DESTINATION_HUB' : null,
  leg,
  hubId: PARK_HUB_ID,
  originHubId: null,
  destinationHubId: PARK_HUB_ID,
  waybill: null,
  transitCarrier: null,
  driverPhone: null,
  vehiclePlate: null,
  createdAt: '2026-11-18T08:00:00.000Z',
  updatedAt,
});

const PARCELS: readonly ParkParcel[] = [
  parcel('awaiting', 'KMT-88213', 'AT_DESTINATION_HUB', null, '2026-11-19T07:00:00.000Z'),
  parcel('inspect', 'KMT-88319', 'AT_DESTINATION_HUB', null, '2026-11-19T07:30:00.000Z'),
  parcel('arriving', 'KMT-88402', 'IN_TRANSIT', 'DESTINATION', '2026-11-19T06:00:00.000Z'),
  parcel('held', 'KMT-88304', 'EXCEPTION', null, '2026-11-18T15:00:00.000Z'),
  parcel('handedOver', 'KMT-88101', 'RELEASED', null, '2026-11-18T12:00:00.000Z'),
];

const EVENTS: readonly ParkCustodyEvent[] = [
  {
    id: id(0xb31),
    kind: 'ARRIVAL_LOGGED',
    sealState: null,
    photoFileId: null,
    hubId: PARK_HUB_ID,
    actorAgentId: id(0xb41),
    detail: {},
    occurredAt: '2026-11-19T07:30:00.000Z',
  },
];

const pin = { issued: true, verified: false, locked: false, attemptsRemaining: 3 };

const paged = <T>(items: readonly T[]) => ({ items: [...items], page: 1, limit: 100, total: items.length });

export const isParkAgent = (persona: string): boolean => persona === 'park-agent';

export function parkLogisticsMe(): LogisticsMe {
  return { company: PARK_COMPANY, member: { id: id(0xb51), role: 'OPERATOR' } };
}
export const parkAgentHubs = () => paged([ASSIGNMENT]);
export const parkAgentParcels = (status: string | null) =>
  paged(status === null ? PARCELS : PARCELS.filter((p) => p.status === status));
export function parkAgentParcel(parcelId: string): ParkParcelDetail | undefined {
  const found = PARCELS.find((p) => p.id === parcelId);
  return found === undefined
    ? undefined
    : { ...found, hub: HUB, pins: { DROPOFF: { ...pin, verified: true }, PICKUP: pin } };
}
export const parkAgentEvents = () => paged(EVENTS);

/**
 * F-063 PE1: the handover log. Counts and releases, the trade codes the reference's own "Recent handovers" list
 * draws, and no money: the contract has no field for it (C23).
 */
export const parkAgentHandovers = () => ({
  hub: { id: PARK_HUB_ID, code: HUB.code, name: HUB.name },
  counts: { today: 3, last7Days: 62, last30Days: 141, allTime: 480 },
  items: [
    ['KMT-88213', '2026-11-19T15:41:00.000Z'],
    ['KMT-88301', '2026-11-19T10:20:00.000Z'],
    ['KMT-90301', '2026-11-18T16:05:00.000Z'],
    ['KMT-88101', '2026-11-18T12:00:00.000Z'],
  ].map(([tradeCode, releasedAt], index) => ({
    parcelId: id(0xb70 + index),
    tradeCode: tradeCode ?? null,
    hubId: PARK_HUB_ID,
    releasedAt: releasedAt ?? '2026-11-18T12:00:00.000Z',
  })),
  page: 1,
  limit: 20,
  total: 4,
});
/** An arrival the server froze: a damaged seal, so the parcel is in EXCEPTION and a custody case is open. */
export const parkAgentFrozenArrival = () => ({
  parcelId: PARK_PARCEL_IDS.held,
  status: 'EXCEPTION' as const,
  leg: 'DESTINATION' as const,
  hubId: PARK_HUB_ID,
  replayed: false,
  finalHub: true,
  caseId: id(0xb61),
});

/**
 * F-062: the release U4 submits.
 *
 * `4471` is the PIN the reference types into U4, and the stand-in answers it as a release so the success state
 * can be walked. Any other PIN is the refusal U5 is drawn from — the real route's 422, with the code and the
 * `attemptsRemaining` extension member the screen reads, and the real route's own wording.
 */
export const PARK_PICKUP_PIN = '4471';

export const parkAgentRelease = () => ({
  parcelId: PARK_PARCEL_IDS.awaiting,
  status: 'RELEASED' as const,
  hubId: PARK_HUB_ID,
  replayed: false,
  caseId: null,
});

export const PARK_PIN_REFUSAL = {
  type: 'about:blank',
  title: 'That PIN is not right',
  status: 422,
  code: 'PARK_PIN_INVALID',
  detail: 'Ask for the 4-digit PIN from their trade and try again.',
  attemptsRemaining: 2,
};

type Check = (
  failures: string[],
  label: string,
  schema: { safeParse: (value: unknown) => { success: boolean; error?: { message: string } } },
  value: unknown,
) => void;

export function checkParkAgentFixtures(failures: string[], check: Check): void {
  check(failures, 'park agent logistics me', getLogisticsMe.schema.response, parkLogisticsMe());
  check(failures, 'park agent hubs', getParkAgentHubs.schema.response, parkAgentHubs());
  check(failures, 'park agent parcels', listParkAgentParcels.schema.response, parkAgentParcels(null));
  check(
    failures,
    'park agent parcel',
    getParkAgentParcel.schema.response,
    parkAgentParcel(PARK_PARCEL_IDS.inspect),
  );
  check(failures, 'park agent frozen arrival', logParkArrival.schema.response, parkAgentFrozenArrival());
  check(failures, 'park agent events', listParkAgentParcelEvents.schema.response, parkAgentEvents());
  check(failures, 'park agent handovers', getParkHandoverLog.schema.response, parkAgentHandovers());
  check(failures, 'park agent release', releaseParkParcel.schema.response, parkAgentRelease());
}
