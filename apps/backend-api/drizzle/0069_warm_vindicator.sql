CREATE TABLE "merchant"."listing_stock_reservations" (
	"trade_id" uuid PRIMARY KEY NOT NULL,
	"listing_id" uuid NOT NULL,
	"status" text NOT NULL,
	"reserved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"released_at" timestamp with time zone,
	CONSTRAINT "listing_stock_reservations_status" CHECK ("merchant"."listing_stock_reservations"."status" IN ('RESERVED', 'UNTRACKED', 'RELEASED')),
	CONSTRAINT "listing_stock_reservations_release_time" CHECK (("merchant"."listing_stock_reservations"."status" = 'RELEASED') = ("merchant"."listing_stock_reservations"."released_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "trade"."trades" ADD COLUMN "listing_id" uuid;--> statement-breakpoint
ALTER TABLE "merchant"."listing_stock_reservations" ADD CONSTRAINT "listing_stock_reservations_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "merchant"."listings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "listing_stock_reservations_listing_idx" ON "merchant"."listing_stock_reservations" USING btree ("listing_id");