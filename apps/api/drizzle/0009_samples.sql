CREATE TABLE "sales"."sample" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"uom_id" uuid NOT NULL,
	"quantity" numeric(12, 3) NOT NULL,
	"purpose" text NOT NULL,
	"cost_inr" numeric(14, 2),
	"status" text NOT NULL,
	"courier" text,
	"awb" text,
	"dispatched_on" date,
	"delivered_on" date,
	"feedback" text,
	"approved" boolean,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "sample_quantity_positive" CHECK ("sales"."sample"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "sales"."sample" ADD CONSTRAINT "sample_opportunity_id_opportunity_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "sales"."opportunity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales"."sample" ADD CONSTRAINT "sample_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "mdm"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales"."sample" ADD CONSTRAINT "sample_uom_id_uom_id_fk" FOREIGN KEY ("uom_id") REFERENCES "mdm"."uom"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sample_opportunity_idx" ON "sales"."sample" USING btree ("opportunity_id");