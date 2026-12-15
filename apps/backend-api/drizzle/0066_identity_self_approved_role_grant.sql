-- Owner ruling, 2026-12-15: the person who asks for a role grant may sign it themselves.
--
-- The rule had a chicken and egg in it. The roles that need a second approver — SUPER_ADMIN,
-- FINANCE_ADMIN, COMPLIANCE_OFFICER — are the roles that would supply that second approver, so on a
-- platform with one admin nobody can ever be given one. Two CHECK constraints from migration 0008
-- held the old rule:
--
--   * `admin_role_distinct_approver` (approver <> grantor) is dropped. The rule it encoded is gone.
--   * `admin_action_distinct_approver` is kept and narrowed to exempt ROLE_GRANT. Every other
--      two-step action — an MFA reset, a PII reveal, an impersonation — still takes two people, and
--      the database still says so.
--
-- What does not move, in either table: nobody approves a grant or an action aimed at themselves.
-- `admin_role_self_approval`, `admin_action_self_approval` and `admin_role_no_self_grant` stand.
--
-- The narrowed check goes in NOT VALID, so it scans nothing under the ACCESS EXCLUSIVE lock. It is
-- strictly weaker than the one dropped a statement earlier — same predicate with an OR added — so
-- every existing row already satisfies it, and VALIDATE, which takes only SHARE UPDATE EXCLUSIVE,
-- can run here rather than waiting for a later migration.
ALTER TABLE "identity"."admin_action_approvals" DROP CONSTRAINT "admin_action_distinct_approver";--> statement-breakpoint
ALTER TABLE "identity"."admin_role_assignments" DROP CONSTRAINT "admin_role_distinct_approver";--> statement-breakpoint
ALTER TABLE "identity"."admin_action_approvals" ADD CONSTRAINT "admin_action_distinct_approver" CHECK ("identity"."admin_action_approvals"."approved_by" IS NULL OR "identity"."admin_action_approvals"."approved_by" <> "identity"."admin_action_approvals"."requested_by" OR "identity"."admin_action_approvals"."action" = 'ROLE_GRANT') NOT VALID;--> statement-breakpoint
ALTER TABLE "identity"."admin_action_approvals" VALIDATE CONSTRAINT "admin_action_distinct_approver";
