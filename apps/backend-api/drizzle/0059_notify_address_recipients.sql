-- F-065 (owner, 2026-11-28): notify can now send to a person with no Komtru account yet, a logistics
-- invitee. Such a row has no user_id and names its recipient by recipient_ref (`logistics.invitation:<id>`);
-- the address itself stays sealed in its owner's row and is resolved at send time, as a user's contacts are.
-- The first two are catalogue-only: dropping NOT NULL and adding a nullable column rewrite no rows.
-- The check makes "exactly one of user_id and recipient_ref" the database's rule, not only dispatch's.
-- It goes in NOT VALID, so it scans nothing under the ACCESS EXCLUSIVE lock; every existing row has a
-- user_id and no ref, so a later migration can VALIDATE it without finding a violation.
ALTER TABLE "notify"."notifications" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "notify"."notifications" ADD COLUMN "recipient_ref" text;;--> statement-breakpoint
ALTER TABLE "notify"."notifications" ADD CONSTRAINT "notifications_one_recipient" CHECK (num_nonnulls("notify"."notifications"."user_id", "notify"."notifications"."recipient_ref") = 1) NOT VALID;