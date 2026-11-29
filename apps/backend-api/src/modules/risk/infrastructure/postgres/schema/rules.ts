import { sql } from 'drizzle-orm';
import { bigint, boolean, check, index, integer, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { risk } from './columns.js';
import { RESTRICTION_TYPES } from '../../../domain/restrictions.js';

/** M13 §3.4, D3: rules are data. A threshold is a row an owner can change, not a deploy. */
export const riskRules = risk.table(
  'rules',
  {
    code: text('code').primaryKey(),
    description: text('description').notNull(),
    signalType: text('signal_type').notNull(),
    windowMinutes: integer('window_minutes').notNull(),
    thresholdCount: integer('threshold_count').notNull(),
    actionType: text('action_type').notNull(),
    /** How long the auto-applied restriction lasts (D1: always time-boxed). */
    actionHours: integer('action_hours').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    check('rules_window_positive', sql`${table.windowMinutes} > 0`),
    check('rules_threshold_positive', sql`${table.thresholdCount} > 0`),
    check('rules_hours_positive', sql`${table.actionHours} > 0`),
    check(
      'rules_action_type',
      sql`${table.actionType} IN (${sql.join(
        RESTRICTION_TYPES.map((type) => sql.raw(`'${type}'`)),
        sql`, `,
      )})`,
    ),
  ],
);

/** Which rule fired for whom, and on which signals. */
export const riskRuleTriggers = risk.table(
  'rule_triggers',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    ruleCode: text('rule_code')
      .notNull()
      .references(() => riskRules.code, { onDelete: 'restrict' }),
    userId: uuid('user_id').notNull(),
    matchedSignalIds: bigint('matched_signal_ids', { mode: 'number' }).array().notNull(),
  },
  (table) => [index('rule_triggers_user_idx').on(table.userId, table.occurredAt.desc().nullsFirst())],
);

export type RuleRow = typeof riskRules.$inferSelect;
