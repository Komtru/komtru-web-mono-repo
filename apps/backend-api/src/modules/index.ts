// The module registry: every domain module, in start order. Each later ticket adds its module here,
// importing only that module's index.ts.
//
// It is a function rather than a constant array because a module may need the process's own
// connections and configuration before it exists at all: identity has to build a token signer and an
// epoch cache before it can answer "who is calling".
import { and, eq, notInArray, or } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { AppConfig } from '../config/env.js';
import type { Db } from '../db/index.js';
import type { Logger } from '../platform/logger.js';
import type { KomtruModule, SeedableModule } from '../platform/module.js';
import { createAdminModule } from './admin/index.js';
import { casesModule } from './cases/index.js';
import { createDisputesModule, hasOpenDispute } from './disputes/index.js';
import { configModule, createConfigAccessor } from './config/index.js';
import {
  filesModule,
  filesSeed,
  findFile,
  requestTombstone,
  retrieveFile,
  tombstoneByUploader,
} from './files/index.js';
import { geoModule, getCitiesByIds } from './geo/index.js';
import {
  createIdentityAuth,
  identityModule,
  impersonationSubject,
  recordImpersonationForSubject,
  identitySeed,
  resolveAvatarUrls,
  resolvePrincipal,
  type AvatarPorts,
} from './identity/index.js';
import { ledgerModule, placePayoutHold, releasePayoutHold } from './ledger/index.js';
import {
  acceptOnLogin,
  activeMembership,
  createLogisticsFulfilmentPort,
  createLogisticsModule,
  hasLogisticsAccess,
} from './logistics/index.js';
import {
  getListingForTrade,
  merchantModule,
  releaseListingStock,
  reserveListingStock,
} from './merchant/index.js';
import { notifyModule } from './notify/index.js';
import { createCoverageCache, createParkFulfilmentPort, parkModule } from './park/index.js';
import { isBlockedBy, reputationModule } from './reputation/index.js';
import { createRiskModule, isTradeRestricted } from './risk/index.js';
import { createHmacHasher } from '../platform/crypto/hmac.js';
import { createSocketModule } from './socket/index.js';
import { TERMINAL_STATUSES, createTradesModule, trades } from './trades/index.js';
import { createTrustModule } from './trust/index.js';
import { waitlistModule } from './waitlist/index.js';

export interface ProcessDeps {
  db: Db;
  redis: Redis;
  config: AppConfig;
  logger: Logger;
}

export type ModuleBuilder = (deps: ProcessDeps) => KomtruModule[];

// config first: it holds the fee schedule, which is read and validated at import, and everything
// that posts money reads a snapshot taken from it. identity next, because its RBAC catalogue and
// reserved namespace are what every other module's permissions are checked against. files after
// identity, because every one of its routes is scope-checked against the actor identity resolves.
// trust after files, because a liveness selfie is a file record it resolves through M20's barrel.
// notify after those: it only subscribes to what the others publish.
/**
 * CA1/CA2's question, answered from trades because identity cannot ask it (trades imports identity).
 * Any trade the user is a party to, or started, that has not reached a terminal state: the strictest
 * reading, so a closure never strands a counterparty or money in escrow (plan, owner decision 3).
 */
const hasActiveTrades = async (db: Pick<Db, 'select'>, userId: string): Promise<boolean> => {
  const rows = await db
    .select({ id: trades.id })
    .from(trades)
    .where(
      and(
        or(
          eq(trades.buyerUserId, userId),
          eq(trades.sellerUserId, userId),
          eq(trades.initiatorUserId, userId),
        ),
        notInArray(trades.status, [...TERMINAL_STATUSES]),
      ),
    )
    .limit(1);
  return rows.length > 0;
};

export const createModules: ModuleBuilder = (deps) => {
  // T-041 (M1 D7): identity sees the files module only through these three functions.
  // TODO(T-034): `fetchImage` and `ingest` (provider avatar import) are unwired - files has no
  // server-side upload yet (uploads are client-direct and only files/jobs may hold the Cloudinary
  // client). Until they exist, `importProviderAvatar` answers SKIPPED.
  const avatarPorts: AvatarPorts = {
    findFile: (fileId) => findFile(deps.db, fileId),
    // PROFILE_PHOTO is PUBLIC, so M20 allows any viewer; the subject is still passed so the decision
    // (and the audit row for an audited category) is made exactly as for every other read.
    signUrl: async (fileId, viewer) =>
      (
        await retrieveFile(
          deps.db,
          { files: deps.config.files, logger: deps.logger },
          { fileId, subject: { userId: viewer.userId, scope: viewer.scope, roles: viewer.roles } },
        )
      ).url,
    tombstone: async (fileId, reason) => {
      await requestTombstone(deps.db, { fileId, reason });
    },
  };
  // T-103's window lives in the settings catalogue, so the admin module reads it the way every
  // other module does rather than holding a constant.
  const adminSettings = createConfigAccessor(deps.db, deps.redis, deps.logger);

  const auth = createIdentityAuth({
    ...deps,
    // T-086 (m2 §2): a LOGISTICS principal's company, re-resolved every request, and the logistics
    // sign-in's eligibility and login-is-acceptance. Wired here because logistics imports identity.
    companyMembership: activeMembership,
    // T-103: a STAFF principal carries who it is viewing the product as, so the mount can refuse
    // a mutation and the admin log can name both people. A port, because identity must not know
    // the admin module exists — it is the admin module that imports identity.
    logisticsAccess: { eligible: hasLogisticsAccess, accept: acceptOnLogin },
    cities: getCitiesByIds,
    avatar: avatarPorts,
    hasActiveTrades,
    // M1 §15 step 6: the avatar first (named, so it is tombstoned even if the record names another
    // uploader), then every other upload, through files, after the commit.
    // TODO(T-104): a failure here is only logged by identity. The committed
    // `identity.account.anonymised` event is the retry hook; compliance's DSR fulfilment should
    // re-drive this for any user whose files are still ACTIVE.
    tombstoneUserFiles: async ({ userId, avatarFileId, reason }) => {
      const done: string[] = [];
      if (avatarFileId) {
        // A soft reference: the record may be gone already, which is not a failure of erasure.
        const tombstoned = await requestTombstone(deps.db, { fileId: avatarFileId, reason }).then(
          () => true,
          () => false,
        );
        if (tombstoned) done.push(avatarFileId);
      }
      return [...done, ...(await tombstoneByUploader(deps.db, { uploaderUserId: userId, reason }))];
    },
  });
  // Built before the array so trust can be handed its gateway, and placed LAST in the array so the
  // start order is unchanged: it produces nothing of its own, it only pushes what the others
  // produce. It takes identity's own resolver so a socket's handshake and its re-validation sweep
  // reach the same verdict, by the same query, as an HTTP request carrying the same token.
  const socket = createSocketModule({
    config: deps.config,
    logger: deps.logger,
    authenticate: (token) =>
      resolvePrincipal(
        {
          db: deps.db,
          signer: auth.signer,
          epochs: auth.epochs,
          logger: deps.logger,
          companyMembership: activeMembership,
        },
        token,
      ),
  });

  // M13 §1: "M13 only requests a hold; M8 enforces it before disbursing". The ledger already owns the hold, so the
  // risk module is handed two functions rather than the ledger.
  const hasher = deps.config.identity.hmacPepper
    ? createHmacHasher(deps.config.identity.hmacPepper)
    : undefined;
  const riskModule = createRiskModule({
    ports: {
      payoutHolds: {
        place: async (tx, input) => {
          const hold = await placePayoutHold(tx, {
            userId: input.userId,
            holdType: input.holdType,
            source: input.source,
            reason: input.reason,
            ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
          });
          return { id: hold.id };
        },
        release: async (tx, input) => {
          await releasePayoutHold(tx, { holdId: input.holdId, releasedBy: input.releasedBy });
        },
      },
      ...(hasher
        ? {
            hashPhone: (normalised: string) =>
              hasher.hmac('risk.watchlist.phone', normalised).toString('hex'),
          }
        : {}),
    },
  });

  return [
    configModule,
    identityModule(auth),
    filesModule,
    // Takes the gateway rather than reaching for it: a verification outcome is decided in the worker
    // and pushed from there, and the Redis adapter carries it to whichever API instance holds the
    // user's socket.
    createTrustModule({ gateway: socket.gateway }),
    // After identity, whose audit log every staff change to the catalog writes.
    geoModule,
    ledgerModule,
    // After identity (party lookup, invitations, addresses), config (standards, fees) and files
    // (proof media), which it reads through their barrels.
    createTradesModule({
      ...deps,
      gateway: socket.gateway,
      // A counterparty's avatar is PUBLIC (PROFILE_PHOTO), so each owner is their own viewer, exactly
      // as party lookup signs it.
      avatarUrls: (userIds) =>
        resolveAvatarUrls({ db: deps.db, ports: avatarPorts, logger: deps.logger }, userIds, (owner) => ({
          userId: owner,
          scope: 'CONSUMER',
          roles: [],
        })),
      // T-080 closing the `noDisputes` seam: inspection and auto-release stop for an open case.
      // Passed as a function rather than the module, so trades still depends on nothing of
      // disputes but one read.
      hasOpenDispute,
      // I4: a block stops a proposal reaching the person who made it. Passed as a function, so trades
      // depends on nothing of reputation but one read.
      isBlockedBy: (blocker, blocked) => isBlockedBy(deps.db, blocker, blocked),
      // M13: a person under a trade hold or a freeze cannot send or accept a proposal. Passed as a function, so
      // trades depends on nothing of risk but one read.
      isTradeRestricted: (userId) => isTradeRestricted(deps.db, userId),
      // T-093 closing the `noParkCoverage` seam: the ship step can offer Park, create the parcel and
      // show each party their own handover PIN. Passed as a port rather than the module, because
      // park imports the trades barrel and the arrow cannot point both ways.
      park: createParkFulfilmentPort({
        db: deps.db,
        config: deps.config,
        cache: createCoverageCache({ redis: deps.redis, logger: deps.logger }),
      }),
      // T-087 closing the `noLogisticsCompanies` seam: the ship step can list the courier
      // companies and hand one a trade. Passed as a port rather than the module, because logistics
      // imports the trades barrel (it moves the trade when a package ships) and the arrow cannot
      // point both ways.
      logistics: createLogisticsFulfilmentPort(),
      listingStock: {
        forTrade: getListingForTrade,
        reserve: reserveListingStock,
        release: releaseListingStock,
      },
    }),
    // After identity, whose audit log and role grants every staff change to a case reads and writes.
    casesModule,
    // T-103. After identity, whose roster it reads and whose audit log tells the SUBJECT they were
    // viewed, and after config, which holds the window. It is the one module allowed to answer
    // `recordAdminAction`, so there is one account of staff activity rather than several.
    createAdminModule({
      windowMinutes: () => adminSettings.getInteger('administration', 'impersonation_timeout_minutes'),
      subjectFacts: impersonationSubject,
      tellTheSubject: recordImpersonationForSubject,
    }),
    // After trades (it asks M7 to move the trade), ledger (whose split executes its decisions),
    // files (the evidence grants) and cases (where it registers itself as staff work). Before
    // notify, which subscribes to the events it publishes.
    createDisputesModule(),
    // After trades and disputes, whose events it counts, and identity and merchant, which its passport
    // reads through their barrels. Before notify, which subscribes to what it publishes.
    reputationModule,
    // After trades, disputes, identity, trust and ledger, whose events it turns into signals, and cases, where it
    // registers each review. Before notify. The ledger's own payout hold is how a payout restriction is enforced.
    riskModule,
    // T-085/T-086/T-087: after identity, whose verified contacts and contact events it reads
    // through the barrel, and after trades, whose state machine a shipped package drives. Before
    // notify, which tells an invitee they were added and a seller their request was declined. The
    // gateway is for the courier portal's package room (T-162).
    createLogisticsModule({ gateway: socket.gateway }),
    // After identity (capability, audit), files (KYC documents), geo, config (categories), ledger (the payout
    // account), trust (the CAC lookup) and cases (the review case), all read through their barrels. Before
    // notify, which subscribes to the decisions it publishes.
    merchantModule,
    // T-090/T-091: after identity (audit, users), logistics (the Park company's membership and the
    // sign-in whose first success this listens to), files, geo and cases, all read through their
    // barrels. Before notify, which subscribes to the decisions it publishes.
    parkModule,
    notifyModule,
    // Last of the domain modules, and dependent on none of them: one public route that appends to
    // its own table. It is here so komtru.com has somewhere to post a signup before launch.
    waitlistModule,
    socket,
  ];
};

// The same registry, in the same order, reduced to what `pnpm db:migrate` can supply: a database.
// Seeding must not need Redis or a signing key, so this list holds the seed hooks rather than the
// built modules.
export const moduleSeeds: SeedableModule[] = [
  configModule,
  identitySeed,
  filesSeed,
  geoModule,
  ledgerModule,
  // Its one documented rule. `createRiskModule()` needs no connections to hand over a seed.
  createRiskModule(),
  notifyModule,
];
