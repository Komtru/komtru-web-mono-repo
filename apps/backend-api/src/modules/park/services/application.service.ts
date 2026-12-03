// The applicant's half (T-091): save a draft, submit it, read its status, resubmit after changes were
// requested. These back PH1 to PH5, PA7 (status) and PA8 (changes requested).
//
// Three rules carry most of the weight, as they do for a merchant application:
//  - At most one live application per person is the partial unique index's rule, not this file's. The
//    code reads first only so the common case gets a clear answer; a lost race is the index's 23505.
//  - Submit is refused without identity evidence and without authorization evidence (the mandatory photo
//    gate), 422, and with any required field missing. A submitted application is therefore always a
//    complete one: staff are never asked to review a form that was never finished.
//  - Submitting registers a PARK_HUB_APPLICATION case. The evidence is for a reviewer; nothing here
//    approves or rejects anything.
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import { ApiError } from '../../../platform/errors.js';
import { publish, type Tx } from '../../../platform/events/publish.js';
import type { Logger } from '../../../platform/logger.js';
import { registerCase } from '../../cases/index.js';
import { users } from '../../identity/index.js';
import { activeMembership, PARK_COMPANY_ID } from '../../logistics/index.js';
import {
  DOCUMENT_LABELS,
  DOCUMENT_TYPES,
  MAX_SLOTS,
  missingDocuments,
  missingFields,
  type ApplicationForm,
  type ChangeItem,
  type DocumentType,
} from '../domain/application.js';
import { parkApplicationSubmitted } from '../domain/events.js';
import { LIVE_STATUSES, canTransition, type ParkApplicationStatus } from '../domain/status.js';
import {
  parkApplicationDocuments,
  parkApplicationEvents,
  parkHubApplications,
  type ParkHubApplication,
} from '../infrastructure/postgres/schema/applications.js';
import { parkHubs } from '../infrastructure/postgres/schema/hubs.js';
import { caseSubjectId, documentSlotsOf, factsFor, formOf } from './evidence.service.js';
import { logEvent } from './log.js';
import type { ParkPorts } from './ports.js';

export interface ApplicationDeps {
  db: Db;
  ports: ParkPorts;
  logger: Logger;
}

export interface DocumentInput {
  docType: DocumentType;
  slot?: number | undefined;
  fileId: string;
}

export interface DraftInput {
  operatorName?: string;
  branchName?: string;
  addressLine?: string;
  landmark?: string;
  stateId?: string;
  cityId?: string;
  operatingHours?: string;
  contactPhone?: string;
  applicantFullName?: string;
  /** Each one replaces the file in its slot. */
  documents?: DocumentInput[];
  /** Slots to empty (the PH3 grid's remove). */
  removeDocuments?: { docType: DocumentType; slot: number }[];
}

export interface ApplicantDocument {
  docType: DocumentType;
  slot: number;
  label: string;
  fileId: string;
}

export interface ApplicantApplicationView {
  id: string;
  status: ParkApplicationStatus;
  origin: 'SELF_SERVE' | 'TRUSTOPS_REGISTERED';
  form: Partial<ApplicationForm>;
  /** Names for the review step, so PH5 and PA7 need no second call to say which city it is. */
  location: { stateName: string; cityName: string } | null;
  documents: ApplicantDocument[];
  /** What staff asked to be changed. Empty unless the status is CHANGES_REQUESTED. */
  changesRequested: ChangeItem[];
  /** The last decision, in the words staff wrote for the applicant. Never the policy citation. */
  lastDecision: { outcome: string; reason: string; decidedAt: Date } | null;
  /** Set once approved: the hub the applicant now runs. */
  hub: { id: string; code: string } | null;
  canEdit: boolean;
  submissionCount: number;
  submittedAt: Date | null;
  decidedAt: Date | null;
  createdAt: Date;
}

const EDITABLE: readonly ParkApplicationStatus[] = ['DRAFT', 'CHANGES_REQUESTED'];

/**
 * A draft TrustOps registered for an agent belongs to the registering staff member until they submit it
 * (`lockRegistered`). The agent's own routes refuse it, so the agent cannot edit or submit what staff are
 * still filling in. Owner question: is that the right default?
 */
const isRegistrarDraft = (app: Pick<ParkHubApplication, 'origin' | 'status'>): boolean =>
  app.origin === 'TRUSTOPS_REGISTERED' && app.status === 'DRAFT';

const registrarDraftRefusal = () =>
  new ApiError(
    409,
    'CONFLICT',
    'This application is being prepared for you by our team',
    'It becomes yours to review once they submit it.',
  );

export const validation = (
  title: string,
  fieldErrors: { path: string; message: string }[],
  detail?: string,
) => new ApiError(422, 'VALIDATION_FAILED', title, detail, fieldErrors);

const notFound = () => new ApiError(404, 'NOT_FOUND', 'No such application');

// --- reads ------------------------------------------------------------------------------------------

export async function documentsOf(
  db: Pick<Db, 'select'>,
  applicationId: string,
): Promise<ApplicantDocument[]> {
  const rows = await db
    .select()
    .from(parkApplicationDocuments)
    .where(eq(parkApplicationDocuments.applicationId, applicationId));
  return DOCUMENT_TYPES.flatMap((docType) =>
    rows
      .filter((row) => row.docType === docType)
      .sort((a, b) => a.slot - b.slot)
      .map((row) => ({ docType, slot: row.slot, label: DOCUMENT_LABELS[docType], fileId: row.fileId })),
  );
}

export async function toApplicantView(
  db: Pick<Db, 'select'>,
  ports: Pick<ParkPorts, 'locationLabels'>,
  app: ParkHubApplication,
  hubCode: (hubId: string) => Promise<string | undefined>,
): Promise<ApplicantApplicationView> {
  // Sequential: `db` may be a transaction, a single connection.
  const documents = await documentsOf(db, app.id);
  const [decision] = await db
    .select({
      toStatus: parkApplicationEvents.toStatus,
      reason: parkApplicationEvents.reason,
      createdAt: parkApplicationEvents.createdAt,
    })
    .from(parkApplicationEvents)
    .where(
      and(
        eq(parkApplicationEvents.applicationId, app.id),
        eq(parkApplicationEvents.actorType, 'STAFF'),
        inArray(parkApplicationEvents.toStatus, ['APPROVED', 'REJECTED', 'CHANGES_REQUESTED']),
      ),
    )
    .orderBy(desc(parkApplicationEvents.createdAt))
    .limit(1);
  const city = app.cityId ? (await ports.locationLabels([app.cityId]))[0] : undefined;
  const code = app.hubId ? await hubCode(app.hubId) : undefined;
  return {
    id: app.id,
    status: app.status,
    origin: app.origin,
    form: formOf(app),
    location: city ? { stateName: city.stateName, cityName: city.cityName } : null,
    documents,
    changesRequested: app.status === 'CHANGES_REQUESTED' ? app.changesRequested : [],
    lastDecision: decision?.reason
      ? { outcome: decision.toStatus, reason: decision.reason, decidedAt: decision.createdAt }
      : null,
    hub: app.hubId && code ? { id: app.hubId, code } : null,
    canEdit: EDITABLE.includes(app.status) && !isRegistrarDraft(app),
    submissionCount: app.submissionCount,
    submittedAt: app.submittedAt,
    decidedAt: app.decidedAt,
    createdAt: app.createdAt,
  };
}

const hubCodeReader = (db: Pick<Db, 'select'>) => async (hubId: string) => {
  const [hub] = await db.select({ code: parkHubs.code }).from(parkHubs).where(eq(parkHubs.id, hubId));
  return hub?.code;
};

const viewOf = (
  deps: Pick<ApplicationDeps, 'db' | 'ports'>,
  db: Pick<Db, 'select'>,
  app: ParkHubApplication,
) => toApplicantView(db, deps.ports, app, hubCodeReader(db));

/** Their live application if they have one, otherwise the most recent decided one. Null before the first. */
export async function getMyApplication(
  deps: Pick<ApplicationDeps, 'db' | 'ports'>,
  userId: string,
): Promise<ApplicantApplicationView | null> {
  const { db } = deps;
  const [live] = await db
    .select()
    .from(parkHubApplications)
    .where(
      and(
        eq(parkHubApplications.applicantUserId, userId),
        inArray(parkHubApplications.status, [...LIVE_STATUSES]),
      ),
    )
    .limit(1);
  const [latest] = live
    ? [live]
    : await db
        .select()
        .from(parkHubApplications)
        .where(eq(parkHubApplications.applicantUserId, userId))
        .orderBy(desc(parkHubApplications.createdAt))
        .limit(1);
  return latest ? viewOf(deps, db, latest) : null;
}

// --- eligibility and validation ---------------------------------------------------------------------

export async function assertCanApply(db: Pick<Db, 'select'>, userId: string): Promise<void> {
  const [user] = await db.select({ status: users.status }).from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to apply');
  if (user.status !== 'ACTIVE') {
    throw new ApiError(403, 'FORBIDDEN', 'This account cannot apply right now');
  }
  // A courier company's member cannot also run a hub: Park membership is one company for one person.
  const membership = await activeMembership(db, userId);
  if (membership && membership.companyId !== PARK_COMPANY_ID) {
    throw new ApiError(
      409,
      'ALREADY_HAS_ACTIVE_COMPANY',
      'You are already with a logistics company',
      'A member of a courier company cannot run a Park hub. Contact support.',
    );
  }
}

/** Files for an application: finished KYC uploads by the applicant, or by the staff member who registered it. */
export async function validateDocuments(
  ports: Pick<ParkPorts, 'findFile'>,
  uploaders: readonly string[],
  documents: readonly DocumentInput[],
  { requireReady }: { requireReady: boolean },
): Promise<{ path: string; message: string }[]> {
  const problems: { path: string; message: string }[] = [];
  for (const document of documents) {
    const slot = document.slot ?? 1;
    const path = `documents.${document.docType}.${String(slot)}`;
    if (slot < 1 || slot > MAX_SLOTS[document.docType]) {
      problems.push({ path, message: `has at most ${String(MAX_SLOTS[document.docType])} file(s)` });
      continue;
    }
    const file = await ports.findFile(document.fileId);
    // The same message for a stranger's file and a missing one: the form must not be a way to probe ids.
    if (
      !file ||
      !uploaders.includes(file.uploaderUserId) ||
      file.category !== 'KYC_DOCUMENT' ||
      file.status !== 'ACTIVE' ||
      file.uploadState === 'REJECTED'
    ) {
      problems.push({ path, message: 'must be a KYC document you uploaded' });
    } else if (requireReady && file.uploadState !== 'READY') {
      problems.push({ path, message: 'has not finished uploading' });
    }
  }
  return problems;
}

async function validateInput(deps: ApplicationDeps, userId: string, input: DraftInput): Promise<void> {
  const problems: { path: string; message: string }[] = [];
  if (input.stateId !== undefined && input.cityId !== undefined) {
    if (!(await deps.ports.cityBelongsToState(input.stateId, input.cityId))) {
      problems.push({ path: 'cityId', message: 'must be a city in the chosen state' });
    }
  }
  problems.push(
    ...(await validateDocuments(deps.ports, [userId], input.documents ?? [], { requireReady: false })),
  );
  if (problems.length > 0) throw validation('Some details need fixing', problems);
}

// --- draft ------------------------------------------------------------------------------------------

const liveFor = async (tx: Tx, userId: string): Promise<ParkHubApplication | undefined> =>
  (
    await tx
      .select()
      .from(parkHubApplications)
      .where(
        and(
          eq(parkHubApplications.applicantUserId, userId),
          inArray(parkHubApplications.status, [...LIVE_STATUSES]),
        ),
      )
      .for('update')
      .limit(1)
  )[0];

/** The column values for the fields present in the input, and only those. */
export const fieldColumns = (input: DraftInput) => ({
  ...(input.operatorName === undefined ? {} : { operatorName: input.operatorName.trim() }),
  ...(input.branchName === undefined ? {} : { branchName: input.branchName.trim() }),
  ...(input.addressLine === undefined ? {} : { addressLine: input.addressLine.trim() }),
  ...(input.landmark === undefined ? {} : { landmark: input.landmark.trim() || null }),
  ...(input.stateId === undefined ? {} : { stateId: input.stateId }),
  ...(input.cityId === undefined ? {} : { cityId: input.cityId }),
  ...(input.operatingHours === undefined ? {} : { operatingHours: input.operatingHours.trim() || null }),
  ...(input.contactPhone === undefined ? {} : { contactPhone: input.contactPhone.trim() }),
  ...(input.applicantFullName === undefined ? {} : { applicantFullName: input.applicantFullName.trim() }),
});

/** Writes the document inputs, superseding what each slot held and ending a reviewer's grant on it. */
export async function applyDocuments(
  tx: Tx,
  ports: Pick<ParkPorts, 'revokeReviewerAccess'>,
  applicationId: string,
  input: Pick<DraftInput, 'documents' | 'removeDocuments'>,
): Promise<void> {
  for (const removal of input.removeDocuments ?? []) {
    const removed = await tx
      .delete(parkApplicationDocuments)
      .where(
        and(
          eq(parkApplicationDocuments.applicationId, applicationId),
          eq(parkApplicationDocuments.docType, removal.docType),
          eq(parkApplicationDocuments.slot, removal.slot),
        ),
      )
      .returning({ fileId: parkApplicationDocuments.fileId });
    for (const row of removed) await ports.revokeReviewerAccess(row.fileId, tx);
  }
  for (const document of input.documents ?? []) {
    const slot = document.slot ?? 1;
    const [previous] = await tx
      .select({ fileId: parkApplicationDocuments.fileId })
      .from(parkApplicationDocuments)
      .where(
        and(
          eq(parkApplicationDocuments.applicationId, applicationId),
          eq(parkApplicationDocuments.docType, document.docType),
          eq(parkApplicationDocuments.slot, slot),
        ),
      );
    if (previous && previous.fileId !== document.fileId) {
      await ports.revokeReviewerAccess(previous.fileId, tx);
    }
    await tx
      .insert(parkApplicationDocuments)
      .values({ applicationId, docType: document.docType, slot, fileId: document.fileId })
      .onConflictDoUpdate({
        target: [
          parkApplicationDocuments.applicationId,
          parkApplicationDocuments.docType,
          parkApplicationDocuments.slot,
        ],
        set: { fileId: document.fileId, updatedAt: new Date() },
      });
  }
}

/**
 * Creates the applicant's draft on first save, then updates it. Only fields present in the input change,
 * so a screen of the flow saves its own fields without clobbering the others. Refused (409) once the
 * application is with staff: what they are reviewing must not move under them.
 */
export async function saveDraft(
  deps: ApplicationDeps,
  userId: string,
  input: DraftInput,
): Promise<ApplicantApplicationView> {
  await assertCanApply(deps.db, userId);
  await validateInput(deps, userId, input);

  return deps.db.transaction(async (tx) => {
    let app = await liveFor(tx, userId);
    if (!app) {
      const [created] = await tx
        .insert(parkHubApplications)
        .values({ applicantUserId: userId })
        // The partial unique index decides a race between two tabs; the loser reads the winner's row.
        .onConflictDoNothing()
        .returning();
      if (created) {
        await logEvent(tx, {
          applicationId: created.id,
          from: null,
          to: 'DRAFT',
          actorType: 'APPLICANT',
          actorUserId: userId,
        });
        app = created;
      } else {
        app = await liveFor(tx, userId);
      }
    }
    if (!app) throw new Error('park: a draft conflicted on creation and then vanished');
    if (isRegistrarDraft(app)) throw registrarDraftRefusal();
    if (!EDITABLE.includes(app.status)) {
      throw new ApiError(
        409,
        'CONFLICT',
        'This application is with our team',
        'It cannot be edited while it is being reviewed. If changes are needed we will ask for them.',
      );
    }
    // Evidence the reviewer already confirmed no longer stands once the evidence itself changes.
    const touchesEvidence = (input.documents?.length ?? 0) + (input.removeDocuments?.length ?? 0) > 0;
    const [updated] = await tx
      .update(parkHubApplications)
      .set({
        ...fieldColumns(input),
        ...(touchesEvidence ? { authorityConfirmedAt: null, authorityConfirmedBy: null } : {}),
        updatedAt: new Date(),
      })
      .where(eq(parkHubApplications.id, app.id))
      .returning();
    if (!updated) throw notFound();
    await applyDocuments(tx, deps.ports, app.id, input);
    return viewOf(deps, tx, updated);
  });
}

// --- submit and resubmit ----------------------------------------------------------------------------

/** What a complete submission needs, as the field errors a 422 carries. */
export const incompleteErrors = (
  form: Partial<ApplicationForm>,
  present: readonly { docType: DocumentType; slot: number }[],
): { path: string; message: string }[] => [
  ...missingFields(form).map((field) => ({ path: field, message: 'is required' })),
  ...missingDocuments(present).map((type) => ({ path: `documents.${type}`, message: 'is required' })),
];

export type SubmitMode = 'SUBMIT' | 'RESUBMIT';

/**
 * The submit step shared by the applicant and by staff registering on someone's behalf: validates
 * completeness, registers the case, moves the application to SUBMITTED and publishes. Runs in the
 * caller's transaction, with the application row already locked.
 */
export async function submitLocked(
  deps: ApplicationDeps,
  tx: Tx,
  app: ParkHubApplication,
  actor: { type: 'APPLICANT' | 'STAFF'; userId: string },
  uploaders: readonly string[],
): Promise<{ app: ParkHubApplication; documentFileIds: string[] }> {
  const documents = await tx
    .select()
    .from(parkApplicationDocuments)
    .where(eq(parkApplicationDocuments.applicationId, app.id));
  const present = await documentSlotsOf(tx, app.id);
  const problems = incompleteErrors(formOf(app), present);
  if (problems.length > 0) {
    const gate = missingDocuments(present).length > 0;
    throw validation(
      gate ? 'Evidence is required before you can submit' : 'The application is not complete',
      problems,
      gate ? 'Upload your ID and proof that you are authorized to run this hub.' : undefined,
    );
  }
  const notReady = await validateDocuments(
    deps.ports,
    uploaders,
    documents.map((row) => ({ docType: row.docType, slot: row.slot, fileId: row.fileId })),
    { requireReady: true },
  );
  if (notReady.length > 0) throw validation('A document is not ready', notReady);

  const submission = app.submissionCount + 1;
  const { facts } = await factsFor(tx, deps.ports, { ...app, submissionCount: submission });
  const registered = await registerCase(tx, {
    type: 'PARK_HUB_APPLICATION',
    subjectType: 'park_hub_application',
    subjectId: caseSubjectId(app.id, submission),
    title: `Park hub application: ${app.branchName ?? 'unnamed hub'}`,
    facts,
  });
  const [updated] = await tx
    .update(parkHubApplications)
    .set({
      status: 'SUBMITTED',
      caseId: registered.case.id,
      submissionCount: submission,
      submittedAt: new Date(),
      decidedAt: null,
      changesRequested: [],
      updatedAt: new Date(),
    })
    .where(eq(parkHubApplications.id, app.id))
    .returning();
  if (!updated) throw notFound();

  await logEvent(tx, {
    applicationId: app.id,
    from: app.status,
    to: 'SUBMITTED',
    actorType: actor.type,
    actorUserId: actor.userId,
    detail: { submission },
  });
  await publish(tx, parkApplicationSubmitted, {
    payload: { applicationId: app.id, userId: app.applicantUserId, caseId: registered.case.id, submission },
    aggregateType: 'park.application',
    aggregateId: app.id,
    actor:
      actor.type === 'STAFF' ? { type: 'STAFF', id: actor.userId } : { type: 'CONSUMER', id: actor.userId },
  });
  return { app: updated, documentFileIds: documents.map((row) => row.fileId) };
}

/** After the commit, allowed to fail: the application is already submitted. Idempotent, and made again when staff open it. */
export async function grantReviewerReads(
  deps: Pick<ApplicationDeps, 'ports' | 'logger'>,
  applicationId: string,
  fileIds: readonly string[],
): Promise<void> {
  for (const fileId of fileIds) {
    await deps.ports.grantReviewerAccess(fileId).catch((error: unknown) => {
      deps.logger.error(
        { err: error, applicationId, fileId },
        'park: a reviewer grant could not be made at submit; it is made again when staff open the application',
      );
    });
  }
}

export async function submitApplication(
  deps: ApplicationDeps,
  input: { userId: string; applicationId: string; mode: SubmitMode },
): Promise<ApplicantApplicationView> {
  const expected: ParkApplicationStatus = input.mode === 'SUBMIT' ? 'DRAFT' : 'CHANGES_REQUESTED';

  const result = await deps.db.transaction(async (tx) => {
    const [app] = await tx
      .select()
      .from(parkHubApplications)
      .where(
        and(
          eq(parkHubApplications.id, input.applicationId),
          eq(parkHubApplications.applicantUserId, input.userId),
        ),
      )
      .for('update');
    if (!app) throw notFound();
    if (isRegistrarDraft(app)) throw registrarDraftRefusal();
    if (app.status !== expected || !canTransition(app.status, 'SUBMITTED')) {
      throw new ApiError(
        409,
        'INVALID_TRANSITION',
        input.mode === 'SUBMIT'
          ? 'This application has already been submitted'
          : 'Nothing was asked to change',
        undefined,
        undefined,
        { status: app.status },
      );
    }
    const uploaders = [input.userId, ...(app.registeredByUserId ? [app.registeredByUserId] : [])];
    const submitted = await submitLocked(
      deps,
      tx,
      app,
      { type: 'APPLICANT', userId: input.userId },
      uploaders,
    );
    return { ...submitted, view: await viewOf(deps, tx, submitted.app) };
  });

  await grantReviewerReads(deps, input.applicationId, result.documentFileIds);
  return result.view;
}
