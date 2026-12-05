/**
 * The `/trades/<code>` path segment as the sender typed it.
 *
 * This lives in a module of its own, with no `'use client'`, because the only callers are SERVER
 * components: `app/(app)/trades/[code]/page.tsx` and its `review` sibling. It used to be exported
 * from `TradeByCode.tsx`, which is a client module — and a server component calling a function
 * exported from a client module does not fail to build, it throws at request time:
 *
 *   Attempted to call typedCode() from the server but typedCode is on the client.
 *
 * So both pages answered 500. That is where `/scan` pushes and where every shared Trade Code link
 * lands, which made it the most visible route in the app to be broken and the least likely to be
 * noticed by a test that renders the screen rather than the page.
 *
 * A malformed escape is left exactly as it arrived, so it fails downstream as "not a Trade Code"
 * rather than as a crash.
 */
export const typedCode = (segment: string): string => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};
