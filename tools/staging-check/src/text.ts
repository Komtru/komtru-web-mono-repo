// The loose matching every assertion in this harness uses, in a file of its own so that `inbox.ts`
// can match a subject the same way a walk matches a screen without importing the runner that
// imports it.
/**
 * The screen's words, matched without caring which apostrophe or quote glyph the app used.
 *
 * `BuyerStages.tsx` writes `you&apos;re`, which renders as U+0027, while the surrounding copy and
 * these walks are written with U+2019. A walk that asserts the typography fails on a screen that is
 * perfectly correct for a user, which is exactly the false alarm a staging check must not raise — the
 * check is about whether the person can do the thing, not about which glyph the markup chose.
 * Whitespace is loosened for the same reason: JSX wrapping turns one space into a newline.
 *
 * It must be used for `expectNoText` too. A negative assertion built from a plain string would miss
 * the forbidden text whenever the glyphs differed, and report a pass for a screen still showing it.
 */
export function textMatcher(expected: string): RegExp {
  return new RegExp(looseSource(expected), 'i');
}

/**
 * The same tolerance for an accessible name, but anchored, so it stays an EXACT match.
 *
 * `resolve` uses `exact: true` on purpose: the trade workspace carries both "Cancel this request"
 * and "Cancel request", the opener and the confirm, and a substring match would click whichever came
 * first. Playwright ignores `exact` when given a RegExp, so exactness has to come back as `^…$`.
 */
export function nameMatcher(expected: string): RegExp {
  return new RegExp(`^${looseSource(expected)}$`, 'i');
}

function looseSource(expected: string): string {
  return expected
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/['‘’ʼ]/g, "['‘’ʼ]")
    .replace(/["“”]/g, '["“”]')
    .replace(/\s+/g, '\\s+');
}
