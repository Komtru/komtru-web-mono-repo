// What the app says about a spent PIN attempt, in one place.
//
// Two screens say it — U2's drop-off PIN and U4's pickup PIN — and the reference writes it as the opening of a
// sentence U5 then continues ("… — never release on a hunch"), so this returns the clause with no full stop and
// the caller punctuates it. `attemptsRemaining` is the server's own count, carried on the 422 as an extension
// member; the app never counts attempts itself.
//
// The count is spelled out because the reference does ("Two more attempts before this gets flagged for TrustOps
// review") and because three is the cap, so there is no large number to spell. Anything above the cap falls back
// to the numeral rather than inventing a word.
const WORD: Record<number, string> = { 1: 'One', 2: 'Two', 3: 'Three' };

export function attemptsWarning(remaining: number): string {
  if (remaining <= 0) return 'That was the last attempt, so this is now with TrustOps';
  if (remaining === 1) return 'One more attempt before this gets flagged for TrustOps review';
  return `${WORD[remaining] ?? String(remaining)} more attempts before this gets flagged for TrustOps review`;
}
