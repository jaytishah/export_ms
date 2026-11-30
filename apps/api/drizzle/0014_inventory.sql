CREATE SCHEMA "inv";
--> statement-breakpoint
CREATE TABLE "inv"."goods_receipt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"fy" text NOT NULL,
	"number" text NOT NULL,
	"received_on" date NOT NULL,
	"supplier_challan" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inv"."goods_receipt_line" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"goods_receipt_id" uuid NOT NULL,
	"line_no" integer NOT NULL,
	"po_line_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"uom_id" uuid NOT NULL,
	"received_qty" numeric(18, 6) NOT NULL,
	"accepted_qty" numeric(18, 6) NOT NULL,
	"reject_reason" text,
	"batch" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "goods_receipt_line_quantities" CHECK ("inv"."goods_receipt_line"."accepted_qty" >= 0 and "inv"."goods_receipt_line"."accepted_qty" <= "inv"."goods_receipt_line"."received_qty")
);
--> statement-breakpoint
CREATE TABLE "inv"."stock_entry" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"batch" text,
	"quantity" numeric(18, 6) NOT NULL,
	"kind" text NOT NULL,
	"ref_type" text NOT NULL,
	"ref_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	CONSTRAINT "stock_entry_nonzero" CHECK ("inv"."stock_entry"."quantity" <> 0)
);
--> statement-breakpoint
ALTER TABLE "inv"."goods_receipt" ADD CONSTRAINT "goods_receipt_entity_id_legal_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "core"."legal_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inv"."goods_receipt" ADD CONSTRAINT "goods_receipt_purchase_order_id_purchase_order_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "ord"."purchase_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inv"."goods_receipt" ADD CONSTRAINT "goods_receipt_location_id_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "mdm"."location"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inv"."goods_receipt_line" ADD CONSTRAINT "goods_receipt_line_goods_receipt_id_goods_receipt_id_fk" FOREIGN KEY ("goods_receipt_id") REFERENCES "inv"."goods_receipt"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inv"."goods_receipt_line" ADD CONSTRAINT "goods_receipt_line_po_line_id_purchase_order_line_id_fk" FOREIGN KEY ("po_line_id") REFERENCES "ord"."purchase_order_line"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inv"."goods_receipt_line" ADD CONSTRAINT "goods_receipt_line_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "mdm"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inv"."goods_receipt_line" ADD CONSTRAINT "goods_receipt_line_uom_id_uom_id_fk" FOREIGN KEY ("uom_id") REFERENCES "mdm"."uom"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inv"."stock_entry" ADD CONSTRAINT "stock_entry_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "mdm"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inv"."stock_entry" ADD CONSTRAINT "stock_entry_location_id_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "mdm"."location"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "goods_receipt_po_idx" ON "inv"."goods_receipt" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE INDEX "goods_receipt_line_po_line_idx" ON "inv"."goods_receipt_line" USING btree ("po_line_id");--> statement-breakpoint
CREATE INDEX "stock_entry_balance_idx" ON "inv"."stock_entry" USING btree ("tenant_id","product_id","location_id");