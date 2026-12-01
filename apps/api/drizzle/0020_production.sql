CREATE SCHEMA "mfg";
--> statement-breakpoint
CREATE TABLE "mfg"."bom" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"bom_version" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"output_qty" numeric(18, 6) NOT NULL,
	"scrap_pct" numeric(5, 2) DEFAULT '0' NOT NULL,
	"note" text,
	"activated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "bom_output_positive" CHECK ("mfg"."bom"."output_qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "mfg"."bom_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"bom_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"component_id" uuid NOT NULL,
	"quantity" numeric(18, 6) NOT NULL,
	"scrap_pct" numeric(5, 2) DEFAULT '0' NOT NULL,
	"substitute_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "bom_line_qty_positive" CHECK ("mfg"."bom_line"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "mfg"."production_report" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"work_order_id" uuid NOT NULL,
	"produced_qty" numeric(18, 6) NOT NULL,
	"scrap_qty" numeric(18, 6) DEFAULT '0' NOT NULL,
	"batch" text,
	"scrap_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "production_report_quantities" CHECK ("mfg"."production_report"."produced_qty" >= 0 and "mfg"."production_report"."scrap_qty" >= 0 and "mfg"."production_report"."produced_qty" + "mfg"."production_report"."scrap_qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "mfg"."work_order" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"fy" text NOT NULL,
	"number" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"product_id" uuid NOT NULL,
	"bom_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"sales_order_id" uuid,
	"planned_qty" numeric(18, 6) NOT NULL,
	"due_on" date NOT NULL,
	"note" text,
	"cancel_reason" text,
	"released_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "work_order_planned_positive" CHECK ("mfg"."work_order"."planned_qty" > 0)
);
--> statement-breakpoint
ALTER TABLE "mfg"."bom" ADD CONSTRAINT "bom_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "mdm"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."bom_line" ADD CONSTRAINT "bom_line_bom_id_bom_id_fk" FOREIGN KEY ("bom_id") REFERENCES "mfg"."bom"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."bom_line" ADD CONSTRAINT "bom_line_component_id_product_id_fk" FOREIGN KEY ("component_id") REFERENCES "mdm"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."bom_line" ADD CONSTRAINT "bom_line_substitute_id_product_id_fk" FOREIGN KEY ("substitute_id") REFERENCES "mdm"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."production_report" ADD CONSTRAINT "production_report_work_order_id_work_order_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "mfg"."work_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."work_order" ADD CONSTRAINT "work_order_entity_id_legal_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "core"."legal_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."work_order" ADD CONSTRAINT "work_order_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "mdm"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."work_order" ADD CONSTRAINT "work_order_bom_id_bom_id_fk" FOREIGN KEY ("bom_id") REFERENCES "mfg"."bom"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."work_order" ADD CONSTRAINT "work_order_location_id_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "mdm"."location"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."work_order" ADD CONSTRAINT "work_order_sales_order_id_sales_order_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "ord"."sales_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bom_product_version_uq" ON "mfg"."bom" USING btree ("tenant_id","product_id","bom_version");--> statement-breakpoint
CREATE UNIQUE INDEX "bom_one_active_uq" ON "mfg"."bom" USING btree ("tenant_id","product_id") WHERE "mfg"."bom"."status" = 'active';--> statement-breakpoint
CREATE INDEX "bom_line_bom_idx" ON "mfg"."bom_line" USING btree ("bom_id");--> statement-breakpoint
CREATE INDEX "production_report_wo_idx" ON "mfg"."production_report" USING btree ("work_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "work_order_number_uq" ON "mfg"."work_order" USING btree ("tenant_id","entity_id","number");--> statement-breakpoint
CREATE INDEX "work_order_status_idx" ON "mfg"."work_order" USING btree ("tenant_id","status");