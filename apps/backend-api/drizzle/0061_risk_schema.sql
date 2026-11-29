CREATE SCHEMA "risk";
--> statement-breakpoint
CREATE TABLE "risk"."review_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_number" integer GENERATED ALWAYS AS IDENTITY (sequence name "risk"."review_cases_case_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"category" text NOT NULL,
	"opened_reason" text NOT NULL,
	"triggered_by" text NOT NULL,
	"case_index_id" uuid,
	"assigned_reviewer_id" uuid,
	"opened_by" uuid,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" uuid,
	"resolution_notes" text,
	CONSTRAINT "review_cases_status" CHECK ("risk"."review_cases"."status" IN ('OPEN', 'IN_REVIEW', 'CLEARED', 'CONFIRMED_FRAUD', 'ESCALATED')),
	CONSTRAINT "review_cases_category" CHECK ("risk"."review_cases"."category" IN ('IDENTITY', 'PAYMENTS', 'BEHAVIOUR')),
	CONSTRAINT "review_cases_resolved_pair" CHECK (("risk"."review_cases"."resolved_at" IS NULL) = ("risk"."review_cases"."status" NOT IN ('CLEARED', 'CONFIRMED_FRAUD', 'ESCALATED')))
);
--> statement-breakpoint
CREATE TABLE "risk"."profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"score" numeric(5, 2) DEFAULT '0' NOT NULL,
	"signal_count_30d" integer DEFAULT 0 NOT NULL,
	"last_recalculated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profiles_score_range" CHECK ("risk"."profiles"."score" BETWEEN 0 AND 100),
	CONSTRAINT "profiles_count_nonnegative" CHECK ("risk"."profiles"."signal_count_30d" >= 0)
);
--> statement-breakpoint
CREATE TABLE "risk"."signals" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" uuid NOT NULL,
	"signal_type" text NOT NULL,
	"source_event" text NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "risk"."rule_triggers" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "risk"."rule_triggers_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rule_code" text NOT NULL,
	"user_id" uuid NOT NULL,
	"matched_signal_ids" bigint[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "risk"."rules" (
	"code" text PRIMARY KEY NOT NULL,
	"description" text NOT NULL,
	"signal_type" text NOT NULL,
	"window_minutes" integer NOT NULL,
	"threshold_count" integer NOT NULL,
	"action_type" text NOT NULL,
	"action_hours" integer NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "rules_window_positive" CHECK ("risk"."rules"."window_minutes" > 0),
	CONSTRAINT "rules_threshold_positive" CHECK ("risk"."rules"."threshold_count" > 0),
	CONSTRAINT "rules_hours_positive" CHECK ("risk"."rules"."action_hours" > 0),
	CONSTRAINT "rules_action_type" CHECK ("risk"."rules"."action_type" IN ('TRADE_HOLD', 'PAYOUT_HOLD', 'FULL_FREEZE'))
);
--> statement-breakpoint
CREATE TABLE "risk"."restrictions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" text NOT NULL,
	"source_type" text NOT NULL,
	"source_id" text NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"review_case_id" uuid,
	"ledger_hold_id" uuid,
	"requested_hours" integer,
	"requested_by" uuid,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"applied_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"lifted_at" timestamp with time zone,
	"lifted_by" uuid,
	"lift_reason" text,
	CONSTRAINT "restrictions_type" CHECK ("risk"."restrictions"."type" IN ('TRADE_HOLD', 'PAYOUT_HOLD', 'FULL_FREEZE')),
	CONSTRAINT "restrictions_source_type" CHECK ("risk"."restrictions"."source_type" IN ('RULE', 'REVIEWER')),
	CONSTRAINT "restrictions_status" CHECK ("risk"."restrictions"."status" IN ('PENDING_APPROVAL', 'ACTIVE', 'REJECTED')),
	CONSTRAINT "restrictions_rule_must_expire" CHECK ("risk"."restrictions"."source_type" <> 'RULE' OR "risk"."restrictions"."expires_at" IS NOT NULL),
	CONSTRAINT "restrictions_reviewer_is_named" CHECK ("risk"."restrictions"."source_type" <> 'REVIEWER' OR "risk"."restrictions"."requested_by" IS NOT NULL),
	CONSTRAINT "restrictions_hours_positive" CHECK ("risk"."restrictions"."requested_hours" IS NULL OR "risk"."restrictions"."requested_hours" > 0),
	CONSTRAINT "restrictions_reason_present" CHECK (length(btrim("risk"."restrictions"."reason")) > 0),
	CONSTRAINT "restrictions_distinct_approver" CHECK ("risk"."restrictions"."approved_by" IS NULL OR "risk"."restrictions"."requested_by" IS NULL OR "risk"."restrictions"."approved_by" <> "risk"."restrictions"."requested_by"),
	CONSTRAINT "restrictions_lift_pair" CHECK (("risk"."restrictions"."lifted_at" IS NULL) = ("risk"."restrictions"."lifted_by" IS NULL)),
	CONSTRAINT "restrictions_active_has_applied_at" CHECK ("risk"."restrictions"."status" <> 'ACTIVE' OR "risk"."restrictions"."applied_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "risk"."watchlist_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"value" text NOT NULL,
	"display" text NOT NULL,
	"effect" text NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"removed_by" uuid,
	"removed_at" timestamp with time zone,
	"removal_reason" text,
	CONSTRAINT "watchlist_kind" CHECK ("risk"."watchlist_entries"."kind" IN ('DEVICE', 'PHONE', 'ACCOUNT', 'HUB')),
	CONSTRAINT "watchlist_effect" CHECK ("risk"."watchlist_entries"."effect" IN ('REVIEW', 'BLOCK')),
	CONSTRAINT "watchlist_status" CHECK ("risk"."watchlist_entries"."status" IN ('PENDING_APPROVAL', 'ACTIVE', 'REJECTED', 'REMOVED')),
	CONSTRAINT "watchlist_reason_present" CHECK (length(btrim("risk"."watchlist_entries"."reason")) > 0),
	CONSTRAINT "watchlist_block_has_second_approver" CHECK ("risk"."watchlist_entries"."status" <> 'ACTIVE' OR "risk"."watchlist_entries"."effect" <> 'BLOCK' OR ("risk"."watchlist_entries"."approved_by" IS NOT NULL AND "risk"."watchlist_entries"."approved_by" <> "risk"."watchlist_entries"."created_by"))
);
--> statement-breakpoint
CREATE TABLE "risk"."watchlist_hits" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "risk"."watchlist_hits_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"entry_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"source_event" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "risk"."rule_triggers" ADD CONSTRAINT "rule_triggers_rule_code_rules_code_fk" FOREIGN KEY ("rule_code") REFERENCES "risk"."rules"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk"."watchlist_hits" ADD CONSTRAINT "watchlist_hits_entry_id_watchlist_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "risk"."watchlist_entries"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "review_cases_status_idx" ON "risk"."review_cases" USING btree ("status","opened_at") WHERE "risk"."review_cases"."status" IN ('OPEN', 'IN_REVIEW');--> statement-breakpoint
CREATE INDEX "review_cases_user_idx" ON "risk"."review_cases" USING btree ("user_id","opened_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE UNIQUE INDEX "review_cases_one_live_per_user" ON "risk"."review_cases" USING btree ("user_id") WHERE "risk"."review_cases"."status" IN ('OPEN', 'IN_REVIEW');--> statement-breakpoint
CREATE INDEX "signals_user_idx" ON "risk"."signals" USING btree ("user_id","occurred_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "signals_type_idx" ON "risk"."signals" USING btree ("signal_type","occurred_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "rule_triggers_user_idx" ON "risk"."rule_triggers" USING btree ("user_id","occurred_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "restrictions_user_open_idx" ON "risk"."restrictions" USING btree ("user_id") WHERE "risk"."restrictions"."lifted_at" IS NULL AND "risk"."restrictions"."status" IN ('ACTIVE', 'PENDING_APPROVAL');--> statement-breakpoint
CREATE INDEX "restrictions_case_idx" ON "risk"."restrictions" USING btree ("review_case_id");--> statement-breakpoint
CREATE UNIQUE INDEX "watchlist_one_live_entry" ON "risk"."watchlist_entries" USING btree ("kind","value") WHERE "risk"."watchlist_entries"."status" IN ('PENDING_APPROVAL', 'ACTIVE');--> statement-breakpoint
CREATE INDEX "watchlist_kind_idx" ON "risk"."watchlist_entries" USING btree ("kind","status","expires_at");--> statement-breakpoint
CREATE INDEX "watchlist_hits_entry_idx" ON "risk"."watchlist_hits" USING btree ("entry_id","occurred_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "watchlist_hits_recent_idx" ON "risk"."watchlist_hits" USING btree ("occurred_at" DESC NULLS FIRST);
--> statement-breakpoint
-- M13 §3.2: a risk signal is a fact, recorded once and never edited, and so are the rule firings and watchlist
-- matches built on it. Generated by appendOnly() (src/db/helpers/appendOnly.ts): UPDATE and DELETE raise KT001
-- for everyone including the owner, and komtru_app holds INSERT and SELECT only. A restriction, a review case and
-- a watchlist entry are decisions and do change, so none of those is append-only.
CREATE TRIGGER komtru_append_only BEFORE UPDATE OR DELETE ON "risk"."signals" FOR EACH ROW EXECUTE FUNCTION platform.reject_mutation();
--> statement-breakpoint
REVOKE ALL ON "risk"."signals" FROM komtru_app;
--> statement-breakpoint
GRANT INSERT, SELECT ON "risk"."signals" TO komtru_app;
--> statement-breakpoint
CREATE TRIGGER komtru_append_only BEFORE UPDATE OR DELETE ON "risk"."rule_triggers" FOR EACH ROW EXECUTE FUNCTION platform.reject_mutation();
--> statement-breakpoint
REVOKE ALL ON "risk"."rule_triggers" FROM komtru_app;
--> statement-breakpoint
GRANT INSERT, SELECT ON "risk"."rule_triggers" TO komtru_app;
--> statement-breakpoint
CREATE TRIGGER komtru_append_only BEFORE UPDATE OR DELETE ON "risk"."watchlist_hits" FOR EACH ROW EXECUTE FUNCTION platform.reject_mutation();
--> statement-breakpoint
REVOKE ALL ON "risk"."watchlist_hits" FROM komtru_app;
--> statement-breakpoint
GRANT INSERT, SELECT ON "risk"."watchlist_hits" TO komtru_app;
