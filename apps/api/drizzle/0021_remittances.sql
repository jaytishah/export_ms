CREATE TABLE "ord"."remittance" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"received_on" date NOT NULL,
	"currency" text NOT NULL,
	"amount_fc" numeric(18, 2) NOT NULL,
	"inr_rate" numeric(12, 4) NOT NULL,
	"bank_charges_fc" numeric(18, 2) DEFAULT '0' NOT NULL,
	"reference" text NOT NULL,
	"irm_number" text,
	"allocations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "remittance_positive" CHECK ("ord"."remittance"."amount_fc" > 0)
);
--> statement-breakpoint
UPDATE "core"."role" SET "permissions" = (SELECT array_agg(DISTINCT p) FROM unnest("permissions" || ARRAY['finance.read', 'finance.write']) p),
  "version" = "version" + 1, "updated_at" = now()
WHERE "key" IN ('owner', 'tenant_admin', 'accounts');
--> statement-breakpoint
UPDATE "core"."role" SET "permissions" = (SELECT array_agg(DISTINCT p) FROM unnest("permissions" || ARRAY['finance.read']) p),
  "version" = "version" + 1, "updated_at" = now()
WHERE "key" IN ('sales_manager', 'auditor');
