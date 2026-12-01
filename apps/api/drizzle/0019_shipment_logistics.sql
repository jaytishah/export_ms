CREATE TABLE "lgx"."shipment_milestone" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"shipment_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"occurred_on" date NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "shipment_milestone_kind_uq" UNIQUE("shipment_id","kind")
);
--> statement-breakpoint
ALTER TABLE "lgx"."shipment" ADD COLUMN "booking" jsonb;--> statement-breakpoint
ALTER TABLE "lgx"."shipment" ADD COLUMN "state" text DEFAULT 'planned' NOT NULL;--> statement-breakpoint
ALTER TABLE "lgx"."shipment_milestone" ADD CONSTRAINT "shipment_milestone_shipment_id_shipment_id_fk" FOREIGN KEY ("shipment_id") REFERENCES "lgx"."shipment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Shipment permissions for existing roles, matching the role templates.
UPDATE "core"."role" SET "permissions" = (SELECT array_agg(DISTINCT p) FROM unnest("permissions" || ARRAY['shipments.read', 'shipments.write']) p),
  "version" = "version" + 1, "updated_at" = now()
WHERE "key" IN ('owner', 'tenant_admin', 'logistics', 'documentation');
--> statement-breakpoint
UPDATE "core"."role" SET "permissions" = (SELECT array_agg(DISTINCT p) FROM unnest("permissions" || ARRAY['shipments.read']) p),
  "version" = "version" + 1, "updated_at" = now()
WHERE "key" IN ('sales_manager', 'warehouse', 'accounts', 'auditor');
