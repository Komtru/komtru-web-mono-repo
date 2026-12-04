// Binds the park module's questions (services/ports.ts) to the real barrels. The only file in the module
// that names `files`, `geo` or the RBAC catalogue.
import { eq, inArray } from 'drizzle-orm';
import type { AppConfig } from '../../../config/env.js';
import type { Db } from '../../../db/index.js';
import { ApiError } from '../../../platform/errors.js';
import type { Logger } from '../../../platform/logger.js';
import type { QueueFactory } from '../../../platform/queue/factory.js';
import {
  createUploadTicket,
  finalizeUploadedFile,
  findFile,
  grantKycReviewerAccess,
  retrieveFile,
  revokeAllGrants,
} from '../../files/index.js';
import { cities, getCitiesByIds } from '../../geo/index.js';
import { rolesWithPermission } from '../../identity/index.js';
import { trades } from '../../trades/index.js';
import { parkApplicationDocuments } from './postgres/schema/applications.js';
import type { ParkPorts } from '../services/ports.js';

export interface PortsRuntime {
  db: Db;
  config: AppConfig;
  logger: Logger;
  /** M20's finalize hands the Cloudinary check to a job, and the job needs enqueueing. */
  queues: QueueFactory;
}

/** The roles that may read an application's documents, read from the RBAC catalogue rather than listed twice. */
export const reviewerRoles = (): string[] => rolesWithPermission('park.view');

export function bindPorts(runtime: PortsRuntime): ParkPorts {
  const { db, config, logger, queues } = runtime;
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

    findTradeIdByCode: async (tradeCode) => {
      const [trade] = await db
        .select({ id: trades.id })
        .from(trades)
        .where(eq(trades.tradeCode, tradeCode))
        .limit(1);
      return trade?.id;
    },

    tradeCodes: async (tradeIds) => {
      if (tradeIds.length === 0) return new Map();
      const rows = await db
        .select({ id: trades.id, tradeCode: trades.tradeCode })
        .from(trades)
        .where(inArray(trades.id, [...new Set(tradeIds)]));
      return new Map(rows.map((row) => [row.id, row.tradeCode]));
    },

    createCustodyUploadTicket: async ({ uploaderUserId, hubId, contentType }) =>
      createUploadTicket(
        db,
        { files: config.files },
        {
          uploaderUserId,
          category: 'CUSTODY_EVIDENCE',
          // The only class the platform accepts for a custody photo: buyer, seller and the assigned
          // reviewer, resolved through case grants (M20 D2).
          visibility: 'PRIVATE_CASE',
          contentType,
          // Design §7.3: the hub comes from the agent's assignment, never from the request.
          captureHubId: hubId,
          scope: 'LOGISTICS',
        },
      ),

    finalizeCustodyPhoto: async ({ fileId, uploaderUserId, hubId }) => {
      // The same two questions the attach path asks, asked BEFORE the state changes: is this a
      // custody photo, and was it captured at the hub this agent is working. `finalizeUploadedFile`
      // adds the third — only the uploader may finalize their own ticket — and answers 404 for a
      // file that is not theirs, so an agent cannot complete a colleague's upload either.
      const file = await findFile(db, fileId);
      if (!file || file.category !== 'CUSTODY_EVIDENCE' || file.captureHubId !== hubId) {
        throw new ApiError(
          404,
          'NOT_FOUND',
          'That upload does not belong to this parcel',
          'Take the photo again from this parcel’s screen.',
        );
      }
      const record = await finalizeUploadedFile({ db, queues, logger }, { fileId, uploaderUserId });
      return { fileId: record.id, uploadState: record.uploadState };
    },

    assertCustodyPhoto: async (fileId, hubId) => {
      const file = await findFile(db, fileId);
      const refuse = (detail: string): never => {
        throw new ApiError(422, 'VALIDATION_FAILED', 'That photo cannot be used as custody evidence', detail);
      };
      if (!file || file.status !== 'ACTIVE') refuse('Upload the photo again and retry.');
      if (file?.category !== 'CUSTODY_EVIDENCE') refuse('Only a custody photo can be attached here.');
      if (file?.captureHubId !== hubId) refuse('That photo was not taken at this hub.');
      if (file?.uploadState !== 'READY') {
        refuse('The photo has not finished uploading yet. Wait a moment and retry.');
      }
    },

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
