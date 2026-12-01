CREATE TABLE "mfg"."job_work_order" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"fy" text NOT NULL,
	"number" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"party_id" uuid NOT NULL,
	"process" text NOT NULL,
	"input_product_id" uuid NOT NULL,
	"output_product_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"goods_kind" text DEFAULT 'input' NOT NULL,
	"yield_pct" numeric(5, 2) NOT NULL,
	"allowed_wastage_pct" numeric(5, 2) DEFAULT '0' NOT NULL,
	"rate_per_unit" numeric(18, 4) DEFAULT '0' NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "job_work_yield" CHECK ("mfg"."job_work_order"."yield_pct" > 0 and "mfg"."job_work_order"."yield_pct" <= 100)
);
--> statement-breakpoint
CREATE TABLE "mfg"."job_work_movement" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"job_work_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"quantity" numeric(18, 6) NOT NULL,
	"batch" text,
	"challan" text,
	"moved_on" date NOT NULL,
	"due_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "job_work_movement_positive" CHECK ("mfg"."job_work_movement"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "mfg"."job_work_order" ADD CONSTRAINT "job_work_order_entity_id_legal_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "core"."legal_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."job_work_order" ADD CONSTRAINT "job_work_order_party_id_party_id_fk" FOREIGN KEY ("party_id") REFERENCES "mdm"."party"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."job_work_order" ADD CONSTRAINT "job_work_order_input_product_id_product_id_fk" FOREIGN KEY ("input_product_id") REFERENCES "mdm"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."job_work_order" ADD CONSTRAINT "job_work_order_output_product_id_product_id_fk" FOREIGN KEY ("output_product_id") REFERENCES "mdm"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."job_work_order" ADD CONSTRAINT "job_work_order_location_id_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "mdm"."location"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mfg"."job_work_movement" ADD CONSTRAINT "job_work_movement_job_work_id_job_work_order_id_fk" FOREIGN KEY ("job_work_id") REFERENCES "mfg"."job_work_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "job_work_number_uq" ON "mfg"."job_work_order" USING btree ("tenant_id","entity_id","number");--> statement-breakpoint
CREATE INDEX "job_work_movement_order_idx" ON "mfg"."job_work_movement" USING btree ("job_work_id");