ALTER TABLE "mdm"."hs_code" DROP CONSTRAINT "hs_code_uq0";--> statement-breakpoint
ALTER TABLE "mdm"."hs_code" ADD COLUMN "edition" text NOT NULL DEFAULT 'HS2022'; -- existing codes are HS 2022 lines--> statement-breakpoint
ALTER TABLE "mdm"."hs_code" ADD COLUMN "valid_from" date;--> statement-breakpoint
ALTER TABLE "mdm"."hs_code" ADD COLUMN "valid_to" date;--> statement-breakpoint
ALTER TABLE "mdm"."hs_code" ADD COLUMN "source_ref" text;--> statement-breakpoint
ALTER TABLE "mdm"."hs_code" ADD CONSTRAINT "hs_code_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","code","edition");