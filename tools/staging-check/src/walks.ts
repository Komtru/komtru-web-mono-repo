// One walk per feature, keyed by its FEATURE_MAP.md id.
//
// A row here is the definition of Done for that feature, written as something a browser can perform
// against the real deployment. `status: 'stub'` is a row that names what the walk must prove and what
// it would cost to run, and performs nothing — a stub is a question for whoever writes the walk, never
// a check that silently passes.
import { actorsOf, type Walk } from './walk.ts';
import { personaFor, referenceOf } from './personas.ts';

/** The seller whose passport F-016 reads. Named once, so the walk and the provisioner cannot drift. */
const SELLER = 'stagingcheckseller';
/** The buyer's handle, which is also how the TrustOps risk console names them. */
const BUYER = 'stagingcheckbuyer';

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
      {
        expectNoText: 'You can’t buy on this account right now',
        as: 'the account may take the buyer side of a trade',
      },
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
    findings: [
      'A history row never names the item. It carries the counterparty, the amount and the outcome — so a ' +
        'person scanning their past trades cannot see WHAT was traded, while the search box directly above ' +
        'it offers to “Search by item, seller or code”.',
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
    // Investigated properly on 2026-12-04, and the blocker is narrower and harder than it was written.
    // The staff half is SOLVED: the trustops persona signs in to staging-ops with a sealed
    // authenticator and holds DISPUTE_REVIEWER, and F-052 drives that session end to end.
    blockedBy:
      'A decidable dispute cannot be produced inside one run. The chain is: propose, accept, FUND, ship, ' +
      'dispute — and only then does the case reach the queue, because the console says it plainly ("A dispute ' +
      'appears here when its evidence window closes"). Funding is possible: staging holds Paystack TEST keys, so ' +
      'the checkout can be driven with a test card. The window cannot be waited out: ' +
      '`disputes.evidence_window_days` is an INTEGER with min 1 and `evidenceDeadline` takes whole days, so the ' +
      'shortest window the platform can be set to is 24 HOURS. A one-shot walk is therefore impossible, and ' +
      'writing the dispute straight into the database would make the check a lie about the thing it checks. ' +
      'What would unblock it: a two-phase check — a `stage` run that funds and disputes a trade, and a `decide` ' +
      'run a day later that finds it in the queue — which is a harness change, not a walk.',
    steps: [],
  },

  'F-052': {
    feature: 'F-052',
    title: 'Fraud signals and account restrictions',
    target: 'ops',
    persona: 'trustops',
    alsoAs: ['buyer'],
    proves:
      'A TrustOps reviewer opens a fraud review on a named person, takes the case, and pauses their trading for the ' +
      'single-reviewer limit — and the person is then actually stopped in the consumer app: their trade proposal is ' +
      'refused, in the words M13 D4 allows, naming no rule and no reason. The clean-up proves the other half: the ' +
      'reviewer lifts the hold, the same proposal goes through on the retry, and the case is closed behind it.',
    sideEffects: [
      'Writes: one risk review on the buyer persona, opened by hand and cleared at the end of the run. The review ' +
        'and its Trust Trail entries are permanent on staging.',
      'Writes: a TRADE_HOLD on the buyer persona for the single-reviewer limit (24 hours). LIFTED in the clean-up — ' +
        'and if the clean-up fails the run is red, because a hold left in force stops every later walk that trades.',
      'Writes: one trade, proposed on the retry after the lift and withdrawn in the same clean-up. No money moves.',
      'Messages: a proposal notice and a withdrawal notice to staging-check-seller@komtru.invalid, and whatever the ' +
        'platform notifies the restricted person with — the buyer persona, on a reserved TLD that resolves nowhere.',
    ],
    status: 'implemented',
    steps: [
      // The console half. `referenceOf` rather than a literal: the KMT-U is a staging database fact,
      // and a wrong one fails here at "we could not find that person" rather than anywhere subtle.
      { go: '/risk', as: 'open the fraud review queue (OP-17)' },
      { expectText: 'Risk signals' },
      { expectText: 'Unusual patterns, ranked by how much they put at risk' },
      { shot: 'OP-17-risk-queue' },

      { click: 'button:Open a review', as: 'start a review by hand' },
      { waitFor: 'label:Their reference', as: 'the console asks who it is about' },
      {
        fill: 'label:Their reference',
        value: referenceOf('buyer'),
        as: 'name the buyer persona by their account reference',
      },
      { select: 'label:What kind of pattern', option: 'Behaviour' },
      {
        fill: 'label:Why (saved to the Trust Trail)',
        value: 'Staging check: opening a review to prove a reviewer can pause trading and lift it again.',
      },
      { click: 'button:Open review' },

      { expectText: 'Risk case', as: 'the review opened and the case is on the screen (OP-18)' },
      // The handle, not the display name: the risk console identifies a person by `personLabel`,
      // which is `username ?? publicId`, and `subjectOf` never reads a display name at all. So a
      // reviewer sees "stagingcheckbuyer · KMT-U-…" and never the name the person is known by.
      { expectText: BUYER, as: 'it is about the person who was named' },
      { expectText: referenceOf('buyer'), as: 'the case carries their reference' },
      // Before, so that the refusal further down cannot be a hold some earlier run left behind. The
      // panel is only drawn for a restriction in force, so its absence is the assertion.
      { expectNoText: 'New trades paused', as: 'nothing is already paused on this account' },
      { shot: 'OP-18-case-opened' },

      // Optional, because `openReview` hands back the person's existing open review rather than
      // stacking a second one — so on any run after a clean-up that did not finish, the case is
      // already owned by this reviewer and there is nothing to take. The assertion under it is what
      // says the decision is really this reviewer's to make: those options are drawn for the owner
      // and for nobody else.
      {
        click: 'button:Take this case',
        as: 'take it, because only the taker may decide it',
        optional: true,
      },
      { expectText: 'Your action' },
      { expectText: 'A person decides, always', as: 'the decision pattern is on the screen' },
      {
        expectText: 'Pause new trades for 24 hours',
        as: 'the case is this reviewer’s to decide, so the actions are offered',
      },

      { click: 'radio:Pause new trades for 24 hours', as: 'choose the hold a single reviewer may apply' },
      { expectText: 'They cannot send or accept a proposal' },
      {
        fill: 'label:Reason (saved to the Trust Trail)',
        value: 'Staging check: pausing trades for 24 hours to prove the hold reaches the consumer app.',
      },
      { click: 'button:Record decision' },
      { expectText: 'New trades are paused.', as: 'the console says the decision took effect' },
      { expectText: 'New trades paused', as: 'and the restriction is listed on the person' },
      { expectText: 'In force' },
      { expectNoText: 'Waiting for a second approver', as: 'a 24-hour hold needs no second approver' },
      { shot: 'OP-18-trade-hold-in-force' },

      // The consumer half, which is the half that makes this a feature rather than a console screen.
      // The whole proposal has to be filled in: `allowedRoles` on the preview is about merchant
      // capability and never consults a restriction, so nothing warns this buyer until they send.
      { go: '/trade/new?side=buy', actor: 'buyer', as: 'the restricted buyer starts a trade' },
      { expectText: 'Tell us what you’re buying', actor: 'buyer' },
      { fill: 'label:Who’s the seller?', value: SELLER, actor: 'buyer' },
      { click: 'label:What are you buying?', actor: 'buyer', as: 'leave the field, which runs the lookup' },
      { expectText: 'Profile found', actor: 'buyer' },
      // The same item words F-031 uses, and for the same reason: the form will not go past this step
      // until a category is settled, and the detector matches these. A name it cannot place leaves
      // "Choose a category to carry on" and Continue does nothing — which is how this walk first
      // failed four screens later, on a delivery step it had never reached.
      { fill: 'label:What are you buying?', value: 'Staging check power bank', actor: 'buyer' },
      { fill: 'label:Agreed price', value: '50000', actor: 'buyer' },
      {
        expectText: 'We detected the category: Electronics',
        actor: 'buyer',
        as: 'the category is settled, so the form will move on',
      },
      { click: 'button:Continue', actor: 'buyer' },

      { expectText: 'Item & delivery', actor: 'buyer' },
      // Same shape as F-031: the picker shows its form only on an account with no saved address.
      { fill: 'label:Name for this address', value: 'Staging check address', actor: 'buyer', optional: true },
      { fill: 'label:Recipient name', value: 'Staging Check Buyer', actor: 'buyer', optional: true },
      { fill: 'label:Recipient phone', value: '+442079460101', actor: 'buyer', optional: true },
      { fill: 'label:Street address', value: '1 Staging Check Way', actor: 'buyer', optional: true },
      { select: 'label:State', option: 'Lagos', actor: 'buyer', optional: true },
      { select: 'label:City', option: 'Ikeja', actor: 'buyer', optional: true },
      { click: 'button:Save address', actor: 'buyer', optional: true },
      { expectText: 'Add a new address', actor: 'buyer', as: 'an address is chosen' },
      { click: 'button:Continue', actor: 'buyer' },

      { expectText: 'Trade terms', actor: 'buyer' },
      { click: 'button:Review', actor: 'buyer' },
      { expectText: 'Before you send', actor: 'buyer' },
      { click: 'button:Send Trade proposal', actor: 'buyer', as: 'try to send it while the hold is on' },

      // The words a user actually reads — and only half the words the platform wrote. The API refuses
      // with a message AND a detail ("We cannot take this step on your account right now" / "Please
      // contact support and we will help."), and the review screen draws the detail alone. M13 D4 asks
      // for words that say what is true and who to ask; the screen keeps who to ask and drops what is
      // true, so a person who has just filled in a whole proposal is told only to contact support.
      // Recorded as a finding. The assertion is on what is on the screen, because that is the feature.
      {
        expectText: 'Please contact support and we will help.',
        actor: 'buyer',
        as: 'the restricted buyer is refused, in the words a user reads',
      },
      {
        expectNoText: 'We cannot take this step on your account right now',
        actor: 'buyer',
        as: 'and the half of the refusal that says what happened is NOT shown (the finding)',
      },
      {
        expectNoText: 'Sent to Staging Check Seller',
        actor: 'buyer',
        as: 'and nothing was sent to the seller',
      },
      {
        expectNoText: 'Behaviour',
        actor: 'buyer',
        as: 'the refusal names no signal, rule or category (M13 D4)',
      },
      { shot: 'F-052-buyer-refused' },
    ],
    cleanup: [
      // The staff page has not navigated since the hold was applied, so the case is still on screen
      // and the lift needs no id. The lift comes FIRST: everything after it is worth less than
      // handing staging back untouched.
      {
        fill: 'label:Reason to lift (saved to the Trust Trail)',
        value: 'Staging check: lifting the hold this check applied.',
        as: 'give the reason the Trust Trail keeps',
      },
      { click: 'button:Lift early', as: 'lift the trade hold' },
      { expectNoText: 'New trades paused', as: 'the hold is no longer in force' },
      { shot: 'F-052-hold-lifted' },

      // The other half of the proof: the refusal tracked the hold, rather than being a standing
      // state of the account. The buyer's page is still on "Before you send" with the form filled in.
      { click: 'button:Send Trade proposal', actor: 'buyer', as: 'send the same proposal again' },
      {
        expectText: 'Sent to Staging Check Seller',
        actor: 'buyer',
        as: 'with the hold lifted the same proposal goes through',
      },
      {
        expectNoText: 'We cannot take this step on your account right now',
        actor: 'buyer',
        as: 'and the refusal is gone',
      },

      // Put the trade back. Same withdrawal F-031 walks, which is why it is known to work.
      { go: '/trades', actor: 'buyer' },
      { click: 'a[href^="/trade/"]', actor: 'buyer', as: 'open the trade this check created' },
      { click: 'button:Cancel this request', actor: 'buyer', as: 'withdraw it' },
      { waitFor: 'label:Reason (optional)', actor: 'buyer' },
      {
        fill: 'label:Reason (optional)',
        value: 'Staging check: withdrawing the request this check created.',
        actor: 'buyer',
      },
      { click: 'button:Cancel request', actor: 'buyer', as: 'confirm the withdrawal' },
      { expectText: 'Your withdrawal is recorded', actor: 'buyer' },

      // And close the review, so the queue does not collect one of these per run.
      { click: 'radio:No action — clear this case', as: 'clear the review' },
      {
        fill: 'label:Reason (saved to the Trust Trail)',
        value: 'Staging check: the check is finished and the hold is lifted.',
      },
      { click: 'button:Record decision' },
      // NOT the "The case is cleared." banner the code writes: clearing ends the case, `isLive` turns
      // false, and the panel holding that banner is replaced by "How it ended" in the same render —
      // so the confirmation is unreachable. What a reviewer actually sees is the outcome.
      { expectText: 'How it ended', as: 'the review is closed behind the check' },
      { expectText: 'Cleared', as: 'and it is closed as cleared' },
    ],
    findings: [
      'A paused buyer is told only “Please contact support and we will help.” The platform refuses with two ' +
        'sentences — what happened, then who to ask — and the review screen draws the second one alone, so the ' +
        'half that says anything happened to their account never reaches them.',
      'Nothing warns the buyer until the very last button. The hold stops the send and nothing before it: they ' +
        'name the seller, describe the item, agree a price, choose a delivery address and read the terms, and ' +
        'are refused on “Send Trade proposal”. The screen has a banner for an account that may not buy — ' +
        '`allowedRoles` — but it is about merchant capability and never consults a restriction.',
      'A reviewer cannot find anybody. Opening a review needs the person’s KMT-U reference typed in by hand, ' +
        'and no screen in the consumer app shows it — it appears only on the notice a suspended person is ' +
        'given. The console’s own People section is a different role, and Trades is not built, so a fraud ' +
        'analyst holding exactly the roles this feature needs has no way to look a person up.',
      'The risk console never shows a person’s name. A case is headed by the handle and the reference ' +
        '(`username ?? publicId`); the display name is not among the facts the case reads.',
      'The confirmation after clearing a case cannot be seen. “The case is cleared.” is written into the ' +
        'decision panel, and clearing ends the case, which replaces that whole panel with “How it ended” in ' +
        'the same render.',
    ],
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
