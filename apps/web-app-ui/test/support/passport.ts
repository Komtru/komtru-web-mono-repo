// Trust Passport fixtures in the platform's own shapes (`@komtru/api-client`'s schemas parse every one).
import { id } from './trade';

export const passport = (over: Record<string, unknown> = {}) => ({
  slug: 'techedge-ng',
  publicId: 'KMT-U-7F3K9Q',
  username: 'techedge-ng',
  displayName: 'TechEdge NG',
  kind: 'MERCHANT',
  merchant: { businessName: 'TechEdge NG', businessType: 'REGISTERED_BUSINESS' },
  verificationLevel: 'BUSINESS_VERIFIED',
  badges: ['EMAIL_VERIFIED', 'PHONE_VERIFIED', 'IDENTITY_VERIFIED', 'BUSINESS_VERIFIED'],
  memberSince: '2022-03-01',
  stats: {
    tradesCompleted: 342,
    fulfilmentRate: 98.7,
    unresolvedDisputes: 0,
    ratingAverage: 4.8,
    ratingCount: 120,
  },
  score: 78.4,
  ...over,
});

/** Someone with no history: no rate, no average, and the neutral score. */
export const newcomer = (over: Record<string, unknown> = {}) =>
  passport({
    slug: 'ada',
    username: 'ada',
    displayName: 'Ada Obi',
    kind: 'MEMBER',
    merchant: null,
    verificationLevel: 'CONTACT_VERIFIED',
    badges: ['EMAIL_VERIFIED', 'PHONE_VERIFIED'],
    memberSince: '2026-10-01',
    stats: {
      tradesCompleted: 0,
      fulfilmentRate: null,
      unresolvedDisputes: 0,
      ratingAverage: null,
      ratingCount: 0,
    },
    score: 50,
    ...over,
  });

export const rating = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(300 + n),
  stars: 5,
  comment: 'Item matched the listing exactly, shipped same day.',
  raterName: 'Bola O.',
  createdAt: '2026-11-26T10:00:00.000Z',
  response: null,
  ...over,
});
