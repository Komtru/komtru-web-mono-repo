// The admin module (T-103, M14): the cross-module record of what staff did, and impersonation.
//
// It owns no roster and no roles — both are identity's by decision C2 — and it is the one module
// allowed to answer `recordAdminAction`, so there is exactly one account of staff activity rather
// than several partial ones.
import type { Db } from '../../db/index.js';
import { callerAgent, callerIp } from '../identity/index.js';
import { defineModule, type KomtruModule, type ModuleContext } from '../../platform/module.js';
import type { AdminActionRecord } from '../../platform/http/mount.js';
import { adminRoutes } from './http/routes.js';
import { liveSessionFor } from './services/impersonation.service.js';
import { recordAdminAction, type RequestFacts } from './services/actionLog.service.js';
import type { ImpersonationDeps } from './services/impersonation.service.js';

export interface AdminModuleOptions {
  /** `administration.impersonation_timeout_minutes` from the settings catalogue (M14 D3). */
  windowMinutes: () => Promise<number>;
  /** Identity's answer to "is this person real, usable, and staff". It owns the roster. */
  subjectFacts: ImpersonationDeps['subjectFacts'];
  /** Identity's audit log, so the SUBJECT sees it in their own activity. */
  tellTheSubject: ImpersonationDeps['tellTheSubject'];
  now?: () => Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The request id, but only when it is a uuid.
 *
 * `platform/request-id.ts` accepts a client-supplied `X-Request-Id` as long as it is short and
 * plain — `abc-123` passes — and `correlation_id` is a `uuid` column. Writing the string straight
 * in would make a caller able to fail every admin log insert they touch by sending a header, and
 * because this hook fails the request, that is a caller who can 500 the admin surface at will.
 */
const correlationOf = (id: string | undefined): string | null => (id && UUID.test(id) ? id : null);

const factsOf = (record: AdminActionRecord): RequestFacts => ({
  ip: callerIp(record.req),
  userAgent: callerAgent(record.req),
  correlationId: correlationOf(record.req.requestId),
});

export function createAdminModule(options: AdminModuleOptions): KomtruModule {
  let db: Db | undefined;
  const need = (): Db => {
    if (!db) throw new Error('admin module: a request ran before start()');
    return db;
  };
  const now = options.now ?? (() => new Date());
  const impersonation = (): ImpersonationDeps => ({
    db: need(),
    now,
    windowMinutes: options.windowMinutes,
    subjectFacts: options.subjectFacts,
    tellTheSubject: options.tellTheSubject,
  });

  return defineModule({
    name: 'admin',
    routes: adminRoutes(impersonation),
    recordAdminAction: recordAdminAction(need, factsOf),

    start: (ctx: ModuleContext) => {
      db = ctx.db;
      return Promise.resolve();
    },

    stop: () => {
      db = undefined;
      return Promise.resolve();
    },
  });
}

/**
 * The port identity's principal resolver asks (T-103): who is this staff session viewing as?
 *
 * Built here and handed to identity rather than imported by it — identity must not know this
 * module exists, or the two would be a cycle.
 */
export const createImpersonationPort =
  (now: () => Date = () => new Date()) =>
  async (db: Db, staffUserId: string): Promise<string | null> =>
    (await liveSessionFor(db, staffUserId, now()))?.subjectUserId ?? null;
