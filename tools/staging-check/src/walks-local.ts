// The walks that only a LOCAL stack can perform, keyed by the same feature ids as `walks.ts`.
//
// This is not a second harness and not a loosened copy of anything: the step vocabulary, the runner,
// the money guard, the persona registry and the record writer are the ones in `walks.ts`'s world.
// What is different is the JOURNEY, and it is different because a local database can hold a state
// staging cannot. `walksFor('local')` lays these over the staging table, so a feature with no row
// here runs its staging walk unchanged.
//
// Where a row DOES exist, read it as a different claim rather than a better one. F-083's staging
// walk proves the side filter by showing that an account which has only ever bought has no orders;
// the row here proves the other direction, that an account which has sold sees its sale and not its
// purchases. Both are true, neither replaces the other, and the two records say so.
// `walks.ts` is NOT imported here, and must not be: it imports this file, and a cycle between the
// two would leave whichever loaded second reading an uninitialised binding. The staging table is
// handed in instead, which is also the honest shape — this module derives from that one.
import { emailOf } from './personas.ts';
import type { Step, Walk } from './walk.ts';

/** The seller persona's handle, as `walks.ts` names it. */
const SELLER = 'stagingcheckseller';
/** The buyer's. */
const BUYER = 'stagingcheckbuyer';

/**
 * A trade row the platform says is waiting on this person, rather than whichever row comes first.
 *
 * `describeTrade` labels a row with the reason it needs you — "Your answer" for a proposal you have
 * to respond to — and that is the only thing that distinguishes the trade a walk just created from
 * the trades of every run before it. On staging the account's list happened to be short enough that
 * "the first `/trade/` link" was the right one; on a laptop the list is every trade every local run
 * has ever made, including the stuck ones a failed run left behind, so the first link is a coin
 * toss. This is the selector the staging walk should probably grow too, and deliberately has not
 * been given one here: changing it is a claim about a deployed screen, and no local run can check it.
 */
const WAITING_ON_ME = 'a[href^="/trade/"]:has-text("Your answer")';

/**
 * What V3 says once the provider has confirmed, read off `funding/FundTrade.tsx`.
 *
 * The staging walk's three post-payment steps had never run anywhere — no deployed persona could
 * get past `pay` — and when this laptop finally did, two of the three turned out to name copy the
 * app does not contain. They are replaced here rather than in `walks.ts`, because correcting a
 * staging walk is a claim about a deployed screen and only a staging run may make it.
 *
 * What was wrong, for whoever fixes the staging walk:
 *
 * - `expectText: 'Verifying your payment'` is real (AB3, `NodeLoader`) but TRANSIENT. Against a
 *   local stack the webhook lands before the screen paints, so the trade goes straight to V3 and
 *   the walk waited twenty seconds for a state that had already been and gone. A state the
 *   platform is allowed to skip cannot be asserted as present.
 * - `expectText: 'Your funds are protected'` is the sentence on V1, where it is a promise about
 *   what paying WILL do. V3's heading is `Funds protected`. As written, the step either fails on
 *   the screen that proves the feature or passes on the screen before the money moved.
 * - `expectNoText: 'We couldn’t confirm this payment'` spells its apostrophe `’` where AB4's title
 *   (`FundTrade.tsx:500`) ships a straight one. THIS ONE IS NOT A DEFECT, and an earlier version of
 *   this comment said it was. `textMatcher` has normalised `['‘’ʼ]` into a character class since
 *   `600a8f7f` (2026-12-03), and `expectNoText` goes through it, so the guard matches the shipped
 *   glyph and is armed. The local step below is written with the straight apostrophe only because
 *   it is the one the screen actually renders; both spellings work. Retracted 2026-12-05.
 */
const FUNDS_PROTECTED: readonly Step[] = Object.freeze([
  // Positive first, and it is the one that waits: V3 is the screen the whole walk is for, and the
  // negative below is only meaningful once the browser is standing on it.
  { expectText: 'Funds protected', as: 'V3 — the provider confirmed and the money is in escrow' },
  { expectText: 'is now held in escrow', as: 'and the platform says so in the buyer’s own money' },
  { expectText: 'Protected', as: 'the payment state the platform records for the trade' },
  {
    expectText: 'The payment provider confirmed this payment.',
    as: 'confirmed by the provider, not assumed by the app',
  },
  { expectNoText: "We couldn't confirm this payment", as: 'and not AB4 (straight apostrophe, as shipped)' },
  { shot: 'V3-funds-protected' },
] as Step[]);

/**
 * F-024, with the two "open the trade" steps aimed at the trade that is waiting on the actor.
 *
 * Built FROM the staging walk rather than retyped, so the ninety steps that are identical cannot
 * drift apart. The diff is two selectors, the post-payment assertions above, and the prose;
 * everything the walk asserts up to and including the payment is the staging walk's, unchanged.
 */
const fundEscrowLocally = (stagingWalks: Readonly<Record<string, Walk>>): Walk => {
  const staging = stagingWalks['F-024'];
  if (staging === undefined) throw new Error('walks.ts no longer defines F-024.');
  const steps: Step[] = staging.steps.map((step) =>
    'click' in step && step.click === 'a[href^="/trade/"]' ? { ...step, click: WAITING_ON_ME } : step,
  );
  const paid = steps.findIndex((step) => 'pay' in step);
  if (paid === -1) throw new Error('walks.ts’s F-024 no longer pays for anything.');
  return {
    ...staging,
    steps: [...steps.slice(0, paid + 1), ...FUNDS_PROTECTED],
    proves:
      `${staging.proves} ` +
      'Run locally, against a seller the platform itself raised to IDENTITY_VERIFIED — a NIN and a selfie ' +
      'submitted to its own endpoints, decided by its own jobs, and recorded in its own ' +
      '`verification_level_changes` ledger as a PROVIDER_AUTO grant from level 1 to level 2. The §6.3 gate is ' +
      'therefore SATISFIED rather than removed, which is the whole reason this run can exist.',
    sideEffects: [
      ...staging.sideEffects,
      'Local only: every row is in this laptop’s Postgres and every email is in sandbox. The money is Paystack’s ' +
        'own test mode, which the guard in payments.ts refuses to proceed without.',
    ],
    findings: [
      'The staging walk’s three post-payment steps had never been executed anywhere, and two of them are ' +
        'wrong. `Your funds are protected` is V1’s promise, not V3’s heading (`Funds protected`), so the step ' +
        'either fails on the screen that proves the feature or passes on the screen before the money moved. ' +
        '`Verifying your payment` is real but transient, and a state the platform is allowed to skip cannot be ' +
        'asserted as present. The third step, the AB4 guard, is CORRECT and an earlier version of this finding ' +
        'wrongly called it unarmed: its apostrophe differs from the screen’s, but `textMatcher` normalises ' +
        'apostrophes and `expectNoText` uses it, so the guard matches. Corrected in the local walk only; ' +
        '`walks.ts` still carries all three.',
      'Paystack refuses `@komtru.invalid` as a payer address — `"email" must be a valid email`, confirmed by ' +
        'curl against the provider, and the same for `.example` and `.test`. On the owner’s instruction of ' +
        '2026-12-05 every persona now carries ONE Mailinator address, in both environments, which the provider ' +
        'accepts and which a walk can read. The staging accounts still hold the old address until the ' +
        'provisioner is re-run on the host, and no staging run can fund a trade until it is.',
    ],
  };
};

/**
 * The one city a Park hub serves on this laptop, and the address blocks that put a trade in it.
 *
 * `pnpm local-check:seed` writes one hub, `H-LOC-13D` in Aba, Abia, and §7.8 makes a city served
 * only by a hub that is ACTIVE and OPEN with an ACTIVE agent who can receive and one who can
 * release. `GET /park/coverage` therefore answers with Aba and nothing else.
 *
 * Both ends have to be there, not just the buyer's: `parkAvailability` refuses Park unless the
 * DELIVERY city and the SHIPS-FROM city are both serviceable (design §7.8 Q15), so the seller needs
 * an Aba address too or the ship step never offers Park at all. The personas' standing addresses
 * are the Lagos ones F-024 made, which is why these blocks add a second address rather than reuse
 * one — and why the Park walks leave an extra address on each persona every run.
 */
const abaAddress = (label: string, recipient: string, phone: string, street: string): readonly Step[] =>
  Object.freeze([
    // The picker draws the form outright for an account with no address and this button for an
    // account with one. `optional` is on the BUTTON, never on an assertion: both paths end with the
    // same form on the screen, and the fills below are not optional on either.
    { click: 'button:Add a new address', optional: true, as: 'add an address in a city Park serves' },
    { fill: 'label:Name for this address', value: label },
    { fill: 'label:Recipient name', value: recipient },
    { fill: 'label:Recipient phone', value: phone },
    { fill: 'label:Street address', value: street },
    { select: 'label:State', option: 'Abia' },
    { select: 'label:City', option: 'Aba', as: 'Aba — the one city a Park hub serves on this stack' },
    { click: 'button:Save address' },
    { expectNoText: 'We couldn’t save that address', as: 'the platform kept it' },
    { expectText: 'Aba, Abia', as: 'and it is the chosen one, so this trade is a trade Park can carry' },
  ] as Step[]);

/**
 * Who is selling, for a walk that cannot use the registry's `seller`.
 *
 * `stagingcheckseller` is NOT a merchant, so §the sell limit caps it at ₦2,000,000 a day
 * (`sellLimitFor` lifts the cap only for a MERCHANT capability that is ACTIVE). On this laptop that
 * ceiling is reached in an afternoon: every counter the seller sends counts, and the trades an
 * earlier session left waiting count too, so the second Park walk of the day met
 * "Without merchant status you can sell up to ₦2,000,000 a day, and you have ₦0 left today." That
 * is the product working, not a defect, and the honest answer is a seller who has room rather than
 * a seeded row that makes the refusal go away — so F-062 buys from `stagingcheckmerchant`, which
 * holds MERCHANT/ACTIVE and therefore no daily cap. It also stops the two Park walks competing for
 * one allowance.
 */
interface SellingPersona {
  /** The actor id in the persona registry. */
  actor: string;
  /** The handle the buyer types into "Who’s the seller?". */
  handle: string;
  /** The display name every screen shows for them. */
  name: string;
  /** Their reserved test number, for the ships-from address. */
  phone: string;
}

const SELLING = Object.freeze({
  seller: {
    actor: 'seller',
    handle: SELLER,
    name: 'Staging Check Seller',
    phone: '+442079460102',
  },
  merchant: {
    actor: 'merchant',
    handle: 'stagingcheckmerchant',
    name: 'Staging Check Merchant',
    phone: '+442079460104',
  },
});

/** F-024's step, said by whoever is selling in this walk. */
const asSeller = (step: Step, selling: SellingPersona): Step => {
  const next: Step = step.actor === 'seller' ? { ...step, actor: selling.actor } : { ...step };
  if (selling.actor === 'seller') return next;
  if ('fill' in next && next.value === SELLER) return { ...next, value: selling.handle };
  if ('expectText' in next && next.expectText.includes('Staging Check Seller')) {
    return { ...next, expectText: next.expectText.replace('Staging Check Seller', selling.name) };
  }
  return next;
};

/**
 * F-024's funding, with both ends of the trade in Aba and the trade code read off the screen.
 *
 * Built FROM the local F-024 walk, which is itself built from the staging one, so the ninety steps
 * that prove the payment cannot drift from the walk whose record speaks for them. Three changes,
 * all of them about Park and none about funding:
 *
 *  - the buyer's delivery address and the seller's ships-from address are in Aba, because Park is
 *    offered only when both cities are served;
 *  - the optional address steps F-024 carries are dropped, since these two blocks replace them;
 *  - the trade code is captured off CT-B5's own Trade Code card, because every screen after this —
 *    the agent typing it at the counter, the buyer's own row in a list of fifty — needs to name THIS
 *    trade, and no walk can be written with a code that does not exist until it runs.
 */
const fundInAbaLocally = (
  stagingWalks: Readonly<Record<string, Walk>>,
  selling: SellingPersona = SELLING.seller,
): Walk => {
  const fund = fundEscrowLocally(stagingWalks);
  const steps: Step[] = [];
  let delivered = false;
  let shipsFrom = false;
  let coded = false;
  const sold = (text: string): string => text.replace('Staging Check Seller', selling.name);
  for (const raw of fund.steps) {
    // Every `optional` step in F-024 is part of one of the two address forms, and both are replaced.
    if (raw.optional === true) continue;
    const step = asSeller(raw, selling);
    steps.push(step);
    if (!delivered && 'expectText' in step && step.expectText === 'Item & delivery') {
      steps.push(
        ...abaAddress('Local check Aba address', 'Staging Check Buyer', '+442079460101', '5 Local Check Way'),
      );
      delivered = true;
    }
    if (!coded && 'expectText' in step && step.expectText === sold('Sent to Staging Check Seller')) {
      steps.push({
        capture: 'div:text-is("Your Trade Code") + div',
        into: 'TRADE_CODE',
        as: 'the buyer reads the trade code off CT-B5, which is how everyone else will name this trade',
      });
      coded = true;
    }
    // F-024 proves the send with a negative alone — "We couldn’t send that" is absent — and a
    // negative is satisfied by a button that still reads "Sending…". This run watched the platform
    // answer that POST with a 422, the screen show the server's own sentence instead of the app's
    // fallback, and the walk sail past it and fail twenty steps later on the buyer's screen. Two
    // positives close it: the seller lands on "Request sent", and the Trade Code on that screen is
    // THIS run's, which is also the only proof that the seller filled in the right trade.
    // The platform's own asynchronous finalize, waited out where the app does not wait for it. See
    // the findings: this is a defect, and the pause is here so F-061 can go past it, not to hide it.
    if ('expectText' in step && step.expectText === '3 of 3') {
      steps.push({
        pause: 6_000,
        actor: selling.actor,
        as: 'let the uploads the platform accepted actually finish (see the findings)',
      });
    }
    if ('expectNoText' in step && step.expectNoText === 'We couldn’t send that') {
      steps.push(
        {
          expectText: 'Request sent',
          actor: selling.actor,
          as: 'the platform accepted it and said so',
        },
        {
          expectText: '{{TRADE_CODE}}',
          actor: selling.actor,
          as: 'and the trade they completed is the one this run made',
        },
        { shot: 'CT-S2-after-send', actor: selling.actor },
      );
    }
    if (!shipsFrom && 'click' in step && step.click === 'radio:1–3 days') {
      steps.push(
        ...abaAddress('Local check Aba shop', selling.name, selling.phone, '6 Local Check Way').map(
          (inner) => ({ ...inner, actor: selling.actor }),
        ),
      );
      shipsFrom = true;
    }
  }
  // The id, off the address bar of the screen the money landed on. `WAITING_ON_ME` got the buyer
  // this far, and it cannot get them back: after the payment the trade is no longer "waiting on me",
  // the list row prints no code, and `/trades/<code>` — the app's own by-code route — answers 500
  // (recorded in the findings). The URL the buyer is standing on is the only thing left that names
  // THIS trade, and it is as real as anything else on the screen.
  steps.push({
    captureUrl: '/trade/([0-9a-f-]{36})',
    into: 'TRADE_ID',
    as: 'remember which trade this run paid for, so every later screen is about that one',
  });
  if (!delivered || !shipsFrom || !coded) {
    throw new Error(
      'walks.ts’s F-024 no longer has the three places the Park walks hang off: the “Item & delivery” ' +
        'stage, CT-B5’s “Sent to Staging Check Seller”, and the seller’s “1–3 days” choice.',
    );
  }
  return {
    ...fund,
    persona: 'buyer',
    alsoAs: [selling.actor],
    steps,
  };
};

/**
 * X2's Park branch: the seller sends a funded trade through a hub and gets their drop-off PIN.
 *
 * This walk used to WIDEN THE WINDOW here, to 834px, and said so in its findings: `DispatchRoute`
 * drew the phone's own dispatch step below 768px and the ship workspace above it, and the workspace
 * was the only place in the app where Park was offered. On the phone this app is built for, a seller
 * could not choose Park at all. The widening was never a convenience — it was the gap, written down.
 *
 * The branch is gone (2026-12-08) and the walk stays on the phone the whole way through, which is
 * the only version of this that proves anything about a real seller.
 */
const SHIP_VIA_PARK_STEPS: readonly Step[] = Object.freeze([
  { go: '/home', actor: 'seller', as: 'the seller opens the app' },
  { click: 'button:Sell', actor: 'seller', as: 'switch to the selling side' },
  { go: '/trades', actor: 'seller', as: 'open the trades they are selling' },
  {
    expectText: 'Ship it',
    actor: 'seller',
    as: 'the funded trade is waiting on the seller — which is itself proof the money arrived',
  },
  { go: '/trade/{{TRADE_ID}}', actor: 'seller', as: 'open the trade this run funded' },
  {
    expectText: 'Prepare and dispatch',
    actor: 'seller',
    as: 'and the seller is told the funds are protected',
  },
  {
    click: 'link:Ship this order',
    actor: 'seller',
    as: 'on a 390px phone, and no wider — the window is never touched in this walk',
  },
  { expectText: 'Logistics: ready to ship', actor: 'seller', as: 'X2, the ship workspace' },
  {
    expectText: 'How will you send it?',
    actor: 'seller',
    as: 'Park is available for this trade, so the platform asks which way',
  },
  {
    expectText: 'Through a Park hub — the buyer collects it with a PIN, and Komtru holds the custody trail',
    actor: 'seller',
  },
  {
    click: 'radio:Through a Park hub — the buyer collects it with a PIN, and Komtru holds the custody trail',
    actor: 'seller',
    as: 'choose Park',
  },
  { expectText: 'Which hub will the buyer collect from?', actor: 'seller' },
  {
    expectText: 'Local Check Motor Park',
    actor: 'seller',
    as: 'the hub serving the delivery city is offered, by name and address',
  },
  {
    expectNoText: 'No hub is taking parcels in that city right now',
    actor: 'seller',
    as: 'and §7.8 did not refuse the city',
  },
  { shot: 'X2-choose-a-hub', actor: 'seller' },
  { click: 'radio:Local Check Motor Park 3 Local Check Way', actor: 'seller', as: 'pick the hub' },
  { click: 'button:Use this hub', actor: 'seller' },
  { expectText: 'Hub chosen — drop it off next', actor: 'seller', as: 'the parcel exists' },
  {
    expectText: 'until then the item is still yours',
    actor: 'seller',
    as: 'and the platform does not call it shipped, because the seller still has it',
  },
  { expectText: 'Your drop-off PIN', actor: 'seller' },
  {
    expectText: 'Only give this to the agent, in person, at the hub — never over the phone.',
    actor: 'seller',
  },
  {
    capture: 'div:text-is("Your drop-off PIN") + div',
    into: 'DROPOFF_PIN',
    actor: 'seller',
    as: 'the seller reads their drop-off PIN, which is what they hand over at the counter',
  },
  { shot: 'X2-drop-off-pin', actor: 'seller' },
] as Step[]);

/** The same steps, said by whoever is selling in this walk. */
const shipViaPark = (selling: SellingPersona): Step[] =>
  SHIP_VIA_PARK_STEPS.map((step) => ({ ...step, actor: selling.actor }));

/** U1 and U2: the hub dashboard, and the arrival logged by the trade code typed in by hand. */
const LOG_ARRIVAL: readonly Step[] = Object.freeze([
  { go: '/', actor: 'parkagent', as: 'the agent opens the hub dashboard (U1)' },
  {
    expectText: 'Local Check Motor Park',
    actor: 'parkagent',
    as: 'every screen names the hub the agent is claiming custody at',
  },
  { expectText: 'H-LOC-13D', actor: 'parkagent', as: 'with its code' },
  { expectText: 'Primary agent', actor: 'parkagent', as: 'and the duty they hold there' },
  { expectText: 'Arriving', actor: 'parkagent', as: 'the four groups, in the order the epic fixes' },
  { expectText: 'Awaiting pickup', actor: 'parkagent' },
  { expectText: 'Exceptions', actor: 'parkagent' },
  { expectText: 'Handover log', actor: 'parkagent' },
  {
    expectText: '{{TRADE_CODE}}',
    actor: 'parkagent',
    as: 'the parcel the seller set up is already expected here',
  },
  { expectText: 'Expecting drop-off', actor: 'parkagent', as: 'in the state the platform gives it' },
  {
    expectNoText: 'Nothing is on its way to this hub right now.',
    actor: 'parkagent',
    as: 'so Arriving is not empty',
  },
  { shot: 'U1-hub-dashboard', actor: 'parkagent' },

  // U2. The camera is not drivable by a browser with no camera, and the screen's own fallback is
  // the point of this walk: the agent types the code printed on the waybill.
  { click: 'link:Log an arriving parcel', actor: 'parkagent' },
  { expectText: 'Log Arrival', actor: 'parkagent', as: 'U2' },
  {
    expectText: 'Scan the waybill barcode, or type the code printed on it.',
    actor: 'parkagent',
    as: 'the screen offers both, and this walk takes the manual one',
  },
  {
    fill: 'label:Trade code or waybill',
    value: '{{TRADE_CODE}}',
    actor: 'parkagent',
    as: 'type the trade code the seller gave at the counter',
  },
  {
    expectText: 'This is a seller drop-off. Ask the seller for the 4-digit PIN from their trade.',
    actor: 'parkagent',
    as: 'the app recognises it as a parcel this hub is expecting, and asks for the PIN',
  },
  {
    fill: 'label:Seller’s drop-off PIN',
    value: '{{DROPOFF_PIN}}',
    actor: 'parkagent',
    as: 'the PIN the seller read off their own screen',
  },
  { shot: 'U2-log-arrival', actor: 'parkagent' },
  { click: 'button:Confirm arrival', actor: 'parkagent' },
  {
    expectText: 'The arrival is recorded.',
    actor: 'parkagent',
    as: 'and the screen says so only because Komtru answered, not because the tap happened',
  },
  {
    expectText: 'Next, check the seal and take a photo before anyone can collect it.',
    actor: 'parkagent',
  },
  {
    expectText: 'The buyer collects it here.',
    actor: 'parkagent',
    as: 'one hub, both ends: this receipt is also the arrival the buyer is waiting for',
  },
  { shot: 'U2-arrival-recorded', actor: 'parkagent' },

  // The parcel itself and its append-only timeline, reached the way an agent would.
  { click: 'link:Back to the hub dashboard', actor: 'parkagent' },
  {
    expectText: 'In your custody',
    actor: 'parkagent',
    as: 'the parcel has moved out of Arriving and into the hub’s hands',
  },
  {
    expectNoText: 'No parcel is waiting for collection.',
    actor: 'parkagent',
    as: 'so Awaiting pickup is not empty either',
  },
  {
    // By its trade code: a hub that has taken in more than one parcel shows a row for each, and
    // `ParcelRow` prints the code inside the link, so this is the row the agent would tap.
    click: 'a[href^="/parcels/"]:has-text("{{TRADE_CODE}}")',
    actor: 'parkagent',
    as: 'open the parcel',
  },
  { expectText: '{{TRADE_CODE}}', actor: 'parkagent', as: 'the parcel is this run’s trade' },
  { expectText: 'Drop-off PIN', actor: 'parkagent' },
  { expectText: 'Checked', actor: 'parkagent', as: 'the seller’s PIN was spent on the arrival' },
  { expectText: 'Pickup PIN', actor: 'parkagent' },
  {
    expectText: 'Waiting, 3 attempts left',
    actor: 'parkagent',
    as: 'and the buyer’s has not been tried — the screen never shows either number',
  },
  { expectText: 'Custody timeline', actor: 'parkagent' },
  {
    expectText: 'Dropped off and logged in',
    actor: 'parkagent',
    as: 'the arrival is on the record, with the server’s own time',
  },
  {
    expectNoText: 'Nothing has been logged on this parcel yet.',
    actor: 'parkagent',
  },
  { shot: 'U2-parcel-and-custody-timeline', actor: 'parkagent' },
] as Step[]);

/**
 * Getting a funded trade into the buyer's hands: the seller hands it over, the buyer confirms it
 * arrived, and the inspection window opens.
 *
 * Shared, because two walks need the same journey and a second copy of it would drift. F-031 asks
 * for more time once the window is open; F-038 accepts the item and rates the trade. Everything
 * up to the open window is identical, and is asserted here once.
 *
 * `tag` names this run's screenshots and its waybill, so the two records stay distinguishable in
 * `docs/local-check/<feature>/` without the steps differing by anything that is asserted.
 */
/**
 * The defect `handoverAndArrival` has to wait out, carried into the record of every walk that uses
 * it. A step the harness works around silently is a step nobody ever fixes.
 */
const RECEIPT_RACE =
  'Hand Over says the waybill receipt photo is attached before the platform can use it. The upload is ' +
  'finalized with a 202 and a worker finishes it about a second and a half later, but `ShipOrder` flips the ' +
  'box to “Replace the receipt photo” the moment that 202 lands. `checkReceipt` ' +
  '(`trades/services/fulfilment.service.ts`) requires the file to be READY, so a handover confirmed inside ' +
  'that gap is refused 422 — “Not a usable photo upload. Add the receipt photo again.” — and the screen then ' +
  'CLEARS the photo, so a seller who did everything right is looking at an empty upload box and an error ' +
  'blaming their photo. Reproduced on this machine: the first F-038 run failed here at step 118 of 118. It is ' +
  'the same 202-and-a-worker race F-061’s findings record for proof capture, found again on a second screen. ' +
  'The walk now waits six seconds after the upload; the screen should wait for the file instead of the 202.';

const handoverAndArrival = (tag: string): readonly Step[] =>
  Object.freeze([
    // WHICH TRADE. The buyer is still standing on the screen the money landed on, and its URL is
    // the only thing on this laptop that names the trade this run just paid for. Every leftover
    // from an interrupted run wears the same labels — "Ship it", "In transit" — so picking a row
    // by its label is a coin toss that gets worse with every run, and a walk that silently drove
    // last week's trade would still print a pass.
    {
      captureUrl: '/trade/([0-9a-f-]{36})',
      into: 'TRADE_ID',
      as: 'remember which trade this run paid for, so every later screen is about that one',
    },

    // The seller hands the item over (F-028's self-arranged path, chosen on X2 and finished on CWT-S09).
    { go: '/home', actor: 'seller', as: 'the seller opens the app' },
    { click: 'button:Sell', actor: 'seller', as: 'switch to the selling side' },
    { go: '/trades', actor: 'seller', as: 'open the trades they are selling' },
    {
      expectText: 'Ship it',
      actor: 'seller',
      as: 'the funded trade is now waiting on the seller — which is itself proof the money arrived',
    },
    {
      go: '/trade/{{TRADE_ID}}',
      actor: 'seller',
      as: 'open the trade to dispatch — by its id, so it is this run’s and not an earlier one’s',
    },
    {
      expectText: 'Prepare and dispatch',
      actor: 'seller',
      as: 'and the seller is told the buyer’s funds are protected',
    },
    { click: 'link:Ship this order', actor: 'seller' },
    {
      expectText: 'Logistics: ready to ship',
      actor: 'seller',
      as: 'shipping is open because the payment really is held, not because a screen said so',
    },
    { expectNoText: 'Dispatch locked', actor: 'seller' },
    {
      expectText: 'How will you send it?',
      actor: 'seller',
      as: 'the chooser, on a 390px phone — it used to take a 768px window to see this at all',
    },
    {
      click: 'radio:Arrange it myself — you send it and keep the waybill as proof',
      actor: 'seller',
      as: 'this walk is the self-arranged path, so say so rather than being dropped into it',
    },
    {
      click: 'link:Hand over step by step',
      actor: 'seller',
      as: 'X2, which is a mobile web screen and is reachable from a phone again',
    },
    { expectText: 'Hand Over', actor: 'seller' },
    { fill: 'label:Waybill number', value: `LOCALCHECK-${tag}`, actor: 'seller' },
    {
      upload: 'input[type="file"]',
      file: 'staging-check-item-1.png',
      actor: 'seller',
      as: 'the photo of the courier’s receipt the platform requires',
    },
    {
      waitFor: 'text=Replace the receipt photo',
      actor: 'seller',
      as: 'the screen says the photo is attached',
    },
    // …and then wait, because the screen says it sooner than the platform means it. The upload is
    // finalized with a 202 and a worker finishes it about a second and a half later, while
    // `ShipOrder` flips the box to "Replace the receipt photo" as soon as that 202 lands.
    // `checkReceipt` in `fulfilment.service.ts` wants the file READY, so a handover confirmed in
    // the gap is refused 422 — "Not a usable photo upload" — and the screen then CLEARS the photo,
    // leaving a seller who did everything right looking at an empty upload box.
    //
    // This is the same 202-and-a-worker race F-061's findings record for proof capture, found
    // again on a second screen. A person never notices; this harness fills three fields in under a
    // second. It is a real defect in the screen, not in the walk, and it is in the findings below.
    {
      pause: 6_000,
      actor: 'seller',
      as: 'let the upload the platform accepted actually finish (see the findings)',
    },
    // The seller persona's own number. A walk may only type an address or a number the registry
    // knows (`assertSafeRecipient`), and a driver's phone is still a phone somebody could be rung on.
    { fill: 'label:Driver or rider phone', value: '+442079460102', actor: 'seller' },
    { fill: 'label:Vehicle registration plate', value: 'LCK123AA', actor: 'seller' },
    { click: 'label:The courier has collected the parcel', actor: 'seller' },
    { click: 'button:Confirm handover', actor: 'seller' },
    { expectText: 'Handover confirmed', actor: 'seller', as: 'the trade is shipped' },
    { shot: `${tag}-handover-confirmed`, actor: 'seller' },

    // The buyer receives it, which is what starts the inspection window.
    { go: '/trades', as: 'the buyer opens their trades' },
    { expectText: 'In transit', as: 'the platform tells the buyer the item has been dispatched' },
    { go: '/trade/{{TRADE_ID}}', as: 'open the shipped trade — this run’s, by id' },
    { expectText: 'Your item is in transit' },
    { expectText: 'Confirm only once the item is in your hands.', as: 'and what confirming means' },
    { click: 'button:Confirm you have it', as: 'the buyer says it arrived' },
    { expectText: 'Inspect the item', as: 'which opened the inspection window (INSPECTION)' },
    {
      expectText: 'You can accept the item, report an issue or ask for more time.',
      as: 'and the three things the buyer may now do',
    },
    { shot: `${tag}-inspection-open` },
  ] as Step[]);

/**
 * IE-03, from the funded trade onwards: ship it, receive it, and ask for more time to inspect it.
 *
 * Everything here is downstream of a payment, which is why the feature has sat unproved: there has
 * never been a funded trade for the harness to inspect. The steps are stated as a continuation and
 * the walk below hands them the whole of F-024 first, so the trade this inspects is one this run
 * paid for — not a row found lying about.
 *
 * The LIST is still asserted by what the platform says the trade is asking of this person
 * (`attentionFor` in `trades/domain/tradeList.ts`, drawn by `describeTrade`): "Ship it", "Inspect
 * it", "Extension request". That assertion is the point — it is how the platform tells someone
 * their turn has come. But the trade is then OPENED by the id `handoverAndArrival` captured, not
 * by clicking the row, because every leftover from an interrupted run wears those same labels and
 * a laptop accumulates them. Asserting the label and following the id are different claims, and
 * the walk now makes both instead of resting the second on the first.
 */
const IE_03: readonly Step[] = Object.freeze([
  ...handoverAndArrival('IE-03'),

  // IE-03 proper (BEI1).
  { click: 'link:Inspect & confirm' },
  { expectText: 'Inspect & Confirm' },
  { expectText: 'Inspection ends', as: 'the window the extension is about has a deadline' },
  { click: 'button:Ask for more time' },
  { expectText: 'The standard window is', as: 'the sheet states the window before it offers to change it' },
  {
    expectText: 'You can ask once, and the seller has to agree, since it holds their funds longer too.',
    as: 'and says plainly that this is not the buyer’s to decide',
  },
  { expectText: 'Your funds stay protected either way.' },
  { expectText: 'How much more time?' },
  { click: 'radio:12 hours more', as: 'ask for the smallest extension the platform offers' },
  {
    fill: 'label:Why do you need more time? (optional)',
    value: 'Local check: comparing the item against the agreed photos.',
  },
  { shot: 'IE-03-ask-for-more-time' },
  { click: 'button:Send request' },
  { expectText: 'More inspection time was asked for', as: 'IE-03 — the request is recorded' },
  {
    expectText: 'You asked the seller for more time. The window stays as it is until they answer.',
    as: 'and the platform does not pretend the window has already moved',
  },
  { expectNoText: 'We couldn’t send the request. Try again.' },
  { shot: 'IE-03-extension-pending' },

  // BEI2 — the other half of IE-03: a request nobody can answer is not an extension.
  { go: '/trades', actor: 'seller', as: 'the seller’s trades again' },
  {
    expectText: 'Extension request',
    actor: 'seller',
    as: 'the platform tells the seller their answer is needed',
  },
  { go: '/trade/{{TRADE_ID}}', actor: 'seller', as: 'open it — this run’s trade, by id' },
  {
    expectText: 'The buyer asked for more inspection time. Your answer is needed.',
    actor: 'seller',
  },
  { click: 'link:Answer the request', actor: 'seller' },
  { expectText: 'The buyer wants more time', actor: 'seller' },
  { expectText: 'Original window', actor: 'seller', as: 'beside the window it would change' },
  { expectText: 'Requested window', actor: 'seller' },
  {
    expectText: 'Local check: comparing the item against the agreed photos.',
    actor: 'seller',
    as: 'the buyer’s reason reached the seller',
  },
  {
    expectText: 'Your funds stay just as protected either way.',
    actor: 'seller',
    as: 'and the seller is told what the decision does and does not change',
  },
  { shot: 'IE-03-seller-decides', actor: 'seller' },
  { click: 'radio:Approve extension', actor: 'seller' },
  { click: 'button:Record decision', actor: 'seller' },
  {
    expectText: 'You agreed to more inspection time. The window is extended.',
    actor: 'seller',
    as: 'the seller’s half is recorded',
  },
  { shot: 'IE-03-extension-agreed-seller', actor: 'seller' },

  // And the buyer is told, on the screen they asked from.
  { go: '/trades' },
  { expectText: 'Inspect it', as: 'the trade is still the buyer’s to inspect' },
  { go: '/trade/{{TRADE_ID}}', as: 'open it — this run’s trade, by id' },
  { click: 'link:Inspect & confirm' },
  { expectText: 'More time was agreed', as: 'IE-03 end to end' },
  {
    expectText: 'The seller agreed, so your inspection window is longer. The new end time is above.',
  },
  { expectText: ', extended', as: 'and the window itself now says so' },
  { expectNoText: 'Ask for more time', as: 'the ask is spent — it can be made once' },
  { shot: 'IE-03-extension-agreed-buyer' },
] as Step[]);

/**
 * F-031's IE-03, with the whole of F-024 in front of it.
 *
 * This REPLACES the staging F-031 walk rather than extending it, and the two records are different
 * claims: `docs/staging-check/F-031/` proves WD-01 and the trade extras on the deployment, and
 * cannot prove IE-03 because nothing there can be funded; this one proves IE-03 and says nothing
 * about WD-01. Neither is the feature on its own.
 */
const inspectionExtensionLocally = (stagingWalks: Readonly<Record<string, Walk>>): Walk => {
  const fund = fundEscrowLocally(stagingWalks);
  return {
    feature: 'F-031',
    title: 'Lifecycle exceptions: the inspection extension (IE-03)',
    target: 'app',
    persona: 'buyer',
    alsoAs: ['seller'],
    proves:
      'The half of F-031 that no deployed run can reach: a buyer who has really paid can ask for more time to ' +
      'inspect, and the seller can grant it. The walk funds a trade (the whole of F-024), the seller hands it ' +
      'over with a waybill, a receipt photo, a driver and a plate, the buyer confirms it arrived — which is what ' +
      'opens the inspection window — and then asks for 12 hours more on Inspect & Confirm. The platform records ' +
      'the ask without moving the deadline, tells the buyer the window stays as it is until the seller answers, ' +
      'puts the request in front of the seller with the original window, the requested window and the buyer’s ' +
      'reason, and once the seller approves it the buyer’s window reads as extended and the ask is spent. ' +
      'This walk does NOT prove WD-01, SP-M20 to SP-M22 or SP-M24 — those are the staging walk’s, and its ' +
      'record is the one that speaks for them.',
    sideEffects: [
      ...fund.sideEffects,
      'Writes: the trade is carried past funding into SHIPPED and then INSPECTION, with a waybill, a receipt ' +
        'photo and an inspection extension against it. None of it can be undone through any screen, and the ' +
        'trade is left in INSPECTION with the money still held — deliberately, because releasing it would pay ' +
        'the seller and this walk is not about that.',
      'Local only: the trade, the shipment and the extension are rows in this laptop’s Postgres.',
    ],
    status: 'implemented',
    steps: [...fund.steps, ...IE_03],
    findings: [RECEIPT_RACE],
  };
};

/**
 * The Park hub the F-060 walk applies for, named once so the applicant, the console and the hub list
 * are all talking about the same terminal.
 *
 * Deliberately NOT in Aba. The one seeded hub (`H-LOC-13D`) is Aba's, and Aba is the only city Park
 * covers locally, which is what F-061 and F-062 route their trade through. A second hub in the same
 * city would make "which hub did the buyer pick?" a coin toss in those walks for no gain here, so
 * this one is registered in Ikeja — a different active city in the platform's own catalogue.
 */
const APPLIED_HUB = Object.freeze({
  operator: 'Local Check Motors',
  branch: 'Local Check Terminal',
  address: '3 Local Check Way',
  state: 'Lagos',
  city: 'Ikeja',
});

/**
 * F-060's unproven half: a submitted application, a staff decision, and a live hub.
 *
 * The staging record (`docs/staging-check/F-060/result.md`, 61/61) proves PH1–PH5 on the deployment
 * and stops at "Submit for review" on purpose. Everything from the press onwards was unreachable
 * there for three separate reasons, and a local stack answers all three honestly rather than by
 * switching anything off:
 *
 *  - **Submit wedges the applicant.** There is no applicant route that withdraws an application, so
 *    one press on staging would have left the persona locked out of PH1–PH5 for every later deploy
 *    with no staff persona able to undo it. That is still true here, and it is the reason this walk
 *    is NOT re-runnable against the same database — see `sideEffects`.
 *  - **No staging persona may read the queue.** `park.view` and `park.manage` are held by
 *    SUPER_ADMIN, OPERATIONS_ADMIN and PARK_OPERATIONS only. The local seeder grants `trustops`
 *    PARK_OPERATIONS (`localStaffRoles`), which is the narrowest of the three.
 *  - **Activation is refused below level 2.** `unresolvedChecks` pushes an `IDENTITY` check while
 *    the applicant's `verification_level` is under IDENTITY_VERIFIED, and the staging provisioner
 *    pins every persona at CONTACT_VERIFIED. The applicant here is `merchant`, whom the platform
 *    itself raised to level 2 against the FAKE KYC adapter — so the check is SATISFIED, not removed,
 *    and the evidence matrix says "Identity verified (level 2)" in the platform's own words.
 *
 * `buyer` is deliberately not the applicant, even though the staging walk uses it: the buyer is
 * contact-verified here too, so approving it would need the identity gate waved away.
 */
const parkHubApprovedLocally = (): Walk => ({
  feature: 'F-060',
  title: 'Apply to run a Park hub and have it approved',
  target: 'app',
  persona: 'merchant',
  alsoAs: ['trustops'],
  proves:
    'The half of F-060 no deployed run can reach: an application that is SENT, decided by a person, and turned ' +
    'into a live hub. An identity-verified applicant registers the terminal (PH1), attaches a government ID ' +
    '(PH2) and the proof of park authorization the platform refuses a submit without (PH3), accepts hub terms ' +
    'that collect no bank detail at all (PH4), reads the whole application back on PH5 and presses "Submit for ' +
    'review"; PH6 says it is with TrustOps and PA7 agrees. On the console a TrustOps reviewer holding ' +
    'PARK_OPERATIONS finds it in the Park network applications queue (OP-07), opens it (OP-08), reads the ' +
    "evidence matrix — which says the applicant's identity IS verified, because the platform itself raised " +
    'them to level 2 — takes the application, opens the authorization document and confirms it by hand, and ' +
    'only then may approve: the platform refuses an approval while any check is open and names the one that ' +
    'is. Approving creates the hub, and TO-PA3 is the hub appearing on All hubs as ACTIVE and OPEN with the ' +
    'applicant as its PRIMARY_AGENT holding receive, inspect, release and add-staff, an ACTIVATED entry in its ' +
    'log, and a re-verification date. The applicant\'s own PA7 then reads "Your hub is live".',
  sideEffects: [
    'Writes: one Park hub application on the merchant persona, carried all the way to APPROVED, with two ' +
      'private placeholder documents (tools/staging-check/fixtures/staging-check-document.png) on it.',
    'Writes: a LIVE PARK HUB — ACTIVE and OPEN in Ikeja, Lagos — with the merchant persona as its primary ' +
      'agent on the Komtru Park logistics company, plus the hub log, the Trust Trail entries and the staff ' +
      'audit rows the approval makes. None of it can be undone through any screen.',
    'NOT RE-RUNNABLE against the same database. An approved application cannot be withdrawn, re-opened or ' +
      'replaced by its applicant — PH1 to PH5 answer "This application can\'t be edited right now" and the ' +
      'Account row becomes "Active" pointing at the Park app — so a second run fails at the first click. ' +
      "Re-running means a fresh applicant persona or a fresh local database. This is the platform's own " +
      "shape, not the harness's, and it is the same reason the staging walk stops before submit.",
    'The new hub does NOT widen Park coverage: its primary agent is INVITED until their first logistics ' +
      'sign-in, and §7.8 covers a city only through an ACTIVE agent who can receive and an ACTIVE agent who ' +
      'can release. Aba stays the one city Park serves locally, which is what F-061 and F-062 depend on.',
    'Messages: the applicant is told their application was received and then approved. Local only — every ' +
      'address is a persona on a reserved TLD and the mail goes to Mailpit.',
  ],
  status: 'implemented',
  steps: [
    // The way in a person really has (design §7.6), not the URL.
    { go: '/account', as: 'open Account, where the Park Agent row lives' },
    { expectText: 'Park Agent', as: 'the way into the Park network is offered on the account' },
    { expectText: 'Not yet set up', as: 'and this account has never applied' },
    { click: 'a[href="/hub/register"]', as: 'open the hub application' },

    // PH1 — the terminal.
    { expectText: 'Register Hub', as: 'the first of the five steps is on the screen' },
    { expectText: '1 / 5' },
    {
      expectNoText: 'This application can’t be edited right now',
      as: 'the application is still the applicant’s',
    },
    { fill: 'label:Motor park', value: APPLIED_HUB.operator },
    { fill: 'label:Terminal / branch name', value: APPLIED_HUB.branch },
    { fill: 'label:Full address', value: APPLIED_HUB.address },
    { select: 'label:State', option: APPLIED_HUB.state },
    { select: 'label:City', option: APPLIED_HUB.city, as: 'choose a city from the platform’s own catalogue' },
    // The merchant persona's own number: a hub's contact number is a number the platform may ring,
    // so `assertSafeRecipient` must recognise whatever is typed here.
    { fill: 'label:Your phone number', value: '+442079460103' },
    {
      expectText: 'A TrustOps specialist reviews every new hub before it can log its first parcel.',
      as: 'the applicant is told a person decides this',
    },
    { shot: 'PH1-register-hub' },
    { click: 'button:Continue to verification', as: 'save the terminal and go on' },

    // PH2 — identity.
    { expectText: 'Verify Identity', as: 'the hub details were accepted and step 2 opened' },
    { expectText: '2 / 5' },
    { expectNoText: 'Couldn’t save your hub details', as: 'nothing failed on the way here' },
    { fill: 'label:Full name', value: 'Staging Check Merchant' },
    {
      upload: 'section[aria-label="Government-issued ID"] input[type="file"]',
      file: 'staging-check-document.png',
      as: 'attach a government-issued ID',
    },
    {
      expectText: 'Attached. Tap to replace it',
      as: 'the document uploaded and the platform kept it on the application',
    },
    { expectNoText: 'That file didn’t upload', as: 'the upload really succeeded' },
    { click: 'button:Continue to authorization' },

    // PH3 — the gate the platform puts on submit.
    { expectText: 'Prove Authorization', as: 'step 3 opened' },
    { expectText: '3 / 5' },
    {
      upload: 'section[aria-label="Evidence 1"] input[type="file"]',
      file: 'staging-check-document.png',
      as: 'attach the proof of park authorization',
    },
    { expectText: 'Evidence added', as: 'the gate the platform puts on submit is satisfied' },
    { expectText: '1 of 3 added.' },
    { click: 'button:Continue to hub terms' },

    // PH4 — the terms, which collect no money detail at all (design C23).
    { expectText: 'Hub Terms', as: 'step 4 opened' },
    { expectText: 'Never. Komtru does not pay hubs', as: 'the hub is told it is not paid by Komtru' },
    { expectNoText: 'Account number', as: 'no bank detail is asked for anywhere on this screen' },
    {
      click: 'label:I understand the handling fee is collected from the buyer, not paid to me by Komtru.',
      as: 'accept the terms',
    },
    { click: 'button:Continue to review' },

    // PH5 — everything in one place, and this time the walk DOES press it.
    { expectText: '5 / 5', as: 'the last step opened' },
    { expectText: APPLIED_HUB.branch, as: 'the terminal the platform saved is read back' },
    { expectText: `${APPLIED_HUB.address}, ${APPLIED_HUB.city}`, as: 'with the city from the catalogue' },
    { expectText: 'Submitted, pending check', as: 'the identity document is recorded on the application' },
    { expectText: '1 of 3 files', as: 'and so is the authorization evidence' },
    { expectNoText: 'Not added', as: 'not one row of the application is still empty' },
    {
      expectNoText: 'Finish the missing step',
      as: 'so the platform offers to send it rather than ask for more',
    },
    { shot: 'PH5-review' },
    {
      click: 'button:Submit for review',
      as: 'send it to TrustOps — the press the staging walk could not make',
    },

    // PH6 and PA7, now about an application that really has left the applicant's hands.
    { expectText: 'Application submitted', as: 'PH6 — the platform took it' },
    {
      expectText: 'is now under review',
      as: 'and says a specialist decides next',
    },
    {
      expectText: 'Hub Dashboard is locked until approved',
      as: 'and that nothing is unlocked yet',
    },
    { shot: 'PH6-submitted' },
    { go: '/hub/application', as: 'open where the application stands (PA7)' },
    {
      expectText: 'With a specialist',
      as: 'PA7 reports it as sent, where the staging run could only read a draft',
    },
    { expectText: 'In review' },
    { expectText: 'Unlocks automatically after approval', as: 'and the hub is not live yet' },
    { shot: 'PA7-in-review' },

    // OP-07 — the queue, which no deployed persona can open at all.
    { go: '/custody/applications', actor: 'trustops', as: 'the reviewer opens the Park queue' },
    { expectText: 'Park network applications', actor: 'trustops' },
    {
      expectNoText: 'Park applications are not part of your role',
      actor: 'trustops',
      as: 'PARK_OPERATIONS is enough to read it — on staging this is all the console would say',
    },
    {
      expectText: `${APPLIED_HUB.operator} · ${APPLIED_HUB.branch}`,
      actor: 'trustops',
      as: 'the application the applicant just sent is in the queue',
    },
    { expectText: 'Awaiting review', actor: 'trustops', as: 'with the status the platform gave it' },
    {
      expectText: `${APPLIED_HUB.city}, ${APPLIED_HUB.state}`,
      actor: 'trustops',
      as: 'and where the hub is',
    },
    { expectText: 'Applied by the agent', actor: 'trustops', as: 'rather than registered by TrustOps' },
    { shot: 'OP-07-park-queue', actor: 'trustops' },
    { click: 'a[href^="/custody/applications/"]', actor: 'trustops', as: 'open it for review' },

    // OP-08 — the decision screen.
    { expectText: 'Hub application', actor: 'trustops', as: 'OP-08 opened' },
    {
      expectText: 'Approving turns an applicant into a live hub. It is decided by a person, on the evidence.',
      actor: 'trustops',
    },
    {
      expectText: APPLIED_HUB.address,
      actor: 'trustops',
      as: 'the application the applicant filled in is read back',
    },
    { expectText: 'Evidence matrix', actor: 'trustops' },
    {
      expectText: 'Identity verified (level 2)',
      actor: 'trustops',
      as: 'the identity check the staging run would have failed is SATISFIED, in the platform’s own words',
    },
    {
      expectText: '1 file submitted · not yet confirmed',
      actor: 'trustops',
      as: 'and the authorization is present but nobody has vouched for it',
    },
    { expectText: 'No hub at this address', actor: 'trustops', as: 'the duplicate check is clear' },
    { expectText: 'Nobody owns this application yet.', actor: 'trustops' },
    { shot: 'OP-08-review', actor: 'trustops' },
    {
      click: 'button:Take this application',
      actor: 'trustops',
      as: 'take it, which is what lets them decide it',
    },
    {
      expectText: 'Open the proof of authorization and confirm it is genuine and from the park.',
      actor: 'trustops',
      as: 'and the platform asks for a separate, recorded act before it will take an approval',
    },

    // The document is really opened, and the reviewer really says what they checked.
    { click: 'button:View Proof of park authorization', actor: 'trustops', as: 'open the evidence' },
    { waitFor: 'img[alt="Proof of park authorization"]', actor: 'trustops', as: 'the signed file is drawn' },
    { shot: 'OP-08-authorization-evidence', actor: 'trustops' },
    {
      fill: 'label:What you checked',
      value: 'Local check: opened the authorization evidence attached to this application.',
      actor: 'trustops',
    },
    { click: 'button:Confirm proof of authorization', actor: 'trustops' },
    {
      expectText: 'You or a colleague confirmed the proof of authorization',
      actor: 'trustops',
      as: 'the confirmation is recorded against a named person',
    },

    // TO-PA3 — the approval itself.
    { click: 'radio:Approve', actor: 'trustops', as: 'choose to approve' },
    {
      expectText: 'Creates the hub and activates it with this applicant as its primary agent, in one step.',
      actor: 'trustops',
      as: 'the platform says what approving does before it is done',
    },
    {
      expectNoText: 'Cannot approve yet',
      actor: 'trustops',
      as: 'and no check is still open — the identity gate that refuses this on staging is satisfied here',
    },
    {
      fill: 'label:Reason',
      value: 'Local check: identity verified, authorization evidence opened and confirmed, no duplicate hub.',
      actor: 'trustops',
    },
    { fill: 'label:Policy cited', value: 'Design §7.8, Park hub onboarding', actor: 'trustops' },
    { shot: 'TO-PA3-decision', actor: 'trustops' },
    { click: 'button:Record decision', actor: 'trustops', as: 'approve the application' },
    { expectText: 'Decision recorded', actor: 'trustops', as: 'the decision is the platform’s now' },
    {
      expectText:
        'Local check: identity verified, authorization evidence opened and confirmed, no duplicate hub.',
      actor: 'trustops',
      as: 'with the reviewer’s own reason against it',
    },
    { shot: 'TO-PA3-approved', actor: 'trustops' },

    // The hub itself, which is the thing the feature is for.
    { go: '/hubs', actor: 'trustops', as: 'open All hubs' },
    { expectText: 'All hubs', actor: 'trustops' },
    {
      expectNoText: 'No hub has been approved yet.',
      actor: 'trustops',
      as: 'the network is not empty',
    },
    { fill: 'label:Search', value: APPLIED_HUB.branch, actor: 'trustops', as: 'find the hub just created' },
    { expectText: APPLIED_HUB.branch, actor: 'trustops', as: 'the approval really made a hub' },
    { expectText: 'Active', actor: 'trustops', as: 'and it is live' },
    { expectText: 'Open', actor: 'trustops', as: 'and taking parcels' },
    { shot: 'TO-PA3-all-hubs', actor: 'trustops' },
    { click: 'a[href^="/hubs/"]', actor: 'trustops', as: 'open the new hub' },
    {
      expectText: APPLIED_HUB.operator,
      actor: 'trustops',
      as: 'the hub carries the terminal the applicant registered',
    },
    { expectText: APPLIED_HUB.address, actor: 'trustops' },
    { expectText: 'Re-verify by', actor: 'trustops', as: 'with the re-verification date activation set' },
    { expectText: 'PRIMARY_AGENT', actor: 'trustops', as: 'and the applicant is its primary agent' },
    {
      expectText: 'Can: receive parcels, inspect, release, add staff',
      actor: 'trustops',
      as: 'holding the four duties activation grants',
    },
    { expectText: 'Activated', actor: 'trustops', as: 'and the hub log records who did it and why' },
    { shot: 'TO-PA3-hub', actor: 'trustops' },

    // And the applicant is told, on the screen they submitted from.
    { go: '/hub/application', as: 'the applicant looks again' },
    { expectText: 'Approved', as: 'PA7 says the decision went their way' },
    { expectText: 'Your hub is live', as: 'and the hub is activated' },
    { expectText: 'Open the Park Agent app', as: 'with the way into it' },
    { expectNoText: 'Unlocks automatically after approval', as: 'nothing is waiting on anybody now' },
    { shot: 'PA7-approved' },
  ],
  findings: [],
});

/** What both Park walks leave behind, said once. */
const parkSideEffects = (fund: Walk, tail: readonly string[]): readonly string[] => [
  ...fund.sideEffects,
  'Writes: a second delivery address on the buyer and a second ships-from address on the seller, both in ' +
    'Aba — Park is offered only when both cities are served, and the personas’ standing addresses are the ' +
    'Lagos ones F-024 made. An address is never deleted (a trade snapshots it), so every run leaves one more.',
  'Writes: a Park parcel against the funded trade, with a drop-off PIN and a pickup PIN, and the custody ' +
    'events the hub logs on it. None of it can be undone through any screen.',
  ...tail,
];

/**
 * F-061, the whole way to a parcel this hub is holding — and then freezes.
 *
 * The seal is logged DAMAGED on purpose, and it is the half of F-061 that cannot be had any other
 * way: U6 exists only when the server puts the parcel on hold, the screen is drawn from the server's
 * answer and never from what the agent tapped, and a parcel that is frozen can never be released.
 * So one parcel cannot show both U6 and the ordinary "ready for pickup" ending, and this walk takes
 * the one that is otherwise unreachable. The intact path, the inspection that passes and the parcel
 * that becomes collectable, is F-062's walk, which funds a trade of its own.
 */
const parkCustodyLocally = (stagingWalks: Readonly<Record<string, Walk>>): Walk => {
  // The certified merchant sells, for the reason `SELLING` records: the registry's `seller` is not
  // a merchant and cannot put two Park trades through one day's ₦2,000,000 allowance — and the
  // allowance is shared with every other walk that sells, so the ordinary seller runs out first.
  const selling = SELLING.merchant;
  const fund = fundInAbaLocally(stagingWalks, selling);
  return {
    feature: 'F-061',
    title: 'Log an arrival, inspect and hold an item in custody',
    target: 'app',
    persona: 'buyer',
    alsoAs: [selling.actor, 'parkagent'],
    proves:
      'A Park agent takes a real parcel into custody and freezes it. The walk makes the parcel the only way one ' +
      'can be made: it funds a trade (the whole of F-024, both addresses in Aba so §7.8 serves it), and the ' +
      'seller sends it through a Park hub on X2 and is given a drop-off PIN. Then, as the agent at :3004 — ' +
      'U1, the hub dashboard, naming the hub and its code on every screen and listing the parcel under Arriving ' +
      'as "Expecting drop-off"; U2, the arrival, logged by TYPING the trade code (the camera fallback a browser ' +
      'can drive) and the seller’s own PIN, which the server validates before anything moves; the parcel screen ' +
      'with its PIN states and the append-only custody timeline; and U3, the inspection, with a photo really ' +
      'uploaded through the custody evidence route and a DAMAGED seal. The server answers with a hold, so U6 is ' +
      'drawn — "Damage logged", the parcel locked at the hub, escrow protected either way — the dashboard files ' +
      'it under Exceptions, and the BUYER is told on their own delivery screen that the parcel is on hold while ' +
      'Komtru looks into it. Every one of those states is the server’s: the app counts nothing and decides ' +
      'nothing.',
    sideEffects: parkSideEffects(fund, [
      'Writes: a custody photo on the parcel, through the real park evidence route — and the file itself ' +
        'leaves this laptop: media goes to a live Cloudinary trade-asset account, not to local disk (see ' +
        'the findings).',
      'Leaves the parcel FROZEN (EXCEPTION) and the trade on a PARK_EXCEPTION hold, with a custody case open ' +
        'for TrustOps. That is the state this walk exists to prove and it is deliberate; the trade cannot be ' +
        'released, cancelled or completed afterwards from any consumer screen.',
      'Local only — with one exception: every row is in this laptop’s Postgres and every email is in ' +
        'Mailpit, but every uploaded photo is in a real Cloudinary account.',
    ]),
    status: 'implemented',
    steps: [
      ...fund.steps,
      ...shipViaPark(selling),
      ...LOG_ARRIVAL,

      // U3, and the hold it produces.
      { click: 'link:Inspect this parcel', actor: 'parkagent', as: 'start the inspection (U3)' },
      { expectText: 'Package seal condition', actor: 'parkagent' },
      { expectText: 'Intact — no visible tampering', actor: 'parkagent', as: 'the three seal states' },
      { expectText: 'Damaged — dented or torn packaging', actor: 'parkagent' },
      { expectText: 'Tampered — resealed or opened', actor: 'parkagent' },
      {
        click: 'radio:Damaged — dented or torn packaging',
        actor: 'parkagent',
        as: 'the box is dented, so the agent says so',
      },
      {
        expectText: 'Damaged or tampered parcels are put on hold for TrustOps. Don’t release this one.',
        actor: 'parkagent',
        as: 'and is warned what that will mean before saving it',
      },
      { expectText: 'Photo of parcel on arrival', actor: 'parkagent' },
      {
        upload: 'input[type="file"]',
        file: 'staging-check-item-1.png',
        actor: 'parkagent',
        as: 'the timestamped baseline photo, through the real custody evidence route',
      },
      {
        expectText: 'Retake photo',
        actor: 'parkagent',
        as: 'the upload finished and the platform confirmed the file',
      },
      { expectNoText: 'Photo not uploaded', actor: 'parkagent' },
      {
        fill: 'label:Note (optional)',
        value: 'Local check: one corner of the box is crushed.',
        actor: 'parkagent',
      },
      { shot: 'U3-inspection', actor: 'parkagent' },
      { click: 'button:Save inspection', actor: 'parkagent' },
      {
        expectText: 'Damage logged',
        actor: 'parkagent',
        as: 'U6 — and it is the SERVER that put the parcel on hold, not the tap',
      },
      {
        expectText: 'is on hold — neither released to the buyer nor returned to the seller until TrustOps',
        actor: 'parkagent',
      },
      {
        expectText: 'This parcel is now locked at your hub',
        actor: 'parkagent',
        as: 'with the instruction that matters at a counter',
      },
      {
        expectText: 'until you see it marked “Cleared for pickup” here',
        actor: 'parkagent',
      },
      { expectText: 'Stays protected either way', actor: 'parkagent', as: 'and what happens to the money' },
      { shot: 'U6-damage-logged', actor: 'parkagent' },
      { click: 'link:Back to Hub Dashboard', actor: 'parkagent' },
      { expectText: 'On hold', actor: 'parkagent', as: 'the dashboard files it under Exceptions' },
      { expectNoText: 'No parcel is on hold.', actor: 'parkagent' },
      { shot: 'U1-exceptions', actor: 'parkagent' },

      // And the trade behind it. A hold nobody is told about is not a hold.
      { go: '/trade/{{TRADE_ID}}', as: 'the buyer opens the trade whose parcel is frozen' },
      { click: 'link:Actions', as: 'what can be done with it now' },
      { expectText: 'Track delivery', as: 'the trade really did ship, on the agent’s receipt' },
      { click: 'a[href$="/track"]', as: 'follow the parcel' },
      { expectText: 'Custody timeline' },
      { click: 'link:Delivery details' },
      { expectText: 'Collect from', as: 'AB2 — the buyer collects this one from a hub' },
      { expectText: 'Local Check Motor Park', as: 'named, with its address and its code' },
      { expectText: 'H-LOC-13D' },
      {
        expectText: 'On hold while Komtru looks into it',
        as: 'and the buyer is told their parcel is frozen, in their own words',
      },
      { shot: 'AB2-parcel-on-hold' },
    ],
    findings: [
      'DEFECT — the app’s own by-code route answers 500. `/trades/<code>` is where `/scan` pushes (SP-M20, ' +
        'F-031) and where every shared Trade Code link lands, and it throws before it renders: ' +
        '“Attempted to call typedCode() from the server but typedCode is on the client”, from ' +
        '`app/(app)/trades/[code]/page.tsx:23` — the page is a server component and `typedCode` is exported ' +
        'from `TradeByCode.tsx`, which carries `use client`. Driven on 2026-12-05: ' +
        '`GET /trades/KMT-3488965-NG 500 in 3353ms`, digest 3389097262, and the browser showed “This page ' +
        'didn’t load”. Nothing in these walks depends on it any more — they carry the trade’s id instead — ' +
        'but a buyer who scans a code, or taps a link a seller shared, gets an error screen.',
      'DEFECT — a seller can lose the race against the platform’s own upload. `POST /v1/files/:id/finalize` ' +
        'answers 202 and the worker finishes about a second and a half later; `ProofCapture` returns as soon ' +
        'as the 202 lands, the screen says “3 of 3”, and `POST /v1/trades/:id/counter` then refuses the send ' +
        'with 422 “Some proof files cannot be used — Proof must be your own finished uploads, not used ' +
        'anywhere else.” Measured on 2026-12-05: upload-url 11:43:53.43, finalize 202 at 11:43:54.63, counter ' +
        '422 at 11:43:55.78, and the third file’s `finalized_at` 11:43:56.08 — it lost by 0.3s. Four runs in a ' +
        'row. A person filling in a delivery address takes longer than that, so this is a fast-client defect ' +
        'rather than one a hand test will find, and the sentence it shows blames the seller for the ' +
        'platform’s own queue. The walk waits six seconds there; the wait is recorded in the steps and hides ' +
        'nothing.',
      'The staging F-024 walk proves CT-S2’s send with a NEGATIVE alone — “We couldn’t send that” is absent — ' +
        'and that negative is satisfied by a button still reading “Sending…”. That is how the 422 above went ' +
        'unnoticed: the walk passed the send and failed twenty steps later on the buyer’s screen, which is ' +
        'the wrong place to look. The local walk adds two positives after it — the seller lands on “Request ' +
        'sent”, and the Trade Code on that screen is this run’s, which is also the only proof the seller ' +
        'filled in the right trade.',
      'GAP, now FIXED (2026-12-08) — on a phone a seller could not send through a Park hub at all, and this ' +
        'walk used to widen the window to 834px to get past it. `shipHref` returns `/trade/:id/dispatch`, and ' +
        '`DispatchRoute` drew the phone\u2019s own dispatch step below 768px and the ship workspace above it, ' +
        'so the Park branch — which lives only in the workspace — was unreachable on the width this app is ' +
        'drawn for. The chooser itself was never gated: `/trade/:id/ship` drew it fine at 390px and nothing ' +
        'linked there. `DispatchRoute` now renders the ship screen at every width, and this walk runs at ' +
        '390px throughout, which is the only version of it that says anything about a real seller.',
      'NARROWING (already known, confirmed) — X2 sends only a destination hub, so a Park trade is a one-hub ' +
        'journey: the parcel is logged in at the SOURCE hub and stays `AT_SOURCE_HUB` until it is released. ' +
        '`PARCEL_WORDS` in `delivery/Pickup.tsx` has an `AT_DESTINATION_HUB` line — “At the collection hub, ' +
        'ready for you” — that no app-driven trade can reach, and F-061’s destination-receipt leg is ' +
        'unreachable from the app for the same reason. What the buyer actually reads is “In the hub’s ' +
        'custody”, which is what these walks assert.',
      'A local check is not as local as the phrase suggests: FILE UPLOADS leave the machine. ' +
        '`files.storage_accounts` holds five live Cloudinary accounts and development uses them, so every ' +
        'proof photo and every custody photo in these walks is in a real Cloudinary trade-asset pool, signed ' +
        'with the credentials in `apps/backend-api/.env`. It is also the one dependency in these walks that ' +
        'is not on this laptop, and it duly failed twice on 2026-12-05: three `upload-url` tickets came back ' +
        '201, the PUTs to Cloudinary never completed, the rows stayed `upload_state = PENDING`, and the walk ' +
        'reported the symptom the screen showed — the photo count never reaching “3 of 3”. A re-run passed ' +
        'with nothing changed. Worth knowing before a local-check failure is read as a defect.',
      'NOT A DEFECT, worth knowing — F-082’s own fixture takes the registry seller out of service for the ' +
        'rest of the day. `pnpm local-check:sell-day` fills that seller’s ₦2,000,000 day with real trades on ' +
        'purpose and deliberately does not cancel them, so every later walk that needs the SAME seller to ' +
        'sell is refused with “Without merchant status you can sell up to ₦2,000,000 a day, and you have ₦0 ' +
        'left today.” It bit here on 2026-12-05, and `sellingTodayMinor` counts a Lagos day, so a sell-day ' +
        'run after 23:00 UTC spends tomorrow’s allowance. Both Park walks therefore buy from the `merchant` ' +
        'persona, whose MERCHANT capability is ACTIVE and uncapped. Note what that rests on: LOCAL.md records ' +
        'that capability as WRITTEN, not decided — so these records prove the Park custody chain and say ' +
        'nothing whatever about a merchant’s exemption from the limit, which is F-082’s to prove.',
      'NOT PROVEN by this run: the destination-hub leg (a parcel received at a second hub), because X2 cannot ' +
        'make one; anything TrustOps does with the custody case the hold opens, which is a console journey ' +
        'and not this walk’s; and that a frozen parcel refuses a release, which would need the release screen ' +
        'to be driven against it.',
    ],
  };
};

/**
 * F-062: the parcel is cleared, the buyer comes for it, and the PIN is what releases it.
 *
 * A trade of its own, for the reason F-061's walk records: a frozen parcel can never be released, so
 * the two endings cannot be had from one parcel. This one inspects INTACT, which is also where the
 * ordinary U3 ending — "Inspection saved … ready for pickup" — is proved.
 */
const parkHandoverLocally = (stagingWalks: Readonly<Record<string, Walk>>): Walk => {
  // The same merchant as F-061's walk, and for the same reason (`SELLING`).
  const selling = SELLING.merchant;
  const fund = fundInAbaLocally(stagingWalks, selling);
  return {
    feature: 'F-062',
    title: 'Safe handover at the hub',
    target: 'app',
    persona: 'buyer',
    alsoAs: [selling.actor, 'parkagent'],
    proves:
      'The PIN is the only thing that gets a parcel out of a Park hub, and a wrong one costs an attempt. The ' +
      'walk funds a trade — bought, like F-061’s, from the certified merchant, because a non-merchant cannot ' +
      'put this much through one day under the ₦2,000,000 sell limit — sends it through the hub and logs it ' +
      'in as F-061’s does, then inspects it ' +
      'INTACT — which is the ordinary U3 ending, "ready for pickup". The buyer opens their own delivery screen ' +
      '(AB2), is shown their pickup PIN and told never to give it over the phone, and the agent is offered the ' +
      'handover. On U4 a WRONG PIN releases nothing: the parcel stays held, the warning is the server’s 422 and ' +
      'the attempts left are the server’s own count — "Two more attempts before this gets flagged for TrustOps ' +
      'review", then "One more attempt" — because the app never counts. The buyer’s real PIN then releases it: ' +
      '"Handed over", the cash handling fee named as cash and recorded nowhere (C23), the parcel in the ' +
      'handover log, and the trade moved on to the buyer’s inspection window by the release alone.',
    sideEffects: parkSideEffects(fund, [
      'Writes: a custody photo — to a live Cloudinary account, not to this laptop (see the findings) — and ' +
        'two failed PIN attempts and a release on the parcel. The failed attempts are permanent on its ' +
        'timeline, which is the point of them.',
      'Leaves the trade in INSPECTION with the money still held: the release is a delivery signal, and ' +
        'accepting the item would pay the seller, which this walk is not about.',
      'Local only — with one exception: every row is in this laptop’s Postgres and every email is in ' +
        'Mailpit, but every uploaded photo is in a real Cloudinary account.',
    ]),
    status: 'implemented',
    steps: [
      ...fund.steps,
      ...shipViaPark(selling),
      ...LOG_ARRIVAL,

      // U3, the ordinary ending.
      { click: 'link:Inspect this parcel', actor: 'parkagent', as: 'inspect it (U3)' },
      { expectText: 'Package seal condition', actor: 'parkagent' },
      {
        expectText: 'This photo becomes part of the Trust Trail',
        actor: 'parkagent',
        as: 'and the agent is told what the photo is for',
      },
      {
        upload: 'input[type="file"]',
        file: 'staging-check-item-2.png',
        actor: 'parkagent',
        as: 'the baseline photo, through the real custody evidence route',
      },
      { expectText: 'Retake photo', actor: 'parkagent', as: 'the platform confirmed the file' },
      { expectNoText: 'Photo not uploaded', actor: 'parkagent' },
      { shot: 'U3-inspection-intact', actor: 'parkagent' },
      { click: 'button:Save inspection', actor: 'parkagent', as: 'save it with the seal intact' },
      { expectText: 'Inspection saved', actor: 'parkagent' },
      {
        expectText: 'is logged as intact, with your photo. It is ready for pickup.',
        actor: 'parkagent',
        as: 'the parcel may now be collected',
      },
      { expectNoText: 'Damage logged', actor: 'parkagent', as: 'and nothing was put on hold' },
      { shot: 'U3-ready-for-pickup', actor: 'parkagent' },

      // AB2 — the buyer's own PIN, which is the only thing that will open it.
      { go: '/trade/{{TRADE_ID}}', as: 'the buyer opens their trade' },
      { click: 'link:Actions' },
      { click: 'a[href$="/track"]', as: 'follow the parcel' },
      { click: 'link:Delivery details' },
      { expectText: 'Collect from', as: 'AB2' },
      {
        expectText: 'it is the only thing that unlocks your parcel',
        as: 'and the buyer is told what the PIN is for',
      },
      { expectText: 'Your pickup PIN' },
      {
        expectText: 'Only share this in person, at the hub',
        as: 'and warned where not to give it',
      },
      {
        // `PARCEL_WORDS` in `delivery/Pickup.tsx` keys off the parcel's own status, and a one-hub
        // journey never leaves AT_SOURCE_HUB — "At the collection hub, ready for you" belongs to
        // AT_DESTINATION_HUB, which X2 cannot produce (see the findings). This is the sentence the
        // buyer of a Park trade actually reads.
        expectText: 'In the hub’s custody',
        as: 'the parcel is at the hub, in the buyer’s own words',
      },
      {
        expectText: 'Bring your PIN and collect it at any time the hub is open.',
        as: 'and the inspection cleared it, so they are told to come for it',
      },
      {
        capture: 'div:text-is("Your pickup PIN") + div',
        into: 'PICKUP_PIN',
        as: 'the buyer reads their PIN, to give the agent at the counter',
      },
      { shot: 'AB2-pickup-pin' },

      // U4 — and first, U5, because a wrong PIN is the state that matters.
      { go: '/', actor: 'parkagent', as: 'the agent, back at the dashboard' },
      { expectText: 'Awaiting pickup', actor: 'parkagent' },
      {
        click: 'a[href^="/parcels/"]:has-text("{{TRADE_CODE}}")',
        actor: 'parkagent',
        as: 'open the parcel the buyer has come for',
      },
      { expectText: '{{TRADE_CODE}}', actor: 'parkagent' },
      { click: 'link:Hand over to the buyer', actor: 'parkagent' },
      { expectText: 'Ask the buyer for their pickup PIN', actor: 'parkagent', as: 'U4' },
      {
        expectText: 'Never release a parcel without this PIN matching',
        as: 'the rule the whole screen is for',
        actor: 'parkagent',
      },
      { shot: 'U4-handover', actor: 'parkagent' },
      {
        fill: 'label:Ask the buyer for their pickup PIN',
        value: '0000',
        actor: 'parkagent',
        as: 'the person at the counter gives a PIN that is not the buyer’s',
      },
      { click: 'button:Validate & release parcel', actor: 'parkagent' },
      {
        expectText: 'PIN doesn’t match — parcel stays held',
        actor: 'parkagent',
        as: 'U5 — and nothing was released',
      },
      {
        expectText: 'Nothing releases on a wrong PIN. Ask the person to check their Active Trade screen',
        actor: 'parkagent',
      },
      {
        expectText: 'Two more attempts before this gets flagged for TrustOps review',
        actor: 'parkagent',
        as: 'the count is the server’s own 422, not the app’s arithmetic',
      },
      { shot: 'U5-wrong-pin', actor: 'parkagent' },
      { click: 'button:Try again', actor: 'parkagent' },
      {
        fill: 'label:Ask the buyer for their pickup PIN',
        value: '1111',
        actor: 'parkagent',
        as: 'and a second wrong one',
      },
      { click: 'button:Validate & release parcel', actor: 'parkagent' },
      {
        expectText: 'One more attempt before this gets flagged for TrustOps review',
        actor: 'parkagent',
        as: 'the server counted the second attempt down, and the app only repeated it',
      },
      { shot: 'U5-last-attempt', actor: 'parkagent' },

      // The real one.
      { click: 'button:Try again', actor: 'parkagent' },
      {
        fill: 'label:Ask the buyer for their pickup PIN',
        value: '{{PICKUP_PIN}}',
        actor: 'parkagent',
        as: 'the buyer reads out their own PIN',
      },
      { click: 'button:Validate & release parcel', actor: 'parkagent' },
      { expectText: 'Handed over', actor: 'parkagent', as: 'the server released it' },
      {
        expectText: 'The PIN matched, and Komtru has recorded the handover against your hub.',
        actor: 'parkagent',
      },
      {
        expectText: 'Collect the cash handling fee now',
        actor: 'parkagent',
        as: 'and the fee is cash between the buyer and the agent',
      },
      {
        expectText: 'Komtru records nothing about it',
        actor: 'parkagent',
        as: 'with no amount anywhere on the screen (C23)',
      },
      { shot: 'U4-handed-over', actor: 'parkagent' },
      { click: 'link:Back to Hub Dashboard', actor: 'parkagent' },
      { expectText: 'Handed over', actor: 'parkagent', as: 'and it is in the handover log' },
      { expectNoText: 'No parcel has been handed over yet.', actor: 'parkagent' },
      { shot: 'U1-handover-log', actor: 'parkagent' },

      // The trade moved on, on the release alone.
      { go: '/trades', as: 'the buyer’s trades again' },
      {
        expectText: 'Inspect it',
        as: 'the handover started the inspection window — nobody confirmed a delivery by hand',
      },
      { go: '/trade/{{TRADE_ID}}' },
      { expectText: 'Inspect the item', as: 'the trade is in INSPECTION' },
      {
        expectText: 'You can accept the item, report an issue or ask for more time.',
        as: 'and the buyer has the three things F-031 is about',
      },
      { shot: 'AB2-trade-in-inspection' },
    ],
    findings: [
      'DEFECT — the app’s own by-code route answers 500. `/trades/<code>` is where `/scan` pushes (SP-M20, ' +
        'F-031) and where every shared Trade Code link lands, and it throws before it renders: ' +
        '“Attempted to call typedCode() from the server but typedCode is on the client”, from ' +
        '`app/(app)/trades/[code]/page.tsx:23` — the page is a server component and `typedCode` is exported ' +
        'from `TradeByCode.tsx`, which carries `use client`. Driven on 2026-12-05: ' +
        '`GET /trades/KMT-3488965-NG 500 in 3353ms`, digest 3389097262, and the browser showed “This page ' +
        'didn’t load”. Nothing in these walks depends on it any more — they carry the trade’s id instead — ' +
        'but a buyer who scans a code, or taps a link a seller shared, gets an error screen.',
      'DEFECT — a seller can lose the race against the platform’s own upload. `POST /v1/files/:id/finalize` ' +
        'answers 202 and the worker finishes about a second and a half later; `ProofCapture` returns as soon ' +
        'as the 202 lands, the screen says “3 of 3”, and `POST /v1/trades/:id/counter` then refuses the send ' +
        'with 422 “Some proof files cannot be used — Proof must be your own finished uploads, not used ' +
        'anywhere else.” Measured on 2026-12-05: upload-url 11:43:53.43, finalize 202 at 11:43:54.63, counter ' +
        '422 at 11:43:55.78, and the third file’s `finalized_at` 11:43:56.08 — it lost by 0.3s. Four runs in a ' +
        'row. A person filling in a delivery address takes longer than that, so this is a fast-client defect ' +
        'rather than one a hand test will find, and the sentence it shows blames the seller for the ' +
        'platform’s own queue. The walk waits six seconds there; the wait is recorded in the steps and hides ' +
        'nothing.',
      'The staging F-024 walk proves CT-S2’s send with a NEGATIVE alone — “We couldn’t send that” is absent — ' +
        'and that negative is satisfied by a button still reading “Sending…”. That is how the 422 above went ' +
        'unnoticed: the walk passed the send and failed twenty steps later on the buyer’s screen, which is ' +
        'the wrong place to look. The local walk adds two positives after it — the seller lands on “Request ' +
        'sent”, and the Trade Code on that screen is this run’s, which is also the only proof the seller ' +
        'filled in the right trade.',
      'GAP, now FIXED (2026-12-08) — on a phone a seller could not send through a Park hub at all, and this ' +
        'walk used to widen the window to 834px to get past it. `shipHref` returns `/trade/:id/dispatch`, and ' +
        '`DispatchRoute` drew the phone\u2019s own dispatch step below 768px and the ship workspace above it, ' +
        'so the Park branch — which lives only in the workspace — was unreachable on the width this app is ' +
        'drawn for. The chooser itself was never gated: `/trade/:id/ship` drew it fine at 390px and nothing ' +
        'linked there. `DispatchRoute` now renders the ship screen at every width, and this walk runs at ' +
        '390px throughout, which is the only version of it that says anything about a real seller.',
      'NARROWING (already known, confirmed) — X2 sends only a destination hub, so a Park trade is a one-hub ' +
        'journey: the parcel is logged in at the SOURCE hub and stays `AT_SOURCE_HUB` until it is released. ' +
        '`PARCEL_WORDS` in `delivery/Pickup.tsx` has an `AT_DESTINATION_HUB` line — “At the collection hub, ' +
        'ready for you” — that no app-driven trade can reach, and F-061’s destination-receipt leg is ' +
        'unreachable from the app for the same reason. What the buyer actually reads is “In the hub’s ' +
        'custody”, which is what these walks assert.',
      'A local check is not as local as the phrase suggests: FILE UPLOADS leave the machine. ' +
        '`files.storage_accounts` holds five live Cloudinary accounts and development uses them, so every ' +
        'proof photo and every custody photo in these walks is in a real Cloudinary trade-asset pool, signed ' +
        'with the credentials in `apps/backend-api/.env`. It is also the one dependency in these walks that ' +
        'is not on this laptop, and it duly failed twice on 2026-12-05: three `upload-url` tickets came back ' +
        '201, the PUTs to Cloudinary never completed, the rows stayed `upload_state = PENDING`, and the walk ' +
        'reported the symptom the screen showed — the photo count never reaching “3 of 3”. A re-run passed ' +
        'with nothing changed. Worth knowing before a local-check failure is read as a defect.',
      'NOT A DEFECT, worth knowing — F-082’s own fixture takes the registry seller out of service for the ' +
        'rest of the day. `pnpm local-check:sell-day` fills that seller’s ₦2,000,000 day with real trades on ' +
        'purpose and deliberately does not cancel them, so every later walk that needs the SAME seller to ' +
        'sell is refused with “Without merchant status you can sell up to ₦2,000,000 a day, and you have ₦0 ' +
        'left today.” It bit here on 2026-12-05, and `sellingTodayMinor` counts a Lagos day, so a sell-day ' +
        'run after 23:00 UTC spends tomorrow’s allowance. Both Park walks therefore buy from the `merchant` ' +
        'persona, whose MERCHANT capability is ACTIVE and uncapped. Note what that rests on: LOCAL.md records ' +
        'that capability as WRITTEN, not decided — so these records prove the Park custody chain and say ' +
        'nothing whatever about a merchant’s exemption from the limit, which is F-082’s to prove.',
      'NOT PROVEN by this run: the 409 that locks a PIN after three failures. The cap counts the SUCCESSFUL ' +
        'attempt too — after two wrong PINs and the right one this parcel’s `park_handover_pins` row reads ' +
        '`attempts_count` 3 of 3 — so a third wrong PIN would have frozen the release permanently and no ' +
        'parcel can show both the lock and the handover. The walk takes the handover, which is the half a ' +
        'buyer depends on; the locked screen (`Locked`, “This PIN is locked”) is unproven here. Also not ' +
        'proven: accepting the item and paying the seller, which the release deliberately stops short of.',
    ],
  };
};

/**
 * The local walks, given the staging table to derive from.
 *
 * A function rather than a constant because F-024's local walk IS the staging walk with two
 * selectors changed, and the only way to keep ninety identical steps from drifting is to take them
 * from the one place they are written.
 */
/**
 * F-038, from the open inspection window onwards: accept the item, be asked to rate, and rate.
 *
 * This is the half of the feature nothing has ever executed. The screens were built and merged on
 * 2026-12-04 and checked against the reference, and the routes have integration tests, but no run
 * anywhere has watched a real trade complete, fire a real invitation, and be rated from it — which
 * is precisely what the feature claims. So the walk does not start at the review form. It funds a
 * trade (the whole of F-024), ships it, receives it and RELEASES THE MONEY, because `canRate` is
 * the server's answer about a trade that finished, and a trade that finished is the only honest way
 * to obtain one.
 *
 * What it proves, in the order the user meets it:
 *
 *  1. Releasing the payment completes the trade (Z5's acknowledgement, then AC1).
 *  2. The platform ASKS. `trades.rating.invited` is IN_APP, so it is on `/alerts` — and the feature
 *     note is explicit that "nobody is ever asked" was the gap that kept F-038 open.
 *  3. DX-31 offers the review, drawn from `reviewInvite()` and therefore from the server's `canRate`.
 *  4. AC5 posts it, and says afterwards that it cannot be changed.
 *  5. The offer is GONE on the trade the buyer just rated — the entry point disappears because the
 *     server now says no, which is the design `ReviewOffer.tsx` documents at length.
 *  6. The seller is offered the other two halves: rating the buyer, and SR2, one public response.
 *
 * The seller's response is the step that makes this a feature rather than an endpoint: "a buyer who
 * has just completed a trade is asked to rate the seller and can do it from the trade itself, and
 * the seller can answer" is the owner's own wording of Done, in FEATURE_MAP.
 */
const RATE_AND_RESPOND: readonly Step[] = Object.freeze([
  // Z5 — the irreversible step. The buyer is standing on the open inspection window.
  { click: 'link:Inspect & confirm', as: 'the buyer opens the inspection screen' },
  { expectText: 'Inspect & Confirm' },
  {
    expectText:
      'Check the item against the agreed terms before confirming. Confirming releases the payment and can',
    as: 'and is told what confirming does before being offered it',
  },
  { click: 'button:Confirm & Release Payment', as: 'accept the item' },
  { expectText: 'Release', as: 'Z5 asks again, naming the seller it is about to pay' },
  {
    expectText: 'This can’t be undone once confirmed. The payment is released to the seller.',
    as: 'and says so in the sheet, not only on the screen behind it',
  },
  {
    expectText: 'I’ve compared the item to the seller’s proof and confirm it matches what was agreed.',
    as: 'the acknowledgement the platform stores with the release',
  },
  { shot: 'F-038-release-acknowledgement' },
  // By its label, not by `input[type="checkbox"]`. Inspect & Confirm's own "Does it match?"
  // checklist sits on the page BEHIND the sheet, so the first visible checkbox in the document is
  // one of those — and the sheet's overlay covers it, so the click waits out its timeout on a
  // control the person pressing it cannot even see.
  {
    click: 'label:I’ve compared the item to the seller’s proof and confirm it matches what was agreed.',
    as: 'tick it — nothing is sent until it is ticked',
  },
  { click: 'button:Confirm & Release' },
  {
    expectText: 'You released the payment',
    as: 'the money left escrow, which is what completes the trade',
  },
  {
    expectText: 'The item is confirmed. Komtru is paying the seller from the funds it held.',
  },
  { expectNoText: 'We couldn’t release the payment. Nothing was sent. Try again.' },
  { shot: 'F-038-payment-released' },

  // THE PLATFORM ASKS. The gap the feature note names first: "no notify template mentions a
  // rating, so nobody is ever asked". `trades.rating.invited` is IN_APP and PUSH, never email,
  // so `/alerts` is where a person meets it and the only place a walk can.
  { go: '/alerts', as: 'the buyer opens their notifications (SP-M24)' },
  {
    expectText: 'is complete.',
    as: 'the platform told the buyer the trade finished, unprompted',
  },
  {
    expectText: 'Leave a review',
    as: 'and asked for the review — the invitation, not a button the buyer went looking for',
  },
  { shot: 'F-038-invited-on-alerts' },

  // DX-31. Reached by the trade this run paid for, by id, so it cannot be another run's.
  { go: '/trade/{{TRADE_ID}}/completed', as: 'the Trade Completed screen the notification links to' },
  { expectText: 'Trade completed' },
  { expectText: 'Your completed trade has been added to your record.' },
  {
    expectText: 'A review builds the seller',
    as: 'DX-31 offers the review, drawn from the server’s own canRate',
  },
  { waitFor: 'link:Leave a review' },
  { shot: 'F-038-dx31-offer' },

  // AC5.
  { click: 'link:Leave a review' },
  { expectText: 'Leave a Review' },
  {
    expectText: 'Reviewing a completed trade with',
    as: 'the screen names the trade it is about, so it cannot be a rating floating free of one',
  },
  { expectText: 'How did this go?' },
  { expectText: 'Anyone reading their Trust Passport can see this.' },
  {
    expectText: 'It can’t be changed once it is posted',
    as: 'and the one-shot rule is stated before the press, not after it',
  },
  { click: 'radio:5 out of 5 stars' },
  {
    fill: 'label:Tell other buyers what happened (optional)',
    value: 'Local check: the item matched the agreed terms and the handover was on time.',
  },
  { shot: 'F-038-ac5-filled' },
  { click: 'button:Submit review' },
  { expectText: 'Review posted', as: 'AC5 — the review is in' },
  { expectNoText: 'We couldn’t post that. Try again.' },
  { expectNoText: 'Your review is already in. Each side rates a trade once.' },
  { shot: 'F-038-review-posted' },

  // The entry point disappears, and it disappears because the SERVER said no — the whole design
  // of `reviewInvite()`. A screen that kept the button would be offering something the platform
  // refuses, and that is the defect this step is here to catch.
  { go: '/trade/{{TRADE_ID}}/completed' },
  { expectText: 'Trade completed', as: 'the same screen as before' },
  {
    expectNoText: 'Leave a review',
    as: 'and the offer is gone, because the server now answers canRate: false',
  },
  { shot: 'F-038-offer-spent' },

  // The seller's half. Two different things are owed: a rating of the buyer, and one response to
  // the review just received.
  { go: '/trade/{{TRADE_ID}}/completed', actor: 'seller', as: 'the seller opens the finished trade' },
  { expectText: 'Trade completed', actor: 'seller' },
  {
    expectText: 'How was this buyer to deal with?',
    actor: 'seller',
    as: 'the seller is asked for their own rating, in their own words',
  },
  { click: 'link:Rate this buyer', actor: 'seller' },
  { expectText: 'Rate This Buyer', actor: 'seller' },
  {
    expectText: 'this builds their Trust Profile the same way a buyer',
    actor: 'seller',
    as: 'and told what it is for',
  },
  { click: 'radio:5 out of 5 stars', actor: 'seller' },
  {
    fill: 'label:Anything else? (optional)',
    value: 'Local check: paid promptly and confirmed on arrival.',
    actor: 'seller',
  },
  { click: 'button:Submit rating', actor: 'seller' },
  { expectText: 'Rating posted', actor: 'seller' },
  { shot: 'F-038-seller-rated-buyer', actor: 'seller' },

  // SR2 — the answer. This is the step FEATURE_MAP names in its definition of Done.
  { go: '/trade/{{TRADE_ID}}/completed', actor: 'seller' },
  {
    expectText: 'The other party reviewed you on this trade. You can post one public response to it.',
    actor: 'seller',
    as: 'the seller is offered the response, and told it is one',
  },
  { click: 'link:Respond to the review', actor: 'seller' },
  { expectText: 'Respond to Review', actor: 'seller' },
  {
    expectText: 'Local check: the item matched the agreed terms and the handover was on time.',
    actor: 'seller',
    as: 'the buyer’s words reached the seller — the review is a real row, not a screen state',
  },
  {
    fill: 'label:Your public response',
    value: 'Local check: thank you, it was a pleasure dealing with you.',
    actor: 'seller',
  },
  { shot: 'F-038-sr2-filled', actor: 'seller' },
  { click: 'button:Post response', actor: 'seller' },
  { expectText: 'Response posted', actor: 'seller' },
  { expectNoText: 'We couldn’t post your response. Try again.', actor: 'seller' },
  { expectNoText: 'Your response is already posted. A review gets one response.', actor: 'seller' },
  { shot: 'F-038-response-posted', actor: 'seller' },
] as Step[]);

/**
 * F-038 end to end on this laptop: a trade that is funded, shipped, received, released, and rated.
 *
 * There is no staging row for F-038 and there cannot be one: nothing on the deployment can fund a
 * trade, so nothing there can complete one, so `canRate` is false for every account on it and the
 * review screens are unreachable by design. This walk is the feature's only possible proof.
 */
const leaveAReviewLocally = (stagingWalks: Readonly<Record<string, Walk>>): Walk => {
  const fund = fundEscrowLocally(stagingWalks);
  return {
    feature: 'F-038',
    title: 'Leave a review, and answer one (AC5, SR1, SR2)',
    target: 'app',
    persona: 'buyer',
    alsoAs: ['seller'],
    proves:
      'A buyer who has just completed a trade is asked to rate the seller, can do it from the trade itself, and ' +
      'the seller can answer — FEATURE_MAP’s own wording of Done for F-038. The walk funds a trade (the whole of ' +
      'F-024), the seller hands it over, the buyer confirms arrival and then RELEASES the payment behind Z5’s ' +
      'acknowledgement, which is what completes the trade and is the only honest way to obtain a `canRate` of ' +
      'true. The platform then asks, unprompted, on the buyer’s notifications — `trades.rating.invited`, IN_APP ' +
      'and never email. DX-31 offers the review, AC5 posts it with five stars and a comment, and the offer is ' +
      'GONE when the same screen is opened again, because `reviewInvite()` draws from the server’s answer and ' +
      'the server now says no. The seller is then offered the two things they are owed: a rating of the buyer ' +
      '(SR1’s other side) and SR2, one public response, which carries the buyer’s own words on it. ' +
      'It does NOT prove the three deviations parked in the run log — the five-star control against a reference ' +
      'that draws three buckets, SR1’s absent “what went well” tags, and the reference’s “can’t be edited after ' +
      '24 hours” promise that no route in the platform can keep.',
    sideEffects: [
      ...fund.sideEffects,
      'Writes, and most of it cannot be undone through any screen: the trade is carried all the way to COMPLETED ' +
        'and the escrowed money is RELEASED to the seller, which is the one step in this harness that moves money ' +
        'out of escrow on purpose. Both ratings and the seller’s response are permanent — the platform allows each ' +
        'exactly once and offers no edit — and both ratings are now on the counterparty’s Trust Passport.',
      'Local only: the trade, the release, both ratings and the response are rows in this laptop’s Postgres, and ' +
        'the money is Paystack’s own test mode.',
    ],
    status: 'implemented',
    steps: [...fund.steps, ...handoverAndArrival('F-038'), ...RATE_AND_RESPOND],
    findings: [RECEIPT_RACE],
  };
};

/**
 * The handle F-016's walk claims. Fixed, not generated, and that is only safe because the seeder
 * puts the `nohandle` persona back to having none on every run AND deletes its username history —
 * §6.4 quarantines a released handle for 90 days, so without that delete this walk could run once
 * a quarter.
 */
const CLAIMED_HANDLE = 'localcheckhandle';

/**
 * F-016's missing half: a seller who can actually get a Trust Passport URL.
 *
 * The staging walk (`docs/staging-check/F-016/result.md`, 24/24) proved the passport READS. It also
 * exposed why the feature was not Done, and the sentence is worth repeating because this walk is
 * written against it: "a passport slug resolves by username or storefront slug, the backend has
 * `PUT /me/username`, and no screen in `web-app-ui` sets one — all nine accounts on staging have
 * `username = NULL`, so no passport on staging could be opened by anyone."
 *
 * So this is not a re-run of that walk in a different venue. It starts one step earlier, at an
 * account that has never had a handle, and proves the thing that was missing: the person claims one
 * through the app, and the passport that could not be opened a moment ago opens — for them, and
 * then for a stranger who has only the link.
 *
 * The negative at the top is the half that makes the positive mean anything. Without it the walk
 * would prove "a passport exists at this URL", which was already true of the seeded personas; with
 * it the walk proves the CLAIM is what made it exist.
 */
const claimAHandleLocally = (): Walk => ({
  feature: 'F-016',
  title: 'Claim a handle, and the Trust Passport it makes openable',
  target: 'app',
  persona: 'nohandle',
  alsoAs: ['buyer'],
  proves:
    'The half of F-016 no deployed run can reach, and the reason the feature was not Done: a person with no ' +
    'handle gets one through the app, and the Trust Passport that nobody could open a moment ago opens. The ' +
    'walk shows the buyer a dead passport URL first, then signs in as an account the seeder deliberately left ' +
    'with `username = NULL` — the state every account on staging is in — claims the handle through ' +
    'Account › Your handle, and goes back to the same URL as the buyer, where the passport now renders with ' +
    'the owner’s name, their record and their badges. It then reads I2’s About tab, I4’s Report or Block and ' +
    'the buyer’s own trust history (Customer-6), which is the staging walk’s content, against a handle a user ' +
    'set rather than one a provisioner wrote. ' +
    'It does NOT prove that a counter moves on a completed trade — the passport here is a zero state, as the ' +
    'staging record’s was, and that needs a trade finished against THIS seller rather than a handle claimed.',
  sideEffects: [
    `Writes: the \`nohandle\` persona claims @${CLAIMED_HANDLE}. The platform allows a first claim once, so ` +
      'the seeder is what makes this repeatable — it nulls the handle and DELETES the username history on every ' +
      'run, because §6.4 holds a released handle for 90 days and the walk would otherwise be quarterly.',
    'Local only: the account, the handle and its history are rows in this laptop’s Postgres. No money moves and ' +
      'no email is sent.',
  ],
  status: 'implemented',
  steps: [
    // THE GAP, shown before it is closed. A passport URL that answers nothing is what every account
    // on the platform had.
    {
      go: `/passport/${CLAIMED_HANDLE}`,
      actor: 'buyer',
      as: 'the buyer tries the passport link before anyone owns the handle',
    },
    {
      expectText: 'There’s no Trust Passport here',
      actor: 'buyer',
      as: 'and there is nothing there — which is what F-016 was stuck on',
    },
    { shot: 'F-016-passport-before-the-claim', actor: 'buyer' },

    // The person with no handle, and the screen that did not exist until now.
    { go: '/account', as: 'the handle-less account opens Account' },
    { expectText: 'Your handle', as: 'the section is reachable — before this it was not there at all' },
    { click: 'link:Your handle' },
    { expectText: 'Your Handle' },
    {
      expectText: 'nobody can open your passport',
      as: 'the screen says what having no handle costs, which is exactly what the buyer just saw',
    },
    { shot: 'F-016-no-handle-yet' },

    // Claiming it. The platform answers whether it may be had; the screen does not decide.
    { fill: 'label:Choose your handle', value: CLAIMED_HANDLE },
    {
      expectText: `@${CLAIMED_HANDLE} is free.`,
      as: 'the platform was asked, and answered — the tick is its answer and not the field’s',
    },
    { shot: 'F-016-handle-available' },
    { click: 'button:Claim this handle' },
    { expectText: `@${CLAIMED_HANDLE} is yours`, as: 'the claim went through' },
    {
      expectText: 'Your Trust Passport can be opened by anyone you share it with.',
      as: 'and the screen says what it just bought them',
    },
    { expectText: 'Your Trust Passport', as: 'with the link itself, which did not exist a moment ago' },
    { shot: 'F-016-handle-claimed' },

    // Their own passport, from the link the screen gave them.
    { click: 'link:Open it' },
    { expectText: 'Trust Passport' },
    { expectText: 'Staging Check No Handle', as: 'it is theirs' },
    { expectNoText: 'There’s no Trust Passport here' },
    { shot: 'F-016-owner-opens-their-passport' },

    // THE CLAIM PROVED. The same URL the buyer found empty, in the buyer's own session.
    {
      go: `/passport/${CLAIMED_HANDLE}`,
      actor: 'buyer',
      as: 'the buyer opens the very link that was dead at the top of this walk',
    },
    {
      expectNoText: 'There’s no Trust Passport here',
      actor: 'buyer',
      as: 'and it is no longer dead — the claim is what changed, nothing else',
    },
    { expectNoText: 'Couldn’t load this Trust Passport', actor: 'buyer' },
    { expectText: 'Staging Check No Handle', actor: 'buyer', as: 'the owner is named to a stranger' },
    { expectText: 'Trades completed', actor: 'buyer', as: 'the record is on the page' },
    { expectText: 'Fulfilment rate', actor: 'buyer' },
    { expectText: 'Active since', actor: 'buyer' },
    { expectText: 'Unresolved disputes', actor: 'buyer' },
    { expectText: 'Badges earned', actor: 'buyer' },
    { expectText: 'Start a Trade with', actor: 'buyer', as: 'and the way in is offered' },
    { shot: 'F-016-I1-passport-after-the-claim', actor: 'buyer' },

    // I2, I4 and Customer-6 — the staging walk's reads, against the handle this run created.
    {
      go: `/passport/${CLAIMED_HANDLE}/listings?tab=about`,
      actor: 'buyer',
      as: 'open the profile, About (I2)',
    },
    { expectText: 'Their record', actor: 'buyer' },
    { expectText: 'Member since', actor: 'buyer' },
    { shot: 'F-016-I2-profile-about', actor: 'buyer' },

    { go: `/passport/${CLAIMED_HANDLE}/report`, actor: 'buyer', as: 'open Report or Block (I4)' },
    { expectText: 'Report or Block', actor: 'buyer', as: 'reachable; the walk never submits one' },
    { shot: 'F-016-I4-report-or-block', actor: 'buyer' },

    { go: '/account/trust-history', actor: 'buyer', as: 'the buyer’s own trust history (Customer-6)' },
    { expectUrl: '/account/trust-history', actor: 'buyer', as: 'the session was accepted' },
    { expectText: 'My Trust Passport', actor: 'buyer' },
    { expectText: 'Badges earned', actor: 'buyer' },
    { shot: 'F-016-Customer-6-trust-history', actor: 'buyer' },
  ],
  findings: [],
});

/**
 * F-035, and the reason it has never been walked anywhere.
 *
 * A dispute reaches a TrustOps reviewer only after BOTH of its clocks run out: C13's mediation
 * window, in which the two parties may still settle it themselves, and then M3 D2's evidence
 * window. The reviewer queue selects `UNDER_REVIEW` and nothing earlier (`queueWhere` in
 * `disputes/services/read.service.ts`), which is why the console's empty state says "A dispute
 * appears here when its evidence window closes" and why every attempt at this check has found an
 * empty queue. The windows cannot be configured short enough to walk: `mediationDeadline` takes
 * whole HOURS and `evidenceDeadline` whole DAYS, both with `min: 1`.
 *
 * So the walk runs the clocks out, with the `elapse` step, and nothing else about it is simulated.
 * See `clock.ts`: the dispute is opened by the buyer through the intake screen, the deadlines are
 * the platform's own arithmetic, the case is moved by the platform's own sweeps running in the
 * real worker, and the decision is a reviewer's in the real console. What `elapse` fakes is a
 * calendar.
 *
 * The assertions are built so the clocks are load-bearing rather than decorative: the console is
 * shown this case's code is NOT in the queue first, and the same code IS in it after. A walk that
 * only looked at the end state would pass just as happily against a sweep that never ran.
 */
const SETTLEMENT_HAS_NO_SCREEN =
  'DX-29 HAS NOWHERE TO BE DRAWN, AND THAT IS A MISSING FLOW RATHER THAN A MISSING LAYOUT. The ' +
  'platform carries the whole settlement exchange — `POST /disputes/:id/mediation/proposals` and ' +
  '`.../proposals/:proposalId/respond`, with `proposalSchema` recording each side’s amounts — and ' +
  '`packages/api-client` exports `useProposeSettlement` and `useRespondToSettlement` for both. Only ' +
  'the first is ever called: `useRespondToSettlement` has ZERO call sites in any app. So a party can ' +
  'propose a settlement and the other party has no screen on which to see it, accept it, counter it ' +
  'or decline it — the 48h mediation window that C13 gives the parties to resolve a case themselves ' +
  'can only ever time out. Nothing reads `dispute.proposals` anywhere in `web-app-ui`. This walk did ' +
  'NOT build it: the reference’s DX-29 is a screen for a flow that does not exist, and inventing one ' +
  'inside a layout pass would have shipped an untested money path. Needs its own ticket.';

const DECIDE_WAS_UNCALLABLE =
  'THE DECISION ROUTE WAS DEAD, AND THIS WALK IS WHAT FOUND IT. `POST /admin/disputes/:id/decide` ' +
  "declared `adminAction: { reason: 'REQUIRED' }`, which makes the mount look for a justification in " +
  '`body.reason`, `query.reason` or `X-Admin-Reason`. The console sends none of those — it sends ' +
  '`rationale`, the field the reviewer actually types — and `decideBody` is a `z.strictObject` that ' +
  'would have REFUSED a `reason` member if anyone had added one. So there was no request any client ' +
  'could construct that the route would accept: every decision came back 400 "A reason is required", ' +
  'with the form cleared and the case still waiting. The whole of F-035 — the one thing the feature ' +
  'is — had never worked in any environment. Nothing caught it because the two halves live in ' +
  'different files and the integration tests call the service rather than going through the mount. ' +
  "FIXED by naming the field (`adminAction.member: 'rationale'`), so the reviewer’s own words reach " +
  'the admin action log instead of a second box asking the same question. GUARDED by a new boot ' +
  'invariant: a route that demands a reason its body cannot carry now refuses to start the process, ' +
  'and the API was restarted against all 25 such routes to confirm this was the only one.';

const DECIDE_A_DISPUTE: readonly Step[] = Object.freeze([
  ...handoverAndArrival('F-035'),

  // ---- the buyer reports what went wrong (F-032's intake, Customer-7 / CWT-S14) --------------
  { go: '/trade/{{TRADE_ID}}/dispute', as: 'the buyer opens Report an Issue on this run’s trade' },
  { expectText: 'Report an Issue' },
  {
    expectText: 'Protected',
    as: 'the screen states the money is held before it asks what went wrong — which is the thing a dispute is about',
  },
  { click: 'radio:Not as described', as: 'pick a reason; nothing is pre-selected on purpose' },
  {
    fill: 'label:Tell us what happened',
    value: 'Local check: the item that arrived does not match the agreed description.',
  },
  { shot: 'F-035-report-an-issue' },
  { click: 'button:Continue to issue review' },

  // DI-01. The case now exists, and this is the first screen that names it.
  { expectText: 'What you reported', as: 'the platform repeats the report back as a case' },
  {
    capture: 'dl[aria-label="What you reported"] div:has(dt:text-is("Case")) dd',
    into: 'CASE',
    as: 'remember the case code, so the console is asked about THIS dispute and not a leftover',
  },
  { shot: 'F-035-DI-01-issue-review' },

  // C8. Where the case stands, from the buyer's side, before anybody official has seen it.
  { click: 'link:See where the case stands' },
  { expectText: 'Awaiting a response', as: 'C13: the case opens in MEDIATION, not in a reviewer’s queue' },
  { expectText: 'Funds', as: 'and the financial state is stated on the case, not only on the trade' },
  { shot: 'F-035-C8-case-mediation' },

  // ---- the console, BEFORE the clocks: this case is not a reviewer's yet ----------------------
  {
    go: '/disputes',
    actor: 'trustops',
    as: 'a dispute reviewer opens the queue (TrustOps · 07)',
  },
  { expectText: 'Disputes', actor: 'trustops' },
  {
    expectText: 'Disputes and appeals that need a decision, oldest first, with the money held on each.',
    actor: 'trustops',
  },
  {
    expectNoText: '{{CASE}}',
    actor: 'trustops',
    as: 'and this case is NOT there — it is still the parties’ own to settle. This is the assertion the clocks have to move.',
  },
  { shot: 'F-035-queue-before', actor: 'trustops' },

  // ---- clock one: the parties' own window runs out --------------------------------------------
  {
    elapse: 'mediation',
    onTrade: '{{TRADE_ID}}',
    reaches: 'OPEN_EVIDENCE_COLLECTION',
    as: 'the 48 hours the parties had to settle it between themselves run out, and the platform’s own sweep sends the case to evidence',
  },

  // The buyer is told, on the case's own screen, that it moved. Read from the app, not the database.
  { go: '/trade/{{TRADE_ID}}/dispute/status', as: 'the buyer looks again' },
  {
    expectText: 'Evidence',
    as: 'the stage the platform moved the case to is the stage the buyer is shown',
  },
  { shot: 'F-035-C8-case-evidence' },

  // ---- clock two: the evidence window runs out, and only now is it a reviewer's ---------------
  {
    elapse: 'evidence',
    onTrade: '{{TRADE_ID}}',
    reaches: 'UNDER_REVIEW',
    as: 'the evidence window closes, which is the event the console’s empty state names',
  },

  // ---- the console, AFTER: the decision, which is what F-035 is ------------------------------
  { go: '/disputes', actor: 'trustops', as: 'the reviewer opens the queue again' },
  {
    expectText: '{{CASE}}',
    actor: 'trustops',
    as: 'and the case is now waiting for a decision — the same code, in a queue that was without it',
  },
  { shot: 'F-035-queue-after', actor: 'trustops' },

  { click: 'link:Open {{CASE}}', actor: 'trustops', as: 'open this case, by its code' },
  { expectText: 'Your decision', actor: 'trustops', as: 'OP-20–OP-22: the decision panel is offered' },
  {
    expectText: 'A person decides, always',
    actor: 'trustops',
    as: 'under the console’s standing promise that no decision here is automatic',
  },
  {
    expectText: 'Applied per Disputes §D4 — four outcomes, and the amounts always add up to the money held',
    actor: 'trustops',
    as: 'and the rule the reviewer is deciding under, cited on the panel itself',
  },
  { expectText: 'The money held is settled at once', actor: 'trustops', as: 'and what the press will do' },
  { expectText: 'Either side may appeal once', actor: 'trustops' },
  { shot: 'F-035-OP-20-decision-panel', actor: 'trustops' },

  {
    click: 'radio:Full refund to the buyer',
    actor: 'trustops',
    as: 'D4’s first outcome — the whole item amount goes back',
  },
  {
    fill: 'label:Reason (saved to the case record)',
    value: 'Local check: the item did not match the agreed description and the seller did not answer.',
    actor: 'trustops',
  },
  { shot: 'F-035-OP-20-decision-made', actor: 'trustops' },
  { click: 'button:Record decision', actor: 'trustops' },

  // The money, as the console reports it. This is the half that T-143 added and nothing had run.
  {
    expectText: 'What the money did',
    actor: 'trustops',
    as: 'the decision settled escrow in the same transaction, and the console says what moved',
  },
  { expectText: 'To the buyer', actor: 'trustops' },
  { expectText: 'To the seller', actor: 'trustops' },
  { shot: 'F-035-OP-22-money-settled', actor: 'trustops' },

  // ---- and the people whose money it is ------------------------------------------------------
  { go: '/trade/{{TRADE_ID}}/dispute/status', as: 'the buyer opens the case' },
  { expectText: '{{CASE}}', as: 'the same case' },
  { shot: 'F-035-buyer-outcome' },

  { go: '/trade/{{TRADE_ID}}/dispute/status', actor: 'seller', as: 'and so does the seller' },
  { expectText: '{{CASE}}', actor: 'seller' },
  { shot: 'F-035-seller-outcome', actor: 'seller' },
] as Step[]);

const decideADisputeLocally = (stagingWalks: Readonly<Record<string, Walk>>): Walk => {
  const fund = fundEscrowLocally(stagingWalks);
  return {
    feature: 'F-035',
    title: 'Decide a dispute in TrustOps (OP-20–OP-22)',
    target: 'app',
    persona: 'buyer',
    alsoAs: ['seller', 'trustops'],
    proves:
      'A dispute on a trade whose money is really held reaches a TrustOps reviewer and is decided, and the ' +
      'decision moves the money — FEATURE_MAP’s wording of Done for F-035. The walk funds a trade (the whole of ' +
      'F-024), ships it, receives it, and the buyer reports an issue from the inspection window, which is one of ' +
      'the three trade states §M3 allows a dispute to be opened from. It then proves the thing that made this ' +
      'feature uncheckable: the case is NOT in the reviewer’s queue while the parties still have C13’s window to ' +
      'settle it, and IS in it once both that window and M3 D2’s evidence window have closed. The reviewer then ' +
      'records a full refund to the buyer behind the console’s own “a human decides, always” divider, and the ' +
      'console reports what the money did. ' +
      'It does NOT prove the appeal track (AC6, OP-21’s overturn), which the platform refuses with a 409 pending ' +
      'the owner, and it does not prove a decision taken on evidence either party submitted — no evidence is ' +
      'filed in this run.',
    sideEffects: [
      ...fund.sideEffects,
      'Writes, and NONE of it can be undone through any screen: a real dispute on a real funded trade, and a real ' +
        'decision on it. A decision settles escrow in its own transaction (a DISPUTE_SPLIT journal, a buyer refund ' +
        'row and RESOLVE_DISPUTE on the trade), and the platform offers no way back.',
      'Money: the full item amount is refunded to the buyer out of escrow. Paystack’s test mode, on this laptop.',
      'Moves two clocks on THIS run’s dispute and nothing else: the mediation and evidence deadlines are set a ' +
        'minute into the past so the platform’s own sweeps can act on them. See `clock.ts` — the case, the ' +
        'transitions and the decision are all the platform’s.',
      'Messages: decision notices to both parties, and a staff audit entry naming the TrustOps persona.',
    ],
    status: 'implemented',
    steps: [...fund.steps, ...DECIDE_A_DISPUTE],
    findings: [DECIDE_WAS_UNCALLABLE, RECEIPT_RACE],
  };
};

/**
 * The company F-065's walk onboards. Fixed, and the seeder deletes it before every run.
 *
 * It has to be fixed AND reset rather than made unique per run: `logistics_company_members_active_user_uidx`
 * and `logistics_member_invitations_pending_uidx` both refuse a second go at the same person, and a
 * laptop that accumulated a company per run would make the console's list meaningless. See
 * `resetOnboardedCompany` in `seed-local.mjs` — deleting rows is the seeder's job, never a walk's.
 */
const ONBOARDED_COMPANY = 'Local Check Couriers';

/**
 * F-065 end to end, and the half no deployed run has ever done: a logistics company being MADE.
 *
 * The staging record (2026-12-03) proved the portal reads — an operator signs in, their invitation
 * is accepted, they land on their own company's team. What it could not prove is where a company
 * comes from, because on that date the console had no screen for it and the note said so. The
 * screen landed with F-066's console cycle on 2026-12-05, and nothing has driven it since.
 *
 * So this walk starts one step earlier than the staging one: a TrustOps admin onboards a company
 * that does not exist, around a point of contact who has no Komtru account — which is the INVITED
 * branch, the one that sends the message telling somebody to come and sign up. Locally that message
 * goes to Mailpit instead of a stranger, which is the other reason this could not be done on
 * staging.
 *
 * Then the portal half, as the SEPARATE operator the seeder already attached to a different
 * company — which doubles as the scoping assertion that matters most in a partner portal: they see
 * their own company and not the one this run just created.
 */
const ONBOARD_A_COMPANY: readonly Step[] = Object.freeze([
  // ---- the console (OP-67), as a TrustOps admin ----------------------------------------------
  { go: '/logistics', actor: 'trustops', as: 'open the courier companies list' },
  { expectText: 'Courier companies', actor: 'trustops' },
  {
    expectNoText: ONBOARDED_COMPANY,
    actor: 'trustops',
    as: 'and the company this run is about does not exist yet — the seeder cleared it',
  },
  { shot: 'F-065-OP-67-companies-before', actor: 'trustops' },

  { go: '/logistics/new', actor: 'trustops', as: 'start onboarding one' },
  { expectText: 'Onboard a company', actor: 'trustops' },
  {
    expectText: 'Invites one point of contact as its admin',
    actor: 'trustops',
    as: 'the screen states what onboarding does before it asks for anything',
  },
  {
    expectText:
      'The company is enabled the moment it is created, so a seller can pick it as soon as its contact signs in. There is no test-shipment stage and no second approver: the platform does not have one.',
    actor: 'trustops',
    as: 'and is honest that there is no approval step behind it',
  },

  { fill: 'label:Company name', value: ONBOARDED_COMPANY, actor: 'trustops' },
  { select: 'label:Reach them by', option: 'Email', actor: 'trustops' },
  {
    fill: 'label:Email address',
    value: emailOf('newlogistics'),
    actor: 'trustops',
    as: 'a point of contact with no Komtru account — which is what makes this the INVITED branch',
  },
  { shot: 'F-065-OP-67-onboard-form', actor: 'trustops' },
  { click: 'button:Onboard the company', actor: 'trustops' },

  {
    expectText: 'We have sent an invitation to',
    actor: 'trustops',
    as: 'the platform took the INVITED branch, because this contact banks nowhere on Komtru',
  },
  {
    expectText: 'Until they accept it, the company has nobody in the portal.',
    actor: 'trustops',
    as: 'and says plainly that the company cannot act yet',
  },
  { expectNoText: 'already has a Komtru account', actor: 'trustops', as: 'it is not the LINKED branch' },
  { shot: 'F-065-OP-67-onboarded', actor: 'trustops' },

  // The company the console says it made, opened from the link the console offers.
  { click: `link:Open ${ONBOARDED_COMPANY}`, actor: 'trustops', as: 'open the company just created' },
  { expectText: 'Roster', actor: 'trustops' },
  {
    expectText: 'The first point of contact has not accepted their invitation yet.',
    actor: 'trustops',
    as: 'the roster is empty, and the screen says why rather than looking broken',
  },
  { expectNoText: 'There is no such company', actor: 'trustops', as: 'the company really exists' },
  { shot: 'F-065-OP-68-company', actor: 'trustops' },

  // And it is in the list it was absent from a moment ago. The before/after pair is the assertion.
  { go: '/logistics', actor: 'trustops', as: 'back to the list' },
  {
    expectText: ONBOARDED_COMPANY,
    actor: 'trustops',
    as: 'the company is now there — the same list that did not have it before',
  },
  { shot: 'F-065-OP-67-companies-after', actor: 'trustops' },

  // NO INBOX STEP, and the reason is worth stating. Locally the backend still posts to Mailjet with
  // `MAILJET_SANDBOX=true`, so the invitation is accepted and discarded — it does not reach Mailpit,
  // which nothing in the notify module uses. That is exactly what makes SENDING one safe here (no
  // real person is written to, which is what stops the staging walk), and exactly why READING it is
  // the staging walk's job, not this one's. `docs/staging-check/F-065/result.md` has that half.

  // ---- the portal (T-160, T-161), as an operator of a DIFFERENT company ------------------------
  {
    expectUrl: '/team',
    actor: 'logistics',
    as: 'the portal accepted the operator’s Komtru session and opened their team',
  },
  { expectText: 'Komtru Logistics', actor: 'logistics', as: 'the portal names itself' },
  {
    expectText: 'Staging Check Logistics · Who can sign in to the portal',
    actor: 'logistics',
    as: 'the access check finished, and the screen is THEIR company’s team',
  },
  {
    expectNoText: ONBOARDED_COMPANY,
    actor: 'logistics',
    as: 'and NOT the company this run just made — a partner portal shows one company, its own',
  },
  { expectNoText: 'Checking your access', actor: 'logistics', as: 'nothing is still loading' },
  {
    expectNoText: 'This account isn’t attached to a logistics company',
    actor: 'logistics',
    as: 'the membership was found',
  },
  { expectText: 'On the team ·', actor: 'logistics', as: 'the roster is drawn' },
  {
    expectText: 'Staging Check Courier',
    actor: 'logistics',
    as: 'the operator is on it — their first sign-in accepted their own invitation',
  },
  { expectText: 'Invite someone', actor: 'logistics', as: 'and as an admin they may add people' },
  {
    expectNoText: 'Only an admin can change the team',
    actor: 'logistics',
    as: 'they really hold ADMIN, not the read-only view',
  },
  { shot: 'F-065-T-161-team', actor: 'logistics' },
] as Step[]);

/**
 * F-046's NP1, and the only thing on it that cannot be faked.
 *
 * `GET`/`PUT /notification-preferences` have been on the platform since M11 §4.4, the Account rail
 * has carried a "Notifications" row since the shell was built, and that row opened a 404 — so every
 * account on Komtru has run on the defaults with no way to change one. This walk is the device half,
 * and it is written around the one assertion that distinguishes a settings screen that WORKS from a
 * settings screen that merely draws: the change is still there after a reload.
 *
 * The reload is the whole walk. A screen can show a switch moving, show "Saved", and have told the
 * platform nothing — the flag is local state and the switch is local state, and both survive a
 * save that 400s. So the walk turns one off, leaves the page entirely, comes back, and asks the
 * switch what it is. Only the platform can answer that, because `useNotificationPreferences` reads
 * it back from the route.
 *
 * The negatives matter as much. SECURITY and IN_APP are missing from the matrix by platform
 * decision (M11 D2, and the bell's durable record), and a screen that invented a row for either
 * would be offering a setting the pipeline ignores — a lie discovered only after an account is
 * taken over. So the walk asserts the prose is there instead of a locked switch, and that no
 * in-app row exists to be turned off.
 */
const NOTIFICATION_PREFERENCES = Object.freeze([
  // The gap, named before it is closed: the row was in the rail and led nowhere.
  { go: '/account', as: 'the buyer opens Account' },
  { expectText: 'Notifications', as: 'the row is in the rail — it has been, and it opened a 404' },
  { click: 'link:Notifications' },
  { expectUrl: '/account/notifications', as: 'and now it opens a screen' },
  { expectText: 'Notifications' },
  { expectNoText: 'This page could not be found' },

  // What the matrix is, and what it deliberately is not.
  {
    expectText: 'always sent, on every channel we have, and cannot be turned off',
    as: 'security is stated in prose — M11 D2 makes it bypass preferences, so there is no switch to offer',
  },
  { expectText: 'Trades', as: 'the categories a person may actually change' },
  { expectText: 'Money' },
  { expectText: 'Disputes' },
  { expectText: 'News from Komtru' },
  {
    expectNoText: 'In-app',
    as: 'and no in-app row, because that is the durable record the bell reads — turning it off would delete history',
  },
  { shot: 'F-046-NP1-defaults' },

  // The state before, from the platform: absent means opted in, and the seeder cleared the rows.
  {
    expectSwitch: 'Email for News from Komtru',
    on: true,
    as: 'marketing email is on, which is the default every account has silently run on',
  },
  { expectSwitch: 'Push for Trades', on: true, as: 'and so is everything else' },

  // The change. Nothing may be saved until something has moved.
  { click: 'switch:Email for News from Komtru', as: 'turn marketing email off — the canonical opt-out' },
  { expectSwitch: 'Email for News from Komtru', on: false, as: 'the switch moved' },
  { shot: 'F-046-NP1-one-turned-off' },
  { click: 'button:Save changes' },
  { expectText: 'Saved', as: 'the platform took it, and the confirmation outlived the refetch it triggered' },
  { expectText: 'Your notification settings are up to date.' },
  { shot: 'F-046-NP1-saved' },

  // THE PROOF. Away from the screen entirely, then back: local state is gone, and only the
  // platform can say what the switch is now.
  { go: '/account', as: 'leave the screen — every piece of its state goes with it' },
  { expectText: 'Notifications' },
  { go: '/account/notifications', as: 'and come back, so the matrix is read from the platform afresh' },
  { expectText: 'News from Komtru', as: 'the matrix loaded' },
  {
    expectSwitch: 'Email for News from Komtru',
    on: false,
    as: 'STILL off — the platform kept it, which no amount of screen state could have faked',
  },
  {
    expectSwitch: 'Push for Trades',
    on: true,
    as: 'and the pairs that were not touched are untouched: the save sent one pair, not thirty',
  },
  { expectNoText: 'Saved', as: 'a fresh load is not a confirmation — nothing was just saved' },
  { shot: 'F-046-NP1-after-a-reload' },
] as Step[]);

const notificationPreferencesLocally = (): Walk => ({
  feature: 'F-046',
  title: 'Choose what Komtru may tell you, and have the platform keep it',
  target: 'app',
  persona: 'buyer',
  proves:
    'NP1, the half of F-046 that has never existed on any device. The backend has had ' +
    '`GET`/`PUT /notification-preferences` since M11 §4.4 and the Account rail has had a Notifications row that ' +
    'opened a 404, so every account on Komtru has run on the defaults with no way to change one. The walk opens ' +
    'the row, finds a matrix of categories by channels with every pair at its platform default, turns marketing ' +
    'email off, saves, and then LEAVES THE SCREEN AND COMES BACK — where the switch is still off. That last part ' +
    'is the feature: a screen can move a switch and say “Saved” having told the platform nothing, and only a ' +
    'read after a reload distinguishes the two. The pairs that were not touched come back untouched, which is ' +
    'the save sending one pair rather than the whole matrix. It also proves the two deliberate absences: ' +
    'security is stated in prose rather than drawn as a switch that cannot move (M11 D2 makes it bypass ' +
    'preferences entirely), and there is no in-app row, because that is the durable record the bell reads. ' +
    'It does NOT prove that a notification is then actually withheld — that is the pipeline’s half, and reading ' +
    'what was and was not sent needs an inbox this machine does not have (`MAILJET_SANDBOX=true`). Nor does it ' +
    'exercise the 422 a SECURITY opt-out earns, because the screen never offers one to press.',
  sideEffects: [
    'Writes: one notification preference row for the `buyer` persona — MARKETING/EMAIL, opted out. ' +
      '`pnpm local-check:seed` DELETES the persona’s preference rows before the next run, which is what puts ' +
      'the matrix back to its defaults: absent means opted in (M11 §4.4), so there is nothing to restore, only ' +
      'rows to remove.',
    'No money, no trade, and no message sent. The walk changes what WOULD be sent, and sends nothing.',
  ],
  status: 'implemented',
  steps: [...NOTIFICATION_PREFERENCES],
  findings: [],
});

const onboardLogisticsLocally = (): Walk => ({
  feature: 'F-065',
  title: 'Onboard a logistics company, and its operator in the partner portal',
  target: 'ops',
  persona: 'trustops',
  alsoAs: ['logistics'],
  proves:
    'A logistics company exists because a TrustOps admin made one, and a logistics operator can work in the ' +
    'partner portal — the two halves of F-065, in one run. The console’s onboarding screen (which did not exist ' +
    'when the staging record was written) creates a company that was not there a step earlier, around a point of ' +
    'contact who has NO Komtru account, so the platform takes the INVITED branch: the console says it has written ' +
    'to them, and the company’s own roster then says, in the platform’s words, that nobody can act for it until ' +
    'that invitation is accepted. The portal half signs in a DIFFERENT company’s operator, which proves both ' +
    'that the portal works and that it shows one company — theirs — and not the one this run just created. ' +
    'It does NOT prove that the invitation EMAIL arrives: locally the backend posts to Mailjet in sandbox, which ' +
    'accepts and discards, and the message is unreadable on this machine. The staging record of 2026-12-03 is ' +
    'what proves that half, and the two records are complementary rather than either being complete. It also ' +
    'does not prove the LINKED branch (a contact who already has a Komtru account), nor a role change or a ' +
    'removal, which are permanent writes on a standing fixture that nothing needs.',
  sideEffects: [
    `Writes: one logistics company, "${ONBOARDED_COMPANY}", and one pending invitation on it. Both are DELETED ` +
      'by `pnpm local-check:seed` before the next run — the walk itself deletes nothing, because deciding what ' +
      'may be removed from a database is the seeder’s job.',
    'Email: one invitation handed to Mailjet in SANDBOX, which accepts and discards it. Nobody is written to, ' +
      'which is precisely what lets this walk press a button the staging walk will not — on staging ' +
      '`MAILJET_SANDBOX=false` and the same press sends real mail to a real address.',
    'Reads only in the partner portal: no invite is sent and no role is changed there.',
    'No money, and no trade.',
  ],
  status: 'implemented',
  steps: [...ONBOARD_A_COMPANY],
  findings: [],
});

/**
 * F-070's desktop walk: the same case, in a window a person on a laptop actually has.
 *
 * It rides on F-035's path rather than building its own, because the only honest way to look at
 * the issues-and-resolution screens is to have a real case in a real state — a funded trade, a
 * real dispute, both windows run out, and a real TrustOps decision on it. Re-seeding a case
 * directly into the database would prove the layout of a screen no user can reach.
 *
 * The step that does the work is `expectDesktop`, and it is worth saying why a layout assertion
 * belongs in a harness that otherwise only asserts behaviour. Every consumer-app walk runs at
 * 390x844 (`run.ts`), so for 44 features "Done" has only ever meant "works on a phone". It did
 * not mean the screen was usable on a desktop, and across all 108 routes in December 2026 it
 * mostly was not: 79 drew a 480px phone column marooned in a 1260px window. That was invisible to
 * every check in this repository, for months, because no check ever opened a wide window.
 */
const DESKTOP_ISSUES: readonly Step[] = Object.freeze([
  {
    viewport: 'desktop',
    as: 'widen the window to a laptop — every step until now has been a 390px phone',
  },

  // DX-26: the decision. The case this run actually decided, not a fixture.
  { go: '/trade/{{TRADE_ID}}/dispute/status', as: 'the buyer opens the case this run had decided' },
  { expectText: 'Dispute' },
  {
    expectDesktop: true,
    as: 'DX-26 — the decision uses the window, and no action is a bar across it',
  },
  {
    expectText: 'What happens next',
    as: 'the rail the reference puts beside the decision: the case timeline, moved out of the column',
  },
  // NOT "Financial state". The reference draws one on DX-26 and this screen deliberately has none:
  // it has read the DECISION, not the refund, and on this platform those are different numbers
  // (a refund returns the fee with it, Q4) at different moments (a refund with return begins at
  // agreement, not at delivery of the parcel). Asserting a money rail here would have the walk
  // enforce a claim the screen is not entitled to make. See `Resolved.tsx`.
  { shot: 'F-070-DX-26-decision' },

  // DX-30: the appeal, with the case timeline kept in view.
  { go: '/trade/{{TRADE_ID}}/appeal', as: 'the appeal the decision opens' },
  { expectDesktop: true, as: 'DX-30 — the form on the left, the case timeline beside it' },
  { shot: 'F-070-DX-30-appeal' },

  // DX-25: both sides' evidence, which the reference draws in two columns.
  { go: '/trade/{{TRADE_ID}}/dispute/evidence', as: 'the evidence both sides filed' },
  { expectDesktop: true, as: 'DX-25 — two columns, not one phone column' },
  { shot: 'F-070-DX-25-evidence' },

  // The proof that this is a layout a screen HAS, not a window it happens to fill: the same
  // screens at 390px are still the phone screens, unchanged.
  { viewport: 'phone', as: 'back to a phone — the phone layout must be untouched by all this' },
  { go: '/trade/{{TRADE_ID}}/dispute/status' },
  {
    expectText: 'What happens next',
    as: 'the rail becomes a section at the end of the page, not a column beside it',
  },
  { shot: 'F-070-still-a-phone-screen' },
]);

const desktopIssuesLocally = (stagingWalks: Readonly<Record<string, Walk>>): Walk => {
  const decide = decideADisputeLocally(stagingWalks);
  return {
    feature: 'F-070',
    title: 'Issues and resolution, in a desktop window (DX-25, DX-26, DX-30)',
    target: 'app',
    persona: 'buyer',
    alsoAs: ['seller', 'trustops'],
    proves:
      'The issues-and-resolution screens have a DESKTOP layout, on a real case: this run funds a trade, opens a ' +
      'dispute, runs both windows out, has TrustOps decide it (all of F-035), and then opens the buyer’s case, ' +
      'appeal and evidence screens in a 1280px window. Each one is asserted with `expectDesktop`, which fails ' +
      'both ways a mobile screen fails on a desktop — an action drawn as a bar across the window, and the 480px ' +
      'phone column left marooned in it. It then returns to 390px and checks the phone layout still reads the ' +
      'same, so the desktop work is an addition rather than a replacement. ' +
      'It does NOT prove DX-27 (return status), DX-28 (the seller’s return check) or DX-29 (settlement): this ' +
      'case was decided as a refund without a return and never went to mediation, so none of those three screens ' +
      'exists on it. It does not assert the reference’s pixel layout either — that is `pnpm visual-check`. ' +
      'It also does NOT assert a “Financial state” rail on the decision screen, and that absence is deliberate: ' +
      'the reference draws one on DX-26, but the screen has read the DECISION rather than the refund, and on ' +
      'this platform those are different numbers at different moments — a refund carries its fee back with it ' +
      '(Q4), and a refund with return begins when the parties agree rather than when the parcel arrives. A walk ' +
      'that demanded the rail would be enforcing a money claim the screen is not entitled to make.',
    sideEffects: [...decide.sideEffects],
    status: 'implemented',
    steps: [...decide.steps, ...DESKTOP_ISSUES],
    findings: [SETTLEMENT_HAS_NO_SCREEN],
  };
};

// ---------------------------------------------------------------------------------------------
// F-033 — the return track (RX-01, RX-02, RX-05, RX-07, and the steps Komtru does not run)
// ---------------------------------------------------------------------------------------------

/**
 * The words Y1 sends as the agreed note, copied from `web-app-ui/src/trade/dispute/words.ts`.
 *
 * Copied rather than imported: this tool does not depend on an app's source, and the app's own
 * comment calls the string FROZEN — a decision recorded with these words stays a return for ever, so
 * changing them would turn every earlier return back into a plain refund. If the two ever drift, this
 * walk fails on the `agree` step with "no open offer carries the agreed note", which is the right
 * failure: the app would have stopped recognising its own returns.
 */
const RETURN_AGREED_NOTE = 'Full refund; the item goes back, return shipping self-arranged.';

/** What the buyer types into Y1's "Anything to add?", which Y1 appends after the frozen note. */
const RETURN_IN_THEIR_WORDS = 'Local check: I will send it back by the courier we agreed on.';

const RETURN_CANNOT_BE_AGREED_IN_THE_APP =
  'A RETURN CANNOT BE REACHED BY ANY USER OF ANY APP, AND THIS WALK IS WHAT ESTABLISHES IT. A return is ' +
  'not a money outcome: Q10 records it as the agreed NOTE on a full refund, and the only code anywhere ' +
  'that writes that note is `respondToMediation`, when one party ACCEPTS the other’s settlement offer. ' +
  'A reviewer’s decision cannot produce one — `review.service.ts` hard-codes `agreedNote: null` — so ' +
  'mediation is the only door. The buyer can OFFER it: Y1 draws “Full refund with return” and calls ' +
  '`useProposeSettlement`, and this walk watches that offer reach the platform. Nobody can answer it. ' +
  '`useRespondToSettlement` has ZERO call sites in any app, nothing in `web-app-ui` reads ' +
  '`dispute.proposals`, and this run confirms the consequence on the screen: after the buyer offers the ' +
  'return, the SELLER’s own case screen says “Awaiting a response” and carries no trace of the offer, ' +
  'no amount, no accept and no decline. So every screen F-033 ships — RX-01, RX-02, RX-05, RX-07 — is ' +
  'correct and unreachable, and the 48h mediation window C13 gives the parties can only ever time out. ' +
  'The walk gets past it with the `agree` step, which sends the request the missing button would send ' +
  'from the seller’s own signed-in page (`mediation.ts`). NOTHING ELSE IS FAKED, and nothing in this ' +
  'record may be read as “a user agreed a return”. The screen that would is the fix; it is F-034’s ' +
  'Track C and the same missing flow F-035’s record names as DX-29.';

const RETURN_TRACK: readonly Step[] = Object.freeze([
  ...handoverAndArrival('F-033'),

  // ---- the buyer reports what went wrong (F-032's intake), which opens the case in MEDIATION ----
  { go: '/trade/{{TRADE_ID}}/dispute', as: 'the buyer opens Report an Issue on this run’s trade' },
  { expectText: 'Report an Issue' },
  { click: 'radio:Not as described', as: 'the reason a return is the natural outcome of' },
  {
    fill: 'label:Tell us what happened',
    value: 'Local check: the colour is wrong, so I would rather send it back and be refunded.',
  },
  { click: 'button:Continue to issue review' },
  { expectText: 'What you reported', as: 'the platform repeats the report back as a case' },
  {
    capture: 'dl[aria-label="What you reported"] div:has(dt:text-is("Case")) dd',
    into: 'CASE',
    as: 'remember the case code, so every later screen is asked about THIS case',
  },
  { shot: 'F-033-case-opened' },

  // ---- Y1: the buyer offers the return. This is the whole of what a user can do towards one. ----
  { go: '/trade/{{TRADE_ID}}/dispute/evidence', as: 'the buyer opens Y1, where the outcome is offered' },
  { expectText: 'Compare what was promised vs. what arrived' },
  {
    expectText: 'Desired outcome',
    as: 'Y1 offers the outcome picker while the case is still the parties’ own (MEDIATION)',
  },
  {
    click: 'radio:Full refund with return',
    as: 'the reference’s Track A outcome, and the only one on this screen the platform can carry',
  },
  {
    fill: 'label:Anything to add?',
    value: RETURN_IN_THEIR_WORDS,
    as: 'in their own words, which Y1 appends AFTER the frozen note',
  },
  { shot: 'F-033-Y1-offer-the-return' },
  { click: 'button:Submit for mediation' },
  {
    expectText: '{{CASE}}',
    as: 'the offer was accepted by the platform and the buyer is put back on their case',
  },

  // ---- and the wall. The one person who could accept it is never shown it. -------------------
  {
    go: '/trade/{{TRADE_ID}}/dispute/status',
    actor: 'seller',
    as: 'the seller opens the case the buyer has just made an offer on',
  },
  { expectText: '{{CASE}}', actor: 'seller', as: 'the same case' },
  {
    expectText: 'Awaiting a response',
    actor: 'seller',
    as: 'the platform still says the case is waiting on the parties',
  },
  {
    expectNoText: 'Full refund with return',
    actor: 'seller',
    as: 'and the offer is NOT on the seller’s screen — nothing in the app reads `dispute.proposals`',
  },
  {
    expectNoText: 'the item goes back',
    actor: 'seller',
    as: 'nor the agreed words it carries, so there is nothing here to accept or decline',
  },
  { shot: 'F-033-the-offer-the-seller-never-sees', actor: 'seller' },

  // The missing button, and ONLY the button. See `mediation.ts` and the finding above.
  {
    agree: RETURN_AGREED_NOTE,
    onTrade: '{{TRADE_ID}}',
    actor: 'seller',
    as: 'the seller accepts the offer through the platform’s own route, because no screen can (see the findings)',
  },

  // ---- RX-01: the buyer’s case is now a return ---------------------------------------------
  { go: '/trade/{{TRADE_ID}}/dispute/status', as: 'the buyer looks at the case again' },
  {
    expectText: 'Return agreed',
    as: 'RX-01 — H1 is replaced by the return banner, because the platform recorded a return',
  },
  {
    expectText: 'began when you agreed — it doesn’t wait for the return',
    as: 'and the money rule Q10 actually sets, said to the buyer in the banner',
  },
  {
    expectNoText: 'stays protected',
    as: 'NOT the reference’s Track A, which holds the escrow until the seller confirms the item is back',
  },
  {
    expectNoText: 'Return agreed — refund held',
    as: 'and the refund the platform really issued is not in trouble',
  },
  {
    expectText: 'Agreement recorded',
    as: 'the first step names the parties’ own agreement, not a reviewer’s decision (MEDIATED)',
  },
  {
    expectText: 'Send the item back',
    as: 'the return the platform actually has: a step, independent of the refund',
  },
  {
    expectText: 'Komtru doesn’t track returns yet.',
    as: 'said on the case itself, which is the whole of what Komtru does about the parcel',
  },
  {
    expectText: RETURN_IN_THEIR_WORDS,
    as: 'and the rail quotes what the two of them agreed, in the buyer’s own words',
  },
  { shot: 'F-033-RX-01-return-agreed' },

  // ---- RX-02: the buyer’s "Send It Back" --------------------------------------------------
  { click: 'link:How to send it back', as: 'the way RX-01 offers into the return' },
  { expectUrl: '/trade/{{TRADE_ID}}/return', as: 'RX-02’s own address, on this run’s trade' },
  { expectText: 'Return shipping is arranged between you', as: 'RX-02 — the buyer’s half' },
  { expectText: 'How will you send it back?', as: 'the method choice the reference draws' },
  {
    expectText: 'Park hub returns aren’t available yet',
    as: 'the first method, offered and honestly refused rather than drawn as if it worked',
  },
  { expectText: 'Courier pickup for returns isn’t available yet', as: 'and the second' },
  {
    expectNoText: 'Return Code',
    as: 'no Return Code, because there is no return record for one to belong to',
  },
  {
    expectText: 'Your refund began when you agreed, so nothing here waits on the parcel.',
    as: 'and the same money rule, on the screen where a buyer would expect the opposite',
  },
  { shot: 'F-033-RX-02-send-it-back' },

  // ---- RX-05: the SAME address, as the seller. The role decides, never the URL. --------------
  {
    go: '/trade/{{TRADE_ID}}/return',
    actor: 'seller',
    as: 'the seller opens the very same address the buyer is standing on',
  },
  {
    expectUrl: '/trade/{{TRADE_ID}}/return',
    actor: 'seller',
    as: 'the same path the buyer is on, to the character',
  },
  { expectText: 'The item is coming back', actor: 'seller', as: 'RX-05, not RX-02' },
  {
    expectNoText: 'How will you send it back?',
    actor: 'seller',
    as: 'and the buyer’s method choice is not on it — the side of the trade picked the screen',
  },
  {
    expectText: 'The refund began when you agreed',
    actor: 'seller',
    as: 'the seller is told the same thing about the money as the buyer',
  },
  {
    expectText: 'Not as described',
    actor: 'seller',
    as: 'why it is coming back, from the case the platform holds',
  },
  {
    expectText: RETURN_IN_THEIR_WORDS,
    actor: 'seller',
    as: 'and what was agreed, in the words the buyer typed',
  },
  {
    expectNoText: 'payout stays held',
    actor: 'seller',
    as: 'no held payout, because nothing on this platform holds one pending a return',
  },
  {
    expectNoText: 'Check the return',
    actor: 'seller',
    as: 'and no 48-hour check that would release or pause a refund already issued',
  },
  { shot: 'F-033-RX-05-return-incoming', actor: 'seller' },

  // ---- RX-07: the buyer’s refund, as the ledger wrote it -----------------------------------
  // THE STAGE THIS CAN ASSERT, AND WHY IT IS NOT “released”. RX-07’s hero says “Refund released” only of a
  // PROCESSED refund row, and on this stack a dispute refund is not processed for twenty minutes or more:
  // Paystack’s test mode answers `GET /refund/:id` with `pending`, and the ledger’s own poll (5s, doubling)
  // took 21, 21 and 43 minutes to see `processed` on the three dispute refunds this laptop has made before
  // today. A walk cannot stand still for that, and pausing until a provider makes its mind up would be
  // waiting out Paystack rather than checking the product.
  //
  // So this asserts the stage the platform really produced, and with it the guard that matters more: while
  // the ledger row is PROCESSING the screen must say the refund is on its way and must NOT say released.
  // That is exactly where the reference goes wrong — it opens “The seller confirmed the return, so…” — and
  // it is checked here against a real row rather than a fixture. The PROCESSED wording is covered by
  // `return-track.test.tsx`, which is a unit test and not a user; the record says so in those words.
  { go: '/trade/{{TRADE_ID}}/return/refund', as: 'RX-07, the refund RX-02 links to' },
  {
    expectNoText: 'We can’t see the refund yet',
    as: 'the platform really did issue a refund row when the two of them agreed',
  },
  {
    expectText: 'Refund on its way',
    as: 'and the screen says where that row actually is — PROCESSING, still at the provider',
  },
  {
    expectText: 'is being sent back to your original payment method',
    as: 'to the method the buyer paid with, and with no arrival time the platform has not promised',
  },
  {
    expectNoText: 'Refund released',
    as: 'NOT released, because the ledger has not said so — the word the reference gives away too early',
  },
  {
    expectNoText: 'seller confirmed',
    as: 'and it was not the seller confirming the return that started it, as the reference says',
  },
  {
    expectText: 'The refund',
    as: 'the ledger’s own lines, which is where every figure on this screen comes from',
  },
  {
    expectText: 'Returned with your refund',
    as: 'including Q4’s fee rule, which is why the refund is larger than the decision’s share',
  },
  { shot: 'F-033-RX-07-refund' },

  {
    go: '/trade/{{TRADE_ID}}/return/refund',
    actor: 'seller',
    as: 'the seller tries the buyer’s refund screen',
  },
  {
    expectText: 'This is the buyer’s refund',
    actor: 'seller',
    as: 'and is told whose it is instead of being shown it',
  },

  // ---- the tracked-return steps Komtru does not run, which answer rather than 404 ------------
  {
    go: '/trade/{{TRADE_ID}}/return/check',
    actor: 'seller',
    as: 'RX-06, the seller’s check of the returned item, which the reference makes the refund wait on',
  },
  { expectText: 'Check the Return', actor: 'seller', as: 'the address answers, under the step’s own name' },
  { expectText: 'Not available yet', actor: 'seller' },
  {
    expectText: 'Here the seller would check the returned item against the one on record.',
    actor: 'seller',
    as: 'and says what it would have been for, rather than drawing a check nothing performs',
  },
  {
    expectText: 'the refund began when you agreed',
    actor: 'seller',
    as: 'with the reason it is not here: the money rule this platform runs',
  },
  { shot: 'F-033-RX-06-not-available', actor: 'seller' },

  { go: '/trade/{{TRADE_ID}}/return/status', as: 'RX-04, following the parcel back' },
  { expectText: 'Return in Transit' },
  { expectText: 'Komtru doesn’t track returns yet.' },
  { click: 'link:Back to the return', as: 'and the way back it offers' },
  { expectText: 'Return shipping is arranged between you', as: 'lands on RX-02, the return there really is' },

  { go: '/trade/{{TRADE_ID}}/return/nonsense', as: 'and a step that is not a step at all' },
  { expectText: 'There is no such step in a return.', as: 'answered as a dead link, not as a return' },
  { shot: 'F-033-a-step-that-does-not-exist' },
]);

const returnTrackLocally = (stagingWalks: Readonly<Record<string, Walk>>): Walk => {
  const fund = fundEscrowLocally(stagingWalks);
  return {
    feature: 'F-033',
    title:
      'The return track — return agreed, send it back, return incoming, refund (RX-01, RX-02, RX-05, RX-07)',
    target: 'app',
    persona: 'buyer',
    alsoAs: ['seller'],
    proves:
      'F-033’s screens are right about a REAL return on a real funded trade. The walk funds a trade (the whole ' +
      'of F-024), ships it, receives it, and the buyer reports an issue from the inspection window and offers ' +
      '“Full refund with return” on Y1 — which is every step towards a return that a user of this product can ' +
      'take. It then shows the buyer’s RX-01 over the platform’s own decision and its own refund row, the ' +
      'buyer’s RX-02 with both shipping methods honestly unavailable, the SELLER’s RX-05 at the very same ' +
      'address (the side of the trade picks the screen, never the URL), RX-07 over the refund row the ledger ' +
      'wrote, and two of the tracked-return addresses answering honestly instead of drawing a return Komtru ' +
      'does not run. Every screen is checked against Q10 as the owner ruled it on 2026-12-13: the money moved ' +
      'at agreement, there is no return window, and no seller check pauses anything. ' +
      'IT DOES NOT PROVE THAT A USER CAN AGREE A RETURN, and must never be read as if it did. No screen in any ' +
      'app can accept a settlement offer, so the acceptance is sent through the platform’s own route from the ' +
      'seller’s own signed-in page — the missing button, and nothing else about the return is faked. See the ' +
      'findings. ' +
      'IT DOES NOT PROVE RX-07’S “Refund released” HERO either, and the step was not weakened to make it pass. ' +
      'Paystack’s test mode leaves a refund `pending` for twenty minutes or more on this stack — 21, 21 and 43 ' +
      'minutes on the three dispute refunds this laptop made before today — so the ledger row is still ' +
      'PROCESSING while the walk is standing on the screen. What the walk asserts instead is the half that ' +
      'matters more: with the row PROCESSING the screen says “Refund on its way” and does NOT say released, ' +
      'which is exactly where the reference goes wrong. The released wording is pinned by ' +
      '`return-track.test.tsx`, which is a unit test and not a user. ' +
      'It does not prove the appeal track on a mediated outcome either, and it reads no email.',
    sideEffects: [
      ...fund.sideEffects,
      'Writes, and NONE of it can be undone through any screen: a real dispute on a real funded trade, a real ' +
        'settlement offer from the buyer, and the seller’s acceptance of it. Accepting resolves the case in its ' +
        'own transaction (a MEDIATED decision row with the agreed note, a DISPUTE_SPLIT journal, a buyer refund ' +
        'row and RESOLVE_DISPUTE on the trade), and the platform offers no way back.',
      'Money: the full item amount is refunded to the buyer out of escrow, and the refund is really sent to ' +
        'Paystack’s test mode on this laptop. No clock is moved — a mediated agreement needs none.',
      'Messages: resolution notices to both parties. No staff is involved and no audit entry names one.',
    ],
    status: 'implemented',
    steps: [...fund.steps, ...RETURN_TRACK],
    findings: [RETURN_CANNOT_BE_AGREED_IN_THE_APP, RECEIPT_RACE],
  };
};

// ---------------------------------------------------------------------------------------------
// F-066 — ship through a logistics company
// ---------------------------------------------------------------------------------------------

/** The company the `logistics` persona is an admin of, as `personas.ts` creates it. */
const CARRIER = 'Staging Check Logistics';

/** What the courier types at `SHIPPED`, and what the buyer must then be able to read on their trade. */
const TRACKING_NUMBER = 'LC-F066-TRACK';

/** The detail screen's own words for what it withholds before the job is taken. */
const BOARD_DISCLOSURE =
  'While a job is only requested, Komtru shows the towns it runs between and how big the parcel is. ' +
  'The addresses and the people appear the moment you accept it.';

/** And for what it hands over once the job is theirs. */
/** The standing line under a company's row on X2, which is also part of the radio's accessible name. */
const COMPANY_ROW_TEXT = 'They come for the item and deliver it to the buyer';

const COURIER_WORKING_SET =
  'You have this job, so Komtru shows you what you need to run it: both addresses, what the parcel is, ' +
  'and each person’s first name. Their phone number appears when you are at that step, and not before.';

/**
 * X2's company branch: the seller hands a funded trade to a named logistics company.
 *
 * This walk used to WIDEN THE WINDOW to 834px here, and recorded the reason as its sharpest finding:
 * the chooser lived only in the ship workspace, `DispatchRoute` drew the phone's own dispatch step
 * below 768px, and so a seller on a phone could not pick a logistics company at all. F-066 passed
 * its check and was still unreachable by every real seller — the widening was the gap, written down.
 *
 * The branch is gone (2026-12-08). This walk now runs at 390px from end to end, which is the only
 * width that proves anything about the people who actually sell on Komtru.
 */
const SHIP_VIA_COMPANY: readonly Step[] = Object.freeze([
  { go: '/home', actor: 'seller', as: 'the seller opens the app' },
  { click: 'button:Sell', actor: 'seller', as: 'switch to the selling side' },
  { go: '/trades', actor: 'seller', as: 'open the trades they are selling' },
  {
    expectText: 'Ship it',
    actor: 'seller',
    as: 'the funded trade is waiting on the seller — which is itself proof the money arrived',
  },
  { go: '/trade/{{TRADE_ID}}', actor: 'seller', as: 'open the trade this run funded' },
  { expectText: 'Prepare and dispatch', actor: 'seller', as: 'the funds are protected and it is their move' },
  {
    click: 'link:Ship this order',
    actor: 'seller',
    as: 'on the 390px phone this walk has been on since it started, and never widened',
  },
  { expectText: 'Logistics: ready to ship', actor: 'seller', as: 'X2, the ship workspace' },
  { expectText: 'How will you send it?', actor: 'seller', as: 'the platform asks which way' },
  {
    expectText: CARRIER,
    actor: 'seller',
    as: 'the company is offered BY NAME, out of the platform’s own list of enabled companies',
  },
  {
    expectText: COMPANY_ROW_TEXT,
    actor: 'seller',
    as: 'and the row says what choosing it means',
  },
  { shot: 'F-066-X2-choose-a-company', actor: 'seller' },
  {
    // The accessible name of an `OptionCard` is its label AND its description, as the Park walk's
    // "radio:Local Check Motor Park 3 Local Check Way" already shows; `resolve` anchors a `radio:`
    // name with `^…$`, so the company's name on its own matches nothing.
    click: `radio:${CARRIER} ${COMPANY_ROW_TEXT}`,
    actor: 'seller',
    as: 'choose the company',
  },

  { expectText: 'Hand it to a courier', actor: 'seller', as: 'X3 — and nothing has been sent yet' },
  {
    expectText: 'What they charge is between you and them; Komtru does not hold or collect it.',
    actor: 'seller',
    as: 'the carriage fee is outside escrow (m2 §11), and the screen says so before the seller commits',
  },
  { shot: 'F-066-X3-ask-a-courier', actor: 'seller' },
  {
    click: `button:Ask ${CARRIER} to collect it`,
    actor: 'seller',
    as: 'the press that puts a real request on a real company’s board',
  },

  {
    expectText: `Waiting for ${CARRIER}`,
    actor: 'seller',
    as: 'the ask went through, and the trade is now parked at AWAITING_SHIPMENT',
  },
  {
    expectText: 'until a courier has it, the item is still yours and the funds stay protected',
    actor: 'seller',
    as: 'and the platform does NOT call it shipped, because nobody has collected anything',
  },
  {
    expectNoText: 'Marked as shipped',
    actor: 'seller',
    as: 'the self-arranged screen’s words are absent — this is the company branch',
  },
  { shot: 'F-066-X3-awaiting-courier', actor: 'seller' },
] as Step[]);

/**
 * T-162's board and detail, worked from `REQUESTED` to `DELIVERED` by the company that was asked.
 *
 * Two threads run through it and both are the feature rather than decoration.
 *
 * **The disclosure.** What a partner may be shown of a buyer and a seller was an owner decision of
 * 2026-12-05, and the progress note written before it landed still says the courier is told nothing
 * — "the pipeline is complete and the courier is never told where to go". That gap was closed the
 * same day (`34cf0d4e`). This walk is what settles which of the two is true: it asserts the
 * buyer's street is ABSENT while the job is only requested, and PRESENT the moment it is accepted,
 * on the same screen, two steps apart. Neither half means anything without the other.
 *
 * **The two refusals.** A rejection needs its reason and a shipment needs its tracking number, and
 * both are refused by the screen before the request goes. The walk presses each button with the
 * field empty and reads the refusal back. Note what that proves and what it does not: these are the
 * CLIENT's guards (`rejectionReasonError`, `trackingNumberError`). The platform enforces both as
 * well — `172 logistics tests` cover that — but a walk that never gets past the screen cannot say
 * so, and this record does not claim it.
 */
const COURIER_RUNS_THE_JOB: readonly Step[] = Object.freeze([
  { go: '/packages', actor: 'logistics', as: 'the courier opens their board' },
  { expectText: 'What your company has been asked to carry', actor: 'logistics' },
  {
    expectText: '{{TRADE_CODE}}',
    actor: 'logistics',
    as: 'this run’s trade is on it — the seller’s ask reached a different company’s portal',
  },
  {
    expectText: 'Aba, Abia → Aba, Abia',
    actor: 'logistics',
    as: 'the board says where the job runs between, which is what a company needs to decide to take it',
  },
  {
    expectNoText: '5 Local Check Way',
    actor: 'logistics',
    as: 'and NOT the buyer’s street — a board that carried one would hand the whole roster a home address',
  },
  { expectNoText: '+442079460101', actor: 'logistics', as: 'nor anybody’s number' },
  { shot: 'F-066-board-requested', actor: 'logistics' },

  { click: 'link:{{TRADE_CODE}}', actor: 'logistics', as: 'open the package' },
  {
    expectText: BOARD_DISCLOSURE,
    actor: 'logistics',
    as: 'the screen says what it is withholding and when it stops, rather than drawing a blank',
  },
  { expectText: 'Full address on accept', actor: 'logistics', as: 'at both ends of the journey' },
  { expectNoText: '5 Local Check Way', actor: 'logistics', as: 'and the address really is not there' },
  { shot: 'F-066-package-requested', actor: 'logistics' },

  // A refusal has to say why, and the screen will not send one that does not.
  { click: 'button:Reject', actor: 'logistics', as: 'start refusing the job' },
  {
    expectText: 'The seller reads this, then picks another way to ship.',
    actor: 'logistics',
    as: 'the field says who the reason is for',
  },
  { click: 'button:Send refusal', actor: 'logistics', as: 'try to send it with nothing written' },
  {
    expectText: 'Say why in a few words — the seller reads this.',
    actor: 'logistics',
    as: 'refused before the request went',
  },
  { expectText: 'Accept', actor: 'logistics', as: 'and the package is still REQUESTED — both choices stand' },
  { click: 'button:Cancel', actor: 'logistics', as: 'the courier is taking the job after all' },

  { click: 'button:Accept', actor: 'logistics', as: 'take the job' },
  {
    expectText: COURIER_WORKING_SET,
    actor: 'logistics',
    as: 'and what the platform will show changes with the job, in its own words',
  },
  {
    expectText: '5 Local Check Way',
    actor: 'logistics',
    as: 'the buyer’s address, which was withheld on this same screen one step ago',
  },
  {
    expectText: '6 Local Check Way',
    actor: 'logistics',
    as: 'and the seller’s, so the courier knows where to collect from',
  },
  { expectNoText: 'Full address on accept', actor: 'logistics', as: 'the holding line is gone' },
  {
    expectNoText: '+442079460102',
    actor: 'logistics',
    as: 'but still NO phone number at rest — that is asked for, one step at a time',
  },
  { shot: 'F-066-package-accepted', actor: 'logistics' },

  // PICKUP is the `ACCEPTED` stage's number, and only that stage's (`PACKAGE_CONTACT_STAGE`).
  {
    // Before the press, because `ContactReveal` swaps the button and this notice for the number:
    // the warning is what the courier reads while deciding to ask, which is the only time it means
    // anything.
    expectText: 'Komtru records that you asked. The number is shown for this step only.',
    actor: 'logistics',
    as: 'the screen warns that asking is recorded, before it is asked',
  },
  { click: 'button:Show the seller’s number', actor: 'logistics', as: 'ask for the number for THIS step' },
  { expectText: 'Call before you collect', actor: 'logistics' },
  { expectText: '+442079460102', actor: 'logistics', as: 'the seller’s, revealed one step at a time' },
  { shot: 'F-066-pickup-contact', actor: 'logistics' },

  { click: 'button:Mark picked up', actor: 'logistics', as: 'the courier has it' },
  { expectText: 'Picked up', actor: 'logistics' },
  { click: 'button:Mark packaged', actor: 'logistics' },
  { expectText: 'Packaged', actor: 'logistics' },

  // `SHIPPED` is the one stage that cannot be recorded on its own: the buyer follows it by a number.
  { click: 'button:Mark shipped', actor: 'logistics', as: 'try to ship it with no tracking number' },
  {
    expectText: 'Enter the tracking number the buyer will follow it by.',
    actor: 'logistics',
    as: 'refused before the request went',
  },
  { fill: 'label:Tracking number', value: TRACKING_NUMBER, actor: 'logistics' },
  { click: 'button:Mark shipped', actor: 'logistics' },
  {
    expectText: TRACKING_NUMBER,
    actor: 'logistics',
    as: 'the platform kept the number, and the detail reads it back off the platform',
  },
  { shot: 'F-066-package-shipped', actor: 'logistics' },

  // The other number, at the other end, and only now that the package is at that end's stage.
  {
    click: 'button:Show the buyer’s number',
    actor: 'logistics',
    as: 'the delivery step’s number, which this screen did not offer one stage ago',
  },
  { expectText: 'Call before you deliver', actor: 'logistics' },
  { expectText: '+442079460101', actor: 'logistics', as: 'the buyer’s' },

  { click: 'button:Mark delivered', actor: 'logistics', as: 'the buyer has it' },
  {
    expectText:
      'This package is delivered, which is the end of it — nothing else can be recorded against it.',
    actor: 'logistics',
  },
  { expectNoText: 'Mark delivered', actor: 'logistics', as: 'and the line offers nothing further' },
  { shot: 'F-066-package-delivered', actor: 'logistics' },
] as Step[]);

/**
 * The half that makes this a feature rather than a pipeline: the courier's work reaches the trade.
 *
 * Every step the portal took was published, not applied — `deliverPackage` says so in as many
 * words, and `applyDeliverySignal` is the only function on the platform that lets a signal move a
 * trade. So the two ends are where it is proved. `PARTNER_PORTAL` is a TRUSTED source
 * (`isTrustedSignal`: everything except a seller's own word is), and the trade was `SHIPPED`, so
 * design §6.2's arrow goes straight to `INSPECTION` — the buyer is never asked to confirm receipt,
 * because a courier already said so. That absence is asserted, not just the presence.
 */
const THE_TRADE_FEELS_IT: readonly Step[] = Object.freeze([
  {
    pause: 8_000,
    as: 'let the outbox carry `logistics.package.delivered` to the trades module’s subscriber',
  },
  { viewport: 'phone', as: 'back to the phone the buyer actually holds' },
  { go: '/trade/{{TRADE_ID}}', as: 'the buyer opens the trade the courier just delivered' },
  {
    expectText: 'Inspect the item',
    as: 'the inspection window is OPEN — the courier’s delivery moved the trade, with nothing typed by the buyer',
  },
  {
    expectText: 'You can accept the item, report an issue or ask for more time.',
    as: 'and the three things the buyer may now do',
  },
  {
    expectNoText: 'Confirm you have it',
    as: 'the buyer was never asked to confirm receipt, because a trusted partner had already said it arrived',
  },
  { expectNoText: 'Your item is in transit', as: 'and it is no longer in transit' },
  { shot: 'F-066-buyer-inspection-open' },

  { go: '/trade/{{TRADE_ID}}', actor: 'seller', as: 'and the seller opens the same trade' },
  {
    expectNoText: 'Ship this order',
    actor: 'seller',
    as: 'there is nothing left for the seller to dispatch — the company did it',
  },
  { shot: 'F-066-seller-after-delivery', actor: 'seller' },
] as Step[]);

const shipThroughACompanyLocally = (stagingWalks: Readonly<Record<string, Walk>>): Walk => {
  const fund = fundInAbaLocally(stagingWalks);
  return {
    feature: 'F-066',
    title: 'Ship a funded trade through a logistics company, end to end',
    target: 'app',
    persona: 'buyer',
    alsoAs: ['seller', 'logistics'],
    proves:
      'A seller ships a funded trade through a named logistics company, that company carries it in their own ' +
      'portal from REQUESTED to DELIVERED, and the delivery opens the buyer’s inspection window — the whole of ' +
      'F-066 in one run, on a trade this run paid for. The seller picks the company out of the platform’s own ' +
      'list and is told the carriage fee is not Komtru’s (m2 §11); the ask parks the trade at ' +
      'AWAITING_SHIPMENT and the screen is explicit that nothing has shipped. On the portal the package is ' +
      'worked a stage at a time, and the TWO REFUSALS are driven rather than described: a rejection with no ' +
      'reason and a shipment with no tracking number are both stopped. ' +
      'The DISCLOSURE is the assertion this walk exists for, because the feature’s own progress note says the ' +
      'courier is never told where to go, and that stopped being true on 2026-12-05. The same detail screen is ' +
      'asserted twice, two steps apart: the buyer’s street is ABSENT while the job is only requested and ' +
      'PRESENT once it is accepted, while a phone number is on neither — it is asked for by name, at the one ' +
      'stage it belongs to, and the screen says the platform records the asking. ' +
      'The last three steps are what make it a feature rather than a pipeline. `deliverPackage` only PUBLISHES; ' +
      'the trades module’s subscriber is what moves anything. Because PARTNER_PORTAL is a trusted source and ' +
      'the trade was SHIPPED, §6.2 sends it straight to INSPECTION — so the buyer finds the window already ' +
      'open and is NEVER asked to confirm receipt, which the walk asserts as an absence as well as a presence. ' +
      'It does NOT prove: a rejection actually being SENT and the seller reading it (the walk refuses an empty ' +
      'one, then accepts the job, because a rejected package is terminal and the run needs a live one); the ' +
      'PLATFORM’s own guards on those two fields, as opposed to the screen’s; a second company competing for ' +
      'the same trade; a 404 for another company’s package (no second company on this stack has a member to ' +
      'sign in as); or anything about a real courier, who on this laptop is a persona pressing buttons.',
    sideEffects: [
      ...fund.sideEffects,
      `Writes: one logistics package on "${CARRIER}", carried to DELIVERED, with its status-event log and two ` +
        'contact-reveal audit rows. The trade it belongs to ends in INSPECTION with its clock running.',
      'The funded trade is left in INSPECTION and is not accepted or disputed, so it times out on its own like ' +
        'every other trade a walk leaves behind.',
      'Nothing is sent to a real courier: the company, its operator and the portal are all on this laptop.',
    ],
    status: 'implemented',
    steps: [...fund.steps, ...SHIP_VIA_COMPANY, ...COURIER_RUNS_THE_JOB, ...THE_TRADE_FEELS_IT],
    findings: [
      'The feature map’s F-066 note is OUT OF DATE in the one place it matters. It says the courier payload ' +
        'carries “no address, no item, no party’s name or contact”, so “the pipeline is complete and the ' +
        'courier is never told where to go”. The owner decided the disclosure that same day and `34cf0d4e` ' +
        'shipped it; this walk drives both halves of it. The note should be corrected rather than carried, ' +
        'because it currently reads as an open blocker on a feature that does not have one.',
      '`deliverySignal.service.ts` still opens with `SEAM(T-087): logistics.package.delivered is not published ' +
        'by anything yet. When that module lands it subscribes to its own event in its module’s start()`. It ' +
        'has, and it does — `logistics/module.ts` subscribes and calls `applyDeliverySignalIn`. The comment is ' +
        'stale in a way that would tell the next reader the courier path is unfinished. One line to fix.',
      'HARNESS, fixed in this branch: `--app` moved only the PRIMARY actor, so a multi-actor consumer walk ' +
        'ran on TWO BUILDS at once. This walk is the seller’s with the buyer as primary, so the buyer funded on ' +
        'the overridden port while the seller — who does the whole of F-066 — stayed pinned to 3001, which on ' +
        'this laptop is ANOTHER WORKTREE’S app, three days stale and without the ship chooser. The walk failed ' +
        'on "the company is offered by name" and the failure screenshot showed a chooser with the company ' +
        'genuinely absent, which reads exactly like a product defect; the API was returning it the whole time, ' +
        'confirmed by curl and by driving the same screen by hand. `run.ts` now moves every actor standing on ' +
        'the walk’s own app and still leaves the portal, the console and the Park app on theirs. Worth knowing ' +
        'generally: a screenshot of the wrong build is indistinguishable from a bug.',
      'HARNESS, fixed in this branch: the walks had filled the buyer’s address book. `abaAddress` adds a NEW ' +
        'address at both ends on every Park or logistics run and nothing ever took them away, so ' +
        '`stagingcheckbuyer` reached MAX_ADDRESSES_PER_USER (20 live) and the next save was refused with ' +
        '"Archive one of your 20 addresses before adding another". `seed-local.mjs` now archives the walk-made ' +
        'labels — archiving, not deleting, because the cap counts only live rows and a trade’s terms carry ' +
        'their own snapshot. 35 were archived on the first run of it. This was blocking F-061 and F-062 too.',
      'A FALSE GUARD in the shared funding walk, and the same shape as the three the run log already lists. ' +
        '`expectNoText: "We couldn’t save that address"` PASSED on the run where the address was refused, ' +
        'because the platform’s refusal is "Archive one of your 20 addresses before adding another" — a ' +
        'different sentence. The walk then failed two steps later on a symptom, and the record pointed at the ' +
        'wrong thing until the screenshot was read. A guard written against one spelling of one refusal is not ' +
        'a guard against the refusal. It is in `walks.ts` (F-024) and so is left alone here: correcting a ' +
        'staging walk is a claim about a deployed screen, and no local run may make it.',
      'FIXED in this branch, and it was the finding that mattered most about this feature: a seller could not ' +
        'choose a logistics company on a phone, for the same reason Park could not be chosen on one. This walk ' +
        'used to widen the window to 834px to reach the chooser, which is not a thing a seller can do. ' +
        '`DispatchRoute` now renders the ship screen at every width and the walk runs at 390px throughout. ' +
        'Worth keeping: the earlier note said "the chooser is only drawn at or above 768px", and that was ' +
        'WRONG — the chooser has no width gate at all and `ShipMethodChoice` was written for mobile web in ' +
        'the first place. Nothing ROUTED a phone to it. Reading the finding as written would have bought a ' +
        'layout change nobody needed; a finding about a screen is worth re-reading against the code before ' +
        'it is acted on.',
    ],
  };
};

// ---------------------------------------------------------------------------------------------
// F-040 — merchant certification: applying for it, and a reviewer granting it
// ---------------------------------------------------------------------------------------------

/** The business this run applies as. The queue row, the case and the applicant all name it. */
const APPLICANT_BUSINESS = 'Local Check Trading Co';

/** A registration number in the shape SO3's own placeholder asks for, spaced as a person types it. */
const CAC_NUMBER_TYPED = 'RC 1487001';

/** The same number as the PLATFORM keeps it: it closes the space up before storing it. */
const CAC_NUMBER = 'RC1487001';

/**
 * SO1–SO4 and M2: an account that has never applied sends a merchant application.
 *
 * The `merchant` persona's ACTIVE MERCHANT capability is WRITTEN by the seeder, and LOCAL.md says
 * in as many words that "nothing about the APPLICATION is proven by them". This is the run that
 * drives it, on an account of its own — `applicant`, which the seeder puts back to "never applied"
 * every time, so the walk starts at SO1 rather than resuming somebody else's draft.
 *
 * It applies on a SEPARATE persona deliberately. `merchant` already holds the capability, so there
 * would be nothing to apply for; and certifying `seller` would quietly break F-082, whose whole
 * subject is the ₦2,000,000 daily cap that an ACTIVE MERCHANT lifts.
 *
 * The identity half is a real prerequisite, not decoration: §6.3 puts certification on top of
 * level 2, SO1 draws "Verify your ID first" and the application cannot be sent without it, and
 * this persona reached level 2 the honest way — a NIN and a liveness check the platform's own jobs
 * decided. The walk asserts the screen agrees rather than assuming it.
 */
const APPLY_FOR_CERTIFICATION: readonly Step[] = Object.freeze([
  // ---- M2, on an account that has never applied ----------------------------------------------
  { go: '/account/verification/merchant', as: 'the applicant opens merchant verification (M2)' },
  { expectText: 'Merchant verification' },
  {
    expectText: 'Your business isn’t verified yet',
    as: 'and the platform says so — this account has never applied, which the seeder guarantees',
  },
  {
    expectText: 'Until you are a merchant, the amount you can transact as a default seller is limited.',
    as: 'the screen says what certification is FOR before offering it',
  },
  { expectNoText: 'See your merchant status', as: 'there is no status to see yet' },
  { expectNoText: 'With our team', as: 'and nothing of this account’s is with anybody' },
  { shot: 'F-040-M2-never-applied' },
  { click: 'link:Start merchant verification' },

  // ---- SO1: the business ---------------------------------------------------------------------
  { expectText: 'Your business', as: 'SO1, the first of four steps' },
  {
    expectText: 'Identity already verified',
    as: 'the §6.3 prerequisite is MET, and met by a level the platform itself granted',
  },
  {
    expectNoText: 'Verify your ID first',
    as: 'so the screen never asks for the ID check again — the one thing that would stop this flow dead',
  },
  { fill: 'label:Business or shop name', value: APPLICANT_BUSINESS },
  { fill: 'label:Registered address', value: '7 Local Check Way' },
  { select: 'label:State', option: 'Lagos' },
  { select: 'label:City', option: 'Ikeja', as: 'from the platform’s own catalogue, not typed' },
  { shot: 'F-040-SO1-business' },
  { click: 'button:Continue to category' },

  // ---- SO2: what they sell -------------------------------------------------------------------
  { expectText: 'What you sell', as: 'SO2' },
  {
    expectText: 'This decides the inspection window and refund terms buyers see on your listings',
    as: 'the choice is told what it decides, because it is not a preference',
  },
  {
    click: 'button:Electronics 48h inspection standard',
    as: 'choose a category — the tile names the standard it carries',
  },
  { shot: 'F-040-SO2-category' },
  { click: 'button:Continue to verification' },

  // ---- SO3: the registration and its three documents -----------------------------------------
  { expectText: 'Business verification', as: 'SO3' },
  {
    expectText:
      'All three are required before you can send your application. A person checks them before any Verified Merchant badge is given.',
    as: 'and the screen is explicit that a HUMAN reads them',
  },
  {
    fill: 'label:CAC registration number',
    value: CAC_NUMBER_TYPED,
    as: 'typed with the space the placeholder shows',
  },
  {
    upload: 'section[aria-label="CAC certificate"] input[type="file"]',
    file: 'staging-check-document.png',
    as: 'the CAC certificate',
  },
  {
    upload: 'section[aria-label="CAC status report or memorandum"] input[type="file"]',
    file: 'staging-check-document.png',
    as: 'the status report',
  },
  {
    upload: 'section[aria-label="Proprietor or director ID"] input[type="file"]',
    file: 'staging-check-document.png',
    as: 'and the director’s ID — three real uploads through the files module, as KYC files',
  },
  { expectText: 'Attached. Tap to replace it', as: 'the platform took them' },
  { shot: 'F-040-SO3-documents' },
  {
    pause: 6_000,
    as: 'let the files finish: finalize answers 202 and the worker is a moment behind it (see F-061)',
  },
  { click: 'button:Continue to payout account' },

  // ---- SO4: the payout account --------------------------------------------------------------
  //
  // The one step of F-040 this run does not drive itself, and the reason is the payment provider
  // rather than the product: Paystack answers `createTransferRecipient` 403 on this key, so
  // `verifyPayoutAccount` never reaches VERIFIED, the screen says "Checking with your bank" for
  // ever, and NOBODY on this laptop can pass step four. The seeder therefore adds the account
  // through the platform's own endpoint and writes only the three columns the refused call would
  // have filled. See `seedVerifiedPayoutAccount`, and the findings below.
  { expectText: 'Payout Account', as: 'SO4, the last step' },
  {
    expectText:
      'Must match your verified name — this is what keeps payouts from being redirected if your account is ever compromised.',
    as: 'the name-match rule, stated on the screen (what enforces it is in the findings)',
  },
  {
    expectText: 'Pay into',
    as: 'a confirmed account is offered to pay into, which an unresolved one never is',
  },
  { expectText: 'Zenith Bank', as: 'under its bank’s name' },
  {
    expectNoText: 'Checking with your bank',
    as: 'the screen is not waiting on a bank',
  },
  {
    expectNoText: 'Add a bank account',
    as: 'nor asking for one — so the application can be sent, which is what this step gates',
  },
  { shot: 'F-040-SO4-payout' },
  { click: 'button:Confirm payout account', as: 'which is also the press that SENDS the application' },

  // ---- M2 again: with our team ---------------------------------------------------------------
  {
    expectText: 'With our team',
    as: 'the application is SUBMITTED, and the applicant is told where it is',
  },
  {
    expectText: 'The application can’t be changed while it is being reviewed.',
    as: 'and that it is out of their hands now',
  },
  {
    expectText: CAC_NUMBER,
    as: `the registration is on the status list, and NORMALISED — "${CAC_NUMBER_TYPED}" was typed and "${CAC_NUMBER}" is kept`,
  },
  { expectNoText: 'Start merchant verification', as: 'there is nothing left to start' },
  {
    expectNoText: 'You’re a verified merchant',
    as: 'and certification is NOT automatic — nothing has been granted',
  },
  { shot: 'F-040-M2-in-review' },
] as Step[]);

/**
 * OP-61: a reviewer takes the case and certifies the account.
 *
 * The decision is the feature's other half and it is a staff one — "a human decides, always" is the
 * console's own divider. Nothing here is a shortcut: the queue is the real queue, the case is the
 * one this run submitted, ownership has to be taken before anything can be decided, and the
 * approval needs both a reason and a cited policy before the button will fire. Both go to the Trust
 * Trail and the admin action log.
 *
 * The reviewer is `trustops` holding **KYC_ANALYST**, the narrowest of the three roles carrying
 * `merchant.application.view` and `.decide` (the others are SUPER_ADMIN and OPERATIONS_ADMIN). The
 * two refusal screens are asserted ABSENT, which is the only way to tell the role is doing the work
 * rather than the console being lax about it.
 */
const TRUSTOPS_CERTIFIES: readonly Step[] = Object.freeze([
  { go: '/merchant-applications', actor: 'trustops', as: 'the reviewer opens the queue (OP-61)' },
  { expectText: 'Merchant Applications', actor: 'trustops' },
  {
    expectNoText: 'Merchant applications are not part of your role',
    actor: 'trustops',
    as: 'KYC_ANALYST really does hold merchant.application.view',
  },
  {
    expectText: APPLICANT_BUSINESS,
    actor: 'trustops',
    as: 'and this run’s application is waiting, under the name the applicant typed minutes ago',
  },
  { shot: 'F-040-OP-61-queue', actor: 'trustops' },

  {
    click: `a[aria-label^="Review ${APPLICANT_BUSINESS}"]`,
    actor: 'trustops',
    as: 'open the case — the row is named for its business and its case number, which no walk can know',
  },
  { expectText: 'Merchant application', actor: 'trustops' },
  {
    expectNoText: 'This application is not part of your role',
    actor: 'trustops',
    as: 'the case itself opens for this role too',
  },
  {
    expectText: CAC_NUMBER,
    actor: 'trustops',
    as: 'the reviewer reads the number this run entered, not a fixture',
  },
  {
    expectText: '7 Local Check Way',
    actor: 'trustops',
    as: 'and the address with it — the application crossed the apps intact',
  },
  { shot: 'F-040-OP-61-case', actor: 'trustops' },

  {
    expectText: 'Nobody owns this application yet. Take it to decide it.',
    actor: 'trustops',
    as: 'nothing may be decided by somebody who has not taken the case',
  },
  { expectNoText: 'Record decision', actor: 'trustops', as: 'so there is no decision to record yet' },
  { click: 'button:Take this application', actor: 'trustops' },
  {
    expectNoText: 'Your role can read merchant applications but not decide them.',
    actor: 'trustops',
    as: 'KYC_ANALYST holds .decide as well as .view',
  },
  { expectText: 'Your decision', actor: 'trustops', as: 'and the panel is now theirs' },

  { click: 'radio:Approve', actor: 'trustops', as: 'the outcome' },
  {
    expectText: 'Certifies this account in one step',
    actor: 'trustops',
    as: 'the console says what approving will do before it is done',
  },
  {
    fill: 'label:Reason',
    value: 'Local check: CAC number and all three documents present and consistent with the account.',
    actor: 'trustops',
  },
  {
    fill: 'label:Policy cited',
    value: 'Design §6.3, trade roles and certification',
    actor: 'trustops',
    as: 'a decision with no policy cited cannot be recorded — the button stays disabled without it',
  },
  { shot: 'F-040-OP-61-decision', actor: 'trustops' },
  { click: 'button:Record decision', actor: 'trustops' },
  { expectText: 'Decision recorded', actor: 'trustops', as: 'the platform took it' },
  {
    expectText: 'Design §6.3, trade roles and certification',
    actor: 'trustops',
    as: 'and the case now carries the policy this reviewer cited, which is the point of citing one',
  },
  { shot: 'F-040-OP-61-decided', actor: 'trustops' },
] as Step[]);

/** SO5 and M2: the applicant is a merchant, because a person said so. */
const THE_APPLICANT_IS_A_MERCHANT: readonly Step[] = Object.freeze([
  { go: '/account/verification/merchant', as: 'the applicant looks again' },
  {
    expectText: 'See your merchant status',
    as: 'M2 has changed, and only the staff decision could have changed it',
  },
  { expectNoText: 'With our team', as: 'it is no longer with anybody' },
  { shot: 'F-040-M2-approved' },

  { click: 'link:See your merchant status' },
  {
    expectText: 'You’re a verified merchant',
    as: 'SO5 — the capability is ACTIVE, earned by an application this run actually made',
  },
  {
    expectNoText: 'You’re not a merchant yet',
    as: 'and the screen that was true ten minutes ago is gone',
  },
  { shot: 'F-040-SO5-verified' },
] as Step[]);

const certifyAMerchantLocally = (): Walk => ({
  feature: 'F-040',
  title: 'Apply for merchant certification, and have a reviewer grant it',
  target: 'app',
  persona: 'applicant',
  alsoAs: ['trustops'],
  proves:
    'An account that has never applied becomes a certified merchant by applying — the whole of F-040 in one ' +
    'run, and the first time anything in this repository has driven a merchant APPLICATION rather than ' +
    'writing its end state. LOCAL.md asks for exactly this: the `merchant` persona’s capability is WRITTEN ' +
    'by the seeder, and the file says plainly that "nothing about the APPLICATION is proven by them". ' +
    'The applicant walks SO1 to SO4 — the business, the category and the inspection standard it carries, the ' +
    'CAC number with three real uploads, and the payout account SO4 will not send an application without — ' +
    'and the press that chooses the account is the same one that sends it. M2 then says it is with the team ' +
    'and refuses to be changed, and says nothing about a badge. ' +
    'A reviewer holding KYC_ANALYST — the narrowest role carrying `merchant.application.view` and `.decide` ' +
    '— finds it in the real queue under the name the applicant typed, reads the number and the address back, ' +
    'takes the case (nothing can be decided before that, which the walk asserts both ways), and approves it ' +
    'with a reason and a cited policy, neither of which the button will fire without. The applicant’s own ' +
    'screen then says "You’re a verified merchant". The certification is therefore DECIDED by the platform ' +
    'on a staff instruction, never asserted by a seeder. ' +
    'The identity prerequisite is satisfied rather than bypassed: §6.3 puts certification on top of level 2, ' +
    'and this persona reached level 2 the way `seller` does — a NIN and a liveness check the platform’s own ' +
    'jobs decided. SO1 is asserted to say "Identity already verified" and NOT "Verify your ID first". ' +
    'It does NOT prove: that a payout account can be ADDED. That is F-037’s feature, and it cannot be ' +
    'driven on this laptop at all — Paystack answers `createTransferRecipient` 403 for every test account ' +
    'tried, so `verifyPayoutAccount` never reaches VERIFIED and SO4 says "Checking with your bank" for ' +
    'ever. The seeder adds the account through the platform’s own endpoint and writes ONLY the three ' +
    'columns that refused call would have filled; everything else about the row is the platform’s. ' +
    'Nor does it prove: the CHANGES_REQUESTED or REJECTED branches (each one ends or rewinds the ' +
    'application, and this run needs the one that certifies); that a document is READ, since all three ' +
    'uploads are the same placeholder image and no criterion inspects them; the storefront and the Trust ' +
    'Passport badge that approval also creates, which belong to F-041 and F-043; or anything about a real ' +
    'CAC registry, which Komtru does not call.',
  sideEffects: [
    'Writes: one merchant application on the `applicant` persona, carried to APPROVED, with its three ' +
      'documents, its event log, a merchant profile, a badge and an ACTIVE MERCHANT capability. ' +
      '`pnpm local-check:seed` removes all of it before the next run — the walk itself deletes nothing, ' +
      'because deciding what may leave the database is the seeder’s job and not a walk’s.',
    'Writes: nothing about the payout account — the SEEDER makes that, before the walk starts, against the ' +
      'payment provider’s own published test account number. No real account is named and no money moves.',
    'Writes: one admin action log entry and one Trust Trail entry for the approval, carrying the reason and ' +
      'the policy the reviewer cited. Those are the record of a staff decision, and are deliberately kept.',
    'The `merchant` persona is untouched, and so is `seller`: this walk applies on an account of its own ' +
      'precisely so that F-082’s daily-cap fixture goes on meaning what it means.',
    'No trade, and no money.',
  ],
  status: 'implemented',
  steps: [...APPLY_FOR_CERTIFICATION, ...TRUSTOPS_CERTIFIES, ...THE_APPLICANT_IS_A_MERCHANT],
  findings: [
    'SO4 CANNOT BE PASSED on this laptop, and the cause is the payment provider rather than Komtru. ' +
      '`verifyPayoutAccount` resolves the account name, reads the name-match verdict and then calls ' +
      '`createTransferRecipient`, which Paystack answers 403 — "Sorry, We can’t make the transfer to this ' +
      'recipient at the moment" — for 0000000000/057, 0000000000/044 and every other test pair tried ' +
      'directly against the API with this key. The call that fails is the RECIPIENT one; the name resolves ' +
      'fine. So the account stays PENDING_VERIFICATION, SO4 draws "Checking with your bank" and never ' +
      'leaves it, and the merchant application can never be sent. It is a Paystack business setting — ' +
      'transfers are not enabled behind this test key — and not a line of code here, but it stops F-037 ' +
      'dead locally, and it would stop F-040 dead on any deployment whose Paystack business is in the same ' +
      'state. Worth confirming on staging before F-040 is called released.',
    'A retry storm sits behind that 403. The verify job THROWS rather than failing the account — rightly, ' +
      'because an outage must be retried — so BullMQ re-runs it, and the retry calls `bank.resolve` again, ' +
      'which Paystack then answers 429. The worker log for one run of this walk holds six provider ' +
      'failures for one account: three 403s on the recipient and three 429s on the resolve behind them. ' +
      'Nothing on any screen says so; the applicant sees "Checking with your bank" and waits.',
    'The name-match promise on SO4 is kept only when there is something to match against. The screen says ' +
      '"Must match your verified name", and `verifyPayoutAccount` does refuse a MISMATCH — but only when ' +
      '`readNameMatch` finds a verdict on record. For a first-time applicant there is none, and the ' +
      'account is then accepted on the provider’s resolution alone, which is what the owner decided. The ' +
      'sentence is stronger than the rule for exactly the people most likely to read it.',
    'HARNESS, fixed in this branch: `guardFunding` installed its route with `void page.route(...)`, and an ' +
      'un-handled rejection there kills the process. It fires only when the page has gone — which on this ' +
      'runner means the browser is closing because the run ALREADY failed — so Node killed the process ' +
      'while the real error was still unwinding, and nothing was written at all. The first run of this ' +
      'walk printed "page.route: Target page, context or browser has been closed" and left an empty record ' +
      'directory; the actual message, once the rejection was caught, was that ' +
      'KOMTRU_STAGING_CHECK_PASSWORD had not been exported. The guard now records an install failure as a ' +
      'refusal while the page is still open, and stays quiet once it is not.',
  ],
});

// ---------------------------------------------------------------------------------------------
// F-067 / F-072 — arrive, home and discover, at a width a person actually has

/**
 * The merchant's passport is DX-08's subject because DX-08's subject is a seller worth checking:
 * the reference draws a verified business with a record behind it, and the record is the content
 * the wide layout is there to give room to.
 */
const PASSPORT_SLUG = 'stagingcheckmerchant';

/**
 * F-067 / F-072's walk: the discover journey in a laptop window and on a tablet.
 *
 * Five of these screens were built responsive on 2026-11-22 and merged, and **nothing has ever
 * opened them above 390px.** That is not a gap peculiar to this journey — `expectDesktop`'s own
 * note records that every consumer-app walk runs at 390x844, so "Done" has meant "works on a
 * phone" for every feature in this repository. This walk is the first to ask the question of the
 * home and discover screens, which are the screens a person meets first and the ones most likely
 * to be someone's only impression of the product on a laptop.
 *
 * It is deliberately thin on content assertions. The content is F-015's and F-016's and is proven
 * by their own walks; re-asserting it here would make this walk fail for reasons that have nothing
 * to do with width. What it adds is `expectDesktop` on each route, the one piece of DX-08 that
 * exists only at width, and the return to 390px that keeps the phone honest.
 */
const discoverAtWidthLocally = (): Walk => ({
  feature: 'F-067',
  title: 'Arrive, home and discover, at a desktop’s and a tablet’s width (DX-05, DX-06, DX-08, DX-09)',
  target: 'app',
  persona: 'buyer',
  proves:
    'The home and discover screens have a layout for the window they are opened in. DX-05 (home), DX-06 ' +
    '(search), DX-09 (find a trade by code) and DX-08 (a seller’s public Trust Passport) are each opened in a ' +
    '1280px window and asserted with `expectDesktop`, which fails both ways a phone screen fails on a desktop ' +
    '— an action painted as a bar across the window, and the 480px phone column left marooned in it. DX-08 is ' +
    'also asserted on the one thing the reference asks of it that exists only at width: the Start a Trade ' +
    'panel beside the record rather than under it, carrying the promise that nothing is paid until the terms ' +
    'are accepted. The same four screens are then opened at 834px for TX-04, TX-05 and TX-06, and the walk ' +
    'returns to 390px and checks the phone drawing still reads the same, so the width work is an addition ' +
    'rather than a replacement. ' +
    'DX-02 (identity verification, which is `/account/verification` in this app, not `/verify`) is opened ' +
    'at 1280px and at 834px as the `buyer`, who is below IDENTITY_VERIFIED, so the submission start is the ' +
    'screen drawn; its right column carries “Why we ask” from `md` up, asserted present at both widths and ' +
    'ABSENT at 390px, the same words each time. ' +
    'It does NOT prove DX-05’s new-user empty state: this persona has a history, and an empty home needs an ' +
    'account that has never traded. It does not prove DX-02’s form once opened (the NIN or BVN fields) or ' +
    'the reference’s “Progress: step 2 of 4” panel, which is deliberately not built because nothing ' +
    'supplies a step count or a time estimate, and DX-07 is not in scope at all — it browses a catalogue that was withdrawn with F-041. It is ' +
    'not a pixel check against the reference either; that is `pnpm visual-check`.',
  sideEffects: ['Reads only. No trade, no money, no email, and nothing written to this laptop’s Postgres.'],
  status: 'implemented',
  steps: [
    { viewport: 'desktop', as: 'open a laptop window — every walk before F-070 ran only at 390px' },

    // DX-05: home.
    { go: '/home', as: 'the buyer’s home' },
    { expectDesktop: true, as: 'DX-05 — home uses the window it was given' },
    { shot: 'F-067-DX-05-home-desktop' },

    // DX-06: search, with its filters in a column beside the results.
    { go: '/search', as: 'discover: search' },
    { expectDesktop: true, as: 'DX-06 — the filters in a column, the results beside them' },
    { shot: 'F-067-DX-06-search-desktop' },

    // DX-09: find a trade by code.
    { go: '/find', as: 'discover: find a trade by its code' },
    { expectDesktop: true, as: 'DX-09 — the code on the left, the result on the right' },
    { shot: 'F-067-DX-09-find-desktop' },

    // DX-02: identity verification.
    { go: '/account/verification', as: 'the verification screen' },
    { expectText: 'Verify your identity' },
    { expectDesktop: true, as: 'DX-02 — the form and the checklist side by side' },
    {
      expectText: 'Only a Verified badge',
      as: 'and the right column says who sees the result, which the reference puts under "Why we ask"',
    },
    { expectText: 'The outcome, not the raw numbers', as: 'and what is kept' },
    { shot: 'F-067-DX-02-verify-desktop' },

    // DX-08: the public Trust Passport, and the one thing the reference asks of its wide drawing.
    { go: `/passport/${PASSPORT_SLUG}`, as: 'a seller’s public Trust Passport' },
    { expectText: 'Trust Passport' },
    { expectDesktop: true, as: 'DX-08 — the record uses the window' },
    {
      expectText: 'Agree on the terms first. Nothing is paid until you accept the agreement.',
      as: 'the Start a Trade panel the reference keeps in view, which the phone does not draw',
    },
    { shot: 'F-067-DX-08-passport-desktop' },

    // TX-04, TX-05, TX-06: the same journey on a tablet.
    { viewport: 'tablet', as: 'a tablet — the same screens at 834px' },
    { go: '/account/verification', as: 'the verification screen on a tablet' },
    { expectText: 'Verify your identity' },
    { expectTablet: true, as: 'DX-02 at a tablet — the form is not the phone column' },
    { expectText: 'Only a Verified badge', as: 'and "Why we ask" starts at `md`, so a tablet gets it too' },
    { go: '/home' },
    { expectTablet: true, as: 'TX-04 — home is not a phone column on a tablet either' },
    { go: '/search' },
    { expectTablet: true, as: 'TX-05 — search keeps its two columns' },
    { go: `/passport/${PASSPORT_SLUG}` },
    { expectTablet: true, as: 'TX-06 — the passport uses a tablet’s width' },
    {
      expectText: 'Agree on the terms first. Nothing is paid until you accept the agreement.',
      as: 'and the rail starts at `md`, so a tablet gets it too',
    },
    { shot: 'F-067-TX-06-passport-tablet' },

    // The phone, unchanged. Without this the walk would prove a desktop layout had been added and
    // say nothing about what it cost — which is how the ship chooser came to be unreachable.
    { viewport: 'phone', as: 'back to 390px — the phone drawing must be untouched by all of it' },
    { go: `/passport/${PASSPORT_SLUG}` },
    { expectText: 'Trust Passport', as: 'the passport still reads on a phone' },
    {
      expectText: 'Badges earned',
      as: 'and still carries the record and the checks, in the one column F-016 drew',
    },
    /*
     * The other half of the assertion two steps up, and the reason it is here: the rail's copy is
     * `hidden md:block`, so it is in the phone's DOM and only `display: none` keeps it off the
     * screen. A positive assertion alone would pass whether or not the width mattered. Asserting
     * the SAME string absent at 390px is what makes the pair prove the rail is a thing the width
     * buys. Same string, deliberately — a negative written in different words from its positive is
     * the false-guard shape this log has recorded four times.
     */
    {
      expectNoText: 'Agree on the terms first. Nothing is paid until you accept the agreement.',
      as: 'and the rail’s promise is NOT on the phone — the same words the desktop asserted',
    },
    {
      expectText: 'Start a Trade with',
      as: 'the phone keeps the bar F-016 pinned to the foot of the column',
    },
    { shot: 'F-067-still-a-phone-screen' },

    // DX-02 on the phone: the form is still there and "Why we ask" is not. Same string as the
    // desktop's positive, for the reason given above the passport pair.
    { go: '/account/verification', as: 'the verification screen on a phone' },
    { expectText: 'Verify your identity', as: 'the start of the form is still drawn' },
    {
      expectNoText: 'Only a Verified badge',
      as: 'and "Why we ask" is NOT on the phone — the same words the desktop asserted',
    },
  ],
  findings: [
    'The passport’s own neighbours have no layout above a phone. `ReportOrBlock` (I4), `PassportTabs` ' +
      '(I2, the About and Reviews tabs) and `MyPassport` (Customer-6) are `ScreenColumn` with not one `md:` ' +
      'or `lg:` rule between them, so each is a 480px column in a 794px tablet window and a 1260px desktop ' +
      'one. Measured, not guessed: pointing this walk’s tablet assertion at ' +
      '`/passport/:slug/report` fails with “the widest thing on this screen is 480px inside a 794px ' +
      'window”. DX-08 is reached from the passport and these three are reached from DX-08, so the journey ' +
      'is wide for one screen and narrow for the next three. They belong to F-071 (DX-36, the Trust ' +
      'Passport in the account journey) rather than to F-067, and they want their own ticket.',
  ],
});

/**
 * F-072's walk: propose, agree and fund a trade on a tablet (TX-07, TX-07B, TX-08, TX-09, TX-10) and log in (TX-01).
 *
 * Built FROM `fundEscrowLocally`, so the journey that is asserted at width is the journey F-024 proves
 * end to end, a real trade funded through the provider's own test checkout, and cannot drift from it.
 * The differences are the window (both people are on an 834px tablet from the first step) and the
 * assertions this adds at each of the five screens. Nothing about the money is changed.
 *
 * `expectTablet` measures two things, a painted action wider than a button and a content area that is
 * still a phone's column, and that is all it measures. It does NOT see whether two panels are side
 * by side. Where a screen's width treatment is a block that exists only from `md` up (the propose
 * workspace's "Contract so far"), the walk asserts the same words present at 834px and absent at 390px.
 */
const proposeAndFundAtWidthLocally = (stagingWalks: Readonly<Record<string, Walk>>): Walk => {
  const fund = fundEscrowLocally(stagingWalks);
  const steps: Step[] = [
    { viewport: 'tablet', as: 'the buyer is on a tablet' },
    { viewport: 'tablet', actor: 'seller', as: 'and so is the seller' },
  ];
  const seen = new Set<string>();
  const once = (key: string, ...add: Step[]): Step[] => {
    seen.add(key);
    return add;
  };
  for (const step of fund.steps) {
    steps.push(step);
    const seller = step.actor === 'seller';
    if (!('expectText' in step)) continue;
    const text = step.expectText;
    if (!seller && text === 'Tell us what you’re buying') {
      steps.push(
        ...once('TX-07 start', {
          expectTablet: true,
          as: 'TX-07 — the first stage is not a phone column on a tablet',
        }),
      );
    }
    if (!seller && text === 'Item & delivery') {
      steps.push(
        ...once(
          'TX-07',
          { expectTablet: true, as: 'TX-07 — item and delivery, the stage the reference draws' },
          { expectText: 'Updates as you type', as: 'with the contract so far beside it' },
          { shot: 'F-072-TX-07-item-and-delivery' },
          // The same page, narrowed: a form being typed into survives a resize, so this is the SAME
          // screen at 390px and the negative half of the pair above, in the same words.
          { viewport: 'phone', as: 'the same stage, narrowed to 390px' },
          { expectText: 'Item & delivery', as: 'it is still the stage the buyer was on' },
          {
            expectNoText: 'Updates as you type',
            as: 'and the contract preview’s “Updates as you type” is NOT on the phone — the same words the tablet asserted',
          },
          { viewport: 'tablet', as: 'and back to the tablet to carry on' },
        ),
      );
    }
    if (seller && text === 'Trade Request') {
      steps.push(
        ...once(
          'TX-08',
          { expectTablet: true, actor: 'seller', as: 'TX-08 — the seller reviews the request on a tablet' },
          { shot: 'F-072-TX-08-request-review', actor: 'seller' },
        ),
      );
    }
    if (seller && text === 'Item Details') {
      steps.push(
        ...once(
          'TX-07B',
          { expectTablet: true, actor: 'seller', as: 'TX-07B — the seller completes the trade on a tablet' },
          { shot: 'F-072-TX-07B-complete', actor: 'seller' },
        ),
      );
    }
    if (!seller && text === 'Review & Accept') {
      steps.push(
        ...once('accept', {
          expectTablet: true,
          as: 'the buyer’s acceptance of the completed terms (CT-B7)',
        }),
      );
    }
    if (!seller && text === 'Fund & Protect') {
      steps.push(
        ...once(
          'TX-10',
          { expectTablet: true, as: 'TX-10 — Fund & Protect, the methods and the order summary' },
          { expectText: 'Total to pay', as: 'and the order summary the reference draws beside the methods' },
          { shot: 'F-072-TX-10-fund-and-protect' },
        ),
      );
    }
  }
  const radio = steps.findIndex((step) => 'click' in step && step.click.startsWith('radio:Debit card'));
  if (radio === -1) throw new Error('F-024 no longer chooses a card.');
  // TX-09: the trade as it reads between acceptance and payment. The buyer has just accepted, so the
  // agreement exists and nothing is paid; they step to the trade and then back to the payment.
  steps.splice(
    radio,
    0,
    {
      captureUrl: '/trade/([0-9a-f-]{36})',
      into: 'TRADE_ID',
      as: 'remember which trade this run created',
    },
    { go: '/trade/{{TRADE_ID}}', as: 'TX-09 — the agreed trade, before it is paid for' },
    { expectText: 'Agreed terms' },
    { expectTablet: true, as: 'TX-09 — terms agreed is not a phone column on a tablet' },
    { shot: 'F-072-TX-09-terms-agreed' },
    { go: '/trade/{{TRADE_ID}}/fund', as: 'back to the payment' },
    { expectText: 'Choose how to pay' },
  );
  for (const key of ['TX-07 start', 'TX-07', 'TX-08', 'TX-07B', 'accept', 'TX-10']) {
    if (!seen.has(key)) throw new Error(`F-024 no longer has the screen the “${key}” assertion hangs off.`);
  }

  steps.push(
    // TX-01: log in. Signing out is the only way a walk that arrived signed in can see the screen.
    { viewport: 'phone', as: 'TX-01 — back to 390px, and sign out to see the log in screen' },
    { go: '/account' },
    { click: 'button:Sign out' },
    // Signing out ends in a full document load of `/`; navigating before it lands aborts the load.
    { pause: 3_000, as: 'let the sign-out finish its own redirect' },
    { go: '/login', as: 'the log in screen, on a phone' },
    { expectText: 'Log in' },
    {
      expectNoText: 'Have a Trade Code?',
      as: 'a phone has no Trade Code line under the form (it is drawn from a tablet up)',
    },
    { expectNoText: 'Trade with strangers, protected.', as: 'and no headline over it' },
    { viewport: 'tablet', as: 'a tablet — TX-01' },
    { go: '/login' },
    { expectText: 'Trade with strangers, protected.', as: 'TX-01 — the headline over the centred card' },
    {
      expectText: 'Have a Trade Code?',
      as: 'and the Trade Code entry one tap away, which the reference draws',
    },
    { shot: 'F-072-TX-01-login-tablet' },
    { viewport: 'desktop', as: 'a desktop — DX-01, the same screen' },
    { go: '/login' },
    { expectText: 'Trade with strangers, protected.', as: 'DX-01 — the brand story beside the form' },
    { shot: 'F-072-DX-01-login-desktop' },
  );

  return {
    ...fund,
    feature: 'F-072',
    title:
      'Propose, agree and fund a trade, and log in, on a tablet (TX-07, TX-07B, TX-08, TX-09, TX-10, TX-01)',
    proves:
      'The propose-and-fund screens have a layout for a tablet, on a real trade. Both people are in an 834px ' +
      'window from the first step and the walk is F-024’s, so a buyer asks a seller for an item (TX-07), the ' +
      'seller reviews the request (TX-08) and completes it (TX-07B), the buyer accepts, the agreed trade is ' +
      'opened before it is paid for (TX-09) and then funded through the provider’s own test checkout (TX-10). ' +
      'Each of the five is asserted with `expectTablet`, which fails both ways a phone screen fails on a ' +
      'tablet: an action painted as a bar across the window, and the 480px phone column left in the middle ' +
      'of it. TX-07’s contract preview (“Updates as you type”) is asserted present at 834px and, on the same stage narrowed to ' +
      '390px, ABSENT, the same words, because it is `hidden md:block` and so sits in the phone’s DOM. TX-01 is then asserted by signing out: ' +
      'the headline and the Trade Code entry under the card at 834px, and neither on a phone. ' +
      'It does NOT see whether two panels are side by side (`expectTablet` measures the widest block under ' +
      '`<main>`, not the columns in it), does not prove the sticky pay bar, and is not a pixel check ' +
      'against the reference; that is `pnpm visual-check`, which still compares tablet screens at 560px.',
    sideEffects: [
      ...fund.sideEffects,
      'Ends by signing the buyer out of this walk’s own browser session. Nothing else is changed.',
    ],
    steps,
    findings: [
      'The first run of this walk failed at two screens, which is what it was written to find. The seller’s ' +
        'request review (`SellerRequest`) and the buyer’s acceptance of the completed terms (`ReviewAccept`) were ' +
        'both `ScreenColumn`: a 480px phone column in the middle of an 834px window, merged on 2026-11-22 with ' +
        'the rest of the propose batch and asserted by nothing. Both now use `ProposeWorkspace`, the frame ' +
        '`AnswerProposal` already used, with the decision beside what is being decided; a phone stacks them in ' +
        'the order it always did.',
      'TX-08’s drawing (“Accept proposal / Counter-proposal / Decline”) is the screen a proposal opens, ' +
        '`AnswerProposal`. This journey never reaches it: the buyer’s start screens only send REQUESTS, whose ' +
        'details the seller supplies, so the seller meets `SellerRequest` instead. TX-08 is asserted here on ' +
        '`SellerRequest`, the seller’s review in the journey a person can actually take; `AnswerProposal` ' +
        '(a counter-proposal received) is not walked and is still asserted by nothing at any width.',
      '“Contract so far” and “Order summary” are `aria-label`s on the preview column, not text, so ' +
        '`expectText` cannot see them and a first draft of this walk timed out waiting for them. The ' +
        'assertions use words the column actually draws. The preview exists on stages 2 and 3 only, so the ' +
        'phone half of its pair narrows the SAME window at stage 2 rather than opening a fresh page.',
    ],
  };
};

/**
 * DX-13: a counter-proposal received, and the comparison that reads it.
 *
 * The buyer is on "Review & Accept", having been handed the seller's completed terms. Instead of accepting,
 * the buyer proposes a lower price; the seller opens the trade, reads the comparison, and proposes the
 * original price back; the buyer is returned to "Review & Accept" for that version and carries on to accept
 * it. Nothing is skipped to get there: both counters are the platform's own `POST /trades/:id/counter`, the
 * comparison is drawn from its own `GET /trades/:id/terms/versions`, and the trade that is funded at the end
 * of the walk is the same one, at the same ₦50,000 it began with.
 */
const counterDetour: readonly Step[] = Object.freeze([
  {
    captureUrl: '/trade/([0-9a-f-]{36})',
    into: 'TRADE_ID',
    as: 'remember which trade this run created',
  },
  { click: 'link:Propose a change', as: 'the buyer would rather propose a change than accept' },
  { expectText: 'Propose a Change' },
  { expectDesktop: true, as: 'DX-13 — the buyer’s change form uses the window' },
  {
    expectBeside: 'Only the terms you change are different',
    and: 'Revised terms summary',
    as: 'DX-13 — the terms being changed in one column and what changes in the next',
  },
  { fill: 'label:Item price', value: '48000', as: 'ask for ₦48,000 instead of ₦50,000' },
  { expectText: 'Send counter-proposal' },
  { shot: 'F-068-DX-13-propose-a-change' },
  { click: 'button:Send counter-proposal' },
  { expectText: 'Request sent', as: 'the counter went to the seller' },
  { expectDesktop: true, as: 'the buyer’s “request sent” wait is not a phone column on a desktop either' },

  // The seller reads it.
  { go: '/trade/{{TRADE_ID}}', actor: 'seller', as: 'the seller opens the trade the buyer countered' },
  {
    expectText: 'Version history',
    actor: 'seller',
    as: 'DX-13 — the comparison, from the platform’s own version list',
  },
  { expectDesktop: true, actor: 'seller', as: 'DX-13 — the counter-proposal comparison uses the window' },
  {
    expectBeside: 'Your proposal',
    and: 'If you accept',
    actor: 'seller',
    as: 'DX-13 — what the seller asked and what they would be accepting, in two columns',
  },
  { expectText: '₦48,000.00', actor: 'seller', as: 'the buyer’s counter, in the platform’s own money' },
  { shot: 'F-068-DX-13-counter-comparison', actor: 'seller' },
  { viewport: 'phone', actor: 'seller', as: 'the seller’s window, narrowed to 390px' },
  {
    expectBeside: 'Your proposal',
    and: 'If you accept',
    stacked: true,
    actor: 'seller',
    as: 'and on a phone the three panels are stacked — the same two the desktop put side by side',
  },
  { viewport: 'desktop', actor: 'seller', as: 'and back to the desktop to carry on' },

  // The seller does not take it, and offers the original price back.
  { click: 'link:Propose a change', actor: 'seller' },
  { expectText: 'Propose a Change', actor: 'seller' },
  { expectDesktop: true, actor: 'seller', as: 'DX-13 — the seller’s change form uses the window' },
  { fill: 'label:Item price', value: '50000', actor: 'seller', as: 'offer ₦50,000 back' },
  { click: 'button:Send counter-proposal', actor: 'seller' },
  { expectText: 'Request sent', actor: 'seller', as: 'the seller’s counter went back to the buyer' },

  // The buyer is returned to the review, at the new version.
  { go: '/trade/{{TRADE_ID}}', as: 'the buyer opens the trade again' },
  { expectText: 'Review & Accept', as: 'the buyer is asked to accept the seller’s answer' },
  { expectText: '₦50,000.00', as: 'at the price the trade began with' },
] as Step[]);

/**
 * F-068's walk: propose, agree and fund a trade on a desktop (DX-10, DX-10B, DX-12, DX-14, DX-15, DX-17).
 *
 * The 1280px counterpart of `proposeAndFundAtWidthLocally`, built from the same F-024 journey so the
 * trade it asserts at width is the trade F-024 proves end to end, funded through the provider's own
 * test checkout. Both people are in a 1280px window from the first step.
 */
const proposeAndFundOnDesktopLocally = (stagingWalks: Readonly<Record<string, Walk>>): Walk => {
  const fund = fundEscrowLocally(stagingWalks);
  const steps: Step[] = [
    { viewport: 'desktop', as: 'the buyer is on a desktop' },
    { viewport: 'desktop', actor: 'seller', as: 'and so is the seller' },
  ];
  const seen = new Set<string>();
  const once = (key: string, ...add: Step[]): Step[] => {
    seen.add(key);
    return add;
  };
  for (const step of fund.steps) {
    steps.push(step);
    const seller = step.actor === 'seller';
    if (!('expectText' in step)) continue;
    const text = step.expectText;
    if (!seller && text === 'Tell us what you’re buying') {
      steps.push(
        ...once('DX-10 start', {
          expectDesktop: true,
          as: 'DX-10 — the first stage is not a phone column on a desktop',
        }),
      );
    }
    if (!seller && text === 'Item & delivery') {
      steps.push(
        ...once(
          'DX-10',
          { expectDesktop: true, as: 'DX-10 — item and delivery, the stage the reference draws' },
          { expectText: 'Updates as you type', as: 'with the contract so far beside it' },
          {
            expectBeside: 'How should this item get to you?',
            and: 'Updates as you type',
            as: 'DX-10 — the stage in one column and the contract so far in the next, not one under the other',
          },
          { shot: 'F-068-DX-10-item-and-delivery' },
          { viewport: 'phone', as: 'the same stage, narrowed to 390px' },
          { expectText: 'Item & delivery', as: 'it is still the stage the buyer was on' },
          {
            expectNoText: 'Updates as you type',
            as: 'and the contract preview’s “Updates as you type” is NOT on the phone — the same words the desktop asserted',
          },
          { viewport: 'desktop', as: 'and back to the desktop to carry on' },
        ),
      );
    }
    if (seller && text === 'Trade Request') {
      steps.push(
        ...once(
          'DX-12',
          { expectDesktop: true, actor: 'seller', as: 'DX-12 — the seller reviews the request on a desktop' },
          {
            expectBeside: 'What the buyer asked for',
            and: 'What you confirm becomes the accepted specification',
            actor: 'seller',
            as: 'DX-12 — the offer in one column and the seller’s response in the next',
          },
          { shot: 'F-068-DX-12-request-review', actor: 'seller' },
          // The control: the same two things on the seller's own phone-width window are one above the other.
          { viewport: 'phone', actor: 'seller', as: 'the seller’s window, narrowed to 390px' },
          {
            expectBeside: 'What the buyer asked for',
            and: 'What you confirm becomes the accepted specification',
            stacked: true,
            actor: 'seller',
            as: 'and on a phone the response is under the offer — the same two things the desktop put side by side',
          },
          { viewport: 'desktop', actor: 'seller', as: 'and back to the desktop to carry on' },
        ),
      );
    }
    if (seller && text === 'Item Details') {
      steps.push(
        ...once(
          'DX-10B',
          {
            expectDesktop: true,
            actor: 'seller',
            as: 'DX-10B — the seller completes the trade on a desktop',
          },
          { shot: 'F-068-DX-10B-complete', actor: 'seller' },
        ),
      );
    }
    if (!seller && text === 'Review & Accept') {
      steps.push(
        ...once(
          'accept',
          { expectDesktop: true, as: 'DX-11 — the buyer’s acceptance of the completed terms' },
          {
            expectBeside: 'Staging Check Seller confirmed the details',
            and: 'Accepting locks this version as the agreement',
            as: 'DX-11 — the terms in one column and the decision in the next',
          },
          { shot: 'F-068-DX-11-review-and-accept' },
          { viewport: 'phone', as: 'the same screen, narrowed to 390px' },
          {
            expectBeside: 'Staging Check Seller confirmed the details',
            and: 'Accepting locks this version as the agreement',
            stacked: true,
            as: 'DX-11 — on a phone they are one above the other, the same two things the desktop put side by side',
          },
          { viewport: 'desktop', as: 'and back to the desktop to carry on' },
          ...counterDetour,
        ),
      );
    }
    if (!seller && text === 'Fund & Protect') {
      steps.push(
        ...once(
          'DX-15',
          { expectDesktop: true, as: 'DX-15 — Fund & Protect, the methods and the order summary' },
          { expectText: 'Total to pay', as: 'and the order summary the reference draws beside the methods' },
          {
            expectBeside: 'Choose how to pay',
            and: 'Total to pay',
            as: 'DX-15 — the methods in one column and the order summary in the next, which was a 200px squeeze once',
          },
          { shot: 'F-068-DX-15-fund-and-protect' },
          { viewport: 'phone', as: 'the same screen, narrowed to 390px' },
          {
            expectBeside: 'Choose how to pay',
            and: 'Total to pay',
            stacked: true,
            as: 'DX-15 — on a phone they are one above the other, the same two things the desktop put side by side',
          },
          { viewport: 'desktop', as: 'and back to the desktop to carry on' },
        ),
      );
    }
  }
  const radio = steps.findIndex((step) => 'click' in step && step.click.startsWith('radio:Debit card'));
  if (radio === -1) throw new Error('F-024 no longer chooses a card.');
  steps.splice(
    radio,
    0,
    { go: '/trade/{{TRADE_ID}}', as: 'DX-14 — the agreed trade, before it is paid for' },
    { expectText: 'Agreed terms' },
    { expectDesktop: true, as: 'DX-14 — terms agreed is not a phone column on a desktop' },
    {
      expectBeside: 'Both parties accepted this version',
      and: 'The next step is for you to fund the trade',
      as: 'DX-14 — the agreement in one column and the next step beside it',
    },
    { shot: 'F-068-DX-14-terms-agreed' },
    { viewport: 'phone', as: 'the same screen, narrowed to 390px' },
    {
      expectBeside: 'Both parties accepted this version',
      and: 'The next step is for you to fund the trade',
      stacked: true,
      as: 'DX-14 — on a phone they are one above the other, the same two things the desktop put side by side',
    },
    { viewport: 'desktop', as: 'and back to the desktop to carry on' },
    { go: '/trade/{{TRADE_ID}}/fund', as: 'back to the payment' },
    { expectText: 'Choose how to pay' },
  );
  for (const key of ['DX-10 start', 'DX-10', 'DX-12', 'DX-10B', 'accept', 'DX-15']) {
    if (!seen.has(key)) throw new Error(`F-024 no longer has the screen the “${key}” assertion hangs off.`);
  }
  steps.push(
    { expectDesktop: true, as: 'DX-17 — funds protected uses the window' },
    {
      expectBeside: 'Protected amount',
      and: 'What happens next',
      as: 'DX-17 — the protected money in one column and what happens next in the next',
    },
    { shot: 'F-068-DX-17-funds-protected' },
    { viewport: 'phone', as: 'the same screen, narrowed to 390px' },
    {
      expectBeside: 'Protected amount',
      and: 'What happens next',
      stacked: true,
      as: 'DX-17 — on a phone they are one above the other, the same two things the desktop put side by side',
    },
    { viewport: 'desktop', as: 'and back to the desktop to carry on' },
  );

  return {
    ...fund,
    feature: 'F-068',
    title: 'Propose, agree and fund a trade on a desktop (DX-10, DX-10B, DX-12, DX-14, DX-15, DX-17)',
    proves:
      'The propose-and-fund screens have a layout for a 1280px desktop, on a real trade. Both people are in a ' +
      'desktop window from the first step and the journey is F-024’s: a buyer asks a seller for an item (DX-10), ' +
      'the seller reviews the request (DX-12) and completes it (DX-10B), the buyer reads the completed terms ' +
      '(DX-11) and proposes a lower price instead of accepting, the seller reads the counter-proposal ' +
      'comparison (DX-13, drawn from the platform’s own terms-versions route) and offers the original price ' +
      'back, the buyer accepts, the agreed trade is opened before it is paid for (DX-14) and then funded ' +
      'through the provider’s own test checkout (DX-15), ending on the protected screen (DX-17). Every screen ' +
      'is asserted with `expectDesktop` (no 480px phone column in a desktop window, no action drawn as a bar), ' +
      'and the frames the reference draws in columns are asserted with `expectBeside`, which names one thing ' +
      'from each panel and fails when the second is not in a column to the right of the first. Each of those ' +
      'pairs is then asserted STACKED at 390px, the same two things, so the arrangement is shown to be ' +
      'something the width bought and the assertion is shown to be able to fail on the real screen. DX-10’s ' +
      'preview is asserted present at 1280px and absent at 390px, the same words. It does NOT reach DX-16 ' +
      '(“Verifying your payment”): that state lasts until the provider confirms, which is seconds, so a ' +
      'walk cannot stand on it; it is covered by a component test only. It is not a pixel check against the ' +
      'reference, which is `pnpm visual-check`.',
    steps,
    findings: [
      'The first run passed 126 of 126 and proved less than it read. `expectDesktop` measures the widest ' +
        'block under `<main>`, so a frame whose “rail” sits UNDER its stage passes it; nothing in the ' +
        'harness could see two panels side by side. `expectBeside` was added for that, with a `stacked` ' +
        'form for the phone, and every pair here has both.',
      'The assertion was made to fail on the real screen before it was trusted. With the decision column’s ' +
        'grid rule removed from `ProposeWorkspace` (so the seller’s response fell under the offer), this walk ' +
        'failed at DX-12 on `expectBeside`: “What the buyer asked for” (x 204–1256) is not in a column to the ' +
        'left of “What you confirm becomes the accepted specification” (from x 243). `expectDesktop` on the ' +
        'step before it PASSED on that broken frame, because a stacked frame is still wide. The change was ' +
        'reverted and the walk re-run.',
      'The recorded blockers were stale. DX-13’s O2 route, `GET /trades/:id/terms/versions`, has existed since ' +
        '2026-12-05 (201ecf4f) and DX-13 has been the reference’s three-panel comparison since the same ' +
        'afternoon (e44c7774, which also drew DX-14, DX-16 and DX-17). FEATURE_MAP’s F-068 notes were written ' +
        'before either and never updated. What was never done was prove any of it on a real trade, which this ' +
        'walk does.',
      'The one real defect found: after a buyer sent a request, or a counter-proposal, the “Request sent” ' +
        'screen (`WaitingOnThem`) was a 480px phone column in a 1100px window, which the walk’s second run ' +
        'failed on. It now uses `ProposeWorkspace`, with the Trade Code and the way out beside the status; a ' +
        'phone stacks them in the order it always did. It is the screen every proposal ends on, so it was in ' +
        'the middle of the journey this feature is.',
      'Not asserted, and why. DX-16 is transient (see above). `ClaimInvitation` (the invited person’s ' +
        'first screen) is still a phone column; it is reached by an invitation, which this journey never ' +
        'sends, and it belongs to the invitation feature rather than to propose, agree and fund.',
    ],
  };
};

type Width = 'desktop' | 'tablet';

/** The width assertion that fits the window: a desktop's, or a tablet's. */
const fits = (width: Width, as: string, actor?: 'seller'): Step =>
  width === 'desktop'
    ? { expectDesktop: true, as, ...(actor === undefined ? {} : { actor }) }
    : { expectTablet: true, as, ...(actor === undefined ? {} : { actor }) };

/**
 * Narrow the window to a phone, run the assertions that need a phone, and come back.
 *
 * Every assertion on content that a `md:` or `lg:` rule gates needs its negative: copy behind
 * `hidden md:block` sits in a phone's DOM, so "it is on the screen at 1280px" passes whether or not
 * the width mattered. The same words asserted absent (or stacked) at 390px are what show that it did.
 */
const onAPhone = (width: Width, why: string, actor: 'seller' | undefined, ...check: Step[]): Step[] => {
  const as = actor === undefined ? {} : { actor };
  return [
    { viewport: 'phone', as: `${why}, narrowed to 390px`, ...as },
    ...check.map((step) => ({ ...step, ...as })),
    { viewport: width, as: 'and back to the window to carry on', ...as },
  ];
};

/** DX-18 (a table) and TX-11 (a list with the chosen order's detail beside it): the seller's orders. */
const ordersBlock = (width: Width, feature: string): Step[] => {
  const id = width === 'desktop' ? 'DX-18' : 'TX-11';
  const copy = 'Prepare dispatch and track every active trade.';
  return [
    { go: '/orders', actor: 'seller', as: `${id} — the seller opens Orders` },
    { expectText: copy, actor: 'seller', as: `${id} — the wide screen’s own heading` },
    fits(width, `${id} — Orders is not a phone column`, 'seller'),
    width === 'desktop'
      ? {
          expectBeside: 'Amount',
          and: 'Next step',
          actor: 'seller',
          as: 'DX-18 — the table’s columns run across the window: Amount, then Next step',
        }
      : {
          expectBeside: '₦50,000',
          and: 'Payment',
          actor: 'seller',
          as: 'TX-11 — the list of orders in one column and the chosen order’s detail (Payment, Protected) in the next',
        },
    { shot: `${feature}-${id}-orders`, actor: 'seller' },
    ...onAPhone(width, 'the same screen', 'seller', {
      expectNoText: copy,
      as: `${id} — and the phone does not carry the wide screen’s heading, the same words the ${width} asserted`,
    }),
  ];
};

/**
 * DX-19 / TX-12, the dispatch workspace: the checklist and the proof beside the order and the route.
 * Reached the way a seller reaches it, by choosing to arrange the delivery themselves.
 */
const dispatchBlock = (width: Width, feature: string): Step[] => {
  const id = width === 'desktop' ? 'DX-19' : 'TX-12';
  return [
    fits(width, `${id} — the dispatch workspace is not a phone column`, 'seller'),
    { expectText: 'Proof of dispatch', actor: 'seller', as: `${id} — the wide screen’s proof block` },
    {
      expectBeside: 'Proof of dispatch',
      and: 'How it travels',
      actor: 'seller',
      as: `${id} — the checklist and the proof in one column, the order and the route in the next`,
    },
    { shot: `${feature}-${id}-dispatch`, actor: 'seller' },
    ...onAPhone(
      width,
      'the same form',
      'seller',
      { expectText: 'Waybill and driver', as: `${id} — the phone keeps the form, under its own heading` },
      {
        expectNoText: 'Proof of dispatch',
        as: `${id} — and “Proof of dispatch” is not on the phone, the same words the ${width} asserted`,
      },
      {
        expectNoText: 'How it travels',
        as: `${id} — nor is the route column, “How it travels”`,
      },
    ),
  ];
};

/** DX-21 / TX-13, the trade workspace: the trades, the trade, and on a desktop the money and proof rail. */
const workspaceBlock = (width: Width, feature: string): Step[] => {
  const id = width === 'desktop' ? 'DX-21' : 'TX-13';
  const pane = 'Agreement, payment, delivery and inspection in one place.';
  return [
    fits(width, `${id} — the trade workspace is not a phone column`),
    {
      expectBeside: pane,
      and: 'Your item is in transit',
      as: `${id} — the list of trades in one column and the trade itself in the next`,
    },
    ...(width === 'desktop'
      ? [
          {
            expectBeside: 'Your item is in transit',
            and: 'Seller’s proof',
            as: 'DX-21 — the trade in the middle and the money and proof rail to its right',
          } as Step,
        ]
      : []),
    { shot: `${feature}-${id}-workspace` },
    ...onAPhone(
      width,
      'the same trade',
      undefined,
      { expectText: 'Your item is in transit', as: `${id} — still the trade the buyer was on` },
      {
        expectNoText: pane,
        as: `${id} — and the phone has no list of trades beside it, the same words the ${width} asserted`,
      },
    ),
  ];
};

/** DX-23 / TX-14, inspect and compare: what the seller showed beside what you received. */
const inspectBlock = (width: Width, feature: string): Step[] => {
  const id = width === 'desktop' ? 'DX-23' : 'TX-14';
  return [
    { expectText: 'Inspect & Confirm', as: `${id} — the buyer is deciding` },
    fits(width, `${id} — inspect and compare is not a phone column`),
    width === 'desktop'
      ? {
          expectBeside: 'What the seller showed',
          and: 'What you received',
          as: 'DX-23 — what the seller showed in one column and what the buyer received in the next',
        }
      : {
          expectBeside: 'Delivery — what you received',
          and: 'Checks',
          as: 'TX-14 — the photos and the delivery in one column and the checks in the next',
        },
    { shot: `${feature}-${id}-inspect` },
    ...onAPhone(
      width,
      'the same screen',
      undefined,
      { expectText: 'Inspect & Confirm', as: `${id} — still the decision` },
      width === 'desktop'
        ? {
            expectNoText: 'What the seller showed',
            as: 'DX-23 — and the phone has no such panel, the same words the desktop asserted',
          }
        : {
            expectNoText: 'Checks',
            as: 'TX-14 — and the phone has no “Checks” panel beside the photos, the same word the tablet asserted',
          },
    ),
    // Not part of the width work, found on the way: the screen used to say "Reporting an issue isn't in the
    // app yet" under three buttons while F-070's whole dispute flow was one tap away.
    { expectText: 'Report an issue', as: `${id} — the buyer can report an issue from here` },
    {
      expectNoText: 'Reporting an issue isn’t in the app yet.',
      as: `${id} — and is no longer told that it cannot be done`,
    },
  ];
};

/** DX-38 / TX-22, evidence across the trade. */
const evidenceBlock = (width: Width, feature: string): Step[] => {
  const id = width === 'desktop' ? 'DX-38' : 'TX-22';
  return [
    { go: '/trade/{{TRADE_ID}}/evidence', as: `${id} — the buyer opens the evidence` },
    { expectText: 'Trade Evidence' },
    fits(width, `${id} — evidence is not a phone column`),
    ...(width === 'desktop'
      ? ([
          {
            expectBeside: 'Before you accept',
            and: 'During the Trade',
            as: 'DX-38 — Before you accept and During the Trade are two panels side by side',
          },
          {
            expectBeside: 'Before you accept',
            and: 'After it’s complete',
            // Not only in order: the three panels have to use the window. At 640px (the reading column a
            // one-column screen is clamped to) the first and the third heading are ~440px apart; in a
            // 1280px window they are ~710px apart.
            apart: 600,
            as: 'DX-38 — and After it’s complete is a third beside them, across the window and not one under the others',
          },
          { shot: `${feature}-${id}-evidence` },
        ] as Step[])
      : ([
          {
            expectText: 'Waybill',
            as: 'TX-22 — an inspection-stage trade opens on During the Trade, which holds the dispatch record',
          },
          { click: 'button:Before you accept', as: 'TX-22 — the pills swap what one panel shows' },
          { expectText: 'Shown when the Trade was agreed', as: 'TX-22 — Before you accept' },
          { expectNoText: 'Waybill', as: 'TX-22 — and During the Trade’s record is no longer drawn' },
          { shot: `${feature}-${id}-evidence` },
        ] as Step[])),
    ...onAPhone(
      width,
      'the same screen',
      undefined,
      { expectText: 'Trade Evidence', as: `${id} — still the evidence` },
      {
        expectNoText: 'Before you accept',
        as: `${id} — and the phone has no state panels or pills, the same words the ${width} asserted`,
      },
    ),
  ];
};

/** DX-31, desktop only: the trade complete. TX has no drawing for it. */
const completedBlock = (feature: string): Step[] => [
  { go: '/trade/{{TRADE_ID}}/completed', as: 'DX-31 — the buyer opens the finished trade' },
  { expectText: 'Trade completed' },
  fits('desktop', 'DX-31 — trade completed is not a phone column'),
  {
    expectBeside: 'Payment released',
    and: 'Leave a review',
    as: 'DX-31 — the result and what was done in one column, the review and the record in the next',
  },
  { shot: `${feature}-DX-31-completed` },
  ...onAPhone('desktop', 'the same screen', undefined, {
    expectBeside: 'Payment released',
    and: 'Leave a review',
    stacked: true,
    as: 'DX-31 — on a phone they are one above the other, the same two things the desktop put side by side',
  }),
];

/** DX-32 / TX-19, payouts and performance, as the seller whose payment has just been released. */
const payoutsBlock = (width: Width, feature: string): Step[] => {
  const id = width === 'desktop' ? 'DX-32' : 'TX-19';
  return [
    { go: '/account/payouts', actor: 'seller', as: `${id} — the seller opens payouts` },
    { expectText: 'Payouts & performance', actor: 'seller', as: `${id} — the wide screen’s heading` },
    fits(width, `${id} — payouts is not a phone column`, 'seller'),
    width === 'desktop'
      ? {
          expectBeside: 'Payout history',
          and: 'Available for withdrawal',
          actor: 'seller',
          as: 'DX-32 — the history in one column and the balance in the rail beside it',
        }
      : {
          expectBeside: 'Available for withdrawal',
          and: 'Payout history',
          actor: 'seller',
          as: 'TX-19 — the balance in a narrow column and the history beside it',
        },
    { expectText: 'Open disputes', actor: 'seller', as: `${id} — the performance tiles` },
    { shot: `${feature}-${id}-payouts`, actor: 'seller' },
    ...onAPhone(
      width,
      'the same screen',
      'seller',
      {
        expectNoText: 'Payouts & performance',
        as: `${id} — the phone keeps “Payouts” and not the wide heading`,
      },
      {
        expectNoText: 'Open disputes',
        as: `${id} — nor the performance tiles, the same words the ${width} asserted`,
      },
    ),
  ];
};

/** What F-069's and F-073's walks found, which is the same for both: one journey at two widths. */
const FULFIL_FINDINGS: readonly string[] = [
  'DX-38 and TX-22 were a 640px column in a 1280px window, and the first assertions this walk had could not ' +
    'see it. `Frame` clamps a wide one-column screen to a 640px reading column, and Evidence put its three ' +
    'panels inside that clamp, under a page header that spans the window. `expectDesktop` measures the widest ' +
    'direct child of `<main>` (the header), and `expectBeside` only asks for ORDER, which three 200px panels ' +
    'satisfy. `expectBeside` now takes `apart`, the least distance between the two panels’ left edges: with the ' +
    'clamp restored the walk failed on “Before you accept” and “After it’s complete” being 437px apart, where a ' +
    'full-width draw puts them about 710px apart. The fix is `Frame`’s new `fill`, used by Evidence for its wait, ' +
    'its failure and the loaded screen.',
  'Inspect & Confirm told a buyer, under its three buttons, “Reporting an issue isn’t in the app yet.” F-070 ' +
    'shipped the whole dispute flow (the workspace’s own “Report an issue” has led there since F-032), so on the ' +
    'one screen where a buyer decides whether to accept, reporting a problem was the one thing they were told ' +
    'they could not do. It is now a button to the dispute intake and the note is gone; the walk asserts both.',
  'Orders waited in a 480px phone column (`ScreenColumn`) under a table that takes the whole window, so every ' +
    'desktop load ended in a jump. It waits in `WideColumn` now, the column the wide screen draws in. This is the ' +
    'loading-state defect of 2026-12-08’s home, payouts and addresses, found a fourth time. It is pinned by a ' +
    'component test and NOT by this walk, which cannot stand on a skeleton.',
  'Every layout assertion here was proved by making it fail on the real app, with the matching rule deleted ' +
    'from the screen and the walk run against it: the DX-23, TX-14, TX-11, DX-18, DX-19, TX-12, DX-21 (list and ' +
    'rail), TX-13, DX-31, DX-32, TX-19 and DX-38 pairs each FAILED with the screen broken and PASSED restored. ' +
    'The phone negatives were proved the same way by drawing the wide copy on the phone: DX-18’s heading, ' +
    'DX-23’s panels, TX-14’s Checks, DX-31’s stacking, DX-32’s heading and DX-38 / TX-22’s state panels. ' +
    'DX-19’s negative failed one step early, on the positive “Waybill and driver” that sits before it, so the ' +
    '“Proof of dispatch” and “How it travels” absences are not independently proved, and neither is the absence ' +
    'of DX-32’s “Open disputes” tiles or of DX-21 / TX-13’s trade list on a phone.',
  'Not found by an assertion and left alone: at 834px the account area’s top navigation (Personal info, ' +
    'Verification, … Payouts, Park Agent) is wider than the window, so TX-19 sits under a bar that runs off ' +
    'the right of the screen. It is the account shell’s, shared by every account screen, and belongs with ' +
    'F-074 (tablet account); `expectTablet` measures `<main>` and cannot see it.',
  'Left out because no API carries it: the reference’s fulfilment-rate, average-dispatch-time and returns ' +
    'KPIs on payouts, the bulk bar on orders (no endpoint; couriers are out of the MVP; messaging is deferred), ' +
    'and the due-time column. The performance tiles are To ship, In transit and Open disputes, counted from the ' +
    'seller’s own trades and cases. No figure here is invented.',
];

/**
 * F-069 and F-073: fulfil, deliver, inspect and complete, at a desktop's width and a tablet's.
 *
 * One journey, two widths. It starts where F-068's ends, with a funded trade (the whole of F-024), and
 * carries it through every screen in the two features: the seller's orders, the dispatch workspace, the
 * trade workspace for a shipped trade, inspect and compare, the evidence, the completed trade (a desktop
 * drawing only) and the payouts. Each screen has `expectDesktop`/`expectTablet`, `expectBeside` for the
 * arrangement that screen is drawn in, and the negative at 390px.
 */
const fulfilAtWidthLocally = (stagingWalks: Readonly<Record<string, Walk>>, width: Width): Walk => {
  const fund = fundEscrowLocally(stagingWalks);
  const feature = width === 'desktop' ? 'F-069' : 'F-073';
  const carry = handoverAndArrival(feature);
  const iCapture = carry.findIndex((step) => 'captureUrl' in step);
  const iGo = carry.findIndex((step) => 'go' in step && step.go === '/home' && step.actor === 'seller');
  const iShip = carry.findIndex((step) => 'click' in step && step.click === 'link:Ship this order');
  const iShot = carry.findIndex((step) => 'shot' in step && step.shot === `${feature}-handover-confirmed`);
  if ([iCapture, iGo, iShip, iShot].includes(-1) || !(iCapture < iGo && iGo < iShip && iShip < iShot)) {
    throw new Error('handoverAndArrival no longer has the shape F-069’s walk is spliced from.');
  }
  const buyerSide = carry.slice(iShot + 1);
  const intransit = buyerSide.findIndex(
    (step) => 'expectText' in step && step.expectText === 'Your item is in transit',
  );
  const arrived = buyerSide.findIndex(
    (step) => 'expectText' in step && step.expectText === 'Inspect the item',
  );
  if (intransit === -1 || arrived === -1)
    throw new Error('the buyer’s half of handoverAndArrival has changed.');

  const steps: Step[] = [
    ...fund.steps,
    { viewport: width, as: `the buyer opens a ${width}-width window` },
    { viewport: width, actor: 'seller', as: 'and so does the seller' },
    ...carry.slice(iCapture, iCapture + 1),
    ...carry.slice(iGo, iShip),
    ...ordersBlock(width, feature),
    { go: '/trade/{{TRADE_ID}}', actor: 'seller', as: 'back to this run’s trade, by id' },
    { click: 'link:Ship this order', actor: 'seller' },
    {
      expectText: 'Logistics: ready to ship',
      actor: 'seller',
      as: 'shipping is open because the payment is held',
    },
    { expectText: 'How will you send it?', actor: 'seller' },
    {
      click: 'radio:Arrange it myself — you send it and keep the waybill as proof',
      actor: 'seller',
      as: 'the seller arranges the delivery themselves',
    },
    ...dispatchBlock(width, feature),
    { fill: 'label:Waybill number', value: `LOCALCHECK-${feature}`, actor: 'seller' },
    {
      upload: 'input[type="file"]',
      file: 'staging-check-item-1.png',
      actor: 'seller',
      as: 'the photo of the courier’s receipt the platform requires',
    },
    {
      waitFor: 'text=Replace the receipt photo',
      actor: 'seller',
      as: 'the screen says the photo is attached',
    },
    {
      pause: 6_000,
      actor: 'seller',
      as: 'let the upload the platform accepted actually finish (RECEIPT_RACE)',
    },
    { fill: 'label:Driver or rider phone', value: '+442079460102', actor: 'seller' },
    { fill: 'label:Vehicle registration plate', value: 'LCK123AA', actor: 'seller' },
    { click: 'button:Mark as dispatched', actor: 'seller', as: 'the workspace’s own button hands it over' },
    { expectText: 'Marked as shipped', actor: 'seller', as: 'the trade is shipped' },
    ...buyerSide.slice(0, intransit + 1),
    ...workspaceBlock(width, feature),
    ...buyerSide.slice(intransit + 1, arrived + 1),
    { click: 'link:Inspect & confirm', as: 'the buyer opens the inspection screen' },
    ...inspectBlock(width, feature),
    ...evidenceBlock(width, feature),
    { go: '/trade/{{TRADE_ID}}/inspect', as: 'back to the decision' },
    { click: 'button:Confirm & Release Payment', as: 'accept the item' },
    {
      click: 'label:I’ve compared the item to the seller’s proof and confirm it matches what was agreed.',
      as: 'tick the acknowledgement the platform stores with the release',
    },
    { click: 'button:Confirm & Release' },
    { expectText: 'You released the payment', as: 'the money left escrow, which completes the trade' },
    ...(width === 'desktop' ? completedBlock(feature) : []),
    ...payoutsBlock(width, feature),
  ];
  const screens =
    width === 'desktop'
      ? 'DX-18 orders (a table), DX-19 the dispatch workspace, DX-21 the trade workspace, DX-23 inspect and ' +
        'compare, DX-38 evidence across the trade, DX-31 trade completed and DX-32 payouts and performance'
      : 'TX-11 orders (a list with the chosen order’s detail beside it), TX-12 the dispatch workspace, TX-13 ' +
        'the trade workspace, TX-14 inspect and compare, TX-22 evidence across the trade and TX-19 payouts';
  return {
    ...fund,
    feature,
    title:
      width === 'desktop'
        ? 'Fulfil, deliver, inspect and complete on a desktop (DX-18, DX-19, DX-21, DX-23, DX-38, DX-31, DX-32)'
        : 'Fulfil, deliver, inspect and payouts on a tablet (TX-11, TX-12, TX-13, TX-14, TX-22, TX-19)',
    steps,
    proves:
      `The fulfil, deliver, inspect and payout screens have a layout for ${width === 'desktop' ? 'a 1280px desktop' : 'an 834px tablet'}, ` +
      'on a real trade. The walk funds a trade through the provider’s own test checkout (the whole of F-024, which is ' +
      'where F-068’s ends), then both people are in the window: the seller opens Orders and chooses to arrange the ' +
      'delivery themselves on the dispatch workspace, fills in the proof and marks it dispatched with that screen’s ' +
      'own button; the buyer opens the shipped trade, confirms it arrived, compares what the seller showed with what ' +
      'arrived, opens the evidence, and releases the payment; ' +
      (width === 'desktop' ? 'the buyer reads the completed trade; ' : '') +
      'and the seller opens payouts. That is ' +
      screens +
      '. Every screen is asserted with ' +
      `\`${width === 'desktop' ? 'expectDesktop' : 'expectTablet'}\` (no 480px phone column in a ${width} window, no action drawn as a bar), ` +
      'the arrangement it is drawn in is asserted with `expectBeside` (which names one thing from each panel and fails ' +
      'when the second is not in a column to the right of the first), and the same words are then asserted ABSENT ' +
      '(or stacked) in the same window narrowed to 390px. It is not a pixel check against the reference, which is ' +
      '`pnpm visual-check`; the hole that left F-073 open (the harness scoring tablets at 560px) is not what a ' +
      'local check measures. It does NOT assert a loading state: no step in this harness can stand on a skeleton.',
    sideEffects: [
      ...fund.sideEffects,
      'Writes: the trade is carried from FUNDED through SHIPPED and INSPECTION to SETTLED, with a waybill, a receipt ' +
        'photo, a driver and a plate against it, and the escrowed money is RELEASED to the seller. None of it can be ' +
        'undone through any screen. The seller’s available balance rises by the item’s amount; nothing here withdraws it.',
      'Local only: the trade, the shipment, the release and the payout figures are rows in this laptop’s Postgres, and ' +
        'the money is Paystack’s own test mode.',
    ],
    findings: [RECEIPT_RACE, FULFIL_FINDINGS].flat(),
  };
};

/**
 * DX-22, Park pickup, on a desktop: the buyer's own PIN and the hub, with where the parcel is and what to check beside.
 *
 * F-069's note recorded this screen as needing F-062. F-062 is Done, its walk reaches AB2 (the buyer's pickup
 * screen, `delivery/Pickup.tsx`) on a real parcel the agent has inspected INTACT, and that screen already read the
 * hub, the PIN and the parcel's state. So this is that walk, cut at the end of AB2, with the buyer's window widened
 * there. Nothing about the custody chain is changed: it still funds a trade, sends it through the hub, logs it in and
 * inspects it, as F-062 does, and stops before the handover.
 */
const parkPickupOnDesktopLocally = (stagingWalks: Readonly<Record<string, Walk>>): Walk => {
  const base = parkHandoverLocally(stagingWalks);
  const end = base.steps.findIndex((step) => 'shot' in step && step.shot === 'AB2-pickup-pin');
  if (end === -1) throw new Error('F-062 no longer has the AB2 step this walk is cut from.');
  const steps: Step[] = [
    ...base.steps.slice(0, end + 1),
    {
      expectNoText: 'Before you collect',
      as: 'DX-22 — on a phone there is no “Before you collect” panel, the same words the desktop asserts',
    },
    { viewport: 'desktop', as: 'the buyer widens the window to 1280px' },
    { expectText: 'Your pickup PIN', as: 'DX-22 — still the buyer’s own PIN' },
    { expectText: 'Before you collect', as: 'DX-22 — the checks the reference draws beside it' },
    { expectDesktop: true, as: 'DX-22 — the pickup screen is not a phone column on a desktop' },
    {
      expectBeside: 'Your pickup PIN',
      and: 'Before you collect',
      as: 'DX-22 — the PIN and the hub in one column, the checks and where the parcel is in the next',
    },
    {
      expectBeside: 'Collect from',
      and: 'Before you collect',
      apart: 400,
      as: 'DX-22 — and the hub is in the first column, not above the checks',
    },
    {
      expectNoText: '12 hours after arrival',
      as: 'DX-22 — and the reference’s inspection clock is not drawn: the window opens at the handover, not at arrival',
    },
    { shot: 'F-069-DX-22-park-pickup' },
    { viewport: 'phone', as: 'the same screen, narrowed to 390px' },
    { expectText: 'Your pickup PIN', as: 'DX-22 — still the PIN' },
    {
      expectNoText: 'Before you collect',
      as: 'DX-22 — and the panel is gone again, so it was the width that drew it',
    },
  ];
  return {
    ...base,
    feature: 'F-069/DX-22',
    title: 'Park pickup on a desktop (DX-22)',
    proves:
      'The buyer’s Park pickup screen has a layout for a 1280px desktop, on a real parcel. It is F-062’s journey up to ' +
      'AB2: a trade is funded, sent through the hub, logged in and inspected INTACT, and the buyer opens their ' +
      'delivery details. On a phone “Before you collect” is not on the screen; widened to 1280px the PIN and the ' +
      'hub are in one column and the checks and where the parcel is are in the next, then the window is narrowed ' +
      'again and the panel goes. It does NOT hand the parcel over (F-062’s record proves that), it is not a pixel ' +
      'check against the reference, and it does not draw the reference’s “inspection starts 12 hours after arrival” ' +
      'because that is not the platform’s rule.',
    steps,
    findings: [
      'DX-22 was recorded as not built because F-062 did not exist. F-062 is Done (232/232 on 2026-12-05) and the ' +
        'screen already read the hub, the PIN and the parcel’s state; what it lacked was a layout. It now uses ' +
        '`Frame`’s second column from a tablet up and is unchanged on a phone.',
      'The reference’s “Before you collect” items are advice, not data: the platform records no seal check on the ' +
        'buyer’s side, so they are three reminders and nothing ticks. The reference’s “Ready since” and “Hold ' +
        'period” rows are not drawn: the parcel read carries neither.',
      ...(base.findings ?? []).filter((finding) => finding.startsWith('NARROWING')),
    ],
  };
};

export const localWalks = (stagingWalks: Readonly<Record<string, Walk>>): Readonly<Record<string, Walk>> =>
  Object.freeze({
    'F-016': claimAHandleLocally(),

    'F-067': discoverAtWidthLocally(),

    'F-072': proposeAndFundAtWidthLocally(stagingWalks),

    'F-068': proposeAndFundOnDesktopLocally(stagingWalks),

    'F-069': fulfilAtWidthLocally(stagingWalks, 'desktop'),

    'F-073': fulfilAtWidthLocally(stagingWalks, 'tablet'),

    'F-024': fundEscrowLocally(stagingWalks),

    'F-031': inspectionExtensionLocally(stagingWalks),

    'F-033': returnTrackLocally(stagingWalks),

    'F-035': decideADisputeLocally(stagingWalks),

    'F-038': leaveAReviewLocally(stagingWalks),

    'F-040': certifyAMerchantLocally(),

    'F-046': notificationPreferencesLocally(),

    'F-065': onboardLogisticsLocally(),

    'F-066': shipThroughACompanyLocally(stagingWalks),

    'F-070': desktopIssuesLocally(stagingWalks),

    'F-060': parkHubApprovedLocally(),

    'F-061': parkCustodyLocally(stagingWalks),

    'F-062': parkHandoverLocally(stagingWalks),

    // Keyed by the path its record is written to: `run.ts` joins the record directory with `feature`, so this
    // one files itself under F-069's folder beside the main walk. The table's invariant is that the key and
    // `feature` are the same string — the one `--feature` takes — so both carry the slash.
    'F-069/DX-22': parkPickupOnDesktopLocally(stagingWalks),

    'F-084': {
      feature: 'F-084',
      title: 'Tell people which verification step they still owe',
      target: 'app',
      persona: 'halfverified',
      proves:
        'The half of F-084 no deployed persona can reach: an account that confirmed one contact and not the other ' +
        'is told exactly which one it owes, in words that name the one it has. On Buy · Home the card reads ' +
        '“Confirm your phone — You signed up with your email…”, marked Required, and says “1 step left before you ' +
        'can trade freely”; the email step is absent, because that one is done. The ID step sits beside it as ' +
        'Recommended with a “Not now”. On Sell · Shop the same two steps are BOTH Required, the count becomes 2, ' +
        'and no step offers “Not now”. Pressing “Not now” on Buy removes the optional ID step and leaves the ' +
        'required contact step in place — so the card is about what is owed, not about whether it has been ' +
        'dismissed. Each step opens VF1 where it is done, and the contact section shows the phone as Not verified ' +
        'with a Verify button while the email reads as done.',
      sideEffects: [
        'Reads only. “Not now” writes one key into this run’s own browser storage, which is thrown away with the ' +
          'browser context — the platform is never told.',
      ],
      status: 'implemented',
      steps: [
        { go: '/home', as: 'open the dashboard a buyer lands on' },
        { expectText: 'Finish verifying', as: 'the card is at the top of Home' },
        {
          expectText: '1 step left before you can trade freely.',
          as: 'one of the two owed steps is required on this side',
        },
        { expectText: 'Confirm your phone', as: 'and it is the contact this account never confirmed' },
        {
          // Never `optional`. An assertion that may be skipped turns a broken screen into a pass,
          // and this sentence is the one thing on the card that proves the platform knows WHICH
          // contact this account has. The first draft of this step had the copy wrong AND marked it
          // optional, and the record said "skip" where it should have said FAIL.
          expectText: 'You signed up with your email. Confirm your phone so we can reach you about a trade.',
          as: 'named in terms of the contact they DO have',
        },
        {
          expectText: 'You need both confirmed to send and pay for trades.',
          as: 'and what it is for',
        },
        { expectText: 'Required', as: 'a contact is not optional on either side' },
        {
          expectNoText: 'Confirm your email',
          as: 'nothing already done is asked for — this account’s email IS confirmed',
        },
        { expectText: 'Verify your ID', as: 'the ID step is owed too' },
        {
          expectText: 'Recommended. A verified ID raises your trust with the people you trade with.',
          as: 'and on Buy it is only recommended',
        },
        { shot: 'F-084-local-home-half-verified' },

        // The link is the point of the card: it opens VF1 where the step is done.
        {
          click: 'a[href="/account/verification#contact"]',
          as: 'follow the contact step to where it is done',
        },
        { expectUrl: '/account/verification', as: 'the verification screen opened' },
        { expectText: 'Your contact details', as: 'at the contact section' },
        { expectText: 'Not verified', as: 'the phone is shown as unproven' },
        { waitFor: 'button:Verify', as: 'with the way to prove it' },
        { shot: 'VF1-local-contact-section' },

        // Sell, where a contact AND an ID are both required, so the count changes and nothing can be put away.
        { go: '/home', as: 'back to Home' },
        { click: 'button:Sell', as: 'switch to the selling side' },
        { expectText: 'Finish verifying', as: 'the card is at the top of Shop too' },
        {
          expectText: '2 steps left before you can trade freely.',
          as: 'and on this side the ID counts as blocking too',
        },
        {
          expectText: 'Buyers can’t pay into a trade you’re selling until your ID is verified.',
          as: 'the reason is the seller’s one',
        },
        { expectText: 'Confirm your phone', as: 'the contact step is still owed' },
        { expectNoText: 'Not now', as: 'nothing on this side can be put away' },
        { shot: 'F-084-local-shop-both-required' },

        // "Not now" removes the optional step and leaves the required one, which is the thing a card
        // with only one owed step could never show.
        { click: 'button:Buy', as: 'switch back to Buy' },
        { click: 'button:Not now', as: 'put the optional ID step away' },
        { expectNoText: 'Verify your ID', as: 'the optional step goes' },
        { expectText: 'Finish verifying', as: 'and the card stays, because a contact is still owed' },
        { expectText: 'Confirm your phone' },
        { expectText: '1 step left before you can trade freely.' },
        { shot: 'F-084-local-home-not-now' },
      ],
    },

    'F-083': {
      feature: 'F-083',
      title: 'Buy and Sell dashboards behind a switch',
      target: 'app',
      persona: 'seller',
      proves:
        'The direction of the side filter the staging walk could not reach: an account that has SOLD. Sell · Shop ' +
        'draws the seller’s dashboard for the account that took the seller side of the funded trade, Orders lists ' +
        'that order under Active Orders with the buyer’s name on it, and switching to Buy shows the buyer’s ' +
        'dashboard with no sign of it — the same trade, present on one side and absent on the other, which is what ' +
        'a side filter means. The staging record proves the empty direction; this one proves the full one, and ' +
        'neither is the whole feature on its own.',
      sideEffects: [
        'Reads only. The chosen mode is a cookie in this run’s own browser context, thrown away with the browser.',
      ],
      status: 'implemented',
      steps: [
        { go: '/home', as: 'open the dashboard the person lands on' },
        { expectText: 'Your trades, at a glance', as: 'Buy · Home is the buyer’s dashboard' },
        { expectNoText: 'Your selling activity', as: 'and not the seller’s' },
        { shot: 'F-083-local-buy-home' },

        { click: 'button:Sell', as: 'flip the switch to Sell' },
        { expectText: 'Your selling activity', as: 'Sell · Shop is the seller’s dashboard' },
        { expectUrl: '/shop', as: 'and switching took them to it' },
        { expectText: 'Ready to withdraw', as: 'the KPI strip reports the payout balance' },
        { expectText: 'Buyer has paid', as: 'what is waiting to be shipped' },
        { expectNoText: 'No sales yet', as: 'this account HAS sold, which staging’s persona never had' },
        { waitFor: 'link:Shop', as: 'the navigation is Sell’s' },
        { waitFor: 'link:Orders' },
        { shot: 'F-083-local-sell-shop' },

        { click: 'link:Orders', as: 'open Orders' },
        { expectText: 'Active Orders' },
        {
          expectNoText: 'No orders to fulfil',
          as: 'the sell side is not empty — the funded trade is an order',
        },
        { expectText: 'Staging Check Buyer', as: 'and the order names the buyer it is for' },
        { shot: 'F-083-local-orders' },

        { click: 'button:Buy', as: 'flip the switch back to Buy' },
        { expectText: 'Your trades, at a glance', as: 'Buy · Home again' },
        { expectUrl: '/home' },
        { expectNoText: 'Your selling activity' },
        { waitFor: 'link:Trades', as: 'and the navigation is Buy’s again' },
        { shot: 'F-083-local-back-on-buy' },
      ],
    },

    'F-082': {
      feature: 'F-082',
      title: 'One account: choose your side per trade, and the selling limit',
      target: 'app',
      persona: 'merchant',
      alsoAs: ['seller'],
      proves:
        'Both halves of F-082 that no deployed run can reach. **The per-day cap:** a casual seller who has ' +
        'already committed today’s allowance is refused a price that is fine on its own — ₦200,000 is exactly ' +
        'the per-trade cap, so the per-trade rule has nothing to say, and the platform refuses it because of ' +
        'what is left today, in its own arithmetic and naming the figure. The day is committed first by ' +
        '`tools/staging-check/scripts/commit-sell-day.mjs`, which does it by sending real trades through the ' +
        'platform’s own routes, never by writing a total. **The merchant half**, which no deployed persona can ' +
        'show because the merchant persona was never ' +
        'provisioned: an account holding an ACTIVE MERCHANT capability has NO selling limit. The same seller flow ' +
        'that refuses a casual seller a ₦250,000 trade — over the ₦200,000 per-trade cap — carries a merchant ' +
        'straight past it with no warning and no mention of merchant status, because the cap is what merchant ' +
        'status lifts. And the merchant can still take the BUYER side, which the 2026-11-20 ruling made true and ' +
        'design §6.3’s original “sell-only while ACTIVE” would have refused.',
      sideEffects: [
        'Reads only. No trade is created: the seller’s flow writes nothing until “Send to buyer”, and this walk ' +
          'stops before it — on the casual seller’s half it could not get there if it tried, because the ' +
          'platform disables the control.',
        'Needs setting up, and the setting-up writes: `pnpm local-check:sell-day` must have run today, and it ' +
          'leaves up to ten sent trades between the two consumer personas. They are deliberately not cancelled ' +
          'afterwards — a cancelled trade stops counting towards the day, which would undo the state this ' +
          'walk needs. They stop counting at midnight Lagos, so the walk needs the script again tomorrow.',
      ],
      status: 'implemented',
      steps: [
        { go: '/trade/new', as: 'start a trade without saying which side first' },
        { expectText: 'Are you buying or selling?', as: 'the platform asks which side' },
        { expectText: 'I’m buying', as: 'and a certified merchant is still offered the buyer side' },
        { expectText: 'I’m selling' },
        { shot: 'F-082-local-merchant-which-side' },

        { click: 'a[href="/trade/new?side=sell"]', as: 'choose to sell' },
        { expectText: 'Who are you trading with?', as: 'the seller’s own flow opened' },
        { fill: 'label:Who’s the buyer?', value: BUYER, as: 'name the buyer persona' },
        { click: 'label:Item', as: 'leave the field, which runs the lookup' },
        { expectText: 'Profile found', as: 'the buyer was found' },
        { fill: 'label:Item', value: 'Local check power bank' },
        // The exact price F-082's staging walk is refused at. A merchant is not.
        { fill: 'label:Agreed price', value: '250000' },
        {
          expectText: 'We detected the category: Electronics',
          as: 'the category is settled, so the platform has priced the trade and knows the limit',
        },
        {
          expectNoText: 'Over your ₦200,000 limit per trade',
          as: 'and a merchant is not stopped at a price a casual seller is',
        },
        { expectNoText: 'Without merchant status you can sell up to', as: 'nor told to get merchant status' },
        { click: 'button:Continue', as: 'carry on, which a casual seller at this price cannot' },
        {
          expectText: 'Tell us what you’re trading. The buyer chooses where it goes.',
          as: 'the flow moved on — so merchant status, not the price, is what decided it',
        },
        { shot: 'F-082-local-merchant-over-the-casual-cap' },

        // The per-day half, as the CASUAL seller — the same screen, the same flow, and the only
        // difference is who is standing on it and what they have already sold today.
        {
          go: '/trade/new?side=sell',
          actor: 'seller',
          as: 'the casual seller starts a sale of their own',
        },
        { expectText: 'Who are you trading with?', actor: 'seller' },
        { fill: 'label:Who’s the buyer?', value: BUYER, actor: 'seller', as: 'name the buyer persona' },
        { click: 'label:Item', actor: 'seller', as: 'leave the field, which runs the lookup' },
        { expectText: 'Profile found', actor: 'seller' },
        { fill: 'label:Item', value: 'Local check canvas tote bag', actor: 'seller' },
        // EXACTLY the per-trade cap. `assertWithinSellLimit` answers the per-trade rule first and
        // `amountMinor > perTradeMinor` is false at the cap, so anything refused here is refused by
        // the DAY. A larger price would prove the other rule over again and nothing new.
        { fill: 'label:Agreed price', value: '200000', actor: 'seller' },
        {
          expectText: 'We detected the category: Fashion',
          actor: 'seller',
          as: 'the category is settled, so the platform has read this seller’s limit',
        },
        {
          expectNoText: 'Over your ₦200,000 limit per trade',
          actor: 'seller',
          as: 'the price on its own is within what a casual seller may put on one trade',
        },
        {
          expectText: 'Over what you can sell today',
          actor: 'seller',
          as: 'and yet it is refused — because of the day, which is F-082’s second rule',
        },
        {
          expectText: 'Without merchant status you can sell up to ₦2,000,000 a day, and you have',
          actor: 'seller',
          as: 'the platform names the cap it is enforcing',
        },
        {
          expectText: 'left today. Try a lower price or tomorrow, or get merchant status to sell more.',
          actor: 'seller',
          as: 'and what is left of it, with the two ways out',
        },
        { waitFor: 'link:About merchant status', actor: 'seller', as: 'one of which is offered as a link' },
        {
          expectNoText: 'Tell us what you’re trading. The buyer chooses where it goes.',
          actor: 'seller',
          as: 'and the flow does not move on, where for the merchant above it did',
        },
        { shot: 'F-082-local-over-what-you-can-sell-today', actor: 'seller' },
      ],
    },
  });

export { SELLER, BUYER, WAITING_ON_ME };
