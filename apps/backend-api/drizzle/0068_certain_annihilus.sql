ALTER TYPE "files"."file_category" ADD VALUE 'LISTING_VIDEO' BEFORE 'KYC_DOCUMENT';--> statement-breakpoint
ALTER TABLE "merchant"."listings" ADD COLUMN "video_file_ref_id" uuid;