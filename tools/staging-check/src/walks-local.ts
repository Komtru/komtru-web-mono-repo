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
        'curl against the provider, and the same for `.example` and `.test`. The local buyer therefore pays as ' +
        '`staging-check-buyer@example.com` (`Persona.localEmail`). On staging the registry address is unchanged: ' +
        'changing the address of a deployed account is the owner’s call, but no staging run can fund a trade ' +
        'until it is made.',
    ],
  };
};

/**
 * IE-03, from the funded trade onwards: ship it, receive it, and ask for more time to inspect it.
 *
 * Everything here is downstream of a payment, which is why the feature has sat unproved: there has
 * never been a funded trade for the harness to inspect. The steps are stated as a continuation and
 * the walk below hands them the whole of F-024 first, so the trade this inspects is one this run
 * paid for — not a row found lying about.
 *
 * Rows are addressed by what the platform says the trade is asking of THIS person (`attentionFor`
 * in `trades/domain/tradeList.ts`, drawn by `describeTrade`): "Ship it", "Inspect it", "Extension
 * request". Between shipping and confirming there is no such label — a shipment in transit asks
 * nothing of the buyer — so that one row is found by its standing, "In transit", which on a laptop
 * is the trade this run just shipped unless an earlier run was interrupted between those two steps.
 */
const IE_03: readonly Step[] = Object.freeze([
  // The seller hands the item over (F-028's self-arranged path, CWT-S08 → CWT-S09).
  { go: '/home', actor: 'seller', as: 'the seller opens the app' },
  { click: 'button:Sell', actor: 'seller', as: 'switch to the selling side' },
  { go: '/trades', actor: 'seller', as: 'open the trades they are selling' },
  {
    expectText: 'Ship it',
    actor: 'seller',
    as: 'the funded trade is now waiting on the seller — which is itself proof the money arrived',
  },
  { click: 'a[href^="/trade/"]:has-text("Ship it")', actor: 'seller', as: 'open the trade to dispatch' },
  {
    expectText: 'Prepare and dispatch',
    actor: 'seller',
    as: 'and the seller is told the buyer’s funds are protected',
  },
  { click: 'link:Ship this order', actor: 'seller' },
  { expectText: 'Ready to Dispatch', actor: 'seller' },
  {
    expectText: 'Payment is protected',
    actor: 'seller',
    as: 'dispatch is open because the payment really is held, not because a screen said so',
  },
  { expectNoText: 'Dispatch locked', actor: 'seller' },
  { click: 'link:Add waybill details', actor: 'seller' },
  { expectText: 'Hand Over', actor: 'seller' },
  { fill: 'label:Waybill number', value: 'LOCALCHECK-IE03', actor: 'seller' },
  {
    upload: 'input[type="file"]',
    file: 'staging-check-item-1.png',
    actor: 'seller',
    as: 'the photo of the courier’s receipt the platform requires',
  },
  // The seller persona's own number. A walk may only type an address or a number the registry
  // knows (`assertSafeRecipient`), and a driver's phone is still a phone somebody could be rung on.
  { fill: 'label:Driver or rider phone', value: '+442079460102', actor: 'seller' },
  { fill: 'label:Vehicle registration plate', value: 'LCK123AA', actor: 'seller' },
  { click: 'label:The courier has collected the parcel', actor: 'seller' },
  { click: 'button:Confirm handover', actor: 'seller' },
  { expectText: 'Handover confirmed', actor: 'seller', as: 'the trade is shipped' },
  { shot: 'IE-03-handover-confirmed', actor: 'seller' },

  // The buyer receives it, which is what starts the inspection window.
  { go: '/trades', as: 'the buyer opens their trades' },
  { expectText: 'In transit', as: 'the platform tells the buyer the item has been dispatched' },
  { click: 'a[href^="/trade/"]:has-text("In transit")', as: 'open the shipped trade' },
  { expectText: 'Your item is in transit' },
  { expectText: 'Confirm only once the item is in your hands.', as: 'and what confirming means' },
  { click: 'button:Confirm you have it', as: 'the buyer says it arrived' },
  { expectText: 'Inspect the item', as: 'which opened the inspection window (INSPECTION)' },
  {
    expectText: 'You can accept the item, report an issue or ask for more time.',
    as: 'and the three things the buyer may now do',
  },
  { shot: 'IE-03-inspection-open' },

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
  { click: 'a[href^="/trade/"]:has-text("Extension request")', actor: 'seller' },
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
  { click: 'a[href^="/trade/"]:has-text("Inspect it")' },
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
    findings: [],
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

/**
 * The local walks, given the staging table to derive from.
 *
 * A function rather than a constant because F-024's local walk IS the staging walk with two
 * selectors changed, and the only way to keep ninety identical steps from drifting is to take them
 * from the one place they are written.
 */
export const localWalks = (stagingWalks: Readonly<Record<string, Walk>>): Readonly<Record<string, Walk>> =>
  Object.freeze({
    'F-024': fundEscrowLocally(stagingWalks),

    'F-031': inspectionExtensionLocally(stagingWalks),

    'F-060': parkHubApprovedLocally(),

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
