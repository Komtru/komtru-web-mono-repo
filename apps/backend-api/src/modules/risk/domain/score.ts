// M13 D4: the risk score is a routing signal, not a public number. It orders the review queue and nothing
// else; no rule reads it and no route a member can reach returns it.
//
// M13 documents no weights, so each signal counts its catalogue weight (1) and the score is the weighted count
// of the last 30 days, capped at 100 so the column's numeric(5,2) can never overflow.
import { kindOf } from './signals.js';

export const SCORE_WINDOW_DAYS = 30;
export const SCORE_CAP = 100;

export interface SignalCount {
  signalType: string;
  count: number;
}

export function riskScore(counts: readonly SignalCount[]): number {
  const total = counts.reduce((sum, row) => sum + Math.max(0, row.count) * kindOf(row.signalType).weight, 0);
  return Math.min(SCORE_CAP, total);
}

export const signalTotal = (counts: readonly SignalCount[]): number =>
  counts.reduce((sum, row) => sum + Math.max(0, row.count), 0);
