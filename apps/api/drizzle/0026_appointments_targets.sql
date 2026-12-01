CREATE TABLE "sales"."appointment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"title" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"minutes" integer DEFAULT 30 NOT NULL,
	"time_zone" text NOT NULL,
	"kind" text NOT NULL,
	"meeting_link" text,
	"lead_id" uuid,
	"buyer_id" uuid,
	"with_name" text NOT NULL,
	"notes" text,
	"owner_id" uuid,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"outcome" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sales"."target" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"month" text NOT NULL,
	"currency" text NOT NULL,
	"order_value" numeric(18, 2) NOT NULL,
	"qualified_leads" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "target_user_month_uq" UNIQUE("tenant_id","user_id","month")
);
--> statement-breakpoint
ALTER TABLE "sales"."appointment" ADD CONSTRAINT "appointment_lead_id_lead_id_fk" FOREIGN KEY ("lead_id") REFERENCES "sales"."lead"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales"."appointment" ADD CONSTRAINT "appointment_buyer_id_buyer_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "mdm"."buyer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "appointment_when_idx" ON "sales"."appointment" USING btree ("tenant_id","starts_at");