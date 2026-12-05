// The logistics module's shared contracts (T-087, T-162, m2 §6): the package pipeline, and the
// socket room the courier portal watches it in.
//
// The pipeline lives here rather than only in the backend because three codebases name these
// statuses — the backend's enum, the portal's chips and the TrustOps console's filter — and a
// fourth copy of the list is how one of them ends up a stage behind.
import { z } from 'zod';

/**
 * Every status a package can hold, **in the order of the `logistics.package_status` Postgres enum**
 * (migration 0057), not in pipeline order — Postgres can only append to an enum, so that order is
 * fixed and the backend's `domain/package.ts` is compared against this list by a test.
 *
 * For the walk itself use `PACKAGE_PIPELINE` below, which is the order that means something.
 */
export const PACKAGE_STATUSES = [
  'REQUESTED',
  'ACCEPTED',
  'REJECTED',
  'PICKED_UP',
  'PACKAGED',
  'SHIPPED',
  'DELIVERED',
] as const;
export const packageStatusSchema = z.enum(PACKAGE_STATUSES);
export type PackageStatus = z.infer<typeof packageStatusSchema>;

/**
 * m2 §6's line, in order: `REQUESTED → ACCEPTED → PICKED_UP → PACKAGED → SHIPPED → DELIVERED`.
 * `REJECTED` is not on it — a rejection leaves the line, and a retry is a new package against a
 * different company.
 */
export const PACKAGE_PIPELINE = [
  'REQUESTED',
  'ACCEPTED',
  'PICKED_UP',
  'PACKAGED',
  'SHIPPED',
  'DELIVERED',
] as const satisfies readonly PackageStatus[];

/** The three stages `POST /logistics/packages/:id/advance` may be asked for. */
export const PACKAGE_ADVANCE_TARGETS = ['PICKED_UP', 'PACKAGED', 'SHIPPED'] as const;
export const packageAdvanceTargetSchema = z.enum(PACKAGE_ADVANCE_TARGETS);
export type PackageAdvanceTarget = z.infer<typeof packageAdvanceTargetSchema>;

// ── What a courier may be shown (owner decision, 2026-12-05) ─────────────────────────────────────
//
// "A courier sees a working set, and only once it has ACCEPTED the package. On accept: the pickup
// address, the delivery address, a short item description, and each party's FIRST NAME. Phone
// numbers are revealed only at the pickup and the delivery step, not on the board. Before accept a
// company sees the city and the item size and nothing else."
//
// Two levels and one separate reveal, named here because the backend decides them, the portal draws
// them and the console reads the same package: a second copy of this rule is how one of them starts
// showing a street address on the board.

/**
 * `BOARD` is a package still `REQUESTED`: a company deciding whether to take the job sees where it
 * is going and how big it is, and nothing that identifies anybody. `WORKING` is every stage from
 * `ACCEPTED` on, where a courier has taken the job on and needs to do it.
 */
export const PACKAGE_DISCLOSURE_LEVELS = ['BOARD', 'WORKING'] as const;
export const packageDisclosureLevelSchema = z.enum(PACKAGE_DISCLOSURE_LEVELS);
export type PackageDisclosureLevel = z.infer<typeof packageDisclosureLevelSchema>;

/**
 * One end of the journey as a package shows it.
 *
 * **Strict, and with no `phone` field at all.** The response is validated against this schema on the
 * way out, so a number that found its way into the projection is a failed response rather than a
 * leak. A phone is only ever answered by `POST /logistics/packages/:id/contact`, one step at a time.
 *
 * `city` and `state` are filled at both levels; everything else is null until `WORKING`.
 */
export const packagePlaceSchema = z.strictObject({
  city: z.string().nullable(),
  state: z.string().nullable(),
  streetLine: z.string().nullable(),
  landmark: z.string().nullable(),
  /** The first name of the person that side named on their own address — never a KYC name. */
  firstName: z.string().nullable(),
});
export type PackagePlace = z.infer<typeof packagePlaceSchema>;

/**
 * What the parcel is. `size` is shown at both levels and `description` only from `ACCEPTED`.
 *
 * Both are drawn from a short allowlist of the item spec's keys, never the spec itself: a category's
 * spec also holds the serial number or IMEI, which no courier has any business reading.
 */
export const packageItemSchema = z.strictObject({
  size: z.string().nullable(),
  description: z.string().nullable(),
});
export type PackageItem = z.infer<typeof packageItemSchema>;

/** The two moments a phone number exists for: collecting the parcel, and handing it over. */
export const PACKAGE_CONTACT_STEPS = ['PICKUP', 'DELIVERY'] as const;
export const packageContactStepSchema = z.enum(PACKAGE_CONTACT_STEPS);
export type PackageContactStep = z.infer<typeof packageContactStepSchema>;

/**
 * The one stage each step may be asked for at, and the whole of the rule.
 *
 * A pickup is pending while the package sits at `ACCEPTED`; a delivery while it sits at `SHIPPED`.
 * Asking at any other stage is a 409 — including afterwards, so a company that has finished with a
 * parcel keeps no standing way back to the number.
 */
export const PACKAGE_CONTACT_STAGE = {
  PICKUP: 'ACCEPTED',
  DELIVERY: 'SHIPPED',
} as const satisfies Record<PackageContactStep, PackageStatus>;

/** The answer to a reveal: one step, one person, one number. */
export const packageContactSchema = z.strictObject({
  step: packageContactStepSchema,
  firstName: z.string().nullable(),
  /** Null when that side's address snapshot carried no number; never absent. */
  phone: z.string().nullable(),
});
export type PackageContact = z.infer<typeof packageContactSchema>;

/**
 * A socket room is `<prefix>:<id>`; a package room's id is the **company's** uuid, not the
 * package's. One courier portal watches one company, so one join covers its list and whichever
 * detail is open, and a forty-row list does not open forty rooms.
 *
 * The prefix cannot be `logistics`: the gateway reserves every session scope, because a scope room
 * is joined automatically at the handshake.
 */
export const PACKAGE_ROOM_PREFIX = 'company';

/** The one socket event every package push uses. */
export const PACKAGE_UPDATED_EVENT = 'package:updated';

/**
 * Deliberately thin. A push says a package moved and nothing more: no tracking number, no
 * rejection reason, no trade code. It is a "refetch now" signal, and what the caller may see is
 * decided by the HTTP read, which re-authorises on every request.
 */
export const packageUpdateSchema = z.strictObject({
  packageId: z.uuid(),
  companyId: z.uuid(),
  status: packageStatusSchema,
  previousStatus: packageStatusSchema.nullable(),
  occurredAt: z.iso.datetime(),
});
export type PackageUpdate = z.infer<typeof packageUpdateSchema>;
