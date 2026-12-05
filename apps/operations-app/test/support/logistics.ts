// Fixtures for the console's Logistics section (T-149). Three companies, because the staff list is the
// one place that spans more than one: a partner, a disabled partner and Park, the default company whose
// agents work in the Park app rather than the partner portal.
import type { LogisticsCompany, LogisticsMember, LogisticsPackage } from '@komtru/api-client';
import { id } from './cases';

export const MANAGE = ['logistics.manage'];
/** Someone who may open Parcels / Custody but not Logistics. */
export const NO_LOGISTICS = ['park.view'];

export const SWIFT_ID = id(601);
export const KWIK_ID = id(602);
export const PARK_ID = id(603);

export const company = (over: Partial<LogisticsCompany> = {}): LogisticsCompany => ({
  id: SWIFT_ID,
  name: 'Swift Couriers',
  status: 'ENABLED',
  isDefault: false,
  createdAt: '2026-10-01T09:00:00.000Z',
  ...over,
});

export const SWIFT = company();
export const KWIK = company({ id: KWIK_ID, name: 'Kwik Delivery NG', status: 'DISABLED' });
export const PARK = company({ id: PARK_ID, name: 'Park', isDefault: true });

export const member = (n: number, over: Partial<LogisticsMember> = {}): LogisticsMember => ({
  id: id(610 + n),
  name: `Courier person ${n}`,
  contactMasked: `c${n}•••@swiftcouriers.ng`,
  role: 'OPERATOR',
  status: 'ACTIVE',
  invitedAt: '2026-10-01T09:00:00.000Z',
  acceptedAt: '2026-10-01T10:12:00.000Z',
  removedAt: null,
  ...over,
});

/**
 * What the console is shown of a trade behind a package (owner decision, 2026-12-05). The staff
 * view reads the same projection a courier does — the console has its own routes into a trade, and
 * nothing here invents a wider disclosure for staff than the one that was decided.
 */
const DISCLOSURE = {
  disclosure: 'BOARD' as const,
  pickup: { city: 'Ikeja', state: 'Lagos', streetLine: null, landmark: null, firstName: null },
  delivery: { city: 'Jos', state: 'Plateau', streetLine: null, landmark: null, firstName: null },
  item: { size: 'Medium', description: null },
};

export const pkg = (n: number, over: Partial<LogisticsPackage> = {}): LogisticsPackage => ({
  ...DISCLOSURE,
  id: id(700 + n),
  tradeId: id(800 + n),
  tradeCode: `KMT-88${String(200 + n).padStart(3, '0')}-NG`,
  companyId: SWIFT_ID,
  companyName: 'Swift Couriers',
  status: 'REQUESTED',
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

export const SHIPPED = pkg(6, {
  status: 'SHIPPED',
  acceptedAt: '2026-11-18T09:05:00.000Z',
  pickedUpAt: '2026-11-18T11:20:00.000Z',
  packagedAt: '2026-11-18T12:40:00.000Z',
  shippedAt: '2026-11-18T15:00:00.000Z',
  trackingNumber: 'SWD-4471028',
  updatedAt: '2026-11-18T15:00:00.000Z',
});

export const REJECTED = pkg(8, {
  status: 'REJECTED',
  companyId: KWIK_ID,
  companyName: 'Kwik Delivery NG',
  rejectedAt: '2026-11-17T08:45:00.000Z',
  rejectionReason: 'Outside our delivery area — we do not run to Epe.',
  updatedAt: '2026-11-17T08:45:00.000Z',
});

/** The history `GET /admin/logistics/packages/:id` carries: every stage really walked, oldest first. */
export const history = (item: LogisticsPackage) =>
  (
    [
      ['REQUESTED', item.requestedAt],
      ['ACCEPTED', item.acceptedAt],
      ['REJECTED', item.rejectedAt],
      ['PICKED_UP', item.pickedUpAt],
      ['PACKAGED', item.packagedAt],
      ['SHIPPED', item.shippedAt],
      ['DELIVERED', item.deliveredAt],
    ] as const
  )
    .filter(([, at]) => at !== null)
    .map(([status, at], index, walked) => ({
      id: id(900 + index),
      fromStatus: index === 0 ? null : (walked[index - 1]?.[0] ?? null),
      toStatus: status,
      actorUserId: index === 0 ? null : id(611),
      note: status === 'REJECTED' ? item.rejectionReason : null,
      createdAt: at as string,
    }));

export const detail = (item: LogisticsPackage) => ({ ...item, history: history(item) });
