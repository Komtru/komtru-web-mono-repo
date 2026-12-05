// A logistics company (m2 §3): a courier onboarded by Komtru staff, or Park, the one default company
// (design §7.1). Pure values only; the table is in infrastructure/postgres/schema.

export const COMPANY_STATUSES = ['ENABLED', 'DISABLED'] as const;
export type CompanyStatus = (typeof COMPANY_STATUSES)[number];

/**
 * Park's row, seeded by migration 0057 with a fixed id so Park's own tables (T-090 onwards) and the
 * ship-step list can name it without a lookup by name. At most one company is the default: a partial
 * unique index enforces it.
 */
export const PARK_COMPANY_ID = '7a3c0f00-0000-4000-8000-000000000001';
export const PARK_COMPANY_NAME = 'Komtru Park';

/**
 * Whether the console may change this company at all (owner decision, 2026-12-05).
 *
 * > The default logistics company cannot be disabled or renamed from the console.
 *
 * Park is pinned first on every seller's ship step (design §7.1), so disabling it takes Komtru's
 * own hub network out of the product for every seller at once — and `requestPackage` already
 * refuses Park as a company, so the row exists to be *offered*, not to be administered. One
 * operator with `logistics.manage` could do it in a click, with no reason recorded and no second
 * approver, which is exactly the shape of change that should not be one click.
 *
 * The guard is on the company and not on the direction: a re-enable is refused too, because a
 * console that can turn it back on is a console somebody will try to turn it off from first.
 * Whatever Park's row needs is a migration, reviewed, not a PATCH.
 */
export const isProtectedCompany = (company: { isDefault: boolean }): boolean => company.isDefault;

/** A company name as staff type it: trimmed, with inner runs of whitespace collapsed. */
export const normaliseCompanyName = (raw: string): string => raw.trim().replace(/\s+/g, ' ');

/**
 * Why the portal refuses a company's member this call, or null (owner rulings, 2026-11-28).
 *
 *   - `PARK_TEAM`: Park's team is managed by Komtru staff, so a Park member gets none of the team
 *     calls, reads included. Checked first: when Park is also disabled, re-enabling it would still not
 *     let its members manage the team, so this is the reason to give.
 *   - `COMPANY_DISABLED`: a disabled company's members may still sign in and read, but change nothing.
 *
 * Always decided from the company row as read for this request, never from the session, so a company
 * disabled mid-session refuses its members' next call without a sign-out.
 */
export type PortalRefusal = 'PARK_TEAM' | 'COMPANY_DISABLED';

export function portalRefusal(
  company: { status: CompanyStatus; isDefault: boolean },
  call: { team: boolean; mutates: boolean },
): PortalRefusal | null {
  if (call.team && company.isDefault) return 'PARK_TEAM';
  if (call.mutates && company.status === 'DISABLED') return 'COMPANY_DISABLED';
  return null;
}
