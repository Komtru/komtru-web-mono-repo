-- F-065 (owner, 2026-11-28): notify can now send to a person with no Komtru account yet, a logistics
-- invitee. Such a row has no user_id and names its recipient by recipient_ref (`logistics.invitation:<id>`);
-- the address itself stays sealed in its owner's row and is resolved at send time, as a user's contacts are.
-- Both statements are catalogue-only: dropping NOT NULL and adding a nullable column rewrite no rows.
ALTER TABLE "notify"."notifications" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "notify"."notifications" ADD COLUMN "recipient_ref" text;