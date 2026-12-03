// The evidence matrix for one application (T-091, TO-PA2): what staff sees beside the documents, and the
// scalar facts the advisory reads. Everything here is a READ of someone else's record, taken live, so the
// matrix on screen is never older than the page. It attaches evidence and never decides.
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import { caseIndex, syncCaseFacts, type CaseFacts, type CaseSubject } from '../../cases/index.js';
import { VERIFICATION_LEVELS, users } from '../../identity/index.js';
import {
  DOCUMENT_TYPES,
  missingDocuments,
  missingFields,
  normalise,
  type ApplicationForm,
  type DocumentSlot,
} from '../domain/application.js';
import { IDENTITY_VERIFIED_LEVEL, deriveFacts, type EvidenceMatrix } from '../domain/evidence.js';
import {
  parkApplicationDocuments,
  type ParkHubApplication,
} from '../infrastructure/postgres/schema/applications.js';
import { parkHubs } from '../infrastructure/postgres/schema/hubs.js';
import type { ParkPorts } from './ports.js';

export const CASE_SUBJECT_TYPE = 'park_hub_application';

/**
 * A decided case is never reopened, so every submission is a case of its own: the first under the
 * application's id, a resubmission under `<id>:<n>`.
 */
export const caseSubjectId = (applicationId: string, submission: number): string =>
  submission <= 1 ? applicationId : `${applicationId}:${String(submission)}`;

export const caseSubjectFor = (app: Pick<ParkHubApplication, 'id' | 'submissionCount'>): CaseSubject => ({
  type: 'PARK_HUB_APPLICATION',
  subjectType: CASE_SUBJECT_TYPE,
  subjectId: caseSubjectId(app.id, app.submissionCount),
});

type Reader = Pick<Db, 'select'>;

export const formOf = (app: ParkHubApplication): Partial<ApplicationForm> => ({
  ...(app.operatorName === null ? {} : { operatorName: app.operatorName }),
  ...(app.branchName === null ? {} : { branchName: app.branchName }),
  ...(app.addressLine === null ? {} : { addressLine: app.addressLine }),
  ...(app.landmark === null ? {} : { landmark: app.landmark }),
  ...(app.stateId === null ? {} : { stateId: app.stateId }),
  ...(app.cityId === null ? {} : { cityId: app.cityId }),
  ...(app.contactPhone === null ? {} : { contactPhone: app.contactPhone }),
  ...(app.applicantFullName === null ? {} : { applicantFullName: app.applicantFullName }),
  ...(app.operatingHours === null ? {} : { operatingHours: app.operatingHours }),
});

export async function documentSlotsOf(db: Reader, applicationId: string): Promise<DocumentSlot[]> {
  const rows = await db
    .select({ docType: parkApplicationDocuments.docType, slot: parkApplicationDocuments.slot })
    .from(parkApplicationDocuments)
    .where(eq(parkApplicationDocuments.applicationId, applicationId));
  return rows;
}

/** Another live hub that already claims this operator, branch and address in this city, if any. */
export async function duplicateHubOf(db: Reader, app: ParkHubApplication): Promise<string | null> {
  if (!app.operatorName || !app.branchName || !app.addressLine || !app.cityId) return null;
  const [hub] = await db
    .select({ code: parkHubs.code })
    .from(parkHubs)
    .where(
      and(
        sql`lower(btrim(regexp_replace(${parkHubs.operatorName}, '\\s+', ' ', 'g'))) = ${normalise(app.operatorName)}`,
        sql`lower(btrim(regexp_replace(${parkHubs.branch}, '\\s+', ' ', 'g'))) = ${normalise(app.branchName)}`,
        eq(parkHubs.cityId, app.cityId),
        sql`lower(btrim(regexp_replace(${parkHubs.addressLine}, '\\s+', ' ', 'g'))) = ${normalise(app.addressLine)}`,
        inArray(parkHubs.status, ['PENDING', 'ACTIVE', 'SUSPENDED']),
        app.hubId ? ne(parkHubs.id, app.hubId) : undefined,
      ),
    )
    .limit(1);
  return hub?.code ?? null;
}

export async function buildEvidence(
  db: Reader,
  ports: Pick<ParkPorts, 'locationLabels'>,
  app: ParkHubApplication,
): Promise<EvidenceMatrix> {
  // One after another, not Promise.all: `db` may be a transaction, a single connection.
  const [user] = await db
    .select({ level: users.verificationLevel })
    .from(users)
    .where(eq(users.id, app.applicantUserId))
    .limit(1);
  const present = await documentSlotsOf(db, app.id);
  const level = user ? Math.max(VERIFICATION_LEVELS.indexOf(user.level), 0) : 0;
  const authority = present.filter((entry) => entry.docType === 'AUTHORIZATION_EVIDENCE');
  const city = app.cityId ? (await ports.locationLabels([app.cityId]))[0] : undefined;
  const missing = missingDocuments(present);

  return {
    identity: {
      level,
      verified: level >= IDENTITY_VERIFIED_LEVEL,
      documentSubmitted: present.some((entry) => entry.docType === 'IDENTITY_DOCUMENT'),
    },
    authority: {
      evidenceSubmitted: authority.length > 0,
      evidenceCount: authority.length,
      confirmed: app.authorityConfirmedAt !== null,
      confirmedAt: app.authorityConfirmedAt,
    },
    hubDetails: {
      complete: missingFields(formOf(app)).length === 0,
      duplicateOf: await duplicateHubOf(db, app),
      cityActive: city?.active ?? false,
    },
    documents: {
      present: [...new Set(present.map((entry) => entry.docType))],
      missing,
      complete: missing.length === 0,
    },
  };
}

/** The facts for the advisory, computed from the live matrix. */
export async function factsFor(
  db: Reader,
  ports: Pick<ParkPorts, 'locationLabels'>,
  app: ParkHubApplication,
): Promise<{ matrix: EvidenceMatrix; facts: CaseFacts }> {
  const matrix = await buildEvidence(db, ports, app);
  return { matrix, facts: deriveFacts(matrix) };
}

/**
 * Brings the case's advisory inputs up to date with the matrix, only when something changed: a sync
 * writes a trail row, and re-writing identical facts on every page view would bury the trail.
 */
export async function refreshCaseFacts(
  db: Db,
  ports: Pick<ParkPorts, 'locationLabels'>,
  app: ParkHubApplication,
): Promise<{ matrix: EvidenceMatrix; facts: CaseFacts }> {
  const computed = await factsFor(db, ports, app);
  if (!app.caseId) return computed;
  const [row] = await db
    .select({ facts: caseIndex.facts, state: caseIndex.state })
    .from(caseIndex)
    .where(eq(caseIndex.id, app.caseId))
    .limit(1);
  if (!row || row.state === 'DECIDED' || row.state === 'CLOSED') return computed;
  const current = row.facts;
  const same = Object.entries(computed.facts).every(([key, value]) => current[key] === value);
  if (!same) await db.transaction((tx) => syncCaseFacts(tx, caseSubjectFor(app), computed.facts));
  return computed;
}

export { DOCUMENT_TYPES };
