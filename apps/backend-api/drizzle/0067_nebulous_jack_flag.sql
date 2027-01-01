CREATE TYPE "merchant"."listing_status" AS ENUM('DRAFT', 'ACTIVE', 'PAUSED', 'SOLD_OUT', 'REMOVED');--> statement-breakpoint
CREATE TABLE "merchant"."listing_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"listing_id" uuid NOT NULL,
	"file_ref_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "merchant"."listing_status_changes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "merchant"."listing_status_changes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"listing_id" uuid NOT NULL,
	"from_status" "merchant"."listing_status",
	"to_status" "merchant"."listing_status" NOT NULL,
	"source" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "merchant"."listings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seller_user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"category" text NOT NULL,
	"price_minor" bigint NOT NULL,
	"currency" text DEFAULT 'NGN' NOT NULL,
	"status" "merchant"."listing_status" DEFAULT 'DRAFT' NOT NULL,
	"stock_quantity" integer,
	"paused_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "listings_title_nonempty" CHECK (length(trim("merchant"."listings"."title")) > 0),
	CONSTRAINT "listings_description_nonempty" CHECK (length(trim("merchant"."listings"."description")) > 0),
	CONSTRAINT "listings_price_positive" CHECK ("merchant"."listings"."price_minor" > 0),
	CONSTRAINT "listings_stock_nonnegative" CHECK ("merchant"."listings"."stock_quantity" IS NULL OR "merchant"."listings"."stock_quantity" >= 0)
);
--> statement-breakpoint
ALTER TABLE "merchant"."listing_images" ADD CONSTRAINT "listing_images_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "merchant"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant"."listing_status_changes" ADD CONSTRAINT "listing_status_changes_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "merchant"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "merchant"."listings" ADD CONSTRAINT "listings_seller_user_id_merchant_profiles_user_id_fk" FOREIGN KEY ("seller_user_id") REFERENCES "merchant"."merchant_profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "listing_images_file_unique" ON "merchant"."listing_images" USING btree ("listing_id","file_ref_id");--> statement-breakpoint
CREATE INDEX "listing_images_listing_idx" ON "merchant"."listing_images" USING btree ("listing_id","sort_order");--> statement-breakpoint
CREATE INDEX "listing_status_changes_listing_idx" ON "merchant"."listing_status_changes" USING btree ("listing_id","occurred_at");--> statement-breakpoint
CREATE INDEX "listings_seller_idx" ON "merchant"."listings" USING btree ("seller_user_id","status");--> statement-breakpoint
CREATE INDEX "listings_category_active_idx" ON "merchant"."listings" USING btree ("category") WHERE "merchant"."listings"."status" = 'ACTIVE';
--> statement-breakpoint
-- Listing status history is evidence; the runtime may append and read it but cannot rewrite or remove it.
CREATE TRIGGER komtru_append_only BEFORE UPDATE OR DELETE ON "merchant"."listing_status_changes" FOR EACH ROW EXECUTE FUNCTION platform.reject_mutation();
--> statement-breakpoint
REVOKE ALL ON "merchant"."listing_status_changes" FROM komtru_app;
--> statement-breakpoint
GRANT INSERT, SELECT ON "merchant"."listing_status_changes" TO komtru_app;