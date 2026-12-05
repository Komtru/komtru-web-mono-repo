ALTER TABLE "trade"."trades" ADD COLUMN "funding_deadline_at" timestamp with time zone;--> statement-breakpoint
-- The owner's 2026-12-05 decision: a trade agreed but unfunded has 24 hours and then expires.
-- Trades already waiting for payment when this deploys have never been told about a deadline, so
-- they are given a full window from the migration rather than a backdated one computed from
-- `accepted_at` — which would expire every one of them on the first sweep, minutes after a deploy.
UPDATE "trade"."trades"
   SET "funding_deadline_at" = now() + interval '24 hours'
 WHERE "status" = 'PENDING_PAYMENT' AND "funding_deadline_at" IS NULL;--> statement-breakpoint
CREATE INDEX "trades_funding_deadline_idx" ON "trade"."trades" USING btree ("funding_deadline_at") WHERE "trade"."trades"."status" = 'PENDING_PAYMENT';--> statement-breakpoint
ALTER TABLE "trade"."trades" ADD CONSTRAINT "trades_funding_deadline_set" CHECK ("trade"."trades"."funding_deadline_at" IS NOT NULL OR "trade"."trades"."status" <> 'PENDING_PAYMENT');
