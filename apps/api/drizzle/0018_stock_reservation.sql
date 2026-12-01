CREATE TABLE "inv"."stock_reservation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"location_id" uuid NOT NULL,
	"batch" text,
	"quantity" numeric(18, 6) NOT NULL,
	"released_at" timestamp with time zone,
	"released_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "stock_reservation_positive" CHECK ("inv"."stock_reservation"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "inv"."stock_reservation" ADD CONSTRAINT "stock_reservation_sales_order_id_sales_order_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "ord"."sales_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inv"."stock_reservation" ADD CONSTRAINT "stock_reservation_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "mdm"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inv"."stock_reservation" ADD CONSTRAINT "stock_reservation_location_id_location_id_fk" FOREIGN KEY ("location_id") REFERENCES "mdm"."location"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "stock_reservation_place_idx" ON "inv"."stock_reservation" USING btree ("tenant_id","product_id","location_id");--> statement-breakpoint
CREATE INDEX "stock_reservation_order_idx" ON "inv"."stock_reservation" USING btree ("sales_order_id");