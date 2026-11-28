import { describe, expect, it } from 'vitest';
import { activeSince, ago, fulfilmentLabel, initialsOf, subtitleOf } from '../src/passport/format';

const now = new Date('2026-11-29T10:00:00Z');

describe('the passport words', () => {
  it('abbreviates a business to two letters and a person to first and last', () => {
    expect(initialsOf('TechEdge NG')).toBe('TN');
    expect(initialsOf('Amaka Chinwe Balogun')).toBe('AC');
    expect(initialsOf('Bola')).toBe('BO');
    expect(initialsOf('  ')).toBe('?');
  });

  /* "0 yrs" would read as a bad record; a new member is new. */
  it('counts whole years active, and calls the first year new', () => {
    expect(activeSince('2022-11-01', now)).toBe('4 yrs');
    expect(activeSince('2022-12-01', now)).toBe('3 yrs');
    expect(activeSince('2025-11-29', now)).toBe('1 yr');
    expect(activeSince('2026-03-01', now)).toBe('New');
    expect(activeSince('not a date', now)).toBe('New');
  });

  it('shows no fulfilment rate as a dash and never as zero', () => {
    expect(fulfilmentLabel(null)).toBe('–');
    expect(fulfilmentLabel(98.7)).toBe('98.7%');
    expect(fulfilmentLabel(100)).toBe('100%');
  });

  it('says only what it knows under the name', () => {
    expect(
      subtitleOf({
        kind: 'MERCHANT',
        merchant: { businessName: 'x', businessType: 'REGISTERED_BUSINESS' },
        memberSince: '2022-03-01',
      }),
    ).toBe('Registered business · Member since 2022');
    expect(subtitleOf({ kind: 'MEMBER', merchant: null, memberSince: '2024-05-01' })).toBe(
      'Member since 2024',
    );
  });

  it('dates a review in the plain words a reader would use', () => {
    expect(ago('2026-11-29T08:00:00Z', now)).toBe('today');
    expect(ago('2026-11-26T10:00:00Z', now)).toBe('3 days ago');
    expect(ago('2026-09-01T10:00:00Z', now)).toBe('2 months ago');
    expect(ago('2024-09-01T10:00:00Z', now)).toBe('2 years ago');
  });
});
