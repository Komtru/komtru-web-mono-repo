// The Park cash handling fee, as a buyer is TOLD about it (design §7.7, T-094).
//
// It lives in the fee module because reading the fee schedule is that module's job; the park module takes the
// finished view through the barrel and never reads the schedule itself. What this produces is words and a range
// to put on a screen. The fee is cash the buyer hands an agent at pickup (C23): Komtru never charges, collects,
// posts or pays it out, so nothing here is an amount to move. The schedule is read live, not snapshotted.
import { getFeeSchedule } from './fees.js';

export interface CashHandlingFeeView {
  currency: string;
  /** Kobo as a decimal string, the wire shape every money value in the API has. */
  minMinor: string;
  maxMinor: string;
  /** "₦300 to ₦500", from the file. */
  rangeLabel: string;
  /** Always the agent, always cash. Spelt out so a client cannot render it as a Komtru charge. */
  paidTo: 'AGENT_IN_CASH';
  throughKomtru: false;
  /** The sentence a screen shows beside the range. */
  notice: string;
}

/** Kobo to a naira label: whole naira without decimals, otherwise two. */
export function formatNaira(minor: bigint): string {
  const naira = minor / 100n;
  const kobo = minor % 100n;
  const whole = naira.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `₦${whole}${kobo === 0n ? '' : `.${kobo.toString().padStart(2, '0')}`}`;
}

export function cashHandlingFeeView(): CashHandlingFeeView {
  const { currency, parkCashHandlingFee } = getFeeSchedule();
  const rangeLabel = `${formatNaira(parkCashHandlingFee.minMinor)} to ${formatNaira(parkCashHandlingFee.maxMinor)}`;
  return {
    currency,
    minMinor: parkCashHandlingFee.minMinor.toString(),
    maxMinor: parkCashHandlingFee.maxMinor.toString(),
    rangeLabel,
    paidTo: 'AGENT_IN_CASH',
    throughKomtru: false,
    notice: `The hub charges a handling fee of ${rangeLabel}. You pay it in cash to the agent at pickup, not through Komtru.`,
  };
}
