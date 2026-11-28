// The Trust Passport reads (T-102 AC3; I1, I2, Customer-6). Public by design, so every field here is one
// the person is happy for a stranger from a WhatsApp link to read: no email, phone, legal name or
// address, and no KYC detail. Verification is the badge vocabulary identity owns, and the level those badges
// were derived from (a coarse grade, not evidence).
import { and, desc, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import { ApiError } from '../../../platform/errors.js';
import { cursorPage, type CursorKey } from '../../../platform/http/paginate.js';
import { badgesFor, userProfiles, type PartyBadge } from '../../identity/index.js';
import { passportStats, raterLabel, type PassportStats } from '../domain/passport.js';
import { computeScore, NEUTRAL_SCORE, type Counters } from '../domain/score.js';
import {
  disputeRecords,
  ratingResponses,
  ratings,
  reputationProfiles,
} from '../infrastructure/postgres/schema/index.js';
import { findSubjectById, findSubjectBySlug, type Subject } from './subject.js';

export interface PassportView {
  slug: string | null;
  publicId: string;
  username: string | null;
  /** The business name for a certified merchant, otherwise the person's display name or handle. */
  displayName: string;
  kind: 'MERCHANT' | 'MEMBER';
  merchant: { businessName: string; businessType: string } | null;
  verificationLevel: string;
  badges: PartyBadge[];
  /** `YYYY-MM-DD`: the month someone joined is a trust signal, the minute is not. */
  memberSince: string;
  stats: PassportStats;
  /** 0-100; 50 for someone with no history. Behavioural trust, not identity confidence (M12 §0). */
  score: number;
}

export interface RatingView {
  id: string;
  stars: number;
  comment: string | null;
  raterName: string;
  createdAt: string;
  response: { body: string; createdAt: string } | null;
}

const ZERO: Counters = {
  completedTrades: 0,
  cancelledTrades: 0,
  disputesInvolved: 0,
  disputesAtFault: 0,
  ratingCount: 0,
  ratingSum: 0,
};

const notFound = (): ApiError => new ApiError(404, 'NOT_FOUND', 'No Trust Passport here');

async function contactFacts(db: Db, userId: string): Promise<{ email: boolean; phone: boolean }> {
  const [row] = await db
    .execute<{ email: boolean; phone: boolean }>(
      sql`
    SELECT EXISTS (SELECT 1 FROM identity.user_emails WHERE user_id = ${userId} AND verified_at IS NOT NULL) AS email,
           EXISTS (SELECT 1 FROM identity.user_phones WHERE user_id = ${userId} AND verified_at IS NOT NULL) AS phone`,
    )
    .then((result) => result.rows);
  return { email: row?.email ?? false, phone: row?.phone ?? false };
}

async function viewOf(db: Db, subject: Subject, slug: string | null): Promise<PassportView> {
  const [profile] = await db
    .select()
    .from(reputationProfiles)
    .where(eq(reputationProfiles.userId, subject.userId));
  const counters: Counters = profile
    ? {
        completedTrades: profile.completedTrades,
        cancelledTrades: profile.cancelledTrades,
        disputesInvolved: profile.disputesInvolved,
        disputesAtFault: profile.disputesAtFault,
        ratingCount: profile.ratingCount,
        ratingSum: profile.ratingSum,
      }
    : ZERO;
  const [open] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(disputeRecords)
    .where(
      and(
        isNull(disputeRecords.resolvedAt),
        or(eq(disputeRecords.buyerUserId, subject.userId), eq(disputeRecords.sellerUserId, subject.userId)),
      ),
    );
  const contacts = await contactFacts(db, subject.userId);

  return {
    slug,
    publicId: subject.publicId,
    // Not volunteered by a person who hid their handle, even when a storefront slug reached them.
    username: subject.discoverableByUsername ? subject.username : null,
    displayName:
      subject.merchant?.businessName ??
      subject.displayName ??
      (subject.discoverableByUsername ? subject.username : null) ??
      'Komtru member',
    kind: subject.merchant ? 'MERCHANT' : 'MEMBER',
    merchant: subject.merchant
      ? { businessName: subject.merchant.businessName, businessType: subject.merchant.businessType }
      : null,
    verificationLevel: subject.verificationLevel,
    badges: badgesFor(subject.verificationLevel, {
      emailVerified: contacts.email,
      phoneVerified: contacts.phone,
    }),
    memberSince: subject.createdAt.toISOString().slice(0, 10),
    stats: passportStats(counters, open?.n ?? 0),
    score: profile ? Number(profile.score) : counters === ZERO ? NEUTRAL_SCORE : computeScore(counters),
  };
}

export async function getPassport(db: Db, slug: string): Promise<PassportView> {
  const subject = await findSubjectBySlug(db, slug);
  if (!subject) throw notFound();
  return viewOf(db, subject, slug.trim().toLowerCase());
}

/** Customer-6: the signed-in person's own passport, with the link they would share if they have one. */
export async function getOwnPassport(db: Db, userId: string): Promise<PassportView> {
  const subject = await findSubjectById(db, userId);
  if (!subject) throw notFound();
  return viewOf(db, subject, subject.publicSlug);
}

export async function listRatings(
  db: Db,
  input: { slug: string; limit: number; cursor?: CursorKey | undefined },
): Promise<{ items: RatingView[]; nextCursor: string | null }> {
  const subject = await findSubjectBySlug(db, input.slug);
  if (!subject) throw notFound();
  return ratingsPage(db, subject.userId, input.limit, input.cursor);
}

export async function listOwnRatings(
  db: Db,
  input: { userId: string; limit: number; cursor?: CursorKey | undefined },
): Promise<{ items: RatingView[]; nextCursor: string | null }> {
  return ratingsPage(db, input.userId, input.limit, input.cursor);
}

async function ratingsPage(
  db: Db,
  rateeUserId: string,
  limit: number,
  cursor: CursorKey | undefined,
): Promise<{ items: RatingView[]; nextCursor: string | null }> {
  const after =
    cursor && typeof cursor.t === 'string' && typeof cursor.id === 'string'
      ? or(
          lt(ratings.createdAt, new Date(cursor.t)),
          and(eq(ratings.createdAt, new Date(cursor.t)), lt(ratings.id, cursor.id)),
        )
      : undefined;
  const rows = await db
    .select({
      id: ratings.id,
      stars: ratings.stars,
      comment: ratings.comment,
      createdAt: ratings.createdAt,
      firstName: userProfiles.firstName,
      lastName: userProfiles.lastName,
      displayName: userProfiles.displayName,
      responseBody: ratingResponses.body,
      responseAt: ratingResponses.createdAt,
    })
    .from(ratings)
    .leftJoin(userProfiles, eq(userProfiles.userId, ratings.raterUserId))
    .leftJoin(ratingResponses, eq(ratingResponses.ratingId, ratings.id))
    .where(and(eq(ratings.rateeUserId, rateeUserId), after))
    .orderBy(desc(ratings.createdAt), desc(ratings.id))
    .limit(limit + 1);

  const views = rows.map((row) => ({
    view: {
      id: row.id,
      stars: row.stars,
      comment: row.comment,
      raterName: raterLabel(row),
      createdAt: row.createdAt.toISOString(),
      response:
        row.responseBody !== null && row.responseAt !== null
          ? { body: row.responseBody, createdAt: row.responseAt.toISOString() }
          : null,
    } satisfies RatingView,
    key: { t: row.createdAt.toISOString(), id: row.id },
  }));
  const page = cursorPage(views, limit, (row) => row.key);
  return { items: page.items.map((row) => row.view), nextCursor: page.nextCursor };
}
