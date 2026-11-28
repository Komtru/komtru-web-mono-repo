// Who a passport slug names. A slug is a username, or a certified merchant's storefront slug (the
// reference's own `passport.komtru.com/techedge-ng`). Anyone who is not visible is simply absent: a
// suspended account, a closed one, and a person who switched off being found by username answer the
// same as nobody, so the page is not a way to learn who exists.
import { and, eq } from 'drizzle-orm';
import type { Db } from '../../../db/index.js';
import { userProfiles, users } from '../../identity/index.js';
import { merchantProfiles } from '../../merchant/index.js';

export interface Subject {
  userId: string;
  publicId: string;
  username: string | null;
  displayName: string | null;
  verificationLevel: string;
  createdAt: Date;
  merchant: { businessName: string; businessType: string; certifiedAt: Date } | null;
}

type Reader = Pick<Db, 'select'>;

const loadSubject = async (db: Reader, userId: string): Promise<Subject | null> => {
  const [row] = await db
    .select({
      userId: users.id,
      publicId: users.publicId,
      username: users.username,
      status: users.status,
      verificationLevel: users.verificationLevel,
      createdAt: users.createdAt,
      displayName: userProfiles.displayName,
    })
    .from(users)
    .leftJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(eq(users.id, userId))
    .limit(1);
  if (!row || row.status !== 'ACTIVE') return null;
  const [merchant] = await db
    .select({
      businessName: merchantProfiles.businessName,
      businessType: merchantProfiles.businessType,
      certifiedAt: merchantProfiles.certifiedAt,
    })
    .from(merchantProfiles)
    .where(and(eq(merchantProfiles.userId, userId), eq(merchantProfiles.certificationStatus, 'CERTIFIED')))
    .limit(1);
  return {
    userId: row.userId,
    publicId: row.publicId,
    username: row.username,
    displayName: row.displayName,
    verificationLevel: row.verificationLevel,
    createdAt: row.createdAt,
    merchant: merchant ?? null,
  };
};

/** The person a public slug names, if they may be shown. */
export async function findSubjectBySlug(db: Reader, slug: string): Promise<Subject | null> {
  const wanted = slug.trim().toLowerCase();
  if (wanted === '') return null;

  const [byName] = await db
    .select({ id: users.id, discoverable: users.discoverableByUsername })
    .from(users)
    .where(eq(users.username, wanted))
    .limit(1);
  if (byName) return byName.discoverable ? loadSubject(db, byName.id) : null;

  // A storefront slug is the merchant's own public name; certification is the choice to be found.
  const [store] = await db
    .select({ userId: merchantProfiles.userId })
    .from(merchantProfiles)
    .where(
      and(eq(merchantProfiles.storefrontSlug, wanted), eq(merchantProfiles.certificationStatus, 'CERTIFIED')),
    )
    .limit(1);
  return store ? loadSubject(db, store.userId) : null;
}

/** The signed-in person's own passport, which they may see whatever they chose to be found by. */
export const findSubjectById = (db: Reader, userId: string): Promise<Subject | null> =>
  loadSubject(db, userId);
