CREATE SCHEMA "reputation";
--> statement-breakpoint
CREATE TABLE "reputation"."dispute_records" (
	"dispute_id" uuid PRIMARY KEY NOT NULL,
	"buyer_user_id" uuid NOT NULL,
	"seller_user_id" uuid NOT NULL,
	"at_fault_user_id" uuid,
	"last_decision_type" text,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reputation"."reputation_profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"completed_trades" integer DEFAULT 0 NOT NULL,
	"cancelled_trades" integer DEFAULT 0 NOT NULL,
	"disputes_involved" integer DEFAULT 0 NOT NULL,
	"disputes_at_fault" integer DEFAULT 0 NOT NULL,
	"rating_count" integer DEFAULT 0 NOT NULL,
	"rating_sum" integer DEFAULT 0 NOT NULL,
	"score" numeric(5, 2) DEFAULT '50' NOT NULL,
	"last_recalculated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reputation_profiles_counters_nonnegative" CHECK ("reputation"."reputation_profiles"."completed_trades" >= 0 AND "reputation"."reputation_profiles"."cancelled_trades" >= 0 AND "reputation"."reputation_profiles"."disputes_involved" >= 0
          AND "reputation"."reputation_profiles"."disputes_at_fault" >= 0 AND "reputation"."reputation_profiles"."rating_count" >= 0 AND "reputation"."reputation_profiles"."rating_sum" >= 0),
	CONSTRAINT "reputation_profiles_score_range" CHECK ("reputation"."reputation_profiles"."score" BETWEEN 0 AND 100)
);
--> statement-breakpoint
CREATE TABLE "reputation"."reputation_score_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" uuid NOT NULL,
	"event_name" text NOT NULL,
	"delta_detail" jsonb NOT NULL,
	"score_before" numeric(5, 2) NOT NULL,
	"score_after" numeric(5, 2) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reputation"."rating_responses" (
	"rating_id" uuid PRIMARY KEY NOT NULL,
	"responder_id" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rating_responses_body_len" CHECK (length(btrim("reputation"."rating_responses"."body")) BETWEEN 1 AND 500)
);
--> statement-breakpoint
CREATE TABLE "reputation"."ratings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trade_id" uuid NOT NULL,
	"rater_user_id" uuid NOT NULL,
	"ratee_user_id" uuid NOT NULL,
	"stars" smallint NOT NULL,
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ratings_stars_range" CHECK ("reputation"."ratings"."stars" BETWEEN 1 AND 5),
	CONSTRAINT "ratings_not_self" CHECK ("reputation"."ratings"."rater_user_id" <> "reputation"."ratings"."ratee_user_id"),
	CONSTRAINT "ratings_comment_len" CHECK ("reputation"."ratings"."comment" IS NULL OR length("reputation"."ratings"."comment") <= 500)
);
--> statement-breakpoint
CREATE TABLE "reputation"."user_blocks" (
	"blocker_user_id" uuid NOT NULL,
	"blocked_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_blocks_blocker_user_id_blocked_user_id_pk" PRIMARY KEY("blocker_user_id","blocked_user_id"),
	CONSTRAINT "user_blocks_not_self" CHECK ("reputation"."user_blocks"."blocker_user_id" <> "reputation"."user_blocks"."blocked_user_id")
);
--> statement-breakpoint
CREATE TABLE "reputation"."user_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reporter_user_id" uuid NOT NULL,
	"subject_user_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"details" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_reports_reason" CHECK ("reputation"."user_reports"."reason" IN ('IMPERSONATION', 'SUSPICIOUS_PRICING', 'OTHER')),
	CONSTRAINT "user_reports_not_self" CHECK ("reputation"."user_reports"."reporter_user_id" <> "reputation"."user_reports"."subject_user_id"),
	CONSTRAINT "user_reports_details_len" CHECK ("reputation"."user_reports"."details" IS NULL OR length("reputation"."user_reports"."details") <= 1000)
);
--> statement-breakpoint
ALTER TABLE "reputation"."rating_responses" ADD CONSTRAINT "rating_responses_rating_id_ratings_id_fk" FOREIGN KEY ("rating_id") REFERENCES "reputation"."ratings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dispute_records_buyer_idx" ON "reputation"."dispute_records" USING btree ("buyer_user_id","resolved_at");--> statement-breakpoint
CREATE INDEX "dispute_records_seller_idx" ON "reputation"."dispute_records" USING btree ("seller_user_id","resolved_at");--> statement-breakpoint
CREATE INDEX "reputation_score_events_user_idx" ON "reputation"."reputation_score_events" USING btree ("user_id","occurred_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE UNIQUE INDEX "ratings_one_per_party_per_trade" ON "reputation"."ratings" USING btree ("trade_id","rater_user_id");--> statement-breakpoint
CREATE INDEX "ratings_ratee_idx" ON "reputation"."ratings" USING btree ("ratee_user_id","created_at" DESC NULLS FIRST,"id");--> statement-breakpoint
CREATE INDEX "user_blocks_blocked_idx" ON "reputation"."user_blocks" USING btree ("blocked_user_id");--> statement-breakpoint
CREATE INDEX "user_reports_subject_idx" ON "reputation"."user_reports" USING btree ("subject_user_id","created_at" DESC NULLS FIRST);
--> statement-breakpoint
-- M12 D4: the score derivation log only grows. Generated by appendOnly() in src/db/helpers/appendOnly.ts:
-- UPDATE and DELETE raise KT001 for everyone including the owner, and komtru_app holds INSERT and SELECT only.
CREATE TRIGGER komtru_append_only BEFORE UPDATE OR DELETE ON "reputation"."reputation_score_events" FOR EACH ROW EXECUTE FUNCTION platform.reject_mutation();
--> statement-breakpoint
REVOKE ALL ON "reputation"."reputation_score_events" FROM komtru_app;
--> statement-breakpoint
GRANT INSERT, SELECT ON "reputation"."reputation_score_events" TO komtru_app;
