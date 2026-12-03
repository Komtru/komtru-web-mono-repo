import { describe, expect, it } from 'vitest';

import { nameMatcher, textMatcher } from '../src/walk.ts';

describe('textMatcher', () => {
  it('matches the apostrophe the app actually renders', () => {
    // `BuyerStages.tsx` writes `you&apos;re`, which reaches the DOM as U+0027. The walk is written
    // with U+2019. This mismatch failed F-031 at step 9 against a screen that was correct.
    expect(textMatcher('Tell us what you’re buying').test("Tell us what you're buying")).toBe(true);
    expect(textMatcher("Tell us what you're buying").test('Tell us what you’re buying')).toBe(true);
  });

  it('matches across the curly and straight double quote', () => {
    expect(textMatcher('say “yes”').test('say "yes"')).toBe(true);
  });

  it('survives JSX wrapping turning a space into a newline', () => {
    expect(textMatcher('Withdrawal recorded').test('Withdrawal\n  recorded')).toBe(true);
  });

  it('stays a substring match and ignores case, as getByText did before', () => {
    expect(textMatcher('not funded').test('Payment: Not Funded yet')).toBe(true);
  });

  it('does not let a regex metacharacter in the expected text change the match', () => {
    expect(textMatcher('2 + 2 (really?)').test('2 + 2 (really?)')).toBe(true);
    expect(textMatcher('a.c').test('abc')).toBe(false);
  });

  it('still refuses text that is genuinely absent', () => {
    expect(textMatcher('Withdrawal recorded').test('Awaiting the seller')).toBe(false);
  });
});

describe('nameMatcher', () => {
  it('tolerates the apostrophe glyph on a label', () => {
    // This is what failed F-031 at step 10: the walk asks for `Who’s the seller?`, the app renders
    // `Who&apos;s`, and getByLabel with exact:true found nothing.
    expect(nameMatcher('Who\u2019s the seller?').test("Who's the seller?")).toBe(true);
  });

  it('is still EXACT, so the opener and the confirm stay distinct', () => {
    // The trade workspace carries both. A substring match would click whichever came first.
    expect(nameMatcher('Cancel request').test('Cancel request')).toBe(true);
    expect(nameMatcher('Cancel request').test('Cancel this request')).toBe(false);
    expect(nameMatcher('Continue').test('Continue to payment')).toBe(false);
  });

  it('anchors at both ends', () => {
    expect(nameMatcher('Review').test('Review')).toBe(true);
    expect(nameMatcher('Review').test('Pre-Review')).toBe(false);
  });
});
