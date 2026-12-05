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
