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

  'F-031': {
    feature: 'F-031',
    title: 'Cancel, expire and refund a trade',
    target: 'app',
    persona: 'buyer',
    proves:
      'A buyer can cancel a trade they proposed and see it end as cancelled, and a funded trade cancelled by ' +
      'agreement refunds the buyer: the trade reads REFUNDED and the refund is stated in the workspace with its amount.',
    sideEffects: [
      'Writes: creates a trade, then cancels it. Both are permanent rows on staging.',
      'Money: a funded leg moves real staging escrow balances and writes a refund — never run it against production.',
      'Messages: cancellation and refund notices go to both parties. Both must be registry personas, or a real person is emailed.',
      'Needs a second persona (seller) signed in in a second browser context, which no implemented walk does yet.',
    ],
    status: 'stub',
    steps: [],
    blockedBy:
      'Two-persona walks and a funding step. Funding on staging needs the payment provider’s sandbox, and nothing ' +
      'in this harness drives it yet.',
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
