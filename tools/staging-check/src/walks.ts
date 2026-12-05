// One walk per feature, keyed by its FEATURE_MAP.md id.
//
// A row here is the definition of Done for that feature, written as something a browser can perform
// against the real deployment. `status: 'stub'` is a row that names what the walk must prove and what
// it would cost to run, and performs nothing — a stub is a question for whoever writes the walk, never
// a check that silently passes.
import { actorsOf, type Walk } from './walk.ts';
import { emailOf, personaFor, referenceOf } from './personas.ts';
import type { Environment } from './targets.ts';
import { localWalks } from './walks-local.ts';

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
      'Messages: a proposal notice and a withdrawal notice to the seller persona’s Mailinator inbox, which ' +
        'belongs to no person. Staging sends real email, so no other address may ever be typed into the seller field.',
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

  'F-024': {
    feature: 'F-024',
    title: 'Fund escrow',
    target: 'app',
    persona: 'buyer',
    alsoAs: ['seller'],
    proves:
      'A buyer can put money into escrow on a real trade: they ask a named seller for an item, the seller fills in ' +
      'the specification the category asks for and sends it back, the buyer accepts and is taken straight to Fund & ' +
      'Protect, where the platform states the item price, the Buyer Protection Fee and the total; the buyer chooses ' +
      'a card, reviews the amount, pays in the provider’s checkout, and the trade reads “Your funds are protected”. ' +
      'This is the walk every other unreachable half of the platform waits on — the inspection extension (F-031 ' +
      'IE-03), the per-day selling limit (F-082), the sell-side filter on Orders (F-083) and the staged half of ' +
      'F-035 all need a trade that has really been funded, and none of them can be walked until this one passes.',
    sideEffects: [
      'Money: pays a real checkout against staging’s Paystack keys. The harness refuses to open one unless the ' +
        'deployment answered with a TEST key (`payments.ts`), and the only card details a walk may type are the ' +
        'provider’s own documented test card — but read that guard before running this, because it is the only ' +
        'thing between this walk and a card being charged.',
      'Writes: one trade, carried from a buyer’s request to an accepted agreement and then funded. Every row is ' +
        'permanent on staging, and a funded trade cannot be unfunded through any screen.',
      'Writes: a delivery address on the seller persona, the first time this runs, because the seller cannot say ' +
        'where the item ships from without one. Kept, like the buyer’s.',
      'Writes: three placeholder photos against the trade as the seller’s proof of the item. The category asks for ' +
        'three; the fixtures are obviously not photographs of anything.',
      'Leaves behind: the trade itself, in whatever state the run reached. This walk deliberately has NO clean-up. ' +
        'A clean-up could only find the trade again as “the newest row in the buyer’s list”, and clean-up steps run ' +
        'even after one of them has failed — so a guard that said “only cancel an unfunded trade” would not stop ' +
        'the cancel that follows it. Cancelling a trade the walk did not create is worse than leaving one it did.',
      'Messages: a proposal notice, a revised-terms notice, an acceptance notice and a funding notice between ' +
        'the buyer’s and the seller’s Mailinator inboxes, which belong to no person. Staging sends real email.',
    ],
    status: 'implemented',
    steps: [
      // CT-B1 — the buyer asks for an item and leaves its details to the seller. A FASHION item, not
      // the power bank F-031 uses: Electronics asks for four photos AND a video of the item, Fashion
      // for three photos and no video, and a video fixture would be a large binary in the repository
      // for no gain. The category is detected from the word "bag" (`create/request.ts`).
      { go: '/trade/new?side=buy', as: 'start a trade as the buyer' },
      { expectText: 'Tell us what you’re buying' },
      { fill: 'label:Who’s the seller?', value: SELLER, as: 'name the seller by their handle' },
      { click: 'label:What are you buying?', as: 'leave the field, which runs the lookup' },
      { expectText: 'Profile found', as: 'the seller was found on staging' },
      { fill: 'label:What are you buying?', value: 'Staging check canvas tote bag' },
      { fill: 'label:Agreed price', value: '50000' },
      { expectText: 'We detected the category: Fashion', as: 'the trade standard was matched' },
      { click: 'button:Continue' },

      { expectText: 'Item & delivery' },
      // The buyer's saved address, kept by F-031's first run. The form only appears on an account
      // that has none, which is why every step of it is optional and the picker's own control is
      // what proves the chosen address is on the screen (see F-031 for the run this cost).
      { fill: 'label:Name for this address', value: 'Staging check address', optional: true },
      { fill: 'label:Recipient name', value: 'Staging Check Buyer', optional: true },
      { fill: 'label:Recipient phone', value: '+442079460101', optional: true },
      { fill: 'label:Street address', value: '1 Staging Check Way', optional: true },
      { select: 'label:State', option: 'Lagos', optional: true },
      { select: 'label:City', option: 'Ikeja', optional: true },
      { click: 'button:Save address', optional: true },
      { expectNoText: 'We couldn’t save that address', as: 'the address was accepted' },
      { expectText: 'Add a new address', as: 'the saved address is now the chosen one' },
      { click: 'button:Continue' },

      { expectText: 'Trade terms' },
      { click: 'button:Review' },
      { expectText: 'Before you send' },
      { click: 'button:Send Trade proposal' },
      { expectText: 'Sent to Staging Check Seller', as: 'the request reached the seller (CT-B5)' },
      { shot: 'F-024-request-sent' },

      // CT-S2 — the seller's half. A request-shaped trade has no "accept" for the seller: what they
      // send back is a COUNTER carrying the specification, and the turn then goes to the buyer.
      { go: '/home', actor: 'seller', as: 'the seller opens the app' },
      { click: 'button:Sell', actor: 'seller', as: 'switch to the selling side, where their sales are' },
      { go: '/trades', actor: 'seller', as: 'open the trades they are selling' },
      { expectText: 'Staging Check Buyer', actor: 'seller', as: 'the new request is in their list' },
      { click: 'a[href^="/trade/"]', actor: 'seller', as: 'open the request' },
      { expectText: 'Trade Request', actor: 'seller' },
      {
        expectText: 'What only you can provide',
        actor: 'seller',
        as: 'the details are the seller’s to fill in',
      },
      { click: 'link:Complete the details', actor: 'seller' },

      { expectText: 'Item Details', actor: 'seller' },
      {
        expectText: 'These details become the accepted specification',
        actor: 'seller',
        as: 'and the platform says what they are for',
      },
      { fill: 'label:Brand', value: 'Staging Check', actor: 'seller' },
      { fill: 'label:Size', value: 'One size', actor: 'seller' },
      { click: 'radio:Brand new', actor: 'seller', as: 'state the condition' },
      // The gallery picker, not the camera one: both are an `<input type="file">` inside the card a
      // person taps, and `[multiple]` is what tells them apart. Three distinct fixtures, because the
      // screen refuses the same file twice ("You’ve already added this one").
      {
        upload: 'input[type="file"][multiple]',
        file: 'staging-check-item-1.png',
        actor: 'seller',
        as: 'attach the first photo of the item',
      },
      { upload: 'input[type="file"][multiple]', file: 'staging-check-item-2.png', actor: 'seller' },
      { upload: 'input[type="file"][multiple]', file: 'staging-check-item-3.png', actor: 'seller' },
      { expectText: '3 of 3', actor: 'seller', as: 'the category’s three photos are attached' },
      {
        expectNoText: 'Proof of the item needed',
        actor: 'seller',
        as: 'and the platform no longer asks for more',
      },
      { shot: 'CT-S2-item-details', actor: 'seller' },
      { click: 'button:Continue', actor: 'seller' },

      { waitFor: 'label:Delivery partner', actor: 'seller', as: 'the delivery stage' },
      { fill: 'label:Delivery partner', value: 'Staging Check Couriers', actor: 'seller' },
      { fill: 'label:Delivery charge (₦)', value: '2500', actor: 'seller' },
      { click: 'radio:1–3 days', actor: 'seller', as: 'promise when it will be delivered' },
      // The seller's own address, on the same pattern as the buyer's.
      { fill: 'label:Name for this address', value: 'Staging check shop', optional: true, actor: 'seller' },
      { fill: 'label:Recipient name', value: 'Staging Check Seller', optional: true, actor: 'seller' },
      { fill: 'label:Recipient phone', value: '+442079460102', optional: true, actor: 'seller' },
      { fill: 'label:Street address', value: '2 Staging Check Way', optional: true, actor: 'seller' },
      { select: 'label:State', option: 'Lagos', optional: true, actor: 'seller' },
      { select: 'label:City', option: 'Ikeja', optional: true, actor: 'seller' },
      { click: 'button:Save address', optional: true, actor: 'seller' },
      { expectNoText: 'We couldn’t save that address', actor: 'seller' },
      { expectText: 'Add a new address', actor: 'seller', as: 'where it ships from is chosen' },
      { click: 'button:Review', actor: 'seller' },

      {
        expectText: 'Once you send this, the buyer reviews and accepts.',
        actor: 'seller',
        as: 'the seller’s review stage',
      },
      { shot: 'CT-S2-review', actor: 'seller' },
      { click: 'button:Confirm & send to buyer', actor: 'seller' },
      {
        expectNoText: 'We couldn’t send that',
        actor: 'seller',
        as: 'the specification reached the buyer',
      },

      // The buyer accepts, which is what creates the trade and sends them to the payment.
      { go: '/trades', as: 'back to the buyer’s trades' },
      { click: 'a[href^="/trade/"]', as: 'open the trade the seller answered' },
      { expectText: 'Review & Accept', as: 'the buyer is asked to accept the completed terms' },
      { expectText: 'confirmed the details', as: 'and told the seller has filled them in' },
      {
        expectText: 'Funds are protected only after you fund the Trade.',
        as: 'the platform is clear that accepting is not paying',
      },
      { shot: 'CT-B7-review-and-accept' },
      { click: 'button:Accept & continue to payment' },

      // V1 — Fund & Protect. Every figure here is the platform's own snapshot, never worked out by
      // the screen, which is why asserting that the three lines are present is worth doing at all.
      { expectText: 'Fund & Protect', as: 'accepting took the buyer to the payment (V1)' },
      { expectText: 'Trade reference' },
      { expectText: 'Item price' },
      { expectText: 'Buyer Protection Fee' },
      { expectText: 'Total to pay' },
      { expectText: 'Choose how to pay' },
      {
        expectText: 'Your funds are protected for this trade.',
        as: 'and what the money is for is stated before it is asked for',
      },
      { expectNoText: 'This trade isn’t waiting for payment.', as: 'the trade really is payable' },
      { expectNoText: 'This trade has no agreed amount to pay yet.' },
      { shot: 'V1-fund-and-protect' },

      // Card rather than bank transfer: a transfer gives a one-time account number and then waits for
      // money to arrive from a bank, which no walk can send. The card is the only method a browser
      // can finish on its own.
      { click: 'radio:Debit card or USSD Instant, in Paystack’s checkout', as: 'choose to pay by card' },
      { click: 'button:Continue to payment' },

      // V2 — the review before leaving Komtru.
      { expectText: 'Review Payment' },
      { expectText: 'Review the amount and funding method before leaving Komtru for payment processing.' },
      { expectText: 'Debit card or USSD', as: 'the method the buyer chose is carried through' },
      {
        expectText: 'Komtru moves the trade to Protected only after the payment provider confirms',
        as: 'and the platform does not promise what the provider has not said',
      },
      // Asserted BEFORE the press, where they are about the screen as it stands. They were once
      // after it, and all three passed against a screen the screenshot showed carrying the platform's
      // refusal — the API had not answered yet, and absence cannot wait for something that has not
      // happened. What the platform answers is now `pay`'s to report, because only `pay` waits.
      { expectNoText: 'A trade cannot be funded until the seller has completed identity verification.' },
      { expectNoText: 'We couldn’t start the payment. Try again.' },
      { shot: 'V2-review-payment' },
      { click: 'button:Confirm & pay', as: 'ask the platform for a checkout' },

      // V3 — the money is held. `pay` drives the provider's own checkout with its test card; the
      // guard in `payments.ts` has already refused anything that is not a test key by this point.
      // When no checkout opens, this step reports the screen's own words, which is where the gate
      // this walk hangs on shows itself: §6.3 refuses funding until the SELLER is identity-verified,
      // and the provisioner pins every persona at CONTACT_VERIFIED. See the walk's findings.
      { pay: 'card', as: 'pay with the provider’s test card' },
      { expectText: 'Verifying your payment', as: 'the platform checks with the provider (AB3)' },
      { expectNoText: 'We couldn’t confirm this payment', as: 'and the provider confirmed it (not AB4)' },
      { expectText: 'Your funds are protected', as: 'V3 — the money is in escrow' },
      { shot: 'V3-funds-protected' },
    ],
    findings: [
      'No trade on staging can be funded by anybody the harness can be, and the reason is not Paystack. Design ' +
        '§6.3 refuses funding until the SELLER is identity-verified, and both consumer personas sit at ' +
        'CONTACT_VERIFIED, so the platform answers the buyer’s “Confirm & pay” with “A trade cannot be funded ' +
        'until the seller has completed identity verification.” before it issues a checkout at all.',
      'The seller cannot lift that themselves through any screen this harness can drive. VF1 grants level 2 only ' +
        'for a verified NIN or BVN AND a passed liveness check, and the liveness step is the Youverify browser ' +
        'SDK opening a real camera — there is no file input on it, deliberately. Staging HAS a liveness provider ' +
        'configured (the session endpoint answers “Verify your NIN or BVN first”, not “unavailable”), so the ' +
        'missing piece is a face in front of a camera, which is not something a walk can supply. Relaxing the ' +
        'rule is not the way out and is already settled: Q12 asks whether a casual seller must still pass NIN/BVN ' +
        'plus liveness before their trade can be funded, and the owner answered yes, to protect payouts.',
      'A buyer is told the seller is not verified only after filling in a whole proposal, waiting for the seller ' +
        'to specify the item, accepting the terms and pressing Confirm & pay. Nothing on the way says the trade ' +
        'cannot be funded, although the platform knew the seller’s level before the proposal was ever sent.',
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
    //
    // Corrected on 2026-12-04: the sentence below used to say "funding is possible". It is not, and
    // the two blockers are independent — see F-024, which walks the whole chain and fails at the
    // eligibility gate before a checkout is ever minted. The evidence window is the SECOND thing in
    // the way, not the first.
    blockedBy:
      'Two things, and the first one is new. (1) NOTHING CAN BE FUNDED. Design §6.3 refuses funding until the ' +
      'SELLER is identity-verified, and both consumer personas are CONTACT_VERIFIED — the platform answers the ' +
      'buyer’s “Confirm & pay” with “A trade cannot be funded until the seller has completed identity ' +
      'verification.” before it issues a checkout. The Paystack keys are the test ones and were never the ' +
      'blocker. F-024’s record is the proof. (2) EVEN FUNDED, THE WINDOW CANNOT BE WAITED OUT. A dispute reaches ' +
      'the queue only when its evidence window closes ("A dispute appears here when its evidence window closes"), ' +
      'and `disputes.evidence_window_days` is an INTEGER with min 1 while `evidenceDeadline` takes whole days, so ' +
      'the shortest window the platform can be set to is 24 HOURS. What would unblock it: an identity-verified ' +
      'seller persona, which needs the provisioner and an owner decision (see F-024’s findings), and then a ' +
      'two-phase check — a `stage` run that funds and disputes a trade, and a `decide` run a day later that finds ' +
      'it in the queue — which is a harness change, not a walk. Writing the dispute straight into the database ' +
      'would make the check a lie about the thing it checks.',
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
      'Messages: a proposal notice and a withdrawal notice to the seller persona’s Mailinator inbox, and whatever ' +
        'the platform notifies the restricted person with — the buyer persona, whose inbox is likewise nobody’s.',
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

  'F-060': {
    feature: 'F-060',
    title: 'Apply to run a Park hub and have it approved',
    target: 'app',
    persona: 'buyer',
    proves:
      'A person can apply to run a Park hub from their own account: they find the Park Agent row on Account, ' +
      'register the terminal (PH1) and the platform keeps it, prove their identity with a document they upload ' +
      '(PH2), satisfy the mandatory proof-of-authorization gate with evidence they upload (PH3), accept the hub ' +
      'terms — which collect no bank or payout detail at all (PH4) — and reach a complete application on PH5 ' +
      'where the platform offers to send it to TrustOps, with the identity document and the authorization ' +
      'evidence both recorded against it. PA7 then reports exactly where it stands. ' +
      'This is HALF the feature and a pass must not be read as the whole: the walk STOPS at “Submit for review” ' +
      'and never presses it, so nothing here proves submission, the TrustOps queue (OP-07), the review (OP-08) or ' +
      'the TO-PA3 activation that turns an applicant into a live hub. Both reasons are concrete and neither is ' +
      'about this deployment — see the findings below and “What has been proven” in docs/runbooks/staging-check.md.',
    sideEffects: [
      'Writes: one DRAFT Park hub application on the buyer persona, with the terminal details above. Kept, not ' +
        'deleted — there is no applicant route that withdraws one — and re-run against the same draft, so a second ' +
        'run overwrites the same row rather than making another.',
      'Writes: two private KYC documents on that application (an identity document and one authorization evidence ' +
        'file), uploaded from tools/staging-check/fixtures/staging-check-document.png. They are plain placeholder ' +
        'images, obvious to anyone who opens them, and a re-run replaces the same two slots.',
      'Does NOT submit. Nothing reaches the TrustOps queue, no case is opened, and no hub is created.',
      'Messages: nobody. No address or number is typed into any field except the buyer persona’s own number, as ' +
        'the hub’s contact number.',
    ],
    status: 'implemented',
    steps: [
      // The way in a person really has, rather than the URL: design §7.6 puts a Park Agent row on Account.
      { go: '/account', as: 'open Account, where the Park Agent row lives' },
      { expectText: 'Park Agent', as: 'the way into the Park network is offered on the account' },
      { click: 'a[href="/hub/register"]', as: 'open the hub application' },

      // PH1 — the terminal.
      { expectText: 'Register Hub', as: 'the first of the five steps is on the screen' },
      { expectText: '1 / 5' },
      { expectText: 'Turning a motor park terminal into a verified Komtru custody point' },
      {
        expectNoText: 'This application can’t be edited right now',
        as: 'the application is still the applicant’s',
      },
      { fill: 'label:Motor park', value: 'Staging Check Motors' },
      { fill: 'label:Terminal / branch name', value: 'Staging Check Terminal' },
      { fill: 'label:Full address', value: '1 Staging Check Way' },
      { select: 'label:State', option: 'Lagos' },
      { select: 'label:City', option: 'Ikeja', as: 'choose a city from the platform’s own catalogue' },
      // The buyer persona’s own number, so `assertSafeRecipient` lets it through. A hub’s contact number is
      // a number the platform may ring, so nothing outside the reserved range may ever be typed here.
      { fill: 'label:Your phone number', value: '+442079460101' },
      {
        expectText: 'A TrustOps specialist reviews every new hub before it can log its first parcel.',
        as: 'the applicant is told a person decides this',
      },
      { shot: 'PH1-register-hub' },
      { click: 'button:Continue to verification', as: 'save the terminal and go on' },

      // PH2 — identity. The document is uploaded to the real backend and saved onto the application.
      { expectText: 'Verify Identity', as: 'the hub details were accepted and step 2 opened' },
      { expectText: '2 / 5' },
      { expectNoText: 'Couldn’t save your hub details', as: 'nothing failed on the way here' },
      { fill: 'label:Full name', value: 'Staging Check Buyer' },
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
      { expectNoText: 'Couldn’t save that document', as: 'and the application really holds it' },
      { shot: 'PH2-verify-identity' },
      { click: 'button:Continue to authorization' },

      // PH3 — the mandatory gate. T-091: "submit blocked without authorization evidence".
      { expectText: 'Prove Authorization', as: 'step 3 opened' },
      { expectText: '3 / 5' },
      { expectText: 'Anyone could claim to run a park counter — this evidence is what stops that.' },
      {
        upload: 'section[aria-label="Evidence 1"] input[type="file"]',
        file: 'staging-check-document.png',
        as: 'attach the proof of park authorization',
      },
      { expectText: 'Evidence added', as: 'the gate the platform puts on submit is satisfied' },
      { expectText: '1 of 3 added.' },
      { expectNoText: 'Couldn’t save that file', as: 'the evidence is on the application' },
      { shot: 'PH3-prove-authorization' },
      { click: 'button:Continue to hub terms' },

      // PH4 — the terms, which are an acknowledgement and collect no money detail (design C23).
      { expectText: 'Hub Terms', as: 'step 4 opened' },
      { expectText: '4 / 5' },
      { expectText: 'Collected in cash from the buyer at handover' },
      { expectText: 'Never. Komtru does not pay hubs', as: 'the hub is told it is not paid by Komtru' },
      { expectText: 'Not needed', as: 'and that no payout account is wanted' },
      { expectNoText: 'Account number', as: 'no bank detail is asked for anywhere on this screen' },
      {
        click: 'label:I understand the handling fee is collected from the buyer, not paid to me by Komtru.',
        as: 'accept the terms',
      },
      { shot: 'PH4-hub-terms' },
      { click: 'button:Continue to review' },

      // PH5 — everything in one place, and the platform offering to send it.
      { expectText: '5 / 5', as: 'the last step opened' },
      { expectText: 'Staging Check Terminal', as: 'the terminal the platform saved is read back' },
      { expectText: 'Staging Check Motors' },
      { expectText: '1 Staging Check Way, Ikeja', as: 'with the city from the catalogue' },
      { expectText: 'Submitted, pending check', as: 'the identity document is recorded on the application' },
      { expectText: '1 of 3 files', as: 'and so is the authorization evidence' },
      { expectText: 'Staging Check Buyer', as: 'and the agent who will be accountable for the hub' },
      {
        expectNoText: 'Not added',
        as: 'and not one row of the application is still empty',
      },
      {
        expectNoText: 'Finish the missing step',
        as: 'the application is complete, so the platform offers to send it rather than asking for more',
      },
      {
        waitFor: 'button:Submit for review',
        as: 'the platform offers to send it to TrustOps — and this walk deliberately stops here',
      },
      { shot: 'PH5-review' },

      // PA7, read against a draft. The walk did not submit, and this is the screen that says so.
      { go: '/hub/application', as: 'open where the application stands (PA7)' },
      { expectText: 'Hub application' },
      {
        expectText: 'Your application isn’t sent yet',
        as: 'PA7 tells the truth about an application that was never submitted',
      },
      { expectText: 'Continue your application', as: 'and offers the way back to it' },
      { expectNoText: 'With a specialist', as: 'nothing was sent to TrustOps by this run' },
      { shot: 'PA7-not-sent-yet' },
    ],
    findings: [
      'Submitting cannot be walked, and the reason is that the platform gives an applicant no way back. An ' +
        'application leaves the applicant’s hands on submit — PH1 to PH5 all become “This application can’t be ' +
        'edited right now” — and the only routes that move it on are staff ones (approve, reject, request ' +
        'changes). There is no applicant route that withdraws or deletes an application. So one submit from the ' +
        'persona would wedge this walk permanently for every later deploy, and the walk stops at the button ' +
        'instead. What would unblock it: a staff persona that can decide (see the next finding), after which the ' +
        'submit can be walked and the clean-up can reject it, exactly as F-052 lifts the hold it applies.',
      'No staging persona can see a Park application at all. The console gates the queue and the review on ' +
        '`park.view` and every decision on `park.manage`, and both are held only by SUPER_ADMIN, ' +
        'OPERATIONS_ADMIN and PARK_OPERATIONS — while the trustops persona holds DISPUTE_REVIEWER and ' +
        'FRAUD_ANALYST. OP-07 would draw “Park applications are not part of your role”. What would unblock it: ' +
        '`PARK_OPERATIONS` added to that persona’s `staffRoles` in tools/staging-check/src/personas.ts and the ' +
        'provisioner re-run on the staging host (the role needs no second approver, so a fixture grant is ' +
        'possible); this run could not do it, because the provisioner is driven over ssh and this session was ' +
        'refused the ssh command.',
      'Even with the role, the APPROVAL half would still be refused on staging, for a reason worth knowing before ' +
        'anybody tries: `unresolvedChecks` refuses an activation while the applicant’s identity is unverified, ' +
        'and "verified" there means `users.verification_level` at or above IDENTITY_VERIFIED (2). The ' +
        'provisioner pins every persona at CONTACT_VERIFIED (1), and an ID check on staging goes through NIN or ' +
        'BVN and a selfie against the national record. So TO-PA3 needs either a persona raised to level 2 or a ' +
        'walkable ID check — and the console would say so plainly: “Cannot approve yet: the applicant’s identity ' +
        'is not verified”.',
      'The screen never says a park is typed rather than chosen. PH1’s first field is “Motor park”, free text, ' +
        'with “e.g. God is Good Motors” as its placeholder, so two agents at the same terminal can write its ' +
        'name two ways and the duplicate-hub check — which compares operator, branch and address — is only as ' +
        'good as their spelling. The city beneath it IS a catalogue.',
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
      'Email: ONE real invitation, to the merchant persona’s Mailinator inbox. Staging sends real email, and ' +
        'that is the point of the step — the inbox belongs to nobody, and its name is unguessable so that the ' +
        'link in the message is not readable by a stranger.',
      'One pending invitation on "Staging Check Logistics", created by this walk and withdrawn by its clean-up. ' +
        'A clean-up that fails leaves the next run unable to invite the same address, and fails the record.',
      'No role change and no removal: those are permanent writes on a standing fixture, and nothing needs them.',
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

      // The admin half of T-161.
      { expectText: 'Invite someone', as: 'an admin is offered the invite form' },
      { expectText: 'Role', as: 'the role can be chosen' },
      { expectText: 'Send invite' },
      {
        expectNoText: 'Only an admin can change the team',
        as: 'the persona really holds ADMIN, not the read-only view',
      },
      { expectNoText: 'is disabled', as: 'the company is enabled' },
      { shot: 'T-161-invite' },

      // 2026-12-05: the invite is SENT, and the email it sends is READ.
      //
      // Until the personas moved to Mailinator this walk stopped at the form, because "Send invite"
      // sends real email to an address that resolved nowhere — so the half of F-065 that matters
      // most to the invitee, the message telling them how to join, had never been seen by anybody.
      //
      // The invitee is `merchant`, and it has to be a persona with NO Komtru account: that is the
      // `logistics.invitation.created` path (notify/domain/binding.ts), the one the owner asked for
      // on 2026-11-28, and the only one whose message goes to an address rather than to an account.
      // `merchant` is unprovisioned on staging and a registry test holds it that way. If somebody
      // ever provisions it, this walk starts taking the `logistics.member.invited` path instead,
      // whose subject is "You were added to …", and fails here saying so — which is the right
      // failure, not a flake.
      {
        fill: 'label:Email or phone',
        value: emailOf('merchant'),
        as: 'an admin invites somebody who has no Komtru account yet',
      },
      { select: 'label:Role', option: 'Operator' },
      { click: 'button:Send invite' },
      {
        expectText: 'Pending — they get access once they sign up with this email or phone',
        as: 'the portal says it has written to them',
      },
      { expectNoText: 'Already on your team', as: 'this really was a new invitation' },
      { expectNoText: 'Something went wrong', as: 'the invitation was accepted by the backend' },
      { shot: 'T-161-invited' },

      // The assertion no run in this repository has ever been able to make: the email ARRIVED, in
      // the invitee's own inbox, and it says the thing the invitee needs. A message that does not
      // land inside two minutes fails the walk — it is never skipped, and a copy left over from an
      // earlier run is refused as stale (`inbox.ts`).
      {
        inbox: 'merchant',
        subject: 'Staging Check Logistics invited you to its team on Komtru',
        // No `from`: the subject names this run's own company and is specific enough, and the
        // sender column shows whatever display name Mailjet is configured with, which is a fact
        // about the deployment's env rather than about the feature.
        says: 'To join, create your Komtru account with this email address',
        link: '(https?://[^\\s]+/signup)',
        into: 'SIGN_UP_LINK',
        as: 'the invitation really reached the invitee, and it tells them how to join',
      },
      {
        go: '{{SIGN_UP_LINK}}',
        as: 'the invitee follows the link in their own email',
      },
      {
        expectText: 'Create account',
        as: 'the link in the email opens the sign-up the invitee is told to use',
      },
      { expectNoText: 'This page could not be found', as: 'it is a real screen, not a 404' },
      { shot: 'T-161-invitation-link' },
    ],
    // The invitation is the one thing this walk leaves behind, so it is the one thing it takes
    // back. Withdrawing it is also the only way the NEXT run can invite the same address again:
    // a second invite to an address already invited is refused, and the walk would fail at the
    // form with nothing wrong with the product.
    cleanup: [
      { go: '/team', as: 'back to the team screen' },
      { click: 'button:Withdraw', as: 'withdraw the invitation this run created' },
      { expectText: 'Invitation withdrawn', as: 'staging is as it was found' },
    ],
  },

  'F-082': {
    feature: 'F-082',
    title: 'One account: choose your side per trade, and the selling limit',
    target: 'app',
    persona: 'buyer',
    proves:
      'One account takes either side of a trade, and the seller side carries the casual selling limit. Start Trade ' +
      'asks “Are you buying or selling?” and marks the side of the mode the person is in; choosing to sell opens ' +
      'the seller’s own flow on the same account that has only ever bought; and a price over the ₦200,000 ' +
      'per-trade limit is refused there and then, before anything is sent, in words that name the limit and point ' +
      'at merchant status — while a price inside it clears the warning and the flow carries on. Nothing is sent: ' +
      'the walk goes no further than the stage after the price.',
    sideEffects: [
      'Reads only. No trade is created: the seller’s flow writes nothing until “Send to buyer”, and this walk stops ' +
        'two stages before it. The seller persona is named as the buyer and never messaged — naming somebody in ' +
        'the lookup field sends nothing.',
    ],
    status: 'implemented',
    steps: [
      // The side step itself (owner ruling 2026-11-22). No `?side=`, which is what a person gets from
      // "Start a trade": the platform asks, and marks the side of the mode they are in.
      { go: '/trade/new', as: 'start a trade without saying which side first' },
      {
        expectText: 'Are you buying or selling?',
        as: 'the platform asks which side this trade puts them on',
      },
      { expectText: 'I’m buying' },
      { expectText: 'I’m selling', as: 'the same account is offered both sides' },
      {
        expectText: 'Selected',
        as: 'the side of the mode they are in is already marked, so one tap confirms it',
      },
      { expectText: 'You pay into escrow.' },
      { shot: 'F-082-which-side' },

      // The seller's flow, on an account whose every trade so far has been a purchase.
      { click: 'a[href="/trade/new?side=sell"]', as: 'choose to sell' },
      { expectText: 'Who are you trading with?', as: 'the seller’s own flow opened' },
      { expectText: 'Enter the buyer’s @username, email or phone number', as: 'and it asks for a BUYER' },
      { fill: 'label:Who’s the buyer?', value: SELLER, as: 'name the other persona as the buyer' },
      { click: 'label:Item', as: 'leave the field, which runs the lookup' },
      { expectText: 'Profile found', as: 'the buyer was found on staging' },
      { fill: 'label:Item', value: 'Staging check power bank' },
      // Over the per-trade limit in `config/fees.yaml` (`casual_sell_limit.per_trade_minor`, ₦200,000).
      { fill: 'label:Agreed price', value: '250000' },
      {
        expectText: 'We detected the category: Electronics',
        as: 'the category is settled, so the platform has priced the trade and knows the limit',
      },
      {
        expectText: 'Over your ₦200,000 limit per trade',
        as: 'the seller is stopped at the price, before anything is sent',
      },
      {
        expectText: 'Without merchant status you can sell up to ₦200,000 on one trade.',
        as: 'and told what the limit is and why they have it',
      },
      { expectText: 'About merchant status', as: 'with the way to lift it' },
      { shot: 'F-082-over-the-limit' },

      // And the other half: the limit is about the price, not about the account.
      { fill: 'label:Agreed price', value: '50000', as: 'lower the price to inside the limit' },
      {
        expectNoText: 'Over your ₦200,000 limit per trade',
        as: 'the warning lifts as soon as the price is within it',
      },
      { click: 'button:Continue', as: 'carry on, which a seller over the limit cannot do' },
      {
        expectText: 'Tell us what you’re trading. The buyer chooses where it goes.',
        as: 'the seller’s flow moved on — so the limit, not the account, was what stopped it',
      },
      { expectNoText: 'You can’t sell on this account', as: 'nothing bars this account from selling' },
      { shot: 'F-082-within-the-limit' },
    ],
    findings: [
      'The daily half of the limit cannot be seen by a persona that has never sold. `remainingTodayMinor` is the ' +
        'whole ₦2,000,000, so “Over what you can sell today” — the sentence a seller meets on their second or ' +
        'third sale of a day — is only reachable by funding trades, which no walk does yet.',
      'Nothing on the seller’s flow says what is left today BEFORE a price is typed. The limit surfaces as a ' +
        'warning about a number already entered; the remaining figure itself is only on Sell · Shop (F-083), one ' +
        'screen away.',
      'The merchant half of this feature is unwalkable with the personas that exist: that a certified merchant ' +
        'can now BUY, and that merchant status lifts the limit, both need an account with an ACTIVE merchant ' +
        'capability, and the merchant persona has never been provisioned.',
    ],
  },

  'F-083': {
    feature: 'F-083',
    title: 'Buy and Sell dashboards behind a switch',
    target: 'app',
    persona: 'buyer',
    proves:
      'One account, two views, and the switch really moves between them: Buy opens the buyer’s Home with their own ' +
      'trades on it; pressing Sell opens the seller’s Shop with the KPI strip the platform can report (the payout ' +
      'balance, what is waiting to ship, what is with the buyer) and the pointer to merchant status, and the ' +
      'navigation becomes Shop and Orders; Orders lists only what they are selling — nothing, on an account with ' +
      'eight trades it bought, which is the side filter proving itself; and pressing Buy puts them back on Home ' +
      'with the buyer’s navigation and those trades again. The switch is free to flip in both directions and ' +
      'nothing asks them to be a merchant first.',
    sideEffects: [
      'Writes: nothing on staging. The chosen mode is kept in a cookie in this run’s own browser context, which is ' +
        'thrown away with the browser.',
    ],
    status: 'implemented',
    steps: [
      // Buy, where someone who has not chosen lands.
      { go: '/home', as: 'open the dashboard the person lands on' },
      { expectText: 'Your trades, at a glance', as: 'Buy · Home is the buyer’s dashboard' },
      { expectText: 'PAST TRADES', as: 'and it has their own trades on it' },
      { expectText: 'Staging Check Seller', as: 'the trades they bought' },
      { expectNoText: 'Your selling activity', as: 'the seller’s dashboard is not what they are looking at' },
      { shot: 'Z1-buy-home' },

      // The switch. A button, not a link: this is the control the feature is named for.
      { click: 'button:Sell', as: 'flip the switch to Sell' },
      { expectText: 'Your selling activity', as: 'Sell · Shop is the seller’s dashboard' },
      { expectUrl: '/shop', as: 'and switching took them to it' },
      { expectText: 'Ready to withdraw', as: 'the KPI strip reports the payout balance' },
      { expectText: 'Buyer has paid', as: 'what is waiting to be shipped' },
      { expectText: 'In transit or inspection', as: 'and what is with the buyer' },
      {
        expectText:
          'You’re selling without merchant status, so there’s a limit on each trade and on each day.',
        as: 'an account without merchant status is told the limit applies',
      },
      { expectText: 'Get merchant status', as: 'with the way to lift it' },
      { expectText: 'No sales yet', as: 'and the seller’s dashboard shows only what they sold — nothing' },
      { waitFor: 'link:Shop', as: 'the navigation is Sell’s' },
      { waitFor: 'link:Orders' },
      { shot: 'Seller-1-sell-shop' },

      // Orders, which is the clearest proof that a side filter is really applied: the same account has
      // eight trades, and none of them is here, because it bought all eight.
      { click: 'link:Orders', as: 'open Orders' },
      { expectText: 'Active Orders' },
      { expectText: 'No orders to fulfil', as: 'nothing is here, on an account with eight trades' },
      { expectText: 'When a buyer funds a trade with you, it appears here, ready to ship.' },
      {
        expectNoText: 'Staging Check Seller',
        as: 'their eight PURCHASES are not listed as orders — the side filter holds',
      },
      { shot: 'AC8-orders' },

      // Back, because the switch is a preference and not a door that locks.
      { click: 'button:Buy', as: 'flip the switch back to Buy' },
      { expectText: 'Your trades, at a glance', as: 'Buy · Home again' },
      { expectUrl: '/home' },
      { expectText: 'Staging Check Seller', as: 'with their own trades back on the screen' },
      { expectNoText: 'Your selling activity' },
      { waitFor: 'link:Trades', as: 'and the navigation is Buy’s again' },
      { shot: 'DX-03-back-on-buy' },
    ],
    findings: [
      'A link straight to /shop draws the seller’s dashboard under the BUYER’s navigation. The mode lives in a ' +
        'cookie the switch writes, and the shell draws whichever mode the cookie says — so somebody who ' +
        'bookmarks, or is linked to, Sell · Shop reads “Your selling activity” with Home, Trades, Messages and ' +
        'Account underneath it, and no Orders. Pressing the switch is what makes the navigation agree.',
      'Payouts is not on the phone’s tab bar in Sell. The shell gives one of the five destinations up for the ' +
        'raised Start Trade action — Discover in Buy, Payouts in Sell — so on a phone Sell reads Shop, Orders, ' +
        'Messages, Account, and the Payouts destination F-083 names is reached through the KPI tile or Account.',
      'Buy · Home and Sell · Shop both count only what the trade list has loaded, so the KPI figures read “…” ' +
        'until every page has arrived. On this account that is instant; on a seller with hundreds of orders it ' +
        'is the thing to watch.',
    ],
  },

  'F-084': {
    feature: 'F-084',
    title: 'Tell people which verification step they still owe',
    target: 'app',
    persona: 'buyer',
    proves:
      'A person is told, on the dashboard they land on, which verification step they still owe and what it would ' +
      'let them do — and the card says a different thing on each side of the switch, because the step matters ' +
      'differently: on Buy · Home their unverified ID is “Recommended”, with a “Not now” that puts it away; on ' +
      'Sell · Shop the same step is “Required”, reading “Buyers can’t pay into a trade you’re selling until your ' +
      'ID is verified”, with no way to dismiss it. The card names only what is actually owed — this account’s ' +
      'email and phone are both confirmed, and neither is mentioned — and each step opens the verification ' +
      'screen at the place it is done.',
    sideEffects: [
      'Reads only on staging. “Not now” writes one key into this run’s own browser storage, which is thrown away ' +
        'with the browser context — the platform is never told.',
    ],
    status: 'implemented',
    steps: [
      // Buy · Home: the optional half.
      { go: '/home', as: 'open the dashboard a buyer lands on' },
      { expectText: 'Finish verifying', as: 'the card is at the top of Home' },
      { expectText: 'One more step to raise your trust.', as: 'and says how much is left' },
      { expectText: 'Verify your ID', as: 'naming the step that is owed' },
      {
        expectText: 'Recommended. A verified ID raises your trust with the people you trade with.',
        as: 'and what it is for on this side',
      },
      {
        expectNoText: 'Confirm your email',
        as: 'nothing already done is asked for — this account’s email is confirmed',
      },
      { expectNoText: 'Confirm your phone', as: 'nor its phone' },
      { expectNoText: 'steps left before you can trade freely', as: 'nothing on Buy is required of them' },
      { shot: 'F-084-home-recommended' },

      // The link is the point of the card: it opens VF1 where the step is done.
      {
        click: 'a[href="/account/verification#identity"]',
        as: 'follow the step to where it is done',
      },
      { expectUrl: '/account/verification', as: 'the verification screen opened' },
      { expectText: 'Verify your identity', as: 'at the identity section' },
      {
        expectText: 'We’ll check your NIN or BVN against the national record, then ask for a selfie.',
        as: 'which is the step the card named',
      },
      { expectText: 'Verified', as: 'and the contacts the card did not mention are shown as done' },
      { shot: 'VF1-identity-section' },

      // Sell · Shop: the same step, required, because a seller’s ID is what lets a buyer pay in.
      { go: '/home', as: 'back to Home' },
      { click: 'button:Sell', as: 'switch to the selling side' },
      { expectText: 'Finish verifying', as: 'the card is at the top of Shop too' },
      {
        expectText: '1 step left before you can trade freely.',
        as: 'and on this side it counts as something that blocks them',
      },
      {
        expectText: 'Buyers can’t pay into a trade you’re selling until your ID is verified.',
        as: 'the reason is the seller’s one, not the buyer’s',
      },
      { expectText: 'Required' },
      { expectNoText: 'Not now', as: 'a required step cannot be put away' },
      { expectNoText: 'Recommended. A verified ID raises your trust', as: 'and is not softened' },
      { shot: 'F-084-shop-required' },

      // "Not now", which is only offered where the step is optional. Last, because it hides the card.
      { click: 'button:Buy', as: 'switch back to Buy' },
      { expectText: 'Verify your ID', as: 'the optional step is offered again' },
      { click: 'button:Not now', as: 'put the optional step away' },
      { expectNoText: 'Finish verifying', as: 'the card goes, because nothing else was owed on this side' },
      { expectNoText: 'Verify your ID' },
      {
        expectText: 'Your trades, at a glance',
        as: 'and the dashboard underneath it is otherwise unchanged',
      },
      { shot: 'F-084-home-not-now' },

      // And the required one survives it: "Not now" is about the optional step, not about the card.
      { click: 'button:Sell', as: 'switch to Sell once more' },
      { expectText: 'Finish verifying', as: 'the required step is still on Shop' },
      { expectText: 'Required', as: 'put away on Buy, still demanded on Sell' },
      { shot: 'F-084-shop-still-required' },
    ],
    findings: [
      'The card can only ever say what this account owes, and this account owes one thing. The email and phone ' +
        'steps — the ones F-084 is mostly about, for somebody who signed up with one and not the other — are ' +
        'unreachable with the personas as provisioned: the provisioner verifies both contacts, so no persona ' +
        'exists in the half-verified state those steps are written for.',
      '“In review” and “Try again” are unreachable for the same reason. Both come from a real ID check in flight ' +
        'or rejected, and no walk submits one — an ID check on staging goes through NIN or BVN and a selfie ' +
        'against the national record.',
      '“Not now” is remembered per account in the browser’s own storage, so it is per DEVICE: the same person on ' +
        'their phone is asked again. That is the design, and it is worth saying out loud, because a person who ' +
        'puts it away twice may read the second ask as the first one not having worked.',
    ],
  },
});

export const FEATURE_IDS: readonly string[] = Object.keys(WALKS);

export class NoSuchWalk extends Error {}

/**
 * The walks for an environment.
 *
 * `local` falls back to the staging walk whenever there is no local one, because most walks are the
 * same journey wherever they run — F-024 is literally the same steps, and the only reason it has
 * never finished is the fixture. A local override exists only where the local stack can reach a
 * state staging cannot, and then it is a DIFFERENT walk making a different claim, not a loosened
 * copy of the staging one. See `walks-local.ts`.
 */
export function walksFor(env: Environment): Readonly<Record<string, Walk>> {
  return env === 'local' ? { ...WALKS, ...localWalks(WALKS) } : WALKS;
}

export function featureIdsFor(env: Environment): readonly string[] {
  return Object.keys(walksFor(env));
}

export function walkFor(feature: string, env: Environment = 'staging'): Walk {
  const table = walksFor(env);
  const walk = table[feature.toUpperCase()];
  if (!walk) {
    throw new NoSuchWalk(
      `No walk for ${feature}. Defined: ${Object.keys(table).join(', ')}. ` +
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
  for (const actor of actorsOf(walk)) personaFor(actor, env);
  return walk;
}
