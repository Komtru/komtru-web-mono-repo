-- T-103 revised (2026-12-06): impersonation became a real consumer session for the subject,
-- driven by a staff member, instead of a read-only mode on the staff member's own session.
--
-- `identity.sessions` is hot and populated, so the foreign key goes in NOT VALID and is validated
-- straight away: validation takes only SHARE UPDATE EXCLUSIVE (reads and writes carry on), while
-- add-then-validate keeps the ACCESS EXCLUSIVE window to the catalog change. Every existing row
-- has NULL in the new column, so validation passes without touching anything.
--
-- No index on `sessions.impersonation_id` on purpose. Ending an impersonation must revoke the
-- session it opened, but that lookup runs the other way — `admin.impersonation_sessions.session_id`
-- is a primary-key read on a small table — because building an index on `sessions` holds a lock
-- that blocks every write to it for the duration.
ALTER TABLE "admin"."impersonation_sessions" ADD COLUMN "session_id" uuid;--> statement-breakpoint
ALTER TABLE "identity"."sessions" ADD COLUMN "impersonated_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "identity"."sessions" ADD COLUMN "impersonation_id" uuid;--> statement-breakpoint
ALTER TABLE "identity"."sessions" ADD CONSTRAINT "sessions_impersonated_by_user_id_users_id_fk" FOREIGN KEY ("impersonated_by_user_id") REFERENCES "identity"."users"("id") ON DELETE cascade ON UPDATE no action NOT VALID;--> statement-breakpoint
ALTER TABLE "identity"."sessions" VALIDATE CONSTRAINT "sessions_impersonated_by_user_id_users_id_fk";
