CREATE TABLE "core"."pipeline_stage" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer NOT NULL,
	"probability_pct" integer NOT NULL,
	"outcome" text NOT NULL,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "pipeline_stage_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","name")
);
--> statement-breakpoint
ALTER TABLE "sales"."opportunity" ADD COLUMN "stage_id" uuid;--> statement-breakpoint
ALTER TABLE "sales"."opportunity" ADD COLUMN "estimate_value" numeric(18, 4);--> statement-breakpoint
ALTER TABLE "sales"."opportunity" ADD COLUMN "estimate_currency_id" uuid;--> statement-breakpoint
ALTER TABLE "sales"."opportunity" ADD COLUMN "expected_close" date;--> statement-breakpoint
ALTER TABLE "sales"."opportunity" ADD COLUMN "next_step" text;--> statement-breakpoint
ALTER TABLE "sales"."opportunity" ADD COLUMN "next_step_due" date;--> statement-breakpoint
ALTER TABLE "sales"."opportunity" ADD COLUMN "competitors" text;--> statement-breakpoint
ALTER TABLE "sales"."opportunity" ADD COLUMN "outcome_reason" text;--> statement-breakpoint
CREATE INDEX "pipeline_stage_tenant_idx" ON "core"."pipeline_stage" USING btree ("tenant_id");--> statement-breakpoint
ALTER TABLE "sales"."opportunity" ADD CONSTRAINT "opportunity_stage_id_pipeline_stage_id_fk" FOREIGN KEY ("stage_id") REFERENCES "core"."pipeline_stage"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales"."opportunity" ADD CONSTRAINT "opportunity_estimate_currency_id_currency_id_fk" FOREIGN KEY ("estimate_currency_id") REFERENCES "mdm"."currency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales"."opportunity" ADD CONSTRAINT "opportunity_estimate_value_positive" CHECK ("sales"."opportunity"."estimate_value" is null or "sales"."opportunity"."estimate_value" > 0);--> statement-breakpoint
-- Backfill default stages for existing workspaces (new ones get them at signup; keep in sync with DEFAULT_PIPELINE_STAGES).
INSERT INTO "core"."pipeline_stage" ("id", "tenant_id", "name", "sort_order", "probability_pct", "outcome")
SELECT gen_random_uuid(), t.id, s.name, s.sort_order, s.probability_pct, s.outcome
FROM "core"."tenant" t
CROSS JOIN (VALUES
  ('New enquiry', 10, 10, 'open'), ('Sampling', 20, 25, 'open'), ('Quoted', 30, 40, 'open'), ('Negotiation', 40, 60, 'open'),
  ('PI sent', 50, 80, 'open'), ('Won', 60, 100, 'won'), ('Lost', 70, 0, 'lost')
) AS s(name, sort_order, probability_pct, outcome)
WHERE NOT EXISTS (SELECT 1 FROM "core"."pipeline_stage" p WHERE p.tenant_id = t.id);
