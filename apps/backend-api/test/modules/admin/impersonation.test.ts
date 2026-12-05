// The impersonation rules, as rules (T-103). No database: every line here is a judgement, and a
// judgement tested through Postgres is tested slowly and half of it never gets tested at all.
import { describe, expect, it } from 'vitest';
import { expiryFor, isLive, refuseStart } from '../../../src/modules/admin/domain/impersonation.js';

const STAFF = '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a01';
const SUBJECT = '0199a2b3-c4d5-7e6f-8a9b-0c1d2e3f4a02';

const start = (over = {}) => ({
  staffUserId: STAFF,
  subject: { userId: SUBJECT, status: 'ACTIVE', isStaff: false },
  liveSessionCount: 0,
  ...over,
});

describe('who may be impersonated', () => {
  it('allows a staff member to view an ordinary active account', () => {
    expect(refuseStart(start())).toBeNull();
  });

  it('refuses impersonating yourself', () => {
    expect(refuseStart(start({ subject: { userId: STAFF, status: 'ACTIVE', isStaff: false } }))).toBe('SELF');
  });

  // Otherwise impersonation is a way to borrow a colleague's permissions while the log records
  // your own name on the session that started it.
  it('refuses impersonating another staff member', () => {
    expect(refuseStart(start({ subject: { userId: SUBJECT, status: 'ACTIVE', isStaff: true } }))).toBe(
      'SUBJECT_IS_STAFF',
    );
  });

  it('says "staff" rather than "not active" when the colleague is also closed', () => {
    expect(refuseStart(start({ subject: { userId: SUBJECT, status: 'CLOSED', isStaff: true } }))).toBe(
      'SUBJECT_IS_STAFF',
    );
  });

  // A restricted or suspended account is exactly the one support needs to look at — the refusal
  // the person is hitting is the thing being investigated.
  it.each(['ACTIVE', 'RESTRICTED', 'SUSPENDED'])('allows a %s account', (status) => {
    expect(refuseStart(start({ subject: { userId: SUBJECT, status, isStaff: false } }))).toBeNull();
  });

  it.each(['CLOSED', 'ERASED', 'PENDING_DELETION'])('refuses a %s account', (status) => {
    expect(refuseStart(start({ subject: { userId: SUBJECT, status, isStaff: false } }))).toBe(
      'SUBJECT_NOT_ACTIVE',
    );
  });

  // Two at once makes "who were you acting as when you did that" unanswerable from the session
  // alone, and the whole value of the record is that it answers exactly that.
  it('refuses a second live session for the same staff member', () => {
    expect(refuseStart(start({ liveSessionCount: 1 }))).toBe('ALREADY_ACTIVE');
  });
});

describe('the window', () => {
  const startedAt = new Date('2026-12-05T09:00:00.000Z');

  it('closes the configured number of minutes after it opened', () => {
    expect(expiryFor(startedAt, 30).toISOString()).toBe('2026-12-05T09:30:00.000Z');
    expect(expiryFor(startedAt, 5).toISOString()).toBe('2026-12-05T09:05:00.000Z');
  });

  it('is live until the moment it expires, and not at it', () => {
    const session = { expiresAt: new Date('2026-12-05T09:30:00.000Z'), endedAt: null };
    expect(isLive(session, new Date('2026-12-05T09:29:59.999Z'))).toBe(true);
    expect(isLive(session, new Date('2026-12-05T09:30:00.000Z'))).toBe(false);
    expect(isLive(session, new Date('2026-12-05T09:30:00.001Z'))).toBe(false);
  });

  // The guarantee that matters: nothing has to have run for an expired session to stop working.
  // A sweep that is a minute late would otherwise be a minute of unauthorised impersonation.
  it('is dead once the clock passes, with no sweep having touched the row', () => {
    const neverSwept = { expiresAt: new Date('2026-12-05T09:30:00.000Z'), endedAt: null };
    expect(isLive(neverSwept, new Date('2026-12-06T00:00:00.000Z'))).toBe(false);
  });

  it('is dead once ended, however much of the window was left', () => {
    const ended = {
      expiresAt: new Date('2026-12-05T09:30:00.000Z'),
      endedAt: new Date('2026-12-05T09:02:00.000Z'),
    };
    expect(isLive(ended, new Date('2026-12-05T09:03:00.000Z'))).toBe(false);
  });
});
