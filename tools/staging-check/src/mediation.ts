// LOCAL ONLY. Answering the other party's settlement offer — the one act in Komtru's return track
// that NO SCREEN IN ANY APP CAN PERFORM.
//
// WHY THIS EXISTS, AND WHAT IT IS AN ADMISSION OF. A return (Q10, design C13) is not a money outcome
// of its own: it is the agreed NOTE on a full refund, and the only code anywhere that writes that note
// is `respondToMediation` in the backend, when one party ACCEPTS the other's proposal
// (`mediation.service.ts`, `agreedNote: proposal.note`). A reviewer's decision cannot produce one —
// `review.service.ts` hard-codes `agreedNote: null`. So a case becomes a return only through mediation.
//
// The buyer can make the offer: Y1 (`EvidenceComparison.tsx`) draws "Full refund with return" and calls
// `useProposeSettlement`. Nobody can answer it. `useRespondToSettlement` is exported by
// `packages/api-client` and has ZERO call sites in any app, and nothing in `web-app-ui` reads
// `dispute.proposals` at all — so the offer is invisible to the party who would accept it. F-035's local
// record has carried that finding since 2026-12-09; F-033's walk is what runs into the wall.
//
// WHAT THIS FAKES, AND WHAT IT REFUSES TO FAKE. Exactly one thing: THE BUTTON. The request below is the
// one the missing button would send — the seller's own signed-in session in their own browser, the app's
// own `/api/auth/refresh` handler for the access token, the platform's own
// `POST /disputes/:id/mediation/proposals/:proposalId/respond`. Nothing is written to the database, no
// guard is switched off, and the platform decides the whole of what follows: the MEDIATED decision row
// and its agreed note, the move to DECIDED, the appeal window, the escrow settlement, the buyer's refund
// and every event on them. The same line `clock.ts` draws — fake the calendar, never the subject.
//
// WHAT A RECORD MAY THEREFORE CLAIM. That the return SCREENS are right about a real return. NOT that a
// user can reach one: a walk that had to go round the app to make the state cannot also say the app can
// make it. The F-033 record says so in those words, and must keep saying so until a screen exists.
import type { Page } from '@playwright/test';

export class MediationRefused extends Error {}

/** What the platform did, read back off its own answer rather than assumed. */
export interface Agreed {
  /** The case, as the app and the console name it. */
  code: string;
  /** The status the platform moved the case to. `DECIDED` is the only pass. */
  status: string;
  /** The money outcome the accepted offer carried. */
  outcome: string;
  /** The agreed words the decision now carries, which is what makes the case a return. */
  note: string;
}

/** The argument the browser half is handed. Serialised by Playwright, so plain data only. */
interface AcceptInput {
  api: string;
  tradeId: string;
  note: string;
  key: string;
}

/**
 * Runs in the PAGE, not in node, and that is the point: it borrows the signed-in session the actor
 * already has rather than minting one of its own, so the request is the one the app would have sent.
 *
 * Returns a JSON string in both directions. Playwright hands back whatever this resolves to as
 * `unknown`, and a string that is parsed and narrowed on the node side is the only shape that does not
 * need an unchecked cast.
 */
const acceptInPage = async (input: AcceptInput): Promise<string> => {
  const fail = (why: string): string => JSON.stringify({ ok: false, why });
  const read = async (response: Response): Promise<string> =>
    (await response.text().catch(() => '')).slice(0, 300);

  // The app's own route handler, same origin, so the httpOnly refresh cookie rides along. It is the
  // only thing on this machine that can turn the actor's session into a bearer token, which is
  // exactly why the token is taken from here and not from a second login.
  const renewed = await fetch('/api/auth/refresh', { method: 'POST' });
  if (!renewed.ok) {
    return fail(`the app would not renew this session (${String(renewed.status)}): ${await read(renewed)}`);
  }
  const session: unknown = await renewed.json();
  const token =
    typeof session === 'object' && session !== null && 'accessToken' in session
      ? session.accessToken
      : undefined;
  if (typeof token !== 'string' || token === '') return fail('the refresh answered without an access token');
  const auth = { Authorization: `Bearer ${token}` };

  const open = await fetch(`${input.api}/v1/trades/${input.tradeId}/dispute`, { headers: auth });
  if (!open.ok) return fail(`the platform would not say what case is on this trade: ${await read(open)}`);
  const summary: unknown = await open.json();
  if (summary === null) return fail('there is no open case on this trade');
  const caseId = typeof summary === 'object' && 'id' in summary ? summary.id : undefined;
  if (typeof caseId !== 'string') return fail('the case the platform named has no id');

  const detailed = await fetch(`${input.api}/v1/disputes/${caseId}`, { headers: auth });
  if (!detailed.ok) return fail(`the platform would not open the case: ${await read(detailed)}`);
  const detail = (await detailed.json()) as {
    code?: unknown;
    proposals?: { id: string; note: string | null; status: string; outcome: string }[];
  };
  const proposals = Array.isArray(detail.proposals) ? detail.proposals : [];
  // The offer the walk meant to accept, by the words on it. Never "the first one": a case may carry a
  // superseded offer, a declined one, and the other party's own.
  const offer = proposals.find(
    (row) => row.status === 'PROPOSED' && (row.note ?? '').trim().startsWith(input.note),
  );
  if (offer === undefined) {
    const seen = proposals.map((row) => `${row.status}/${row.outcome}`).join(', ');
    return fail(`no open offer on this case carries the agreed note. On the case: ${seen || 'nothing'}`);
  }

  const answered = await fetch(`${input.api}/v1/disputes/${caseId}/mediation/proposals/${offer.id}/respond`, {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json', 'Idempotency-Key': input.key },
    body: JSON.stringify({ accept: true }),
  });
  if (!answered.ok) {
    return fail(`the platform refused the acceptance (${String(answered.status)}): ${await read(answered)}`);
  }
  const result = (await answered.json()) as { dispute?: { code?: unknown; status?: unknown } | null };
  const resolved = result.dispute;
  if (resolved === null || resolved === undefined) {
    return fail('the platform recorded the answer but did not resolve the case');
  }
  return JSON.stringify({
    ok: true,
    value: {
      code: typeof resolved.code === 'string' ? resolved.code : '',
      status: typeof resolved.status === 'string' ? resolved.status : '',
      outcome: offer.outcome,
      note: offer.note ?? '',
    },
  });
};

/**
 * The actor accepts the open offer whose agreed note begins with `note`, and the platform resolves
 * the case.
 *
 * Resolves only when the platform's own answer says the case reached `DECIDED`. Anything else is a
 * failure with what the platform said in it — a refusal here is a product finding, not a flaky step.
 */
export async function acceptSettlement(
  page: Page,
  api: string,
  input: { tradeId: string; note: string },
): Promise<Agreed> {
  const origin = new URL(page.url()).origin;
  if (new URL(api).hostname !== 'localhost' && new URL(api).hostname !== '127.0.0.1') {
    throw new MediationRefused(
      `Refusing to answer a settlement offer against ${api}: this step only ever runs on this machine.`,
    );
  }
  if (!origin.startsWith('http://localhost') && !origin.startsWith('http://127.0.0.1')) {
    throw new MediationRefused(
      `The actor is standing on ${origin}, which is not this laptop's app. This step borrows the page's ` +
        'own session, so it has to be performed on the app the persona is signed in to.',
    );
  }

  const raw = await page.evaluate(acceptInPage, {
    api,
    tradeId: input.tradeId,
    note: input.note,
    // 36 printable ASCII characters, the platform's own rule for an Idempotency-Key.
    key: `localcheck-f033-${String(Date.now())}-${Math.random().toString(36).slice(2, 10)}`,
  });

  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || !('ok' in parsed)) {
    throw new MediationRefused(`The acceptance answered something unreadable: ${raw.slice(0, 200)}`);
  }
  const answer = parsed as { ok: boolean; why?: string; value?: Agreed };
  if (!answer.ok || answer.value === undefined) {
    throw new MediationRefused(
      `The settlement was not agreed: ${answer.why ?? 'the page said nothing about why'}`,
    );
  }
  if (answer.value.status !== 'DECIDED') {
    throw new MediationRefused(
      `The platform accepted the offer but left case ${answer.value.code} in ${answer.value.status}, ` +
        'not DECIDED. Nothing was settled, so there is no return to look at.',
    );
  }
  return answer.value;
}
