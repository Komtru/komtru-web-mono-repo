// What risk publishes (M13 §5), through the outbox inside the transaction that changed the state.
//
// M13 names `risk.signal_recorded`, `risk.rule_triggered`, `risk.restriction_applied`, `risk.restriction_lifted`
// and `risk.case_resolved`; the platform envelope needs three segments (`module.aggregate.event`), so each is
// written `risk.<thing>.<what happened>`, as `reputation.score.changed` is.
//
// Nothing here carries a score (D4): an event reaches Notifications and Audit, and the person it is about may
// be told a restriction exists, never a number.
import { defineEvent } from '@komtru/shared-types';
import { z } from 'zod';
import { RESOLUTIONS } from './cases.js';
import { RESTRICTION_SOURCES, RESTRICTION_TYPES } from './restrictions.js';

export const riskSignalRecorded = defineEvent(
  'risk.signal.recorded',
  1,
  z.object({ userId: z.uuid(), signalType: z.string().min(1), signalId: z.string().min(1) }),
);

export const riskRuleTriggered = defineEvent(
  'risk.rule.triggered',
  1,
  z.object({ userId: z.uuid(), ruleCode: z.string().min(1), reviewCaseId: z.uuid().nullable() }),
);

export const riskRestrictionApplied = defineEvent(
  'risk.restriction.applied',
  1,
  z.object({
    userId: z.uuid(),
    restrictionId: z.uuid(),
    type: z.enum(RESTRICTION_TYPES),
    sourceType: z.enum(RESTRICTION_SOURCES),
    expiresAt: z.iso.datetime().nullable(),
  }),
);

export const riskRestrictionLifted = defineEvent(
  'risk.restriction.lifted',
  1,
  z.object({ userId: z.uuid(), restrictionId: z.uuid(), type: z.enum(RESTRICTION_TYPES) }),
);

export const riskCaseResolved = defineEvent(
  'risk.case.resolved',
  1,
  z.object({ userId: z.uuid(), reviewCaseId: z.uuid(), outcome: z.enum(RESOLUTIONS) }),
);

export const RISK_EVENTS = [
  riskSignalRecorded,
  riskRuleTriggered,
  riskRestrictionApplied,
  riskRestrictionLifted,
  riskCaseResolved,
] as const;
