// Binds the park module's questions (services/ports.ts) to the real barrels. The only file in the module
// that names `files`, `geo` or the RBAC catalogue.
import { eq } from 'drizzle-orm';
import type { AppConfig } from '../../../config/env.js';
import type { Db } from '../../../db/index.js';
import { ApiError } from '../../../platform/errors.js';
import type { Logger } from '../../../platform/logger.js';
import { findFile, grantKycReviewerAccess, retrieveFile, revokeAllGrants } from '../../files/index.js';
import { cities, getCitiesByIds } from '../../geo/index.js';
import { rolesWithPermission } from '../../identity/index.js';
import { parkApplicationDocuments } from './postgres/schema/applications.js';
import type { ParkPorts } from '../services/ports.js';

export interface PortsRuntime {
  db: Db;
  config: AppConfig;
  logger: Logger;
}

/** The roles that may read an application's documents, read from the RBAC catalogue rather than listed twice. */
export const reviewerRoles = (): string[] => rolesWithPermission('park.view');

export function bindPorts(runtime: PortsRuntime): ParkPorts {
  const { db, config, logger } = runtime;
  return {
    findFile: async (fileId) => {
      const file = await findFile(db, fileId);
      return file
        ? {
            id: file.id,
            uploaderUserId: file.uploaderUserId,
            category: file.category,
            status: file.status,
            uploadState: file.uploadState,
            contentType: file.contentType,
          }
        : undefined;
    },

    grantReviewerAccess: async (fileId) => {
      // files cannot see applications, so the proof that this file is one a reviewer may be given is here:
      // it must be attached to a Park application. Anyone else's KYC document is refused whatever role is asked for.
      const [attached] = await db
        .select({ id: parkApplicationDocuments.id })
        .from(parkApplicationDocuments)
        .where(eq(parkApplicationDocuments.fileId, fileId))
        .limit(1);
      if (!attached) {
        throw new Error('park: refusing a reviewer grant on a file that is not attached to an application');
      }
      for (const granteeRole of reviewerRoles()) {
        await grantKycReviewerAccess(db, { fileId, granteeRole, reason: 'Park hub application review' });
      }
    },

    revokeReviewerAccess: async (fileId, tx) => {
      await revokeAllGrants(tx, fileId);
    },

    cityBelongsToState: async (stateId, cityId) => {
      const [city] = await getCitiesByIds(db, [cityId]);
      return city !== undefined && city.active && city.stateId === stateId;
    },

    locationLabels: async (cityIds) =>
      (await getCitiesByIds(db, [...new Set(cityIds)])).map((city) => ({
        cityId: city.id,
        stateId: city.stateId,
        stateName: city.stateName,
        cityName: city.name,
        active: city.active,
      })),

    cityIdsOfState: async (stateId) =>
      (await db.select({ id: cities.id }).from(cities).where(eq(cities.stateId, stateId))).map(
        (row) => row.id,
      ),

    signDocument: async (fileId, viewer) => {
      try {
        const result = await retrieveFile(
          db,
          { files: config.files, logger },
          { fileId, subject: { userId: viewer.userId, scope: 'STAFF', roles: [...viewer.roles] } },
        );
        return { url: result.url, expiresAt: result.expiresAt, contentType: result.contentType };
      } catch (error) {
        if (
          error instanceof ApiError &&
          (error.status === 404 || error.status === 410 || error.status === 409)
        ) {
          return undefined;
        }
        throw error;
      }
    },
  };
}
