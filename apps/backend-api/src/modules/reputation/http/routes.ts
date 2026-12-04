// The reputation routes (M12 §7, with the passport reads T-114 draws and I4's block and report).
//
//   GET    /passports/:slug             PUBLIC    a Trust Passport: stats, badges, rating average, score
//   GET    /passports/:slug/ratings     PUBLIC    its public ratings, newest first
//   GET    /me/passport                 CONSUMER  my own passport (Customer-6)
//   GET    /me/passport/ratings         CONSUMER  ratings I have received
//   GET    /trades/:id/rating           CONSUMER  may I rate this trade, and until when (F-038's entry point)
//   POST   /trades/:id/rate             CONSUMER  rate the other party of a finished trade (F-038 draws it)
//   POST   /ratings/:id/respond         CONSUMER  the rated party's one public response
//   GET    /passports/:slug/relationship CONSUMER  have I blocked them (I4)
//   PUT    /passports/:slug/block       CONSUMER  block (I4)
//   DELETE /passports/:slug/block       CONSUMER  unblock (I4)
//   POST   /passports/:slug/report      CONSUMER  report, with no trade needed (I4)
//
// No route sets a score or a counter (M12 D1). The staff derivation-log read (M12 §7) waits for the
// TrustOps console: it needs an RBAC permission, which is that console's to define.
import type { Db } from '../../../db/index.js';
import { defineRoute, type RouteDefinition } from '../../../platform/http/route.js';
import { requireUserId, type Actor } from '../../../platform/http/principal.js';
import { getOwnPassport, getPassport, listOwnRatings, listRatings } from '../services/passport.service.js';
import {
  respondToRating,
  submitRating,
  tradeRatingState,
  type RatingDeps,
} from '../services/ratings.service.js';
import { blockUser, relationship, reportUser, unblockUser } from '../services/safety.service.js';
import {
  pageQuery,
  passportResponse,
  rateBody,
  rateResponse,
  ratingParams,
  ratingsResponse,
  relationshipResponse,
  reportBody,
  reportResponse,
  respondBody,
  respondResponse,
  slugParams,
  tradeParams,
  tradeRatingResponse,
} from './validations.js';

/** Public and unauthenticated, so per IP: this page is the front door a stranger opens from a link. */
const PUBLIC_READ = { points: 120, durationSeconds: 60, by: ['ip' as const] };
const READ = { points: 120, durationSeconds: 60, by: ['user' as const, 'ip' as const] };
const WRITE = { points: 30, durationSeconds: 60, by: ['user' as const, 'ip' as const] };
/** A report goes to people; it is not something to do thirty times a minute. */
const REPORT = { points: 10, durationSeconds: 3600, by: ['user' as const, 'ip' as const] };

const SIGN_IN = 'Sign in to continue';
const me = (actor: Actor): string => requireUserId(actor, SIGN_IN);

export interface ReputationRouteDeps {
  db: () => Db;
  ratings: () => RatingDeps;
}

export function reputationRoutes(deps: ReputationRouteDeps): RouteDefinition[] {
  return [
    defineRoute({
      method: 'get',
      path: '/passports/:slug',
      scope: 'PUBLIC',
      summary: "A seller's or member's public Trust Passport",
      rateLimit: PUBLIC_READ,
      schema: { params: slugParams, response: passportResponse },
      handler: (ctx) => getPassport(deps.db(), ctx.params.slug),
    }),
    defineRoute({
      method: 'get',
      path: '/passports/:slug/ratings',
      scope: 'PUBLIC',
      summary: "A Trust Passport's public ratings and the owner's responses, newest first",
      paginated: 'cursor',
      rateLimit: PUBLIC_READ,
      schema: { params: slugParams, query: pageQuery, response: ratingsResponse },
      handler: (ctx) =>
        listRatings(deps.db(), { slug: ctx.params.slug, limit: ctx.query.limit ?? 20, cursor: ctx.cursor }),
    }),
    defineRoute({
      method: 'get',
      path: '/me/passport',
      scope: 'CONSUMER',
      summary: 'Your own Trust Passport',
      rateLimit: READ,
      schema: { response: passportResponse },
      handler: (ctx) => getOwnPassport(deps.db(), me(ctx.actor)),
    }),
    defineRoute({
      method: 'get',
      path: '/me/passport/ratings',
      scope: 'CONSUMER',
      summary: 'The ratings you have received, newest first',
      paginated: 'cursor',
      rateLimit: READ,
      schema: { query: pageQuery, response: ratingsResponse },
      handler: (ctx) =>
        listOwnRatings(deps.db(), {
          userId: me(ctx.actor),
          limit: ctx.query.limit ?? 20,
          cursor: ctx.cursor,
        }),
    }),
    defineRoute({
      method: 'get',
      path: '/trades/:id/rating',
      scope: 'CONSUMER',
      summary: 'Whether this completed trade still offers you the rating, and when the window shuts',
      rateLimit: READ,
      schema: { params: tradeParams, response: tradeRatingResponse },
      handler: (ctx) => tradeRatingState(deps.ratings(), { userId: me(ctx.actor), tradeId: ctx.params.id }),
    }),
    defineRoute({
      method: 'post',
      path: '/trades/:id/rate',
      scope: 'CONSUMER',
      summary: 'Rate the other party of a completed trade, inside the rating window',
      retryable: true,
      status: 201,
      rateLimit: WRITE,
      schema: { params: tradeParams, body: rateBody, response: rateResponse },
      handler: (ctx) =>
        submitRating(deps.ratings(), {
          userId: me(ctx.actor),
          tradeId: ctx.params.id,
          stars: ctx.body.stars,
          comment: ctx.body.comment ?? null,
        }),
    }),
    defineRoute({
      method: 'post',
      path: '/ratings/:id/respond',
      scope: 'CONSUMER',
      summary: 'Post the one public response to a rating you received',
      retryable: true,
      status: 201,
      rateLimit: WRITE,
      schema: { params: ratingParams, body: respondBody, response: respondResponse },
      handler: (ctx) =>
        respondToRating(deps.ratings(), {
          userId: me(ctx.actor),
          ratingId: ctx.params.id,
          body: ctx.body.body,
        }),
    }),
    defineRoute({
      method: 'get',
      path: '/passports/:slug/relationship',
      scope: 'CONSUMER',
      summary: 'Whether you have blocked this person',
      rateLimit: READ,
      schema: { params: slugParams, response: relationshipResponse },
      handler: (ctx) => relationship(deps.db(), me(ctx.actor), ctx.params.slug),
    }),
    defineRoute({
      method: 'put',
      path: '/passports/:slug/block',
      scope: 'CONSUMER',
      summary: 'Block this person: they can no longer propose trades to you',
      // A repeat blocks someone already blocked: the row is a primary key and the second is a no-op.
      retryable: false,
      rateLimit: WRITE,
      schema: { params: slugParams, response: relationshipResponse },
      handler: (ctx) => blockUser(deps.db(), me(ctx.actor), ctx.params.slug),
    }),
    defineRoute({
      method: 'delete',
      path: '/passports/:slug/block',
      scope: 'CONSUMER',
      summary: 'Unblock this person',
      retryable: false,
      rateLimit: WRITE,
      schema: { params: slugParams, response: relationshipResponse },
      handler: (ctx) => unblockUser(deps.db(), me(ctx.actor), ctx.params.slug),
    }),
    defineRoute({
      method: 'post',
      path: '/passports/:slug/report',
      scope: 'CONSUMER',
      summary: 'Report a profile to TrustOps; no trade is needed',
      retryable: true,
      status: 201,
      rateLimit: REPORT,
      schema: { params: slugParams, body: reportBody, response: reportResponse },
      handler: (ctx) =>
        reportUser(deps.db(), {
          userId: me(ctx.actor),
          slug: ctx.params.slug,
          reason: ctx.body.reason,
          details: ctx.body.details ?? null,
        }),
    }),
  ];
}
