// One walk per feature, keyed by its FEATURE_MAP.md id.
//
// A row here is the definition of Done for that feature, written as something a browser can perform
// against the real deployment. `status: 'stub'` is a row that names what the walk must prove and what
// it would cost to run, and performs nothing — a stub is a question for whoever writes the walk, never
// a check that silently passes.
import { actorsOf, type Walk } from './walk.ts';
import { personaFor } from './personas.ts';

/** The seller whose passport F-016 reads. Named once, so the walk and the provisioner cannot drift. */
const SELLER = 'stagingcheckseller';

export const WALKS: Readonly<Record<string, Walk>> = Object.freeze({
  'F-016': {
    feature: 'F-016',
    title: "View a seller's profile and Trust Passport",
    target: 'app',
    persona: 'buyer',
    proves:
      'A signed-in buyer can open a seller’s Trust Passport from its public link, read the seller’s record ' +
      '(trades completed, fulfilment rate, active since, unresolved disputes), see the badges and reviews, ' +
      'reach the profile’s About tab and the Report or Block page, and read their own trust history.',
    sideEffects: [],
    status: 'implemented',
    steps: [
      // I1 — the page a buyer lands on cold, read while signed in.
      { go: `/passport/${SELLER}`, as: 'open the seller’s Trust Passport' },
      { expectText: 'Trust Passport', as: 'the page is the Trust Passport' },
      { expectNoText: 'There’s no Trust Passport here', as: 'the passport exists' },
      { expectNoText: 'Couldn’t load this Trust Passport', as: 'the passport loaded' },
      { expectText: 'Staging Check Seller', as: 'the seller is named' },
      { expectText: 'Trades completed', as: 'the record is on the page' },
      { expectText: 'Fulfilment rate' },
      { expectText: 'Active since' },
      { expectText: 'Unresolved disputes' },
      { expectText: 'Badges earned', as: 'the badges section is drawn' },
      { expectText: 'Start a Trade with', as: 'the way in is offered' },
      { shot: 'I1-trust-passport' },

      // I2 — the profile behind the passport.
      { go: `/passport/${SELLER}/listings?tab=about`, as: 'open the seller’s profile, About' },
      { expectText: 'Their record', as: 'the About tab names the record' },
      { expectText: 'Member since' },
      { shot: 'I2-profile-about' },

      // I4 — reachable before any trade exists. Read only: the walk never submits a report.
      { go: `/passport/${SELLER}/report`, as: 'open Report or Block' },
      { expectText: 'Report or Block', as: 'the report page is reachable' },
      { shot: 'I4-report-or-block' },

      // Customer-6 — the buyer's own trust tab, which only a session can reach.
      { go: '/account/trust-history', as: 'open the buyer’s own trust history' },
      { expectUrl: '/account/trust-history', as: 'the session was accepted (no bounce to /login)' },
      { expectText: 'My Trust Passport', as: 'the buyer can read their own passport' },
      { expectText: 'Badges earned' },
      { shot: 'Customer-6-trust-history' },
    ],
  },

  // The stub this replaces was titled "Cancel, expire and refund a trade" and its `proves` described
  // a funded trade refunded on cancellation. That is F-030, which is already Done. F-031 is the
  // lifecycle EXCEPTIONS — WD-01 withdrawal, IE-03 inspection extension, and the trade extras
  // SP-M20 to SP-M22 and SP-M24 — and the walk below is written against that feature instead.
  'F-031': {
    feature: 'F-031',
    title: 'Lifecycle exceptions: expiry, withdrawal and inspection updates',
    target: 'app',
    persona: 'buyer',
    proves:
      'A buyer can withdraw a trade request they sent before the other side answers: they propose a trade to a ' +
      'named seller, see it waiting, withdraw it with a reason, and the trade ends on WD-01 — the withdrawal is ' +
      'recorded, the trade status reads “Withdrawal recorded”, the payment state reads “Not funded”, and the ' +
      'screen states that no funds were received. The trade extras reachable without a trade — SP-M20 scan, ' +
      'SP-M21 history, SP-M24 notifications — open and draw their own content. ' +
      'This is NOT the whole feature, and a pass must not be read as one. It does not prove IE-03, the ' +
      'inspection extension, which needs a funded, shipped and delivered trade; it does not prove SP-M22, which ' +
      'is an honest placeholder on a route keyed by a trade id this walk cannot name; and it does not prove ' +
      'expiry, which on staging today cannot be observed at all. ' +
      '**Finding (2026-12-03):** the SP-M21 history row names nobody’s item — it shows the amount, the counterparty and the outcome, so a person scanning their history cannot see WHAT was traded, while the search box above it offers to “Search by item, seller or code”. See “What this does not prove” in ' +
      'docs/runbooks/staging-check.md.',
    sideEffects: [
      'Writes: one delivery address on the buyer persona, the first time this runs. Kept, not deleted: the ' +
        'proposal form cannot be completed without one, and re-creating it every run would be the noisier choice.',
      'Writes: one trade, proposed and then withdrawn in the same run. Both rows are permanent on staging. ' +
        'No money moves — the trade never reaches PENDING_PAYMENT, so nothing is ever funded or refunded.',
      'Messages: a proposal notice and a withdrawal notice to staging-check-seller@komtru.invalid, a registry ' +
        'persona on a reserved TLD that resolves nowhere. Staging sends real email, so no other address may ever ' +
        'be typed into the seller field.',
    ],
    status: 'implemented',
    steps: [
      // The extras that read, first: if the deployment is broken this run says so before it has
      // written a trade to staging. SP-M21, the history, comes at the END instead — with no trades
      // on the account it draws only its empty state, and its search box and outcome filters are
      // not on the screen to assert.
      { go: '/scan', as: 'open scan a Trade Code (SP-M20)' },
      { expectText: 'Scan' },
      // Headless Chromium has no camera, so what a walk sees is the typed-code fallback. That is the
      // same half the visual check covered; the camera path is untested on a device either way.
      { expectText: 'Trade Code', as: 'the typed-code fallback is offered' },
      { shot: 'SP-M20-scan' },

      { go: '/alerts', as: 'open notifications (SP-M24)' },
      { expectText: 'Notifications' },
      { shot: 'SP-M24-alerts' },

      // WD-01 proper. A request has to exist before it can be withdrawn, so the walk sends one.
      { go: '/trade/new?side=buy', as: 'start a trade as the buyer' },
      { expectText: 'Tell us what you’re buying' },
      { fill: 'label:Who’s the seller?', value: SELLER, as: 'name the seller by their handle' },
      { click: 'label:What are you buying?', as: 'leave the field, which runs the lookup' },
      { expectText: 'Profile found', as: 'the seller was found on staging' },
      { fill: 'label:What are you buying?', value: 'Staging check power bank' },
      { fill: 'label:Agreed price', value: '50000' },
      { expectText: 'We detected the category: Electronics', as: 'the trade standard was matched' },
      { expectNoText: 'You can’t buy on this account right now', as: 'the buyer is not restricted' },
      { click: 'button:Continue' },

      { expectText: 'Item & delivery' },
      // With no saved address the picker opens its own form. On a later run the saved address is
      // chosen for the buyer and the form is not there, which is why these steps come before a
      // `Continue` that works either way.
      { fill: 'label:Name for this address', value: 'Staging check address', optional: true },
      { fill: 'label:Recipient name', value: 'Staging Check Buyer', optional: true },
      // A persona number, so `assertSafeRecipient` lets it through. Anything else would be a real
      // phone number on a real delivery row.
      { fill: 'label:Recipient phone', value: '+442079460101', optional: true },
      { fill: 'label:Street address', value: '1 Staging Check Way', optional: true },
      { select: 'label:State', option: 'Lagos', optional: true },
      { select: 'label:City', option: 'Ikeja', optional: true },
      { click: 'button:Save address', optional: true },
      { expectNoText: 'We couldn’t save that address', as: 'the address was accepted' },
      // Saving collapses the form into the address picker, which re-renders Continue. Clicking the
      // old button looks like a pass to Playwright and silently leaves the flow on Item & delivery,
      // which is exactly how this walk failed at “Trade terms” until the wait was added. The picker's
      // own control is the signal that the new layout, and so the new button, is on the screen.
      { expectText: 'Add a new address', as: 'the saved address is now the chosen one' },
      { click: 'button:Continue' },

      { expectText: 'Trade terms' },
      { expectText: 'Free before shipment', as: 'the cancellation term a withdrawal relies on' },
      { click: 'button:Review' },

      { expectText: 'Before you send' },
      { shot: 'CT-B4-review' },
      { click: 'button:Send Trade proposal' },
      { expectText: 'Sent to Staging Check Seller', as: 'the proposal reached the seller (CT-B5)' },
      { expectText: 'Your Trade Code' },
      { shot: 'CT-B5-sent' },

      { go: '/trades', as: 'open the buyer’s trades' },
      { expectText: 'Your Trades' },
      { expectText: 'Sent', as: 'the new request is waiting for the seller’s answer' },
      { click: 'a[href^="/trade/"]', as: 'open the trade' },
      { expectText: 'Request sent', as: 'the workspace shows it waiting on them' },
      { expectText: 'you can change your mind until they accept', as: 'withdrawal is offered' },
      { shot: 'WD-01-before' },

      { click: 'button:Cancel this request', as: 'withdraw the request' },
      { waitFor: 'label:Reason (optional)', as: 'the confirmation asks for a reason' },
      { expectText: 'Nothing has been paid.' },
      {
        fill: 'label:Reason (optional)',
        value: 'Staging check: withdrawing the request this check created.',
      },
      // Exactly, not by substring: "Cancel this request" is still on the screen behind the sheet.
      { click: 'button:Cancel request', as: 'confirm the withdrawal' },

      { expectText: 'Your withdrawal is recorded', as: 'WD-01 — the withdrawal is recorded' },
      { expectText: 'Withdrawal recorded', as: 'the trade status says so' },
      { expectText: 'Not funded', as: 'the payment state says so' },
      { expectText: 'No funds are recorded as received' },
      { expectNoText: 'We couldn’t cancel', as: 'nothing failed on the way' },
      { shot: 'WD-01-withdrawal-recorded' },

      // SP-M21 — and the withdrawn trade is where a user would go looking for it afterwards.
      { go: '/trades/history', as: 'open the trade history (SP-M21)' },
      { expectText: 'History' },
      { expectNoText: 'No trades yet', as: 'the history has something in it now' },
      // The search box carries its words in `aria-label`/`placeholder`, not in text content, so
      // `expectText` (getByText) can never see it. `label:` is getByLabel, which reads the aria-label.
      { waitFor: 'label:Search by item, seller or code', as: 'the history can be searched' },
      // What the row actually carries: the counterparty, the amount and the outcome. NOT the item
      // name — see the finding in the record. Asserting the counterparty and "Cancelled" proves the
      // withdrawn trade reached the history and is shown as ended, which is what F-031 is about.
      { expectText: 'Staging Check Seller', as: 'the withdrawn trade is in the history' },
      { expectText: 'Cancelled', as: 'and it is shown as ended, not still live' },
      { shot: 'SP-M21-history' },
      { click: 'button:Cancelled', as: 'filter to the trades that ended' },
      { expectText: 'Staging Check Seller', as: 'it is filed under the ended trades' },
      { expectNoText: 'No trades match', as: 'the filter found it' },
      { shot: 'SP-M21-history-cancelled' },
    ],
  },

  'F-035': {
    feature: 'F-035',
    title: 'Execute a dispute resolution',
    target: 'ops',
    persona: 'trustops',
    proves:
      'A TrustOps decision on a disputed trade is executed end to end: staff record the decision in the console, and ' +
      'both the buyer and the seller see the outcome and the money movement it caused in the trade workspace.',
    sideEffects: [
      'Writes: a decision on a real dispute, which is irreversible through the UI.',
      'Money: executes a refund, a release or a split against staging escrow.',
      'Messages: decision notices to both parties, and a staff audit entry naming the TrustOps persona.',
      'Needs the trustops persona provisioned with staff scope, and a disputed trade staged before the walk runs.',
    ],
    status: 'stub',
    blockedBy:
      'No staff persona on staging (a staff account is created by invitation, not by the persona provisioner), and no ' +
      'fixture path that puts a trade into dispute without walking F-030 to F-032 first.',
    steps: [],
  },

  'F-052': {
    feature: 'F-052',
    title: 'Fraud signals and account restrictions',
    target: 'ops',
    persona: 'trustops',
    proves:
      'A fraud signal raised against an account shows in the TrustOps console, staff can apply a restriction, and the ' +
      'restricted consumer is actually stopped in the app — the restricted action is refused with the reason a user reads.',
    sideEffects: [
      'Writes: a restriction on a consumer account, which blocks that persona until it is lifted.',
      'Messages: the restricted person is notified. Must be a registry persona.',
      'Leaves staging in a state later walks trip over unless the restriction is lifted in the same run.',
    ],
    status: 'stub',
    blockedBy:
      'Needs the trustops persona, and needs the walk to lift what it applies — a check that leaves a persona restricted ' +
      'breaks every walk after it.',
    steps: [],
  },

  'F-065': {
    feature: 'F-065',
    title: 'Logistics companies, teams and the partner portal',
    target: 'logistics',
    persona: 'logistics',
    proves:
      'A logistics operator signs in to the partner portal at staging-logistics.komtru.com with their Komtru account, ' +
      'that first sign-in accepts their company’s invitation, and they land on their own company’s Team screen: the ' +
      'company is named, they are listed on the team, and as an admin they are offered the controls to invite someone ' +
      'and change a role.',
    // The feature is T-085, T-086, T-160 and T-161 — the schema, the auth, the portal scaffold and
    // team management. Packages are T-162, which belongs to F-066, so this walk does not touch a job:
    // the portal ships two routes today, `/sign-in` and `/team`, and there is no job to move.
    sideEffects: [
      'Reads only. The walk types nothing into the invite form and clicks no row control — "Send invite" would ' +
        'send real email, and a role change would be a permanent write.',
      'One standing fixture, made once by the provisioner and not by this walk: the logistics company ' +
        '"Staging Check Logistics" and the courier persona’s ADMIN membership in it.',
      'The persona’s first ever sign-in flips that membership from INVITED to ACTIVE, which is the product ' +
        'behaviour being proved. Every run after the first finds it already ACTIVE.',
    ],
    status: 'implemented',
    steps: [
      // T-160 — the session the portal issued, through its own form at /sign-in. Landing anywhere but
      // /team means the middleware turned the session away or the Park bounce fired.
      { expectUrl: '/team', as: 'the portal accepted the session and opened the Team screen' },
      { expectText: 'Komtru Logistics', as: 'the portal names itself' },

      // T-161 — the company's own team, which is the whole of what the portal shows today.
      //
      // This assertion comes first among the content ones because it is the one that WAITS. The
      // frame draws "Checking your access…" until `GET /logistics/me` answers, and the company name
      // is prepended to the description only once it has — so a negative assertion run before this
      // point would be asking whether a screen that has not arrived yet is free of an error.
      {
        expectText: 'Staging Check Logistics · Who can sign in to the portal',
        as: 'the access check finished, and the screen is this company’s team',
      },
      { expectNoText: 'Checking your access', as: 'nothing is still loading' },
      { expectNoText: 'Taking you to the Park app', as: 'the persona is not in the default company' },
      {
        expectNoText: 'This account isn’t attached to a logistics company',
        as: 'the membership was found',
      },
      { expectNoText: 'We could not load your team', as: 'the roster loaded' },
      { expectText: 'On the team ·', as: 'the roster is drawn' },
      {
        expectText: 'Staging Check Courier',
        as: 'the operator is on the team — their first sign-in accepted the invitation',
      },
      { expectNoText: 'Nobody has signed in yet.', as: 'the acceptance really took' },
      { expectText: 'Waiting to sign in ·' },
      {
        expectText: 'Their first sign-in to this portal accepts the invitation.',
        as: 'the portal explains how someone joins',
      },
      { expectText: 'Waiting to sign up ·' },
      { shot: 'T-161-team' },

      // The admin half of T-161. Read, not used: "Send invite" sends real email.
      { expectText: 'Invite someone', as: 'an admin is offered the invite form' },
      { expectText: 'Role', as: 'the role can be chosen' },
      { expectText: 'Send invite' },
      {
        expectNoText: 'Only an admin can change the team',
        as: 'the persona really holds ADMIN, not the read-only view',
      },
      { expectNoText: 'is disabled', as: 'the company is enabled' },
      { shot: 'T-161-invite' },
    ],
  },
});

export const FEATURE_IDS: readonly string[] = Object.keys(WALKS);

export class NoSuchWalk extends Error {}

export function walkFor(feature: string): Walk {
  const walk = WALKS[feature.toUpperCase()];
  if (!walk) {
    throw new NoSuchWalk(
      `No walk for ${feature}. Defined: ${FEATURE_IDS.join(', ')}. ` +
        'Add a row to tools/staging-check/src/walks.ts (see docs/runbooks/staging-check.md).',
    );
  }
  if (walk.status === 'stub') {
    throw new NoSuchWalk(
      `${walk.feature} is a stub: it names what the walk must prove and performs nothing. ` +
        `Blocked by: ${walk.blockedBy ?? 'unstated'}.`,
    );
  }
  // Every actor, not just the first: a two-party walk whose second persona is unprovisioned should
  // say so now rather than after the first one has signed in and acted.
  for (const actor of actorsOf(walk)) personaFor(actor);
  return walk;
}
