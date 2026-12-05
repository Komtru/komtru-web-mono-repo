// F-065: what the logistics portal reads, for the two courier personas. One fixture company, Swift
// Couriers, with a roster that draws every state the Team screen has: active members, a member who has
// not signed in yet, an invitation to someone with no account, and an expired one.
import {
  getAdminLogisticsPackage,
  getLogisticsMe,
  getLogisticsPackage,
  listAdminLogisticsPackages,
  listLogisticsCompanies,
  listLogisticsCompanyMembers,
  listLogisticsInvitations,
  listLogisticsMembers,
  listLogisticsPackages,
  type LogisticsInvitation,
  type LogisticsMe,
  type LogisticsMember,
  type LogisticsPackage,
  type LogisticsPackageDetail,
  type LogisticsPackageEvent,
} from '@komtru/api-client';

import { PERSONAS, type CourierPersonaId, type PersonaId } from './personas.ts';

const COMPANY = {
  id: '0190b0a0-0000-7000-8000-000000000a01',
  name: 'Swift Couriers',
  status: 'ENABLED' as const,
  isDefault: false,
  createdAt: '2026-10-01T09:00:00.000Z',
};

const MEMBERS: readonly LogisticsMember[] = [
  {
    id: '0190b0a0-0000-7000-8000-000000000a11',
    name: PERSONAS['courier-admin'].displayName,
    contactMasked: 'c•••@swiftcouriers.ng',
    role: 'ADMIN',
    status: 'ACTIVE',
    invitedAt: '2026-10-01T09:00:00.000Z',
    acceptedAt: '2026-10-01T10:12:00.000Z',
    removedAt: null,
  },
  {
    id: '0190b0a0-0000-7000-8000-000000000a12',
    name: PERSONAS['courier-operator'].displayName,
    contactMasked: '+23480•••2211',
    role: 'OPERATOR',
    status: 'ACTIVE',
    invitedAt: '2026-10-03T09:00:00.000Z',
    acceptedAt: '2026-10-03T11:40:00.000Z',
    removedAt: null,
  },
  {
    id: '0190b0a0-0000-7000-8000-000000000a13',
    name: 'Emeka Obi',
    contactMasked: 'e•••@gmail.com',
    role: 'OPERATOR',
    status: 'INVITED',
    invitedAt: '2026-11-18T14:05:00.000Z',
    acceptedAt: null,
    removedAt: null,
  },
];

const INVITATIONS: readonly LogisticsInvitation[] = [
  {
    id: '0190b0a0-0000-7000-8000-000000000a21',
    role: 'OPERATOR',
    channel: 'PHONE',
    contactMasked: '+23490•••7788',
    status: 'PENDING',
    invitedAt: '2026-11-17T08:30:00.000Z',
    expiresAt: '2026-11-24T08:30:00.000Z',
  },
  {
    id: '0190b0a0-0000-7000-8000-000000000a22',
    role: 'ADMIN',
    channel: 'EMAIL',
    contactMasked: 'f•••@yahoo.com',
    status: 'EXPIRED',
    invitedAt: '2026-11-02T08:30:00.000Z',
    expiresAt: '2026-11-09T08:30:00.000Z',
  },
];

const MEMBER_IDS: Record<CourierPersonaId, string> = {
  'courier-admin': '0190b0a0-0000-7000-8000-000000000a11',
  'courier-operator': '0190b0a0-0000-7000-8000-000000000a12',
};

export const isCourier = (persona: PersonaId): persona is CourierPersonaId => persona in MEMBER_IDS;

export function logisticsMeFor(persona: CourierPersonaId): LogisticsMe {
  return {
    company: COMPANY,
    member: { id: MEMBER_IDS[persona], role: persona === 'courier-admin' ? 'ADMIN' : 'OPERATOR' },
  };
}

const paged = <T>(items: readonly T[]) => ({ items: [...items], page: 1, limit: 100, total: items.length });

export const logisticsMembersFor = () => paged(MEMBERS);
export const logisticsInvitationsFor = () => paged(INVITATIONS);

type Check = (
  failures: string[],
  label: string,
  schema: { safeParse: (value: unknown) => { success: boolean; error?: { message: string } } },
  value: unknown,
) => void;

/** The portal's reads, against the contracts logistics-ops parses. */
export function checkLogisticsFixtures(failures: string[], check: Check): void {
  for (const persona of Object.keys(MEMBER_IDS) as CourierPersonaId[]) {
    check(failures, `logistics me for ${persona}`, getLogisticsMe.schema.response, logisticsMeFor(persona));
  }
  check(failures, 'logistics members', listLogisticsMembers.schema.response, logisticsMembersFor());
  check(
    failures,
    'logistics invitations',
    listLogisticsInvitations.schema.response,
    logisticsInvitationsFor(),
  );
  // T-087: both surfaces parse the same package contracts, so both are checked here.
  check(failures, 'logistics packages', listLogisticsPackages.schema.response, logisticsPackagesFor(null));
  check(failures, 'admin packages', listAdminLogisticsPackages.schema.response, adminPackages(null, null));
  check(failures, 'admin companies', listLogisticsCompanies.schema.response, adminCompanies(null));
  check(
    failures,
    'admin company members',
    listLogisticsCompanyMembers.schema.response,
    adminCompanyMembers(COMPANY.id),
  );
  for (const item of PACKAGES) {
    const schema = item.companyId === COMPANY.id ? getLogisticsPackage : getAdminLogisticsPackage;
    check(failures, `package ${item.tradeCode}`, schema.schema.response, adminPackage(item.id));
  }
}

// ── Packages (T-087, T-149, T-162) ───────────────────────────────────────────────────────────────
//
// One company's pipeline with a row at every stage, so the portal's list draws each chip and the
// console's filter has something to filter. Two other companies exist only so the staff list spans
// more than one: the portal's own reads below never take a company from the caller, exactly as the
// real routes do not.

const OTHER_COMPANY = {
  id: '0190b0a0-0000-7000-8000-000000000a02',
  name: 'Kwik Delivery NG',
  status: 'DISABLED' as const,
  isDefault: false,
  createdAt: '2026-10-14T09:00:00.000Z',
};

const PARK_COMPANY = {
  id: '0190b0a0-0000-7000-8000-000000000a03',
  name: 'Park',
  status: 'ENABLED' as const,
  isDefault: true,
  createdAt: '2026-09-01T09:00:00.000Z',
};

// F-066: what a courier is shown, and when. The rule is the backend's
// (`modules/logistics/domain/disclosure.ts`) and the stand-in mirrors it rather than inventing a
// payload, because the whole point of the portal's board is that it shows a city and no person.
const PICKUP = {
  city: 'Ikeja',
  state: 'Lagos',
  streetLine: '4 Allen Avenue, Ikeja',
  landmark: 'Next to the pharmacy',
  firstName: 'Tunde',
};
const DELIVERY = {
  city: 'Lekki',
  state: 'Lagos',
  streetLine: '12 Admiralty Way, Lekki Phase 1',
  landmark: 'Opposite the filling station',
  firstName: 'Amaka',
};

/** A rejection drops back to the board: turning a job down must not keep what accepting showed. */
const disclosureOf = (status: LogisticsPackage['status']): 'BOARD' | 'WORKING' =>
  status === 'REQUESTED' || status === 'REJECTED' ? 'BOARD' : 'WORKING';

/** The city and the state at both levels; everything that names a person waits for the accept. */
const placeAt = (place: typeof PICKUP, level: 'BOARD' | 'WORKING') =>
  level === 'WORKING'
    ? { ...place }
    : { city: place.city, state: place.state, streetLine: null, landmark: null, firstName: null };

const pkg = (
  n: number,
  company: { id: string; name: string },
  status: LogisticsPackage['status'],
  over: Partial<LogisticsPackage> = {},
): LogisticsPackage => ({
  disclosure: disclosureOf(status),
  pickup: placeAt(PICKUP, disclosureOf(status)),
  delivery: placeAt(DELIVERY, disclosureOf(status)),
  // The size is shown on the board, the description only once the job is taken on.
  item: {
    size: 'Medium',
    description: disclosureOf(status) === 'WORKING' ? 'Samsung Galaxy A34' : null,
  },
  id: `0190b0a0-0000-7000-8000-0000000${(0xb00 + n).toString(16).padStart(5, '0')}`,
  tradeId: `0190b0a0-0000-7000-8000-0000000${(0xc00 + n).toString(16).padStart(5, '0')}`,
  tradeCode: `KMT-88${String(200 + n).padStart(3, '0')}-NG`,
  companyId: company.id,
  companyName: company.name,
  status,
  trackingNumber: null,
  rejectionReason: null,
  assignedOperatorId: null,
  requestedAt: '2026-11-18T08:10:00.000Z',
  acceptedAt: null,
  rejectedAt: null,
  pickedUpAt: null,
  packagedAt: null,
  shippedAt: null,
  deliveredAt: null,
  updatedAt: '2026-11-18T08:10:00.000Z',
  ...over,
});

const ACCEPTED_AT = '2026-11-18T09:05:00.000Z';
const PICKED_UP_AT = '2026-11-18T11:20:00.000Z';
const PACKAGED_AT = '2026-11-18T12:40:00.000Z';
const SHIPPED_AT = '2026-11-18T15:00:00.000Z';

const PACKAGES: readonly LogisticsPackage[] = [
  pkg(1, COMPANY, 'REQUESTED', {
    requestedAt: '2026-11-19T07:40:00.000Z',
    updatedAt: '2026-11-19T07:40:00.000Z',
  }),
  pkg(2, COMPANY, 'REQUESTED', {
    requestedAt: '2026-11-19T06:15:00.000Z',
    updatedAt: '2026-11-19T06:15:00.000Z',
  }),
  pkg(3, COMPANY, 'ACCEPTED', { acceptedAt: ACCEPTED_AT, updatedAt: ACCEPTED_AT }),
  pkg(4, COMPANY, 'PICKED_UP', {
    acceptedAt: ACCEPTED_AT,
    pickedUpAt: PICKED_UP_AT,
    updatedAt: PICKED_UP_AT,
  }),
  pkg(5, COMPANY, 'PACKAGED', {
    acceptedAt: ACCEPTED_AT,
    pickedUpAt: PICKED_UP_AT,
    packagedAt: PACKAGED_AT,
    updatedAt: PACKAGED_AT,
  }),
  pkg(6, COMPANY, 'SHIPPED', {
    acceptedAt: ACCEPTED_AT,
    pickedUpAt: PICKED_UP_AT,
    packagedAt: PACKAGED_AT,
    shippedAt: SHIPPED_AT,
    trackingNumber: 'SWD-4471028',
    updatedAt: SHIPPED_AT,
  }),
  pkg(7, COMPANY, 'DELIVERED', {
    acceptedAt: '2026-11-16T09:05:00.000Z',
    pickedUpAt: '2026-11-16T11:20:00.000Z',
    packagedAt: '2026-11-16T12:40:00.000Z',
    shippedAt: '2026-11-16T15:00:00.000Z',
    deliveredAt: '2026-11-17T10:30:00.000Z',
    trackingNumber: 'SWD-4470911',
    updatedAt: '2026-11-17T10:30:00.000Z',
  }),
  pkg(8, COMPANY, 'REJECTED', {
    rejectedAt: '2026-11-17T08:45:00.000Z',
    rejectionReason: 'Outside our delivery area — we do not run to Epe.',
    updatedAt: '2026-11-17T08:45:00.000Z',
  }),
  pkg(9, OTHER_COMPANY, 'REQUESTED', {
    requestedAt: '2026-11-19T05:02:00.000Z',
    updatedAt: '2026-11-19T05:02:00.000Z',
  }),
  pkg(10, PARK_COMPANY, 'SHIPPED', {
    acceptedAt: ACCEPTED_AT,
    pickedUpAt: PICKED_UP_AT,
    packagedAt: PACKAGED_AT,
    shippedAt: SHIPPED_AT,
    trackingNumber: 'PRK-220914',
    updatedAt: SHIPPED_AT,
  }),
];

/** The history a detail draws: every stage the package really passed, oldest first. */
function historyOf(item: LogisticsPackage): LogisticsPackageEvent[] {
  const stages: [LogisticsPackage['status'], string | null][] = [
    ['REQUESTED', item.requestedAt],
    ['ACCEPTED', item.acceptedAt],
    ['REJECTED', item.rejectedAt],
    ['PICKED_UP', item.pickedUpAt],
    ['PACKAGED', item.packagedAt],
    ['SHIPPED', item.shippedAt],
    ['DELIVERED', item.deliveredAt],
  ];
  const walked = stages.filter(([, at]) => at !== null);
  return walked.map(([status, at], index) => ({
    id: `${item.id.slice(0, -2)}${(0xe0 + index).toString(16)}`,
    fromStatus: index === 0 ? null : (walked[index - 1]?.[0] ?? null),
    toStatus: status,
    actorUserId: index === 0 ? null : MEMBER_IDS['courier-operator'],
    note: status === 'REJECTED' ? item.rejectionReason : null,
    createdAt: at as string,
  }));
}

const detail = (item: LogisticsPackage): LogisticsPackageDetail => ({ ...item, history: historyOf(item) });

const byStatus = (items: readonly LogisticsPackage[], status: string | null) =>
  status === null ? items : items.filter((item) => item.status === status);

/** The portal's own list: this company's packages, whatever the client asked for. */
export const logisticsPackagesFor = (status: string | null) =>
  paged(
    byStatus(
      PACKAGES.filter((item) => item.companyId === COMPANY.id),
      status,
    ),
  );

export function logisticsPackageFor(id: string): LogisticsPackageDetail | null {
  const found = PACKAGES.find((item) => item.id === id && item.companyId === COMPANY.id);
  return found === undefined ? null : detail(found);
}

/** m2 §5a: the staff list spans every company, and may be narrowed to one. */
export const adminPackages = (status: string | null, companyId: string | null) =>
  paged(byStatus(companyId === null ? PACKAGES : PACKAGES.filter((i) => i.companyId === companyId), status));

export function adminPackage(id: string): LogisticsPackageDetail | null {
  const found = PACKAGES.find((item) => item.id === id);
  return found === undefined ? null : detail(found);
}

export const adminCompanies = (status: string | null) =>
  paged([COMPANY, OTHER_COMPANY, PARK_COMPANY].filter((c) => status === null || c.status === status));

/** A company's roster, for the console's partner detail. Only Swift Couriers has one fixtured. */
export const adminCompanyMembers = (companyId: string) => paged(companyId === COMPANY.id ? MEMBERS : []);
