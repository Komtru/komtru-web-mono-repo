// Package realtime (T-087, T-162): who may watch a company's packages, and what they are told.
//
// The room is `company:<companyId>`, one per company rather than one per package. A courier's
// whole portal — the list and whichever detail is open — cares about the same question ("did any
// of our packages move?"), so one join covers both screens and a list of forty rows does not open
// forty rooms. `logistics` could not be the prefix in any case: `RESERVED_ROOM_PREFIXES` holds
// every session scope, and a scope room is joined automatically at the handshake.
//
// What a watcher is told is deliberately thin, for the reasons trades/infrastructure/realtime.ts
// sets out: the package id, the company, and the two statuses. No tracking number, no rejection
// reason, no trade code. The push is a "refetch now" signal; what this caller may SEE is decided
// by the HTTP read, which re-authorises on every request — and the gateway does not re-authorise a
// joined room when a membership is revoked, so the thin payload is also what bounds that gap.
import {
  PACKAGE_ROOM_PREFIX,
  PACKAGE_UPDATED_EVENT,
  packageUpdateSchema,
  type PackageUpdate,
} from '@komtru/shared-types';
import type { Logger } from '../../../platform/logger.js';
import type { RoomAuthorizer, SocketGateway } from '../../socket/index.js';
import type { logisticsPackageStatusChanged } from '../domain/events.js';
import type { z } from 'zod';

export { PACKAGE_ROOM_PREFIX, PACKAGE_UPDATED_EVENT, packageUpdateSchema, type PackageUpdate };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A company's room is its own members', and nobody else's.
 *
 * The membership is read off the **re-resolved principal** — identity resolves it from Postgres at
 * the handshake and at every re-validation sweep — never off the token, so a POC removed from a
 * company cannot rejoin its room on the next reconnect. A STAFF caller is refused too: TrustOps
 * reads packages over HTTP (m2 §5a) and giving the console a live feed of one company's room would
 * be a second, weaker disclosure path nobody asked for.
 */
export const packageRoomAuthorizer = (): RoomAuthorizer => (input) => {
  if (!UUID.test(input.id)) return false;
  if (input.principal.scope !== 'LOGISTICS') return false;
  const membership = input.principal.companyMembership;
  return membership !== null && membership !== undefined && membership.companyId === input.id;
};

/** Every move of the pipeline becomes one push into the owning company's room. */
export const packagePushHandler =
  (gateway: SocketGateway, logger: Logger) =>
  ({ payload }: { payload: z.output<(typeof logisticsPackageStatusChanged)['payload']> }): void => {
    const update: PackageUpdate = {
      packageId: payload.packageId,
      companyId: payload.companyId,
      status: payload.to,
      previousStatus: payload.from,
      occurredAt: new Date().toISOString(),
    };
    try {
      gateway.emitToRoom(PACKAGE_ROOM_PREFIX, payload.companyId, PACKAGE_UPDATED_EVENT, update);
    } catch (error) {
      // A push is a convenience: the portal polls when it is not connected, so losing one costs a
      // few seconds of staleness and must never fail the handler and retry the event.
      logger.warn({ err: error, packageId: payload.packageId }, 'logistics: package push failed');
    }
  };
