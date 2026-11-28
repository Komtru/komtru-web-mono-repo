// F-035: what a refused settlement says, and to whom. A party accepting an offer must not learn why a
// trade is held (a fraud or compliance review) or what the ledger found; a reviewer must.
import { describe, expect, it } from 'vitest';
import { settlementRefused } from '../../../src/modules/disputes/domain/errors.js';
import { DISPUTE_REFUND_REASON as LEDGER_REASON } from '../../../src/modules/ledger/index.js';
import { DISPUTE_REFUND_REASON as TRADES_REASON } from '../../../src/modules/trades/domain/ledgerEvents.js';

describe('settlementRefused', () => {
  it('tells staff which check stopped the money', () => {
    const error = settlementRefused({ outcome: 'HELD', reason: 'RISK' }, 'STAFF');
    expect(error.status).toBe(409);
    expect(JSON.stringify(error)).toContain('RISK');
  });

  it('tells a party nothing about holds or the books', () => {
    const error = settlementRefused({ outcome: 'HELD', reason: 'RISK' }, 'PARTY');
    expect(error.status).toBe(409);
    expect(JSON.stringify({ ...error, message: error.message })).not.toContain('RISK');
    expect(error.message).not.toMatch(/hold|Finance/i);
  });
});

it('the trades module skips exactly the refunds the ledger marks as a dispute decision', () => {
  // The trades side keeps its own copy (a barrel cycle forbids the import); they must not drift.
  expect(TRADES_REASON).toBe(LEDGER_REASON);
});
