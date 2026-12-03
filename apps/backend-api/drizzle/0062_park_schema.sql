CREATE SCHEMA "park";
--> statement-breakpoint
CREATE TYPE "park"."agent_role_label" AS ENUM('PRIMARY_AGENT', 'STAFF');--> statement-breakpoint
CREATE TYPE "park"."agent_status" AS ENUM('INVITED', 'ACTIVE', 'SUSPENDED', 'REMOVED');--> statement-breakpoint
CREATE TYPE "park"."application_origin" AS ENUM('SELF_SERVE', 'TRUSTOPS_REGISTERED');--> statement-breakpoint
CREATE TYPE "park"."application_status" AS ENUM('DRAFT', 'SUBMITTED', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "park"."custody_event_kind" AS ENUM('DROPOFF_RECEIVED', 'ARRIVAL_LOGGED', 'INSPECTED', 'PIN_ATTEMPT', 'RELEASED', 'EXCEPTION_RAISED', 'EXCEPTION_CLEARED', 'DISPATCHED');--> statement-breakpoint
CREATE TYPE "park"."document_type" AS ENUM('IDENTITY_DOCUMENT', 'AUTHORIZATION_EVIDENCE');--> statement-breakpoint
CREATE TYPE "park"."event_actor_type" AS ENUM('APPLICANT', 'STAFF', 'SYSTEM');--> statement-breakpoint
CREATE TYPE "park"."hub_status" AS ENUM('PENDING', 'ACTIVE', 'SUSPENDED');--> statement-breakpoint
CREATE TYPE "park"."lifecycle_action" AS ENUM('ACTIVATED', 'SUSPENDED', 'REINSTATED', 'REVERIFICATION_REQUESTED', 'PRIMARY_AGENT_CHANGED', 'CLOSED', 'REOPENED');--> statement-breakpoint
CREATE TYPE "park"."operating_state" AS ENUM('OPEN', 'CLOSED', 'FULL', 'UNABLE_TO_RECEIVE');--> statement-breakpoint
CREATE TYPE "park"."parcel_status" AS ENUM('AWAITING_SOURCE_DROPOFF', 'AT_SOURCE_HUB', 'IN_TRANSIT', 'AT_DESTINATION_HUB', 'RELEASED', 'EXCEPTION');--> statement-breakpoint
CREATE TYPE "park"."pin_leg" AS ENUM('DROPOFF', 'PICKUP');--> statement-breakpoint
CREATE TYPE "park"."seal_state" AS ENUM('INTACT', 'DAMAGED', 'TAMPERED');--> statement-breakpoint
CREATE TABLE "park"."park_hub_agents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hub_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"can_receive" boolean DEFAULT false NOT NULL,
	"can_inspect" boolean DEFAULT false NOT NULL,
	"can_release" boolean DEFAULT false NOT NULL,
	"can_add_staff" boolean DEFAULT false NOT NULL,
	"role_label" "park"."agent_role_label" NOT NULL,
	"status" "park"."agent_status" DEFAULT 'INVITED' NOT NULL,
	"release_approved_by" uuid,
	"granted_by" uuid,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_by" uuid,
	"revoked_at" timestamp with time zone,
	"revoke_reason" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "park_hub_agents_release_approved" CHECK (NOT "park"."park_hub_agents"."can_release" OR "park"."park_hub_agents"."release_approved_by" IS NOT NULL),
	CONSTRAINT "park_hub_agents_revoked_together" CHECK (("park"."park_hub_agents"."status" = 'REMOVED') = ("park"."park_hub_agents"."revoked_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "park"."park_application_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"doc_type" "park"."document_type" NOT NULL,
	"slot" smallint DEFAULT 1 NOT NULL,
	"file_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "park_application_documents_slot_range" CHECK ("park"."park_application_documents"."slot" BETWEEN 1 AND 3)
);
--> statement-breakpoint
CREATE TABLE "park"."park_application_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"application_id" uuid NOT NULL,
	"from_status" "park"."application_status",
	"to_status" "park"."application_status" NOT NULL,
	"actor_type" "park"."event_actor_type" NOT NULL,
	"actor_user_id" uuid,
	"reason" text,
	"policy_citation" text,
	"detail" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "park_application_events_staff_decision" CHECK ("park"."park_application_events"."actor_type" <> 'STAFF'
          OR "park"."park_application_events"."to_status" NOT IN ('APPROVED', 'REJECTED', 'CHANGES_REQUESTED')
          OR (length(btrim(coalesce("park"."park_application_events"."reason", ''))) > 0
              AND length(btrim(coalesce("park"."park_application_events"."policy_citation", ''))) > 0)),
	CONSTRAINT "park_application_events_staff_actor" CHECK (("park"."park_application_events"."actor_type" = 'STAFF') = ("park"."park_application_events"."actor_user_id" IS NOT NULL)
          OR "park"."park_application_events"."actor_type" = 'APPLICANT')
);
--> statement-breakpoint
CREATE TABLE "park"."park_hub_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"applicant_user_id" uuid NOT NULL,
	"origin" "park"."application_origin" DEFAULT 'SELF_SERVE' NOT NULL,
	"registered_by_user_id" uuid,
	"status" "park"."application_status" DEFAULT 'DRAFT' NOT NULL,
	"operator_name" text,
	"branch_name" text,
	"address_line" text,
	"landmark" text,
	"state_id" uuid,
	"city_id" uuid,
	"operating_hours" text,
	"contact_phone" text,
	"applicant_full_name" text,
	"authority_confirmed_at" timestamp with time zone,
	"authority_confirmed_by" uuid,
	"changes_requested" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"case_id" uuid,
	"hub_id" uuid,
	"submission_count" integer DEFAULT 0 NOT NULL,
	"submitted_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "park_applications_case_after_draft" CHECK ("park"."park_hub_applications"."status" = 'DRAFT' OR "park"."park_hub_applications"."case_id" IS NOT NULL),
	CONSTRAINT "park_applications_submitted_count" CHECK (("park"."park_hub_applications"."status" = 'DRAFT') = ("park"."park_hub_applications"."submission_count" = 0)),
	CONSTRAINT "park_applications_registered_by" CHECK (("park"."park_hub_applications"."origin" = 'TRUSTOPS_REGISTERED') = ("park"."park_hub_applications"."registered_by_user_id" IS NOT NULL)),
	CONSTRAINT "park_applications_hub_when_approved" CHECK ("park"."park_hub_applications"."status" <> 'APPROVED' OR "park"."park_hub_applications"."hub_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "park"."park_hub_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hub_id" uuid NOT NULL,
	"action" "park"."lifecycle_action" NOT NULL,
	"actor_user_id" uuid,
	"reason" text NOT NULL,
	"detail" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "park_hub_events_reason_present" CHECK (length(btrim("park"."park_hub_events"."reason")) > 0)
);
--> statement-breakpoint
CREATE TABLE "park"."park_hubs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"operator_name" text NOT NULL,
	"branch" text NOT NULL,
	"city_id" uuid NOT NULL,
	"address_line" text NOT NULL,
	"landmark" text,
	"gps_lat" numeric(9, 6),
	"gps_lng" numeric(9, 6),
	"operating_hours" text,
	"status" "park"."hub_status" DEFAULT 'PENDING' NOT NULL,
	"operating_state" "park"."operating_state" DEFAULT 'CLOSED' NOT NULL,
	"verified_at" timestamp with time zone,
	"review_due_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "park_hubs_gps_together" CHECK (("park"."park_hubs"."gps_lat" IS NULL) = ("park"."park_hubs"."gps_lng" IS NULL)),
	CONSTRAINT "park_hubs_gps_range" CHECK ("park"."park_hubs"."gps_lat" IS NULL OR ("park"."park_hubs"."gps_lat" BETWEEN -90 AND 90 AND "park"."park_hubs"."gps_lng" BETWEEN -180 AND 180)),
	CONSTRAINT "park_hubs_active_verified" CHECK ("park"."park_hubs"."status" = 'PENDING' OR "park"."park_hubs"."verified_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "park"."park_custody_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"parcel_id" uuid NOT NULL,
	"hub_id" uuid NOT NULL,
	"actor_agent_id" uuid,
	"kind" "park"."custody_event_kind" NOT NULL,
	"seal_state" "park"."seal_state",
	"photo_file_id" uuid,
	"detail" jsonb,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "park"."park_handover_pins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"parcel_id" uuid NOT NULL,
	"leg" "park"."pin_leg" NOT NULL,
	"pin_hash" text NOT NULL,
	"pin_enc" text NOT NULL,
	"attempts_count" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 3 NOT NULL,
	"locked_at" timestamp with time zone,
	"verified_at" timestamp with time zone,
	"superseded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "park_handover_pins_attempts_range" CHECK ("park"."park_handover_pins"."attempts_count" >= 0 AND "park"."park_handover_pins"."max_attempts" > 0)
);
--> statement-breakpoint
CREATE TABLE "park"."park_parcels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trade_id" uuid NOT NULL,
	"origin_hub_id" uuid,
	"destination_hub_id" uuid NOT NULL,
	"waybill" text,
	"transit_carrier" text,
	"driver_phone" text,
	"vehicle_plate" text,
	"status" "park"."parcel_status" DEFAULT 'AWAITING_SOURCE_DROPOFF' NOT NULL,
	"status_before_exception" "park"."parcel_status",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "park_parcels_exception_prior" CHECK (("park"."park_parcels"."status" = 'EXCEPTION') = ("park"."park_parcels"."status_before_exception" IS NOT NULL)),
	CONSTRAINT "park_parcels_prior_not_exception" CHECK ("park"."park_parcels"."status_before_exception" IS DISTINCT FROM 'EXCEPTION')
);
--> statement-breakpoint
ALTER TABLE "park"."park_hub_agents" ADD CONSTRAINT "park_hub_agents_hub_id_park_hubs_id_fk" FOREIGN KEY ("hub_id") REFERENCES "park"."park_hubs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "park"."park_application_documents" ADD CONSTRAINT "park_application_documents_application_id_park_hub_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "park"."park_hub_applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "park"."park_application_events" ADD CONSTRAINT "park_application_events_application_id_park_hub_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "park"."park_hub_applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "park"."park_hub_applications" ADD CONSTRAINT "park_hub_applications_hub_id_park_hubs_id_fk" FOREIGN KEY ("hub_id") REFERENCES "park"."park_hubs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "park"."park_hub_events" ADD CONSTRAINT "park_hub_events_hub_id_park_hubs_id_fk" FOREIGN KEY ("hub_id") REFERENCES "park"."park_hubs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "park"."park_custody_events" ADD CONSTRAINT "park_custody_events_parcel_id_park_parcels_id_fk" FOREIGN KEY ("parcel_id") REFERENCES "park"."park_parcels"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "park"."park_custody_events" ADD CONSTRAINT "park_custody_events_hub_id_park_hubs_id_fk" FOREIGN KEY ("hub_id") REFERENCES "park"."park_hubs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "park"."park_custody_events" ADD CONSTRAINT "park_custody_events_actor_agent_id_park_hub_agents_id_fk" FOREIGN KEY ("actor_agent_id") REFERENCES "park"."park_hub_agents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "park"."park_handover_pins" ADD CONSTRAINT "park_handover_pins_parcel_id_park_parcels_id_fk" FOREIGN KEY ("parcel_id") REFERENCES "park"."park_parcels"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "park"."park_parcels" ADD CONSTRAINT "park_parcels_origin_hub_id_park_hubs_id_fk" FOREIGN KEY ("origin_hub_id") REFERENCES "park"."park_hubs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "park"."park_parcels" ADD CONSTRAINT "park_parcels_destination_hub_id_park_hubs_id_fk" FOREIGN KEY ("destination_hub_id") REFERENCES "park"."park_hubs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "park_hub_agents_one_live_per_member" ON "park"."park_hub_agents" USING btree ("hub_id","member_id") WHERE "park"."park_hub_agents"."status" <> 'REMOVED';--> statement-breakpoint
CREATE UNIQUE INDEX "park_hub_agents_one_live_primary" ON "park"."park_hub_agents" USING btree ("hub_id") WHERE "park"."park_hub_agents"."role_label" = 'PRIMARY_AGENT' AND "park"."park_hub_agents"."status" <> 'REMOVED';--> statement-breakpoint
CREATE INDEX "park_hub_agents_user_idx" ON "park"."park_hub_agents" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "park_hub_agents_hub_idx" ON "park"."park_hub_agents" USING btree ("hub_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "park_application_documents_slot_unique" ON "park"."park_application_documents" USING btree ("application_id","doc_type","slot");--> statement-breakpoint
CREATE INDEX "park_application_events_application_idx" ON "park"."park_application_events" USING btree ("application_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "park_applications_one_live" ON "park"."park_hub_applications" USING btree ("applicant_user_id") WHERE "park"."park_hub_applications"."status" IN ('DRAFT', 'SUBMITTED', 'IN_REVIEW', 'CHANGES_REQUESTED');--> statement-breakpoint
CREATE UNIQUE INDEX "park_applications_case_unique" ON "park"."park_hub_applications" USING btree ("case_id") WHERE "park"."park_hub_applications"."case_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "park_applications_hub_unique" ON "park"."park_hub_applications" USING btree ("hub_id") WHERE "park"."park_hub_applications"."hub_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "park_applications_user_idx" ON "park"."park_hub_applications" USING btree ("applicant_user_id","created_at");--> statement-breakpoint
CREATE INDEX "park_applications_status_idx" ON "park"."park_hub_applications" USING btree ("status","submitted_at");--> statement-breakpoint
CREATE INDEX "park_applications_city_idx" ON "park"."park_hub_applications" USING btree ("city_id","status");--> statement-breakpoint
CREATE INDEX "park_hub_events_hub_idx" ON "park"."park_hub_events" USING btree ("hub_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "park_hubs_code_unique" ON "park"."park_hubs" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "park_hubs_one_live_claim" ON "park"."park_hubs" USING btree (lower(btrim(regexp_replace("operator_name", '\s+', ' ', 'g'))),lower(btrim(regexp_replace("branch", '\s+', ' ', 'g'))),"city_id",lower(btrim(regexp_replace("address_line", '\s+', ' ', 'g')))) WHERE "park"."park_hubs"."status" IN ('PENDING', 'ACTIVE', 'SUSPENDED');--> statement-breakpoint
CREATE INDEX "park_hubs_serving_city_idx" ON "park"."park_hubs" USING btree ("city_id") WHERE "park"."park_hubs"."status" = 'ACTIVE' AND "park"."park_hubs"."operating_state" = 'OPEN';--> statement-breakpoint
CREATE INDEX "park_hubs_city_status_idx" ON "park"."park_hubs" USING btree ("city_id","status");--> statement-breakpoint
CREATE INDEX "park_custody_events_parcel_idx" ON "park"."park_custody_events" USING btree ("parcel_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "park_handover_pins_one_live" ON "park"."park_handover_pins" USING btree ("parcel_id","leg") WHERE "park"."park_handover_pins"."superseded_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "park_parcels_trade_unique" ON "park"."park_parcels" USING btree ("trade_id");--> statement-breakpoint
CREATE INDEX "park_parcels_destination_idx" ON "park"."park_parcels" USING btree ("destination_hub_id","status");--> statement-breakpoint
CREATE INDEX "park_parcels_origin_idx" ON "park"."park_parcels" USING btree ("origin_hub_id","status");
--> statement-breakpoint
-- Hand-written (T-090). The numeric part of a hub code (`H-JIB-004`); the letters come from the terminal's
-- name. A sequence rather than max()+1, so two activations at once cannot be handed the same number.
CREATE SEQUENCE "park"."hub_code_seq" START WITH 1 INCREMENT BY 1;
--> statement-breakpoint
-- Three logs that only grow: a hub's lifecycle history, an application's status and decision log, and a
-- parcel's custody history. A suspension's reason, a decision's citation and a PIN attempt are worth nothing
-- if the row can be edited afterwards. Generated by appendOnly() in src/db/helpers/appendOnly.ts:
-- UPDATE and DELETE raise KT001 for everyone including the owner, and komtru_app holds INSERT and SELECT only.
CREATE TRIGGER komtru_append_only BEFORE UPDATE OR DELETE ON "park"."park_hub_events" FOR EACH ROW EXECUTE FUNCTION platform.reject_mutation();
--> statement-breakpoint
REVOKE ALL ON "park"."park_hub_events" FROM komtru_app;
--> statement-breakpoint
GRANT INSERT, SELECT ON "park"."park_hub_events" TO komtru_app;
--> statement-breakpoint
CREATE TRIGGER komtru_append_only BEFORE UPDATE OR DELETE ON "park"."park_application_events" FOR EACH ROW EXECUTE FUNCTION platform.reject_mutation();
--> statement-breakpoint
REVOKE ALL ON "park"."park_application_events" FROM komtru_app;
--> statement-breakpoint
GRANT INSERT, SELECT ON "park"."park_application_events" TO komtru_app;
--> statement-breakpoint
CREATE TRIGGER komtru_append_only BEFORE UPDATE OR DELETE ON "park"."park_custody_events" FOR EACH ROW EXECUTE FUNCTION platform.reject_mutation();
--> statement-breakpoint
REVOKE ALL ON "park"."park_custody_events" FROM komtru_app;
--> statement-breakpoint
GRANT INSERT, SELECT ON "park"."park_custody_events" TO komtru_app;
