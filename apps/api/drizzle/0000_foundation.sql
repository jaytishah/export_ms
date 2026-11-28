CREATE SCHEMA "core";
--> statement-breakpoint
CREATE SCHEMA "mdm";
--> statement-breakpoint
CREATE TABLE "core"."attachment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."audit_log" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "core"."audit_log_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tenant_id" uuid NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" uuid,
	"entity" text NOT NULL,
	"entity_id" uuid,
	"action" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"request_id" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."clock" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"owner_id" uuid,
	"starts_at" timestamp with time zone NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"warn_days" integer[] DEFAULT '{30,7}'::int[] NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"next_action" text,
	"escalation" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"next_check_at" timestamp with time zone NOT NULL,
	"met_at" timestamp with time zone,
	"rule_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "clock_subject_uq" UNIQUE("tenant_id","subject_type","subject_id","kind")
);
--> statement-breakpoint
CREATE TABLE "core"."clock_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"clock_id" uuid NOT NULL,
	"from_status" text NOT NULL,
	"to_status" text NOT NULL,
	"note" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."comment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"body" text NOT NULL,
	"mentions" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."custom_field_def" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"entity_type" text NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"type" text NOT NULL,
	"options" text[],
	"required" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "custom_field_uq" UNIQUE("tenant_id","entity_type","key")
);
--> statement-breakpoint
CREATE TABLE "core"."dead_letter" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"queue" text NOT NULL,
	"job_name" text NOT NULL,
	"payload" jsonb NOT NULL,
	"error" text NOT NULL,
	"attempts" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"replayed_at" timestamp with time zone,
	"discarded_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "core"."feature_flag" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid,
	"key" text NOT NULL,
	"enabled" boolean NOT NULL,
	CONSTRAINT "feature_flag_uq" UNIQUE NULLS NOT DISTINCT("tenant_id","key")
);
--> statement-breakpoint
CREATE TABLE "core"."file" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"filename" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"sha256" text NOT NULL,
	"scan_status" text DEFAULT 'skipped' NOT NULL,
	"retention_until" timestamp with time zone,
	"legal_hold" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid
);
--> statement-breakpoint
CREATE TABLE "core"."import_job" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"entity_type" text NOT NULL,
	"file_id" uuid NOT NULL,
	"status" text NOT NULL,
	"headers" text[] NOT NULL,
	"mapping" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"job_run_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."import_row" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"row_no" integer NOT NULL,
	"raw" jsonb NOT NULL,
	"data" jsonb,
	"action" text,
	"errors" jsonb,
	"status" text DEFAULT 'pending' NOT NULL,
	"entity_id" uuid,
	"before" jsonb,
	"after_version" integer
);
--> statement-breakpoint
CREATE TABLE "core"."job_run" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"progress" integer DEFAULT 0 NOT NULL,
	"total" integer DEFAULT 0 NOT NULL,
	"result" jsonb,
	"error" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "core"."membership" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "membership_uq" UNIQUE("tenant_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "core"."mfa_factor" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"secret_enc" text NOT NULL,
	"confirmed_at" timestamp with time zone,
	"recovery_hashes" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mfa_factor_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "core"."notification" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"link" text,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."outbox_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"type" text NOT NULL,
	"aggregate_type" text NOT NULL,
	"aggregate_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"actor_id" uuid,
	"request_id" text,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "core"."processed_event" (
	"consumer" text NOT NULL,
	"event_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "processed_event_consumer_event_id_pk" PRIMARY KEY("consumer","event_id")
);
--> statement-breakpoint
CREATE TABLE "core"."role" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"key" text,
	"name" text NOT NULL,
	"permissions" text[] DEFAULT '{}'::text[] NOT NULL,
	"scope" text DEFAULT 'all' NOT NULL,
	"mfa_required" boolean DEFAULT false NOT NULL,
	"is_system" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "role_name_uq" UNIQUE("tenant_id","name")
);
--> statement-breakpoint
CREATE TABLE "core"."saved_view" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"entity_type" text NOT NULL,
	"name" text NOT NULL,
	"state" jsonb NOT NULL,
	"is_shared" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core"."search_doc" (
	"tenant_id" uuid,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"title" text NOT NULL,
	"subtitle" text,
	"tsv" "tsvector" NOT NULL,
	"owner_id" uuid,
	"archived" boolean DEFAULT false NOT NULL,
	CONSTRAINT "search_doc_entity_type_entity_id_pk" PRIMARY KEY("entity_type","entity_id")
);
--> statement-breakpoint
CREATE TABLE "core"."session" (
	"id" uuid PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"user_id" uuid NOT NULL,
	"tenant_id" uuid,
	"mfa_state" text NOT NULL,
	"ip" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "session_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "core"."tenant" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"plan_code" text DEFAULT 'trial' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"settings" jsonb DEFAULT '{"modes":["export"],"numberStyle":"indian","timezone":"Asia/Kolkata"}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "tenant_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "core"."user" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text,
	"status" text DEFAULT 'active' NOT NULL,
	"invite_token_hash" text,
	"invite_expires_at" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "mdm"."bank_account" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid NOT NULL,
	"bank_name" text NOT NULL,
	"branch" text,
	"account_no" text NOT NULL,
	"ifsc" text,
	"swift" text,
	"ad_code" text,
	"port_codes" text[] DEFAULT '{}'::text[] NOT NULL,
	"currency_id" uuid,
	"is_default" boolean DEFAULT false NOT NULL,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "bank_account_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","account_no","ifsc")
);
--> statement-breakpoint
CREATE TABLE "mdm"."buyer" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"owner_id" uuid,
	"legal_name" text NOT NULL,
	"trade_name" text,
	"country_id" uuid NOT NULL,
	"city" text,
	"address" text,
	"website" text,
	"tax_id" text,
	"default_currency_id" uuid,
	"default_incoterm_id" uuid,
	"payment_terms" text,
	"credit_limit" numeric(18, 2),
	"risk_rating" text,
	"screening_status" text,
	"doc_requirements" text,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "buyer_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","legal_name","country_id")
);
--> statement-breakpoint
CREATE TABLE "mdm"."buyer_address" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"buyer_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"address" text NOT NULL,
	"country_id" uuid,
	"is_default" boolean DEFAULT false NOT NULL,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mdm"."contact" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"buyer_id" uuid,
	"party_id" uuid,
	"name" text NOT NULL,
	"designation" text,
	"email" text,
	"phone" text,
	"whatsapp" text,
	"whatsapp_opt_in" boolean DEFAULT false NOT NULL,
	"language" text,
	"timezone" text,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mdm"."container_type" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"length_cm" numeric(18, 2),
	"width_cm" numeric(18, 2),
	"height_cm" numeric(18, 2),
	"max_payload_kg" numeric(18, 2),
	"cbm" numeric(18, 3),
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "container_type_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","code")
);
--> statement-breakpoint
CREATE TABLE "mdm"."country" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"risk_tier" text,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "country_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","code")
);
--> statement-breakpoint
CREATE TABLE "mdm"."currency" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"minor_units" integer NOT NULL,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "currency_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","code")
);
--> statement-breakpoint
CREATE TABLE "mdm"."exporter_licence" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"number" text NOT NULL,
	"issuer" text,
	"valid_from" date,
	"valid_to" date,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "exporter_licence_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","kind","number")
);
--> statement-breakpoint
CREATE TABLE "mdm"."fx_rate" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid,
	"currency_id" uuid NOT NULL,
	"rate_type" text NOT NULL,
	"rate" numeric(18, 6) NOT NULL,
	"valid_on" date NOT NULL,
	"source" text,
	"is_sample" boolean DEFAULT false NOT NULL,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "fx_rate_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","currency_id","rate_type","valid_on")
);
--> statement-breakpoint
CREATE TABLE "core"."gst_registration" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid NOT NULL,
	"gstin" text NOT NULL,
	"state_code" text NOT NULL,
	"address" text,
	"is_primary" boolean DEFAULT false NOT NULL,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "gst_registration_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","gstin")
);
--> statement-breakpoint
CREATE TABLE "mdm"."hs_code" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid,
	"code" text NOT NULL,
	"description" text NOT NULL,
	"export_policy" text,
	"policy_conditions" text,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "hs_code_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","code")
);
--> statement-breakpoint
CREATE TABLE "core"."legal_entity" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_name" text NOT NULL,
	"pan" text NOT NULL,
	"iec" text NOT NULL,
	"cin" text,
	"address" text,
	"state_code" text,
	"star_status" text,
	"aeo_status" text,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "legal_entity_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","iec")
);
--> statement-breakpoint
CREATE TABLE "mdm"."location" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"address" text,
	"state_code" text,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "location_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","name")
);
--> statement-breakpoint
CREATE TABLE "core"."lut" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"gst_registration_id" uuid NOT NULL,
	"fy" text NOT NULL,
	"arn" text NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date NOT NULL,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "lut_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","gst_registration_id","fy")
);
--> statement-breakpoint
CREATE TABLE "core"."number_series" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid NOT NULL,
	"doc_type" text NOT NULL,
	"fy" text NOT NULL,
	"prefix" text NOT NULL,
	"padding" integer NOT NULL,
	"suffix" text,
	"next_value" integer NOT NULL,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "number_series_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","legal_entity_id","doc_type","fy")
);
--> statement-breakpoint
CREATE TABLE "mdm"."pack_config" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"level" text NOT NULL,
	"package_type" text NOT NULL,
	"units_per_pack" numeric(18, 6) NOT NULL,
	"net_wt" numeric(18, 6) NOT NULL,
	"tare_wt" numeric(18, 6) NOT NULL,
	"gross_wt" numeric(18, 6) NOT NULL,
	"length_cm" numeric(18, 2),
	"width_cm" numeric(18, 2),
	"height_cm" numeric(18, 2),
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "pack_config_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","product_id","level","package_type")
);
--> statement-breakpoint
CREATE TABLE "mdm"."party" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"legal_name" text NOT NULL,
	"gstin" text,
	"pan" text,
	"msme_udyam" text,
	"state_code" text,
	"email" text,
	"phone" text,
	"address" text,
	"bank_name" text,
	"account_no" text,
	"ifsc" text,
	"rating" text,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "party_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","kind","legal_name")
);
--> statement-breakpoint
CREATE TABLE "mdm"."port" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid,
	"unlocode" text NOT NULL,
	"name" text NOT NULL,
	"country_id" uuid NOT NULL,
	"kind" text,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "port_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","unlocode")
);
--> statement-breakpoint
CREATE TABLE "mdm"."product" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"sku" text NOT NULL,
	"name" text NOT NULL,
	"export_description" text,
	"hs_code_id" uuid NOT NULL,
	"base_uom_id" uuid NOT NULL,
	"uqc" text,
	"uqc_per_base" numeric(18, 6),
	"net_wt" numeric(18, 6),
	"gross_wt" numeric(18, 6),
	"length_cm" numeric(18, 2),
	"width_cm" numeric(18, 2),
	"height_cm" numeric(18, 2),
	"batch_tracked" boolean DEFAULT false NOT NULL,
	"expiry_tracked" boolean DEFAULT false NOT NULL,
	"scomet_flag" boolean DEFAULT false NOT NULL,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "product_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","sku")
);
--> statement-breakpoint
CREATE TABLE "core"."rule" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"jurisdiction" text,
	"source_ref" text,
	"is_sample" boolean DEFAULT false NOT NULL,
	"verified_by" text,
	"verified_at" date,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "rule_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","kind","key","valid_from")
);
--> statement-breakpoint
CREATE TABLE "mdm"."signatory" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"legal_entity_id" uuid NOT NULL,
	"name" text NOT NULL,
	"designation" text,
	"email" text,
	"phone" text,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mdm"."term" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid,
	"kind" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"printed_text" text,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "term_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","kind","code")
);
--> statement-breakpoint
CREATE TABLE "mdm"."uom" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"uqc" text,
	"custom" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "uom_uq0" UNIQUE NULLS NOT DISTINCT("tenant_id","code")
);
--> statement-breakpoint
ALTER TABLE "core"."attachment" ADD CONSTRAINT "attachment_file_id_file_id_fk" FOREIGN KEY ("file_id") REFERENCES "core"."file"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."clock_event" ADD CONSTRAINT "clock_event_clock_id_clock_id_fk" FOREIGN KEY ("clock_id") REFERENCES "core"."clock"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."import_job" ADD CONSTRAINT "import_job_file_id_file_id_fk" FOREIGN KEY ("file_id") REFERENCES "core"."file"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."import_row" ADD CONSTRAINT "import_row_job_id_import_job_id_fk" FOREIGN KEY ("job_id") REFERENCES "core"."import_job"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."bank_account" ADD CONSTRAINT "bank_account_legal_entity_id_legal_entity_id_fk" FOREIGN KEY ("legal_entity_id") REFERENCES "core"."legal_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."bank_account" ADD CONSTRAINT "bank_account_currency_id_currency_id_fk" FOREIGN KEY ("currency_id") REFERENCES "mdm"."currency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."buyer" ADD CONSTRAINT "buyer_country_id_country_id_fk" FOREIGN KEY ("country_id") REFERENCES "mdm"."country"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."buyer" ADD CONSTRAINT "buyer_default_currency_id_currency_id_fk" FOREIGN KEY ("default_currency_id") REFERENCES "mdm"."currency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."buyer" ADD CONSTRAINT "buyer_default_incoterm_id_term_id_fk" FOREIGN KEY ("default_incoterm_id") REFERENCES "mdm"."term"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."buyer_address" ADD CONSTRAINT "buyer_address_buyer_id_buyer_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "mdm"."buyer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."buyer_address" ADD CONSTRAINT "buyer_address_country_id_country_id_fk" FOREIGN KEY ("country_id") REFERENCES "mdm"."country"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."contact" ADD CONSTRAINT "contact_buyer_id_buyer_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "mdm"."buyer"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."contact" ADD CONSTRAINT "contact_party_id_party_id_fk" FOREIGN KEY ("party_id") REFERENCES "mdm"."party"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."exporter_licence" ADD CONSTRAINT "exporter_licence_legal_entity_id_legal_entity_id_fk" FOREIGN KEY ("legal_entity_id") REFERENCES "core"."legal_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."fx_rate" ADD CONSTRAINT "fx_rate_currency_id_currency_id_fk" FOREIGN KEY ("currency_id") REFERENCES "mdm"."currency"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."gst_registration" ADD CONSTRAINT "gst_registration_legal_entity_id_legal_entity_id_fk" FOREIGN KEY ("legal_entity_id") REFERENCES "core"."legal_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."location" ADD CONSTRAINT "location_legal_entity_id_legal_entity_id_fk" FOREIGN KEY ("legal_entity_id") REFERENCES "core"."legal_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."lut" ADD CONSTRAINT "lut_gst_registration_id_gst_registration_id_fk" FOREIGN KEY ("gst_registration_id") REFERENCES "core"."gst_registration"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."number_series" ADD CONSTRAINT "number_series_legal_entity_id_legal_entity_id_fk" FOREIGN KEY ("legal_entity_id") REFERENCES "core"."legal_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."pack_config" ADD CONSTRAINT "pack_config_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "mdm"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."port" ADD CONSTRAINT "port_country_id_country_id_fk" FOREIGN KEY ("country_id") REFERENCES "mdm"."country"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."product" ADD CONSTRAINT "product_hs_code_id_hs_code_id_fk" FOREIGN KEY ("hs_code_id") REFERENCES "mdm"."hs_code"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."product" ADD CONSTRAINT "product_base_uom_id_uom_id_fk" FOREIGN KEY ("base_uom_id") REFERENCES "mdm"."uom"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mdm"."signatory" ADD CONSTRAINT "signatory_legal_entity_id_legal_entity_id_fk" FOREIGN KEY ("legal_entity_id") REFERENCES "core"."legal_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachment_subject_idx" ON "core"."attachment" USING btree ("tenant_id","subject_type","subject_id");--> statement-breakpoint
CREATE INDEX "audit_entity_idx" ON "core"."audit_log" USING btree ("tenant_id","entity","entity_id");--> statement-breakpoint
CREATE INDEX "audit_at_idx" ON "core"."audit_log" USING btree ("tenant_id","at");--> statement-breakpoint
CREATE INDEX "clock_due_idx" ON "core"."clock" USING btree ("next_check_at");--> statement-breakpoint
CREATE INDEX "comment_subject_idx" ON "core"."comment" USING btree ("tenant_id","subject_type","subject_id");--> statement-breakpoint
CREATE INDEX "import_row_job_idx" ON "core"."import_row" USING btree ("job_id","row_no");--> statement-breakpoint
CREATE INDEX "membership_user_idx" ON "core"."membership" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "notification_user_idx" ON "core"."notification" USING btree ("tenant_id","user_id","created_at");--> statement-breakpoint
CREATE INDEX "outbox_pending_idx" ON "core"."outbox_event" USING btree ("occurred_at") WHERE dispatched_at is null;--> statement-breakpoint
CREATE INDEX "search_doc_tsv_idx" ON "core"."search_doc" USING gin ("tsv");--> statement-breakpoint
CREATE INDEX "bank_account_tenant_idx" ON "mdm"."bank_account" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "buyer_tenant_idx" ON "mdm"."buyer" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "buyer_address_tenant_idx" ON "mdm"."buyer_address" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "contact_tenant_idx" ON "mdm"."contact" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "container_type_tenant_idx" ON "mdm"."container_type" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "country_tenant_idx" ON "mdm"."country" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "currency_tenant_idx" ON "mdm"."currency" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "exporter_licence_tenant_idx" ON "mdm"."exporter_licence" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "fx_rate_tenant_idx" ON "mdm"."fx_rate" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "gst_registration_tenant_idx" ON "core"."gst_registration" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "hs_code_tenant_idx" ON "mdm"."hs_code" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "legal_entity_tenant_idx" ON "core"."legal_entity" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "location_tenant_idx" ON "mdm"."location" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "lut_tenant_idx" ON "core"."lut" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "number_series_tenant_idx" ON "core"."number_series" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "pack_config_tenant_idx" ON "mdm"."pack_config" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "party_tenant_idx" ON "mdm"."party" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "port_tenant_idx" ON "mdm"."port" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "product_tenant_idx" ON "mdm"."product" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "rule_tenant_idx" ON "core"."rule" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "signatory_tenant_idx" ON "mdm"."signatory" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "term_tenant_idx" ON "mdm"."term" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "uom_tenant_idx" ON "mdm"."uom" USING btree ("tenant_id");