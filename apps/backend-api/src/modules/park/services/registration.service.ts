// TrustOps-led registration (T-091; TO-PA6, TO-PA6B, TO-PA10): staff register a hub on behalf of someone
// who does it with them in person. The hub draft and the agent are separate things on purpose: staff
// start a draft naming an existing account as the agent, fill it in and attach evidence over as many
// saves as it takes, and submit it. The agent's account is the identity record: NIN and BVN are verified
// through trust on that account, never typed in here, so none is ever stored (the one way a number
// enters this program is trust's own endpoint).
//
// A staff-registered application is reviewed like any other, with one difference: whoever registered it
// cannot review it (four eyes). The evidence files are uploaded by the staff member.
import { and, eq } from 'drizzle-orm';
import { isUniqueViolation } from '../../../db/errors.js';
import type { Db } from '../../../db/index.js';
import { ApiError } from '../../../platform/errors.js';
import type { Tx } from '../../../platform/events/publish.js';
import { PARK_AUDIT, writeParkAudit, type StaffActor } from './audit.js';
import {
  applyDocuments,
  assertCanApply,
  fieldColumns,
  grantReviewerReads,
  submitLocked,
  toApplicantView,
  validateDocuments,
  validation,
  type ApplicantApplicationView,
  type ApplicationDeps,
  type DraftInput,
} from './application.service.js';
import {
  parkHubApplications,
  type ParkHubApplication,
} from '../infrastructure/postgres/schema/applications.js';
import { parkHubs } from '../infrastructure/postgres/schema/hubs.js';
import { logEvent } from './log.js';

const hubCode = (db: Pick<Db, 'select'>) => async (hubId: string) => {
  const [hub] = await db.select({ code: parkHubs.code }).from(parkHubs).where(eq(parkHubs.id, hubId));
  return hub?.code;
};

const notFound = () => new ApiError(404, 'NOT_FOUND', 'No such application');

async function validateStaffInput(
  deps: ApplicationDeps,
  actor: StaffActor,
  input: DraftInput,
): Promise<void> {
  const problems: { path: string; message: string }[] = [];
  if (input.stateId !== undefined && input.cityId !== undefined) {
    if (!(await deps.ports.cityBelongsToState(input.stateId, input.cityId))) {
      problems.push({ path: 'cityId', message: 'must be a city in the chosen state' });
    }
  }
  problems.push(
    ...(await validateDocuments(deps.ports, [actor.userId], input.documents ?? [], { requireReady: false })),
  );
  if (problems.length > 0) throw validation('Some details need fixing', problems);
}

const lockRegistered = async (
  tx: Tx,
  actor: StaffActor,
  applicationId: string,
): Promise<ParkHubApplication> => {
  const [app] = await tx
    .select()
    .from(parkHubApplications)
    .where(eq(parkHubApplications.id, applicationId))
    .for('update');
  // Only the registering staff member's own drafts: someone else's is not theirs to fill in.
  if (!app || app.origin !== 'TRUSTOPS_REGISTERED' || app.registeredByUserId !== actor.userId) {
    throw notFound();
  }
  if (app.status !== 'DRAFT') {
    throw new ApiError(
      409,
      'CONFLICT',
      'This registration has been submitted',
      'It can no longer be edited.',
    );
  }
  return app;
};

/** Starts a registration for an existing account. 409 when that account already has a live application. */
export async function registerDraft(
  deps: ApplicationDeps,
  input: { actor: StaffActor; agentUserId: string; draft: DraftInput },
): Promise<ApplicantApplicationView> {
  const { db } = deps;
  await assertCanApply(db, input.agentUserId);
  if (input.agentUserId === input.actor.userId) {
    throw new ApiError(403, 'FORBIDDEN', 'You cannot register a hub for yourself');
  }
  await validateStaffInput(deps, input.actor, input.draft);
  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(parkHubApplications)
        .values({
          applicantUserId: input.agentUserId,
          origin: 'TRUSTOPS_REGISTERED',
          registeredByUserId: input.actor.userId,
          ...fieldColumns(input.draft),
        })
        .returning();
      if (!created) throw new Error('park: a registration insert returned no row');
      await logEvent(tx, {
        applicationId: created.id,
        from: null,
        to: 'DRAFT',
        actorType: 'STAFF',
        actorUserId: input.actor.userId,
        detail: { origin: 'TRUSTOPS_REGISTERED' },
      });
      await applyDocuments(tx, deps.ports, created.id, input.draft);
      await writeParkAudit(tx, input.actor, PARK_AUDIT.APPLICATION_REGISTERED, {
        subjectUserId: input.agentUserId,
        metadata: { applicationId: created.id },
      });
      return toApplicantView(tx, deps.ports, created, hubCode(tx));
    });
  } catch (error) {
    if (isUniqueViolation(error, 'park_applications_one_live')) {
      throw new ApiError(409, 'CONFLICT', 'That person already has a hub application in progress');
    }
    throw error;
  }
}

export async function saveRegistrationDraft(
  deps: ApplicationDeps,
  input: { actor: StaffActor; applicationId: string; draft: DraftInput },
): Promise<ApplicantApplicationView> {
  await validateStaffInput(deps, input.actor, input.draft);
  return deps.db.transaction(async (tx) => {
    const app = await lockRegistered(tx, input.actor, input.applicationId);
    const touchesEvidence =
      (input.draft.documents?.length ?? 0) + (input.draft.removeDocuments?.length ?? 0) > 0;
    const [updated] = await tx
      .update(parkHubApplications)
      .set({
        ...fieldColumns(input.draft),
        ...(touchesEvidence ? { authorityConfirmedAt: null, authorityConfirmedBy: null } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(parkHubApplications.id, app.id)))
      .returning();
    if (!updated) throw notFound();
    await applyDocuments(tx, deps.ports, app.id, input.draft);
    return toApplicantView(tx, deps.ports, updated, hubCode(tx));
  });
}

export async function submitRegistration(
  deps: ApplicationDeps,
  input: { actor: StaffActor; applicationId: string },
): Promise<ApplicantApplicationView> {
  const result = await deps.db.transaction(async (tx) => {
    const app = await lockRegistered(tx, input.actor, input.applicationId);
    const submitted = await submitLocked(deps, tx, app, { type: 'STAFF', userId: input.actor.userId }, [
      input.actor.userId,
    ]);
    return { ...submitted, view: await toApplicantView(tx, deps.ports, submitted.app, hubCode(tx)) };
  });
  await grantReviewerReads(deps, input.applicationId, result.documentFileIds);
  return result.view;
}
