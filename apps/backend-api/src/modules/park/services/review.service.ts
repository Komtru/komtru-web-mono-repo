// The staff half (T-091): the queue, one application in full, taking it, confirming the authority
// evidence, and the three decisions (OP-07, OP-08).
//
// There is no `park_review_queue` table: a submitted application is a `PARK_HUB_APPLICATION` case in the
// universal index (T-107) and this file is the park-side view over those cases, as the merchant queue is.
// Every staff decision is ONE transaction holding the case decision (reason and policy citation, and
// identity's admin action log), the status change and its log row, the activation when it is an approval,
// the case closing, the reviewers' document grants ending, and the outbox events. A decision that cannot
// be explained afterwards does not happen.
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import { ApiError } from '../../../platform/errors.js';
import { publish } from '../../../platform/events/publish.js';
import type { Logger } from '../../../platform/logger.js';
import {
  adviseOnCase,
  caseCode,
  caseIndex,
  closeCaseForSubject,
  decideCase,
  takeCase,
  type Advisory,
} from '../../cases/index.js';
import { VERIFICATION_LEVELS, users } from '../../identity/index.js';
import { TRADE_STATUSES, trades } from '../../trades/index.js';
import {
  DOCUMENT_LABELS,
  validateChangeItems,
  type ChangeItem,
  type DocumentType,
} from '../domain/application.js';
import { unresolvedChecks, type EvidenceMatrix, type UnresolvedCheck } from '../domain/evidence.js';
import { parkApplicationDecided } from '../domain/events.js';
import { canTransition, type ParkApplicationStatus } from '../domain/status.js';
import {
  parkApplicationDocuments,
  parkApplicationEvents,
  parkHubApplications,
  type ParkHubApplication,
} from '../infrastructure/postgres/schema/applications.js';
import { activateHub } from './activation.service.js';
import { PARK_AUDIT, writeParkAudit, type StaffActor } from './audit.js';
import { buildEvidence, caseSubjectFor, formOf, refreshCaseFacts } from './evidence.service.js';
import { logEvent } from './log.js';
import type { ParkPorts } from './ports.js';

export interface ReviewDeps {
  db: Db;
  ports: ParkPorts;
  logger: Logger;
}

/** SUBMITTED and IN_REVIEW: the work still to do. CHANGES_REQUESTED is waiting on the applicant. */
export const AWAITING_REVIEW: readonly ParkApplicationStatus[] = ['SUBMITTED', 'IN_REVIEW'];

export interface QueueItem {
  applicationId: string;
  caseId: string;
  caseNumber: string;
  caseState: string;
  priority: string;
  slaStartedAt: Date;
  slaDueAt: Date;
  ownerUserId: string | null;
  applicantUserId: string;
  applicantPublicId: string;
  origin: 'SELF_SERVE' | 'TRUSTOPS_REGISTERED';
  operatorName: string | null;
  branchName: string | null;
  cityId: string | null;
  cityName: string | null;
  stateName: string | null;
  status: ParkApplicationStatus;
  submissionCount: number;
  submittedAt: Date | null;
}

const itemColumns = {
  applicationId: parkHubApplications.id,
  caseId: caseIndex.id,
  caseNumber: caseIndex.caseNumber,
  caseState: caseIndex.state,
  priority: caseIndex.priority,
  slaStartedAt: caseIndex.slaStartedAt,
  slaDueAt: caseIndex.slaDueAt,
  ownerUserId: caseIndex.ownerUserId,
  applicantUserId: parkHubApplications.applicantUserId,
  applicantPublicId: users.publicId,
  origin: parkHubApplications.origin,
  operatorName: parkHubApplications.operatorName,
  branchName: parkHubApplications.branchName,
  cityId: parkHubApplications.cityId,
  status: parkHubApplications.status,
  submissionCount: parkHubApplications.submissionCount,
  submittedAt: parkHubApplications.submittedAt,
};

type Row = Omit<QueueItem, 'caseNumber' | 'cityName' | 'stateName'> & { caseNumber: number };

const toItem = async (ports: Pick<ParkPorts, 'locationLabels'>, rows: Row[]): Promise<QueueItem[]> => {
  const labels = await ports.locationLabels(rows.flatMap((row) => (row.cityId ? [row.cityId] : [])));
  return rows.map((row) => {
    const label = labels.find((entry) => entry.cityId === row.cityId);
    return {
      ...row,
      caseNumber: caseCode(row.caseNumber),
      cityName: label?.cityName ?? null,
      stateName: label?.stateName ?? null,
    };
  });
};

const joined = (db: Pick<Db, 'select'>) =>
  db
    .select(itemColumns)
    .from(parkHubApplications)
    .innerJoin(caseIndex, eq(caseIndex.id, parkHubApplications.caseId))
    .innerJoin(users, eq(users.id, parkHubApplications.applicantUserId));

export interface ListInput {
  status?: ParkApplicationStatus | undefined;
  cityId?: string | undefined;
  stateId?: string | undefined;
  /** `open` is what awaits a person; `all` adds decided applications and those waiting on the applicant. */
  show: 'open' | 'all';
  page: number;
  limit: number;
}

/**
 * Sorted by SLA risk: the case whose clock runs out first comes first, and finished work sinks below
 * live work when a person asks for everything. Paged by number, with the total.
 */
export async function listApplications(
  deps: Pick<ReviewDeps, 'db' | 'ports'>,
  input: ListInput,
): Promise<{ items: QueueItem[]; page: number; limit: number; total: number }> {
  const { db, ports } = deps;
  const stateCities = input.stateId ? await ports.cityIdsOfState(input.stateId) : undefined;
  const where = and(
    input.status
      ? eq(parkHubApplications.status, input.status)
      : input.show === 'open'
        ? inArray(parkHubApplications.status, [...AWAITING_REVIEW])
        : undefined,
    input.cityId ? eq(parkHubApplications.cityId, input.cityId) : undefined,
    stateCities
      ? stateCities.length > 0
        ? inArray(parkHubApplications.cityId, stateCities)
        : sql`false`
      : undefined,
  );
  const rows = await joined(db)
    .where(where)
    .orderBy(
      sql`CASE WHEN ${caseIndex.state} IN ('DECIDED', 'CLOSED') THEN 1 ELSE 0 END`,
      asc(caseIndex.slaDueAt),
      desc(caseIndex.caseNumber),
    )
    .limit(input.limit)
    .offset((input.page - 1) * input.limit);
  const [total] = await db
    .select({ n: count() })
    .from(parkHubApplications)
    .innerJoin(caseIndex, eq(caseIndex.id, parkHubApplications.caseId))
    .where(where);
  return { items: await toItem(ports, rows), page: input.page, limit: input.limit, total: total?.n ?? 0 };
}

/** The sidebar's number: applications a person has yet to decide. */
export async function countAwaitingReview(db: Db): Promise<{ awaitingReview: number }> {
  const [row] = await db
    .select({ n: count() })
    .from(parkHubApplications)
    .where(inArray(parkHubApplications.status, [...AWAITING_REVIEW]));
  return { awaitingReview: row?.n ?? 0 };
}

// --- one application in full ------------------------------------------------------------------------

export interface DetailDocument {
  docType: DocumentType;
  slot: number;
  label: string;
  contentType: string | null;
  /**
   * Whether the reviewer may open it now: only while the application is open for review. The detail
   * carries no URL and no file id. A document is signed, and the view logged, when a person asks to see
   * it (`viewDocument`), so opening a page, or leaving one open, writes nothing to `file_access_log`.
   */
  viewable: boolean;
}

export interface SignedView {
  docType: DocumentType;
  slot: number;
  label: string;
  url: string;
  expiresAt: Date | null;
  contentType: string;
}

export interface HistoryEntry {
  fromStatus: ParkApplicationStatus | null;
  toStatus: ParkApplicationStatus;
  actorType: string;
  actorUserId: string | null;
  reason: string | null;
  policyCitation: string | null;
  requested: ChangeItem[];
  createdAt: Date;
}

export interface ApplicationDetail extends QueueItem {
  form: {
    operatorName: string | null;
    branchName: string | null;
    addressLine: string | null;
    landmark: string | null;
    operatingHours: string | null;
    contactPhone: string | null;
    applicantFullName: string | null;
  };
  documents: DetailDocument[];
  evidence: EvidenceMatrix;
  /** What still blocks an approval, so the console can say so before the reviewer tries. */
  unresolved: UnresolvedCheck[];
  advisory: Advisory;
  applicant: {
    userId: string;
    publicId: string;
    username: string | null;
    verificationLevel: number;
    verificationLevelName: string;
    memberSince: Date;
    trades: { total: number; completed: number };
  };
  registeredByUserId: string | null;
  changesRequested: ChangeItem[];
  history: HistoryEntry[];
}

const notFound = () => new ApiError(404, 'NOT_FOUND', 'No such application');

async function findApplication(db: Pick<Db, 'select'>, applicationId: string): Promise<ParkHubApplication> {
  const [app] = await db.select().from(parkHubApplications).where(eq(parkHubApplications.id, applicationId));
  if (!app) throw notFound();
  return app;
}

const COMPLETED_TRADE_STATUSES = TRADE_STATUSES.filter(
  (status) => status === 'COMPLETED' || status === 'SETTLED',
);

const isOpenForReview = (status: ParkApplicationStatus): boolean => AWAITING_REVIEW.includes(status);

/**
 * Opening an application shows the form, the evidence and which documents exist. It does NOT sign any of
 * them: a document is an act on someone's identity records, so M20 signs it, and logs it in
 * `file_access_log`, when a reviewer asks to view that one (`viewDocument`).
 */
export async function getApplicationDetail(
  deps: ReviewDeps,
  input: { applicationId: string },
): Promise<ApplicationDetail> {
  const { db, ports } = deps;
  const app = await findApplication(db, input.applicationId);
  if (!app.caseId) throw notFound(); // a draft has no case and is not staff's to see

  const { matrix } = await refreshCaseFacts(db, ports, app);
  const [row] = await joined(db).where(eq(parkHubApplications.id, app.id));
  if (!row) throw notFound();
  const [item] = await toItem(ports, [row]);
  if (!item) throw notFound();
  const advisory = await adviseOnCase(db, app.caseId);

  const docRows = await db
    .select()
    .from(parkApplicationDocuments)
    .where(eq(parkApplicationDocuments.applicationId, app.id))
    .orderBy(asc(parkApplicationDocuments.docType), asc(parkApplicationDocuments.slot));
  const open = isOpenForReview(app.status);
  const documents: DetailDocument[] = [];
  for (const doc of docRows) {
    const file = await ports.findFile(doc.fileId);
    documents.push({
      docType: doc.docType,
      slot: doc.slot,
      label: DOCUMENT_LABELS[doc.docType],
      contentType: file?.contentType ?? null,
      viewable: open && file?.status === 'ACTIVE',
    });
  }

  const [user] = await db
    .select({ username: users.username, level: users.verificationLevel, createdAt: users.createdAt })
    .from(users)
    .where(eq(users.id, app.applicantUserId));
  const party = sql`(${trades.buyerUserId} = ${app.applicantUserId} OR ${trades.sellerUserId} = ${app.applicantUserId})`;
  const [tradeTotal] = await db.select({ n: count() }).from(trades).where(party);
  const [tradeDone] = await db
    .select({ n: count() })
    .from(trades)
    .where(and(party, inArray(trades.status, COMPLETED_TRADE_STATUSES)));
  const events = await db
    .select()
    .from(parkApplicationEvents)
    .where(eq(parkApplicationEvents.applicationId, app.id))
    .orderBy(asc(parkApplicationEvents.createdAt));
  const levelName = user?.level ?? 'UNVERIFIED';
  const form = formOf(app);

  return {
    ...item,
    form: {
      operatorName: form.operatorName ?? null,
      branchName: form.branchName ?? null,
      addressLine: form.addressLine ?? null,
      landmark: form.landmark ?? null,
      operatingHours: form.operatingHours ?? null,
      contactPhone: form.contactPhone ?? null,
      applicantFullName: form.applicantFullName ?? null,
    },
    documents,
    evidence: matrix,
    unresolved: unresolvedChecks(matrix),
    advisory,
    applicant: {
      userId: app.applicantUserId,
      publicId: row.applicantPublicId,
      username: user?.username ?? null,
      verificationLevel: Math.max(VERIFICATION_LEVELS.indexOf(levelName), 0),
      verificationLevelName: levelName,
      memberSince: user?.createdAt ?? app.createdAt,
      trades: { total: tradeTotal?.n ?? 0, completed: tradeDone?.n ?? 0 },
    },
    registeredByUserId: app.registeredByUserId,
    changesRequested: app.status === 'CHANGES_REQUESTED' ? app.changesRequested : [],
    history: events.map((event) => ({
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      actorType: event.actorType,
      actorUserId: event.actorUserId,
      reason: event.reason,
      policyCitation: event.policyCitation,
      requested: (event.detail as { requested?: ChangeItem[] } | null)?.requested ?? [],
      createdAt: event.createdAt,
    })),
  };
}

/**
 * One document, signed for one reviewer, at their request. Refused once the application is decided or is
 * with the applicant: the reviewer grants end with the decision, and this does not make them again. The
 * grant is re-asserted first (idempotent) because the one made at submit is best-effort.
 */
export async function viewDocument(
  deps: ReviewDeps,
  input: { applicationId: string; docType: DocumentType; slot: number; viewer: StaffActor },
): Promise<SignedView> {
  const { db, ports } = deps;
  const app = await findApplication(db, input.applicationId);
  if (!app.caseId) throw notFound();
  if (!isOpenForReview(app.status)) {
    throw new ApiError(
      409,
      'INVALID_TRANSITION',
      'This application is no longer open for review',
      'Reviewers can open its documents only while it awaits a decision.',
      undefined,
      { status: app.status },
    );
  }
  const [doc] = await db
    .select()
    .from(parkApplicationDocuments)
    .where(
      and(
        eq(parkApplicationDocuments.applicationId, app.id),
        eq(parkApplicationDocuments.docType, input.docType),
        eq(parkApplicationDocuments.slot, input.slot),
      ),
    );
  if (!doc) throw new ApiError(404, 'NOT_FOUND', 'No such document on this application');
  await ports.grantReviewerAccess(doc.fileId);
  const signed = await ports.signDocument(doc.fileId, {
    userId: input.viewer.userId,
    roles: input.viewer.roles,
  });
  if (!signed) throw new ApiError(404, 'NOT_FOUND', 'This file is not available');
  return {
    docType: doc.docType,
    slot: doc.slot,
    label: DOCUMENT_LABELS[doc.docType],
    url: signed.url,
    expiresAt: signed.expiresAt,
    contentType: signed.contentType,
  };
}

// --- taking it --------------------------------------------------------------------------------------

/**
 * Nobody reviews their own application, and nobody reviews one they registered: four eyes. A staff
 * member with a consumer account is still the applicant.
 */
const assertNotOwnApplication = (
  app: Pick<ParkHubApplication, 'applicantUserId' | 'registeredByUserId'>,
  actor: StaffActor,
): void => {
  if (app.applicantUserId === actor.userId || app.registeredByUserId === actor.userId) {
    throw new ApiError(
      403,
      'FORBIDDEN',
      app.registeredByUserId === actor.userId
        ? 'You cannot review an application you registered'
        : 'You cannot review your own application',
      'Another reviewer has to take and decide it.',
    );
  }
};

/** Takes the case; the application moves to IN_REVIEW. Whoever takes it is the only one who can decide it. */
export async function assignApplication(
  db: Db,
  input: { actor: StaffActor; applicationId: string },
): Promise<{ applicationId: string; status: ParkApplicationStatus; ownerUserId: string | null }> {
  const app = await findApplication(db, input.applicationId);
  assertNotOwnApplication(app, input.actor);
  if (!app.caseId || !AWAITING_REVIEW.includes(app.status)) {
    throw new ApiError(
      409,
      'INVALID_TRANSITION',
      'This application is not waiting for review',
      undefined,
      undefined,
      {
        status: app.status,
      },
    );
  }
  const taken = await takeCase(db, { actor: input.actor, caseId: app.caseId });
  // The status is read again under the row lock: it may have moved between the first read and now, and the
  // answer says what it is, not what it was expected to become.
  const status = await db.transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(parkHubApplications)
      .where(eq(parkHubApplications.id, app.id))
      .for('update');
    if (!locked) throw new ApiError(404, 'NOT_FOUND', 'Application not found');
    if (locked.status !== 'SUBMITTED' || !canTransition(locked.status, 'IN_REVIEW')) {
      return locked.status; // already IN_REVIEW, or decided meanwhile
    }
    await tx
      .update(parkHubApplications)
      .set({ status: 'IN_REVIEW', updatedAt: new Date() })
      .where(eq(parkHubApplications.id, app.id));
    await logEvent(tx, {
      applicationId: app.id,
      from: 'SUBMITTED',
      to: 'IN_REVIEW',
      actorType: 'STAFF',
      actorUserId: input.actor.userId,
    });
    return 'IN_REVIEW';
  });
  return { applicationId: app.id, status, ownerUserId: taken.ownerUserId };
}

/**
 * The reviewer's own confirmation that the proof of authorization is genuine (TO-PA2's authority row).
 * Nothing automatic sets it, and an approval is refused without it. A changed evidence file clears it.
 */
export async function confirmAuthority(
  deps: ReviewDeps,
  input: { actor: StaffActor; applicationId: string; reason: string },
): Promise<{ applicationId: string; confirmedAt: Date }> {
  const reason = input.reason.trim();
  if (reason.length === 0) {
    throw new ApiError(400, 'VALIDATION_FAILED', 'A reason is required', 'Say what you checked', [
      { path: 'reason', message: 'Required' },
    ]);
  }
  const confirmedAt = new Date();
  await deps.db.transaction(async (tx) => {
    const [app] = await tx
      .select()
      .from(parkHubApplications)
      .where(eq(parkHubApplications.id, input.applicationId))
      .for('update');
    if (!app) throw notFound();
    assertNotOwnApplication(app, input.actor);
    if (!app.caseId || !AWAITING_REVIEW.includes(app.status)) {
      throw new ApiError(
        409,
        'INVALID_TRANSITION',
        'This application is not waiting for review',
        undefined,
        undefined,
        {
          status: app.status,
        },
      );
    }
    const matrix = await buildEvidence(tx, deps.ports, app);
    if (!matrix.authority.evidenceSubmitted) {
      throw new ApiError(409, 'CONFLICT', 'There is no authorization evidence to confirm');
    }
    await tx
      .update(parkHubApplications)
      .set({
        authorityConfirmedAt: confirmedAt,
        authorityConfirmedBy: input.actor.userId,
        updatedAt: confirmedAt,
      })
      .where(eq(parkHubApplications.id, app.id));
    await writeParkAudit(tx, input.actor, PARK_AUDIT.AUTHORITY_CONFIRMED, {
      subjectUserId: app.applicantUserId,
      metadata: { applicationId: app.id, reason },
    });
  });
  return { applicationId: input.applicationId, confirmedAt };
}

// --- deciding ---------------------------------------------------------------------------------------

export type Decision =
  { outcome: 'APPROVE' } | { outcome: 'REQUEST_CHANGES'; requested: ChangeItem[] } | { outcome: 'REJECT' };

export interface DecideInput {
  actor: StaffActor;
  applicationId: string;
  decision: Decision;
  reason: string;
  /** Required, and recorded with the decision and in the admin action log. */
  policyCitation: string;
}

export interface DecideResult {
  applicationId: string;
  status: ParkApplicationStatus;
  hubId?: string;
  hubCode?: string;
}

const STATUS_OF = {
  APPROVE: 'APPROVED',
  REQUEST_CHANGES: 'CHANGES_REQUESTED',
  REJECT: 'REJECTED',
} as const satisfies Record<Decision['outcome'], ParkApplicationStatus>;

export async function decideApplication(
  deps: Pick<ReviewDeps, 'db' | 'ports'>,
  input: DecideInput,
): Promise<DecideResult> {
  const { db, ports } = deps;
  const reason = input.reason.trim();
  const policyCitation = input.policyCitation.trim();
  if (reason.length === 0 || policyCitation.length === 0) {
    // The routes already refuse this; the service refuses it too, because the table's CHECK is the last
    // line and a thrown constraint is a 500 where this is a 422 the reviewer can act on.
    throw new ApiError(
      422,
      'VALIDATION_FAILED',
      'A decision needs a reason and a policy citation',
      undefined,
      [
        ...(reason.length === 0 ? [{ path: 'reason', message: 'Required' }] : []),
        ...(policyCitation.length === 0 ? [{ path: 'policyCitation', message: 'Required' }] : []),
      ],
    );
  }
  if (input.decision.outcome === 'REQUEST_CHANGES') {
    const valid = validateChangeItems(input.decision.requested);
    if (!valid.ok) {
      throw new ApiError(422, 'VALIDATION_FAILED', valid.reason, undefined, [
        { path: 'requested', message: valid.reason },
      ]);
    }
  }
  const to = STATUS_OF[input.decision.outcome];

  return db.transaction(async (tx) => {
    const [app] = await tx
      .select()
      .from(parkHubApplications)
      .where(eq(parkHubApplications.id, input.applicationId))
      .for('update');
    if (!app) throw notFound();
    assertNotOwnApplication(app, input.actor);
    if (!app.caseId || !canTransition(app.status, to)) {
      throw new ApiError(
        409,
        'INVALID_TRANSITION',
        'This application is not waiting for a decision',
        `It is ${app.status.toLowerCase().replace('_', ' ')}.`,
        undefined,
        { status: app.status },
      );
    }

    // The case decision first: it needs the actor to own the case, and it writes the decision row, the
    // trust trail and identity's admin action log, each carrying the reason and the citation.
    await decideCase(tx, { actor: input.actor, caseId: app.caseId, outcome: to, reason, policyCitation });

    let activated: Awaited<ReturnType<typeof activateHub>> | undefined;
    if (input.decision.outcome === 'APPROVE') {
      // Re-read inside the transaction: an applicant suspended or closed since they submitted must not
      // be made an agent on the strength of a status that has since changed.
      const [applicant] = await tx
        .select({ status: users.status })
        .from(users)
        .where(eq(users.id, app.applicantUserId));
      if (applicant?.status !== 'ACTIVE') {
        throw new ApiError(
          409,
          'CONFLICT',
          'The applicant’s account is not active',
          'It cannot be approved. Reject the application, or ask for the account to be reinstated first.',
        );
      }
      activated = await activateHub(tx, ports, { application: app, actor: input.actor, reason });
    }
    const requested = input.decision.outcome === 'REQUEST_CHANGES' ? input.decision.requested : [];

    await tx
      .update(parkHubApplications)
      .set({
        status: to,
        decidedAt: new Date(),
        changesRequested: requested,
        ...(activated ? { hubId: activated.hubId } : {}),
        updatedAt: new Date(),
      })
      .where(eq(parkHubApplications.id, app.id));
    await logEvent(tx, {
      applicationId: app.id,
      from: app.status,
      to,
      actorType: 'STAFF',
      actorUserId: input.actor.userId,
      reason,
      policyCitation,
      requested,
      ...(activated ? { detail: { hubId: activated.hubId, hubCode: activated.code } } : {}),
    });
    await closeCaseForSubject(tx, caseSubjectFor(app), to);
    // The reviewers' read of the applicant's documents ends with the decision, in the same transaction:
    // a decided application leaves no standing access behind. A resubmission grants again.
    const attached = await tx
      .select({ fileId: parkApplicationDocuments.fileId })
      .from(parkApplicationDocuments)
      .where(eq(parkApplicationDocuments.applicationId, app.id));
    for (const { fileId } of attached) await ports.revokeReviewerAccess(fileId, tx);
    await publish(tx, parkApplicationDecided, {
      payload: {
        applicationId: app.id,
        userId: app.applicantUserId,
        outcome: to,
        status: to,
        reason,
        requested: requested.map(({ kind, key }) => ({ kind, key })),
        decidedByUserId: input.actor.userId,
      },
      aggregateType: 'park.application',
      aggregateId: app.id,
      actor: { type: 'STAFF', id: input.actor.userId },
    });
    return {
      applicationId: app.id,
      status: to,
      ...(activated ? { hubId: activated.hubId, hubCode: activated.code } : {}),
    };
  });
}
