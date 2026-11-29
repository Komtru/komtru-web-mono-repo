// What risk needs from other modules, as narrow optional ports wired in `createModules` (the way trades is
// handed `isBlockedBy`). Absent in a process with no wiring, risk still records the decision: it just cannot
// make another module enforce it, and says so in the log rather than failing a staff member's request.
import type { Tx } from '../../../platform/events/publish.js';

export type PayoutHoldKind = 'PAYOUT_HOLD' | 'FULL_FREEZE';

export interface PayoutHoldPort {
  /** Places the ledger's own payout hold, so a withdrawal in flight is refused or returned (M13 §1, M8). */
  place(
    tx: Tx,
    input: {
      userId: string;
      holdType: PayoutHoldKind;
      source: string;
      reason: string;
      expiresAt: Date | null;
    },
  ): Promise<{ id: string }>;
  release(tx: Tx, input: { holdId: string; releasedBy: string }): Promise<void>;
}

export interface RiskPorts {
  payoutHolds?: PayoutHoldPort;
  /** Keyed hash for a phone number: the number is matched, never kept. Absent: a phone entry is refused. */
  hashPhone?: (normalised: string) => string;
}

/** The staff member acting, as the services want it (the same shape every console service takes). */
export interface StaffActor {
  userId: string;
  roles: readonly string[];
  sessionId?: string | undefined;
  ip?: string | null;
  userAgent?: string | null;
}
