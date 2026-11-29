// The one rule M13 documents (§3.4's example code and D1's 24 hour hold, with §2 D3's "3+ PAYMENT_DECLINED signals
// for one user within 1 hour"): three declines in an hour hold payouts for 24 hours, pending a human look.
//
// No other threshold is documented, so none is shipped. A rule is a row (D3): the owner adds one with its numbers
// and it applies from the next signal, with no deploy. Until then those signals are recorded and ranked, and a
// person can open a review by hand.
import type { Db } from '../../../db/index.js';
import { riskRules } from '../infrastructure/postgres/schema/rules.js';

export const DEFAULT_RULES = [
  {
    code: 'VELOCITY_PAYMENT_DECLINE',
    description: 'Payments declined repeatedly',
    signalType: 'PAYMENT_DECLINED',
    windowMinutes: 60,
    thresholdCount: 3,
    actionType: 'PAYOUT_HOLD',
    actionHours: 24,
    active: true,
  },
] as const;

/** Inserts what is missing and never overwrites: a rule the owner changed stays changed. */
export async function seedRiskRules(db: Db): Promise<void> {
  await db
    .insert(riskRules)
    .values([...DEFAULT_RULES])
    .onConflictDoNothing();
}
