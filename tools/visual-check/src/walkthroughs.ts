// The walks a ticket can name. Add a row when a screen needs a state the URL alone does not reach. Each
// entry is checked by a test (`test/walkthroughs.test.ts`) against the screen index, so a typo in a screen
// id fails there, not as a wrong screenshot.
import { DISPUTE_CASE_IDS } from './standin/disputesOps.ts';
import { RISK_CASE_IDS } from './standin/riskOps.ts';
import { TRADE_IDS } from './standin/fixtures.ts';
import { PARK_PARCEL_IDS } from './standin/parkAgent.ts';
import type { Walkthrough } from './walk.ts';

export const WALKTHROUGHS: Readonly<Record<string, Walkthrough>> = {
  // My Trades for a buyer with no trades: the empty state. The proof of the harness, see docs/ui-review/T-113.
  AC1: {
    screen: 'AC1',
    persona: 'buyer',
    scenario: 'no-trades',
    path: '/trades',
  },
  // The trade workspace for a funded-but-unpaid trade, and its payment-method step (T-116, T-117, T-194).
  'CWT-01': {
    screen: 'CWT-01',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerPending}`,
    content: 'main',
  },
  'CWT-S03': {
    screen: 'CWT-S03',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerPending}/fund`,
    content: 'main',
  },
  // The disputed trade's workspace, its case status and its evidence comparison (T-116, T-120).
  'CWT-05': {
    screen: 'CWT-05',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerDisputed}`,
    content: 'main',
  },
  // F-032 disputes (T-120, T-196). The reference draws the case at mediation, so the case screens are walked in
  // the `dispute-mediation` scenario; H1, H2 and AC6 are drawn after a decision, so they take `dispute-decided`.
  // Customer-7 and CWT-S14 are the report form on a trade with no case yet: the one in inspection.
  'CWT-S15': {
    screen: 'CWT-S15',
    persona: 'buyer',
    scenario: 'dispute-mediation',
    path: `/trade/${TRADE_IDS.buyerDisputed}/dispute/status`,
  },
  Y1: {
    screen: 'Y1',
    persona: 'buyer',
    scenario: 'dispute-mediation',
    path: `/trade/${TRADE_IDS.buyerDisputed}/dispute/evidence`,
  },
  'Customer-7': {
    screen: 'Customer-7',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerInspection}/dispute`,
  },
  'CWT-S14': {
    screen: 'CWT-S14',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerInspection}/dispute`,
  },
  'Customer-8': {
    screen: 'Customer-8',
    persona: 'buyer',
    scenario: 'dispute-mediation',
    path: `/trade/${TRADE_IDS.buyerDisputed}/dispute`,
  },
  'DI-01': {
    screen: 'DI-01',
    persona: 'buyer',
    scenario: 'dispute-mediation',
    path: `/trade/${TRADE_IDS.buyerDisputed}/issue`,
  },
  'Seller-7': {
    screen: 'Seller-7',
    persona: 'seller',
    scenario: 'dispute-mediation',
    path: `/trade/${TRADE_IDS.buyerDisputed}/dispute`,
  },
  'Seller-8': {
    screen: 'Seller-8',
    persona: 'seller',
    scenario: 'dispute-mediation',
    path: `/trade/${TRADE_IDS.buyerDisputed}/dispute/respond`,
  },
  H1: {
    screen: 'H1',
    persona: 'buyer',
    scenario: 'dispute-decided',
    path: `/trade/${TRADE_IDS.buyerDisputed}/dispute/status`,
  },
  H2: {
    screen: 'H2',
    persona: 'seller',
    scenario: 'dispute-decided',
    path: `/trade/${TRADE_IDS.buyerDisputed}/dispute/status`,
  },
  AC6: {
    screen: 'AC6',
    persona: 'buyer',
    scenario: 'dispute-decided',
    path: `/trade/${TRADE_IDS.buyerDisputed}/appeal`,
  },
  // F-068 (T-208), the desktop propose-and-fund screens. The create flow (DX-10, DX-10B, DX-11) is not here:
  // `POST /trades/preview` and `POST /trades` are writes the stand-in does not serve, so the wizard cannot be
  // driven past its first step. The five below are each a route of their own.
  'DX-12': {
    screen: 'DX-12',
    persona: 'seller',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.sellerProposal}`,
    content: 'main',
  },
  'DX-13': {
    screen: 'DX-13',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerCountered}`,
    content: 'main',
  },
  'DX-14': {
    screen: 'DX-14',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerPending}`,
    content: 'main',
  },
  'DX-15': {
    screen: 'DX-15',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerPending}/fund`,
    content: 'main',
  },
  'DX-16': {
    screen: 'DX-16',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerVerifying}/fund`,
    content: 'main',
  },
  'DX-17': {
    screen: 'DX-17',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerFunded}/fund`,
    content: 'main',
  },
  // F-031 lifecycle exceptions (T-198): a withdrawn proposal, the seller's decision on a request for more inspection
  // time, history, scan, the delivery address stop and the notification list.
  'WD-01': {
    screen: 'WD-01',
    persona: 'buyer',
    scenario: 'lifecycle',
    path: `/trade/${TRADE_IDS.buyerWithdrawn}`,
    content: 'main',
  },
  'IE-03': {
    screen: 'IE-03',
    persona: 'seller',
    scenario: 'lifecycle',
    path: `/trade/${TRADE_IDS.sellerInspection}/inspect`,
    content: 'main',
  },
  'SP-M20': { screen: 'SP-M20', persona: 'buyer', scenario: 'with-trades', path: '/scan', content: 'main' },
  'SP-M21': {
    screen: 'SP-M21',
    persona: 'buyer',
    scenario: 'lifecycle',
    path: '/trades/history',
    content: 'main',
  },
  'SP-M22': {
    screen: 'SP-M22',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerFunded}/address`,
    content: 'main',
  },
  'SP-M24': { screen: 'SP-M24', persona: 'buyer', scenario: 'with-trades', path: '/alerts', content: 'main' },
  // F-034: the mutual settlement, on the disputed trade. RX-13 is the seller's, RX-14 the buyer's, RX-15 both.
  'RX-13': {
    screen: 'RX-13',
    persona: 'seller',
    scenario: 'settlement-offer',
    path: `/trade/${TRADE_IDS.buyerDisputed}/settlement`,
  },
  'RX-14': {
    screen: 'RX-14',
    persona: 'buyer',
    scenario: 'settlement-counter',
    path: `/trade/${TRADE_IDS.buyerDisputed}/settlement`,
  },
  'RX-15': {
    screen: 'RX-15',
    persona: 'buyer',
    scenario: 'settlement-agreed',
    path: `/trade/${TRADE_IDS.buyerDisputed}/settlement`,
  },
  // F-033: the return track, on the case settled as a refund with return (Q10's agreed note).
  'RX-01': {
    screen: 'RX-01',
    persona: 'buyer',
    scenario: 'dispute-returned',
    path: `/trade/${TRADE_IDS.buyerDisputed}/dispute/status`,
  },
  'RX-02': {
    screen: 'RX-02',
    persona: 'buyer',
    scenario: 'dispute-returned',
    path: `/trade/${TRADE_IDS.buyerDisputed}/return`,
  },
  'RX-05': {
    screen: 'RX-05',
    persona: 'seller',
    scenario: 'dispute-returned',
    path: `/trade/${TRADE_IDS.buyerDisputed}/return`,
  },
  'RX-07': {
    screen: 'RX-07',
    persona: 'buyer',
    scenario: 'dispute-returned',
    path: `/trade/${TRADE_IDS.buyerDisputed}/return/refund`,
  },
  'SP-M23': {
    screen: 'SP-M23',
    persona: 'buyer',
    scenario: 'dispute-mediation',
    path: `/trade/${TRADE_IDS.buyerDisputed}/dispute/withdraw`,
  },
  // The merchant application's five steps (T-121). The steps are routes of their own, so none clicks. The reference
  // draws SO1 and SO3 as empty forms, so they take the seller before any application (SO3 has no draft to fill it).
  // SO2 is the draft with its category chosen. SO4 draws "add a bank account", which is the person with no payout
  // account yet: the buyer, since the seller already has a verified one. SO5 is what an approved application shows.
  SO1: {
    screen: 'SO1',
    persona: 'seller',
    scenario: 'with-trades',
    path: '/account/verification/merchant/start',
  },
  SO2: {
    screen: 'SO2',
    persona: 'seller',
    scenario: 'application-draft',
    path: '/account/verification/merchant/category',
  },
  SO3: {
    screen: 'SO3',
    persona: 'seller',
    scenario: 'with-trades',
    path: '/account/verification/merchant/verify-business',
  },
  SO4: {
    screen: 'SO4',
    persona: 'buyer',
    scenario: 'application-draft',
    path: '/account/verification/merchant/payout',
  },
  SO5: {
    screen: 'SO5',
    persona: 'seller',
    scenario: 'application-approved',
    path: '/account/verification/merchant/verified',
  },
  // The seller's business verification: the application in review, and the one a decision rejected (T-121).
  M2: {
    screen: 'M2',
    persona: 'seller',
    scenario: 'application-in-review',
    path: '/account/verification/merchant',
    content: 'main',
  },
  BVR1: {
    screen: 'BVR1',
    persona: 'seller',
    scenario: 'application-rejected',
    path: '/account/verification/merchant',
    content: 'main',
  },
  // F-069/F-073 deliver & inspect: the trade workspace (in transit), inspect and compare, and the trade's evidence,
  // each drawn at a desktop (DX-) and a tablet (TX-) width. The width is the capture's, not the walk's.
  'DX-21': {
    screen: 'DX-21',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerShipped}`,
    content: 'main',
  },
  'TX-13': {
    screen: 'TX-13',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerShipped}`,
    content: 'main',
  },
  'DX-23': {
    screen: 'DX-23',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerInspection}/inspect`,
    content: 'main',
  },
  'TX-14': {
    screen: 'TX-14',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerInspection}/inspect`,
    content: 'main',
  },
  'DX-38': {
    screen: 'DX-38',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerInspection}/evidence`,
    content: 'main',
  },
  'TX-22': {
    screen: 'TX-22',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerInspection}/evidence`,
    content: 'main',
  },
  // F-069/F-073 fulfil & payouts: the seller's orders, dispatch workspace, completed trade and payouts, at the desktop
  // (DX) and tablet (TX) widths. The width is the reference frame's; the same route serves both.
  'DX-18': {
    screen: 'DX-18',
    persona: 'seller',
    scenario: 'with-trades',
    path: '/orders',
    content: 'main',
  },
  'TX-11': {
    screen: 'TX-11',
    persona: 'seller',
    scenario: 'with-trades',
    path: '/orders',
    content: 'main',
  },
  'DX-19': {
    screen: 'DX-19',
    persona: 'seller',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.sellerFunded}/dispatch`,
    content: 'main',
  },
  'TX-12': {
    screen: 'TX-12',
    persona: 'seller',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.sellerFunded}/dispatch`,
    content: 'main',
  },
  'DX-31': {
    screen: 'DX-31',
    persona: 'seller',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.sellerSettled}/completed`,
    content: 'main',
  },
  'DX-32': {
    screen: 'DX-32',
    persona: 'seller',
    scenario: 'with-trades',
    path: '/account/payouts',
    content: 'main',
  },
  'TX-19': {
    screen: 'TX-19',
    persona: 'seller',
    scenario: 'with-trades',
    path: '/account/payouts',
    content: 'main',
  },
  // F-016 the Trust Passport (T-114). I1, I2 and I4 are public pages; the walk still seeds a session because I4
  // submits as someone signed in. The stand-in's one passport is the reference's own TechEdge NG.
  I1: {
    screen: 'I1',
    persona: 'buyer',
    scenario: 'with-trades',
    path: '/passport/techedge-ng',
    content: 'main',
  },
  I2: {
    screen: 'I2',
    persona: 'buyer',
    scenario: 'with-trades',
    path: '/passport/techedge-ng/listings',
    content: 'main',
  },
  I4: {
    screen: 'I4',
    persona: 'buyer',
    scenario: 'with-trades',
    path: '/passport/techedge-ng/report',
    content: 'main',
  },
  'Customer-6': {
    screen: 'Customer-6',
    persona: 'buyer',
    scenario: 'with-trades',
    path: '/account/trust-history',
    content: 'main',
  },
  // F-038 reviews (T-127). Each is reached from a trade and from nowhere else, so each walk is the route under a
  // FINISHED trade: the buyer's settled trade for AC5, the seller's for SR1, and the seller's again for SR2 —
  // that is the one the fixtures give an unanswered review to answer.
  AC5: {
    screen: 'AC5',
    persona: 'buyer',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.buyerSettled}/review`,
    content: 'main',
  },
  SR1: {
    screen: 'SR1',
    persona: 'seller',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.sellerSettled}/review`,
    content: 'main',
  },
  SR2: {
    screen: 'SR2',
    persona: 'seller',
    scenario: 'with-trades',
    path: `/trade/${TRADE_IDS.sellerSettled}/review/respond`,
    content: 'main',
  },
  // onboarding desktop & tablet
  // OB5 is only reached through OB4 (a deep link goes to the app), so the walk gets past the notification ask first
  // (a headless browser reports notifications as blocked, so the way on is Continue, otherwise Not now).
  OB5: {
    screen: 'OB5',
    persona: 'buyer',
    scenario: 'no-trades',
    path: '/welcome/notifications',
    steps: [
      { click: 'role=button[name=/^(Continue|Not now)$/]' },
      { waitFor: 'role=heading[name=/all set/i]' },
    ],
    content: 'main',
  },
  // F-035 TrustOps disputes (T-143), in the operations app as the `staff` persona: a case waiting for a
  // decision, the settlements list, and an appeal the persona is the lead on.
  'OP-20': {
    screen: 'OP-20',
    persona: 'staff',
    scenario: 'with-trades',
    path: `/disputes/${DISPUTE_CASE_IDS.decide}`,
    content: 'main',
  },
  'OP-21': {
    screen: 'OP-21',
    persona: 'staff',
    scenario: 'with-trades',
    path: '/disputes/settlements',
    content: 'main',
  },
  'OP-22': {
    screen: 'OP-22',
    persona: 'staff',
    scenario: 'with-trades',
    path: `/disputes/${DISPUTE_CASE_IDS.appeal}`,
    content: 'main',
  },
  // F-052 TrustOps risk (T-145), in the operations app as the `staff` persona: the ranked signals, a case the
  // persona has taken (with a freeze waiting on a second person), the watchlists, and the compliance view.
  'OP-17': {
    screen: 'OP-17',
    persona: 'staff',
    scenario: 'with-trades',
    path: '/risk',
    content: 'main',
  },
  'OP-18': {
    screen: 'OP-18',
    persona: 'staff',
    scenario: 'with-trades',
    path: `/risk/${RISK_CASE_IDS.cancellations}`,
    content: 'main',
  },
  'OP-44': {
    screen: 'OP-44',
    persona: 'staff',
    scenario: 'with-trades',
    path: '/risk/compliance',
    content: 'main',
  },
  'OP-45': {
    screen: 'OP-45',
    persona: 'staff',
    scenario: 'with-trades',
    path: '/risk/watchlists',
    content: 'main',
  },
  // F-054 TrustOps Team & access (T-150), in the operations app as the `staff` persona.
  'OP-25': {
    screen: 'OP-25',
    persona: 'staff',
    scenario: 'with-trades',
    path: '/team/approvals',
    content: 'main',
  },
  'OP-26': {
    screen: 'OP-26',
    persona: 'staff',
    scenario: 'with-trades',
    path: '/team',
    content: 'main',
  },
  'OP-27': {
    screen: 'OP-27',
    persona: 'staff',
    scenario: 'with-trades',
    path: '/team/invite',
    content: 'main',
  },
  'OP-29': {
    screen: 'OP-29',
    persona: 'staff',
    scenario: 'with-trades',
    path: '/team/onboarding',
    content: 'main',
  },
  'OP-30': {
    screen: 'OP-30',
    persona: 'staff',
    scenario: 'with-trades',
    path: '/team/roles',
    content: 'main',
  },
  'OP-31': {
    screen: 'OP-31',
    persona: 'staff',
    scenario: 'with-trades',
    path: '/team/roles/finance-admin',
    content: 'main',
  },
  'OP-32': {
    screen: 'OP-32',
    persona: 'staff',
    scenario: 'with-trades',
    path: '/team/access-review',
    content: 'main',
  },
  // F-061 the Park Agent app (T-171, T-172). The stand-in serves reads only, so the screens are the ones a URL
  // reaches; U6 is the one write, an arrival the stand-in answers as frozen.
  U1: { screen: 'U1', persona: 'park-agent', scenario: 'with-trades', path: '/' },
  U2: {
    screen: 'U2',
    persona: 'park-agent',
    scenario: 'with-trades',
    path: '/arrival',
    steps: [{ fill: 'input[autocapitalize="characters"]', value: 'KMT-88319' }],
  },
  U3: {
    screen: 'U3',
    persona: 'park-agent',
    scenario: 'with-trades',
    path: `/parcels/${PARK_PARCEL_IDS.inspect}/inspect`,
  },
  // U6 is reached as the reference reaches it from an arrival: the stand-in answers the confirm with a frozen parcel.
  U6: {
    screen: 'U6',
    persona: 'park-agent',
    scenario: 'with-trades',
    path: '/arrival',
    steps: [
      { fill: 'input[autocapitalize="characters"]', value: 'KMT-88304' },
      { click: 'role=button[name="Confirm arrival"]' },
      { waitFor: 'text=Damage logged' },
    ],
  },
  PA10: { screen: 'PA10', persona: 'park-agent', scenario: 'with-trades', path: '/incident' },
  // F-062 the handover (T-173). U4 is the form with the reference's own PIN typed in; U5 is what the server
  // answers a wrong one, so it is reached by submitting rather than by a URL of its own.
  U4: {
    screen: 'U4',
    persona: 'park-agent',
    scenario: 'with-trades',
    path: `/parcels/${PARK_PARCEL_IDS.awaiting}/handover`,
    steps: [{ fill: 'input[inputmode="numeric"]', value: '4471' }],
  },
  U5: {
    screen: 'U5',
    persona: 'park-agent',
    scenario: 'with-trades',
    path: `/parcels/${PARK_PARCEL_IDS.awaiting}/handover`,
    steps: [
      { fill: 'input[inputmode="numeric"]', value: '0000' },
      { click: 'role=button[name="Validate & release parcel"]' },
      { waitFor: "text=PIN doesn't match" },
    ],
  },
  // F-063 hub tools, the handover log and the count (T-174, T-206). Reads only, except that the count lives on
  // the phone: M44 and M45 are reached by starting a count and scanning, which the app keeps in local storage.
  PE1: { screen: 'PE1', persona: 'park-agent', scenario: 'with-trades', path: '/handovers' },
  PA9: { screen: 'PA9', persona: 'park-agent', scenario: 'with-trades', path: '/hub' },
  'SP-M30': {
    screen: 'SP-M30',
    persona: 'park-agent',
    scenario: 'with-trades',
    path: '/scan',
    steps: [
      { fill: 'role=textbox[name="Waybill or trade code"]', value: 'KMT-88213' },
      { waitFor: 'text=matched' },
    ],
  },
  'SP-M31': { screen: 'SP-M31', persona: 'park-agent', scenario: 'with-trades', path: '/shift' },
  'SP-M32': { screen: 'SP-M32', persona: 'park-agent', scenario: 'with-trades', path: '/statement' },
  'SP-M43': { screen: 'SP-M43', persona: 'park-agent', scenario: 'with-trades', path: '/count' },
  'SP-M44': {
    screen: 'SP-M44',
    persona: 'park-agent',
    scenario: 'with-trades',
    path: '/count',
    steps: [
      { click: 'role=button[name="Start counting"]' },
      { waitFor: 'text=0 of 3 found' },
      { fill: 'role=textbox[name="Type a waybill or trade code"]', value: 'KMT-88213' },
      { click: 'role=button[name="Add to the count"]' },
      { waitFor: 'text=1 of 3 found' },
    ],
  },
  'SP-M45': {
    screen: 'SP-M45',
    persona: 'park-agent',
    scenario: 'with-trades',
    path: '/count',
    steps: [
      { click: 'role=button[name="Start counting"]' },
      { waitFor: 'text=0 of 3 found' },
      { fill: 'role=textbox[name="Type a waybill or trade code"]', value: 'KMT-88213' },
      { click: 'role=button[name="Add to the count"]' },
      { waitFor: 'text=1 of 3 found' },
      { click: 'role=button[name="Finish the count"]' },
      { waitFor: 'text=Almost done' },
    ],
  },
};

/** The walk for a screen, or a message listing the ones that exist. */
export function walkFor(screen: string): Walkthrough {
  const walk = WALKTHROUGHS[screen];
  if (walk !== undefined) return walk;
  throw new Error(
    `No walkthrough for ${screen}. Walks exist for: ${Object.keys(WALKTHROUGHS).join(', ')}. ` +
      'Add one to tools/visual-check/src/walkthroughs.ts, or pass --persona and --scenario with --url.',
  );
}
