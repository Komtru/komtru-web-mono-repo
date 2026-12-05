// What impersonation is allowed to be (T-103, M14). Pure: no database, no clock, no I/O.
//
// > Impersonation is read-only, reason-required, auto-expires (30 minutes, config), shows a banner
// > in the consumer app, and is visible in the user's own activity.
//
// Three of those five are elsewhere on purpose, and naming where keeps this file honest:
//
//   * **read-only** is `enforceAccess` in platform/http/mount.ts. It has to be the mount, because
//     a rule written here would need every handler to ask, and the handler added next year will
//     not. The mount sees every request whether or not anyone remembered.
//   * **the banner** is the viewer read plus the consumer app drawing it.
//   * **visible in the user's own activity** is an identity audit row with `subject_user_id` set,
//     written by the service beside this file.
//
// What is left here is the part that is a judgement: may this session start, is this one still
// live, and when does it end.

/** Why a request to impersonate was refused. A string so the service can map it to an ApiError. */
export type ImpersonationRefusal =
  /** Nobody impersonates themselves. */
  | 'SELF'
  /** One staff member, one live session: two at once makes "who were you acting as" unanswerable. */
  | 'ALREADY_ACTIVE'
  /** Staff do not impersonate staff — it would launder one person's permissions through another. */
  | 'SUBJECT_IS_STAFF'
  /** A closed or erased account has nothing to look at and may not be re-animated to look at it. */
  | 'SUBJECT_NOT_ACTIVE';

export interface StartRequest {
  staffUserId: string;
  subject: { userId: string; status: string; isStaff: boolean };
  liveSessionCount: number;
}

/** The statuses an account can be looked at in. Anything else is not a person using the product. */
const VIEWABLE: readonly string[] = ['ACTIVE', 'RESTRICTED', 'SUSPENDED'];

export function refuseStart(input: StartRequest): ImpersonationRefusal | null {
  if (input.staffUserId === input.subject.userId) return 'SELF';
  // Checked before the status, because "you cannot impersonate staff" is the more useful answer to
  // somebody pointing this at a colleague, whatever state that colleague's account is in.
  if (input.subject.isStaff) return 'SUBJECT_IS_STAFF';
  if (!VIEWABLE.includes(input.subject.status)) return 'SUBJECT_NOT_ACTIVE';
  if (input.liveSessionCount > 0) return 'ALREADY_ACTIVE';
  return null;
}

/**
 * When a session started now would close.
 *
 * The length is `administration.impersonation_timeout_minutes` (seeded at 30, M14 D3), read per start and
 * snapshotted onto the row — so a session keeps the window it opened under however the setting
 * moves, which is the rule the funding deadline and the inspection window already follow.
 */
export const expiryFor = (startedAt: Date, windowMinutes: number): Date =>
  new Date(startedAt.getTime() + windowMinutes * 60_000);

export interface SessionRow {
  expiresAt: Date;
  endedAt: Date | null;
}

/**
 * Is this session still one the holder may act under?
 *
 * Expiry is decided by comparing the clock to the row, and NOT by a job that closes rows: a sweep
 * that is late by a minute would be a minute of impersonation nobody authorised. The sweep exists
 * (it tidies `ended_at` so the console can show a clean history) but nothing depends on it having
 * run — the same reasoning a session's own expiry follows.
 */
export const isLive = (session: SessionRow, now: Date): boolean =>
  session.endedAt === null && session.expiresAt.getTime() > now.getTime();
