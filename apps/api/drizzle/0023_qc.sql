CREATE TABLE "mfg"."qc_hold" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"batch" text,
	"inspection_id" uuid,
	"reason" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"decision_note" text,
	"decided_at" timestamp with time zone,
	"decided_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mfg"."qc_inspection" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"stage" text NOT NULL,
	"product_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"batch" text,
	"work_order_id" uuid,
	"lot_size" integer NOT NULL,
	"sample_size" integer NOT NULL,
	"accept_no" integer NOT NULL,
	"critical" integer DEFAULT 0 NOT NULL,
	"major" integer DEFAULT 0 NOT NULL,
	"minor" integer DEFAULT 0 NOT NULL,
	"result" text NOT NULL,
	"reasons" text[] DEFAULT '{}' NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "qc_inspection_sizes" CHECK ("mfg"."qc_inspection"."lot_size" > 0 and "mfg"."qc_inspection"."sample_size" > 0 and "mfg"."qc_inspection"."sample_size" <= "mfg"."qc_inspection"."lot_size" and "mfg"."qc_inspection"."accept_no" >= 0)
);
--> statement-breakpoint
ALTER TABLE "mfg"."qc_hold" ADD CONSTRAINT "qc_hold_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "mdm"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."qc_hold" ADD CONSTRAINT "qc_hold_location_id_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "mdm"."location"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."qc_hold" ADD CONSTRAINT "qc_hold_inspection_id_qc_inspection_id_fk" FOREIGN KEY ("inspection_id") REFERENCES "mfg"."qc_inspection"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."qc_inspection" ADD CONSTRAINT "qc_inspection_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "mdm"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."qc_inspection" ADD CONSTRAINT "qc_inspection_location_id_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "mdm"."location"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."qc_inspection" ADD CONSTRAINT "qc_inspection_work_order_id_work_order_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "mfg"."work_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "qc_hold_place_idx" ON "mfg"."qc_hold" USING btree ("tenant_id","product_id","location_id","status");--> statement-breakpoint
CREATE INDEX "qc_inspection_lot_idx" ON "mfg"."qc_inspection" USING btree ("tenant_id","product_id","batch");