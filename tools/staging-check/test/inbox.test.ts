import { describe, expect, it } from 'vitest';

import {
  INBOX_ORIGIN,
  MESSAGE_MATCHES,
  NoSuchLink,
  UnsafeInbox,
  arrivedAtOf,
  inboxNameFor,
  inboxUrlFor,
  isRateLimited,
  isStale,
  linkMatching,
  messageMatches,
  urlsIn,
} from '../src/inbox.ts';
import { PERSONAS, personaFor } from '../src/personas.ts';

const BUYER = personaFor('buyer').email;

describe('which inbox a walk may open', () => {
  it('is the persona’s own, by the local part of the address its account carries', () => {
    const local = BUYER.split('@')[0] ?? '';
    expect(inboxNameFor(BUYER)).toBe(local);
    expect(inboxUrlFor(BUYER)).toBe(`${INBOX_ORIGIN}/v4/public/inboxes.jsp?to=${encodeURIComponent(local)}`);
  });

  it('opens an inbox for every persona, so none of them is unreadable by construction', () => {
    for (const persona of PERSONAS) {
      expect(inboxNameFor(persona.email), persona.id).not.toBe('');
    }
  });

  it('REFUSES an address that is not a registered persona, so a walk cannot read a stranger’s mail', () => {
    // A public Mailinator inbox is world-readable, which cuts both ways: the harness must not go
    // rummaging in one it does not own any more than it may message a real person.
    expect(() => inboxNameFor('someone-else@mailinator.com')).toThrow(UnsafeInbox);
    expect(() => inboxNameFor('test@mailinator.com')).toThrow(UnsafeInbox);
  });

  it('REFUSES an address that is not on the readable domain at all', () => {
    // `komtru.invalid` is a safe recipient and an unreadable one: nothing is ever delivered there,
    // so a walk that waited on it would wait out its timeout and report a product fault.
    expect(() => inboxNameFor('staging-check-buyer@komtru.invalid')).toThrow(UnsafeInbox);
    expect(() => inboxNameFor('owner@komtru.com')).toThrow(UnsafeInbox);
    expect(() => inboxNameFor('not an address')).toThrow(UnsafeInbox);
  });
});

describe('when a message arrived', () => {
  it('reads the arrival time out of the row’s own id, which carries it exactly', () => {
    // Mailinator names each row `row_<inbox>-<epoch seconds>-<serial>`. The inbox name has hyphens
    // of its own, so only the last two segments may be read.
    expect(arrivedAtOf('row_komtru-buyer-aiw865hc6xack3keyz7nm8us-1796475938-0121054534012')).toBe(
      1_796_475_938,
    );
    expect(arrivedAtOf('row_test-1796475938-0121054534012')).toBe(1_796_475_938);
  });

  it('says it does not know, rather than guessing, when the id is not that shape', () => {
    expect(arrivedAtOf('row_whatever')).toBeNull();
    expect(arrivedAtOf('')).toBeNull();
  });

  it('treats a message older than the window as stale, and an unknown age as stale too', () => {
    const now = 1_796_475_938_000;
    expect(isStale(1_796_475_900, now, 600_000)).toBe(false);
    expect(isStale(1_796_475_000, now, 600_000)).toBe(true);
    // Unknown is stale on purpose: the one thing this must never do is accept a message it cannot
    // date and call it this run's.
    expect(isStale(null, now, 600_000)).toBe(true);
  });
});

describe('which message in the list is the one', () => {
  const row = { id: 'row_x-1-2', from: 'Komtru', subject: 'Confirm your email address', arrivedAt: 1 };

  it('matches the subject the way a person reads it, apostrophes and wrapping aside', () => {
    expect(messageMatches(row, { subject: 'confirm your EMAIL address' })).toBe(true);
    expect(messageMatches({ ...row, subject: 'You’re invited' }, { subject: "You're invited" })).toBe(true);
    expect(messageMatches(row, { subject: 'Reset your password' })).toBe(false);
  });

  it('matches the sender too, when the walk names one', () => {
    expect(messageMatches(row, { subject: 'Confirm', from: 'komtru' })).toBe(true);
    expect(messageMatches(row, { subject: 'Confirm', from: 'paystack' })).toBe(false);
  });

  it('refuses to match on nothing, because that would take whatever happened to be at the top', () => {
    // A public inbox fills with other people's spam. "The newest message" is not an assertion.
    expect(() => messageMatches(row, { subject: '' })).toThrow(/subject/);
    expect(MESSAGE_MATCHES).toContain('subject');
  });
});

describe('the links in a plain-text email', () => {
  it('are found in the words, because every message this platform sends is plain text', () => {
    // `sendEmail` hands Mailjet a TextPart and no HtmlPart, so there may be no anchor to read.
    expect(
      urlsIn(
        'To join, create your Komtru account with this email address: https://staging.komtru.com/signup',
      ),
    ).toEqual(['https://staging.komtru.com/signup']);
  });

  it('do not swallow the full stop that ends the sentence they sit in', () => {
    expect(urlsIn('Open https://staging.komtru.com/trades/abc. Then sign in.')).toEqual([
      'https://staging.komtru.com/trades/abc',
    ]);
  });

  it('are nothing at all when the body has none', () => {
    expect(urlsIn('Your code is 448120. It expires in ten minutes.')).toEqual([]);
  });
});

describe('the link a walk carries out of an email', () => {
  const links = ['https://staging.komtru.com/verify?token=ABC123', 'https://staging.komtru.com/unsubscribe'];

  it('is the first one matching the pattern, by its capture group', () => {
    expect(linkMatching(links, '/verify\\?token=([A-Z0-9]+)')).toBe('ABC123');
  });

  it('is the whole link when the pattern captures nothing', () => {
    expect(linkMatching(links, 'unsubscribe')).toBe('https://staging.komtru.com/unsubscribe');
  });

  it('FAILS rather than returning nothing, because an empty slot would pass a later step vacuously', () => {
    expect(() => linkMatching(links, '/reset\\?token=([A-Z0-9]+)')).toThrow(NoSuchLink);
    expect(() => linkMatching([], 'anything')).toThrow(/no links/);
  });
});

describe('when Mailinator refuses to be read at all', () => {
  it('is told apart from an empty inbox, because the two mean opposite things', () => {
    // Cloudflare's refusal renders as a valid page with no rows on it. Read as "empty" it would
    // say the platform never sent the message, which is a lie about the product.
    expect(isRateLimited(429, '')).toBe(true);
    expect(isRateLimited(200, 'Error 1015 Ray ID: a65 You are being rate limited')).toBe(true);
    expect(isRateLimited(200, '[ This Inbox is Currently Empty ]')).toBe(false);
  });
});
