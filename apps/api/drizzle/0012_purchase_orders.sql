CREATE TABLE "ord"."purchase_order" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"sales_order_id" uuid,
	"delivery_location_id" uuid NOT NULL,
	"fy" text NOT NULL,
	"number" text NOT NULL,
	"status" text NOT NULL,
	"expected_date" date NOT NULL,
	"terms" text,
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "purchase_order_number_uq" UNIQUE("tenant_id","entity_id","fy","number")
);
--> statement-breakpoint
CREATE TABLE "ord"."purchase_order_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"product_id" uuid NOT NULL,
	"uom_id" uuid NOT NULL,
	"quantity" numeric(18, 6) NOT NULL,
	"unit_price" numeric(18, 4) NOT NULL,
	"gst_pct" numeric(5, 2) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "purchase_order_line_uq" UNIQUE("purchase_order_id","line_no"),
	CONSTRAINT "purchase_order_line_quantity_positive" CHECK ("ord"."purchase_order_line"."quantity" > 0),
	CONSTRAINT "purchase_order_line_price_nonnegative" CHECK ("ord"."purchase_order_line"."unit_price" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ord"."purchase_order" ADD CONSTRAINT "purchase_order_entity_id_legal_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "core"."legal_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ord"."purchase_order" ADD CONSTRAINT "purchase_order_supplier_id_party_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "mdm"."party"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ord"."purchase_order" ADD CONSTRAINT "purchase_order_sales_order_id_sales_order_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "ord"."sales_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ord"."purchase_order" ADD CONSTRAINT "purchase_order_delivery_location_id_location_id_fk" FOREIGN KEY ("delivery_location_id") REFERENCES "mdm"."location"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ord"."purchase_order_line" ADD CONSTRAINT "purchase_order_line_purchase_order_id_purchase_order_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "ord"."purchase_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ord"."purchase_order_line" ADD CONSTRAINT "purchase_order_line_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "mdm"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ord"."purchase_order_line" ADD CONSTRAINT "purchase_order_line_uom_id_uom_id_fk" FOREIGN KEY ("uom_id") REFERENCES "mdm"."uom"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "purchase_order_sales_order_idx" ON "ord"."purchase_order" USING btree ("sales_order_id");