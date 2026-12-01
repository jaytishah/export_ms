CREATE TABLE "sales"."lead" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"source" text NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"name" text NOT NULL,
	"company" text,
	"email" text,
	"phone" text,
	"country" text,
	"product_interest" text,
	"message" text,
	"campaign" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"fit" integer DEFAULT 0 NOT NULL,
	"intent" integer DEFAULT 0 NOT NULL,
	"grade" text DEFAULT 'D' NOT NULL,
	"owner_id" uuid,
	"notes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"lost_reason" text,
	"buyer_id" uuid,
	"opportunity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales"."lead_form" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"source" text DEFAULT 'website' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sales"."lead" ADD CONSTRAINT "lead_buyer_id_buyer_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "mdm"."buyer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales"."lead" ADD CONSTRAINT "lead_opportunity_id_opportunity_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "sales"."opportunity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lead_inbox_idx" ON "sales"."lead" USING btree ("tenant_id","status","created_at");--> statement-breakpoint
CREATE INDEX "lead_email_idx" ON "sales"."lead" USING btree ("tenant_id","email");--> statement-breakpoint
UPDATE "core"."role" SET "permissions" = (SELECT array_agg(DISTINCT p) FROM unnest("permissions" || ARRAY['leads.read', 'leads.write']) p),
  "version" = "version" + 1, "updated_at" = now()
WHERE "key" IN ('owner', 'tenant_admin', 'sales_manager', 'sales_exec');
