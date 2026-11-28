CREATE TABLE "core"."background_job" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"queue" text NOT NULL,
	"job_name" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"payload" jsonb NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "background_job_dedupe_uq" UNIQUE("tenant_id","queue","dedupe_key")
);
--> statement-breakpoint
CREATE INDEX "background_job_ready_idx" ON "core"."background_job" USING btree ("queue","available_at","id");