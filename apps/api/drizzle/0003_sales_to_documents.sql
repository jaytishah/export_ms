CREATE SCHEMA "doc";
--> statement-breakpoint
CREATE SCHEMA "lgx";
--> statement-breakpoint
CREATE SCHEMA "ord";
--> statement-breakpoint
CREATE TABLE "sales"."quotation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"fy" text NOT NULL,
	"number" text NOT NULL,
	"status" text NOT NULL,
	"revision" integer NOT NULL,
	"acceptance_reference" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "quotation_opportunity_id_unique" UNIQUE("opportunity_id"),
	CONSTRAINT "quotation_number_uq" UNIQUE("tenant_id","entity_id","fy","number")
);
--> statement-breakpoint
CREATE TABLE "sales"."quotation_revision" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"quotation_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"pricing" jsonb NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "quotation_revision_uq" UNIQUE("quotation_id","revision")
);
--> statement-breakpoint
CREATE TABLE "doc"."document_revision" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"source_version" integer NOT NULL,
	"template_version" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"changes" jsonb NOT NULL,
	"snapshot_hash" text NOT NULL,
	"pdf_sha256" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "document_revision_uq" UNIQUE("document_id","revision"),
	CONSTRAINT "document_revision_source_uq" UNIQUE("document_id","source_version","template_version")
);
--> statement-breakpoint
CREATE TABLE "ord"."proforma_invoice" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"quotation_id" uuid NOT NULL,
	"quote_revision_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"fy" text NOT NULL,
	"number" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "proforma_invoice_quotation_id_unique" UNIQUE("quotation_id"),
	CONSTRAINT "proforma_number_uq" UNIQUE("tenant_id","entity_id","fy","number")
);
--> statement-breakpoint
CREATE TABLE "doc"."revision_pdf" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"bytes" "bytea" NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ord"."sales_order" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"proforma_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"fy" text NOT NULL,
	"number" text NOT NULL,
	"buyer_po" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "sales_order_proforma_id_unique" UNIQUE("proforma_id"),
	CONSTRAINT "sales_order_number_uq" UNIQUE("tenant_id","entity_id","fy","number")
);
--> statement-breakpoint
CREATE TABLE "lgx"."shipment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"fy" text NOT NULL,
	"number" text NOT NULL,
	"packing" jsonb,
	"packing_reason" text,
	"issue_job_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "shipment_sales_order_id_unique" UNIQUE("sales_order_id"),
	CONSTRAINT "shipment_number_uq" UNIQUE("tenant_id","entity_id","fy","number")
);
--> statement-breakpoint
CREATE TABLE "doc"."document" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"shipment_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"fy" text NOT NULL,
	"number" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "shipment_document_kind_uq" UNIQUE("shipment_id","kind"),
	CONSTRAINT "export_document_number_uq" UNIQUE("tenant_id","entity_id","fy","kind","number")
);
--> statement-breakpoint
ALTER TABLE "sales"."quotation" ADD CONSTRAINT "quotation_opportunity_id_opportunity_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "sales"."opportunity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales"."quotation" ADD CONSTRAINT "quotation_entity_id_legal_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "core"."legal_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales"."quotation_revision" ADD CONSTRAINT "quotation_revision_quotation_id_quotation_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "sales"."quotation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc"."document_revision" ADD CONSTRAINT "document_revision_document_id_document_id_fk" FOREIGN KEY ("document_id") REFERENCES "doc"."document"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ord"."proforma_invoice" ADD CONSTRAINT "proforma_invoice_quotation_id_quotation_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "sales"."quotation"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ord"."proforma_invoice" ADD CONSTRAINT "proforma_invoice_quote_revision_id_quotation_revision_id_fk" FOREIGN KEY ("quote_revision_id") REFERENCES "sales"."quotation_revision"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ord"."proforma_invoice" ADD CONSTRAINT "proforma_invoice_entity_id_legal_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "core"."legal_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc"."revision_pdf" ADD CONSTRAINT "revision_pdf_id_document_revision_id_fk" FOREIGN KEY ("id") REFERENCES "doc"."document_revision"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ord"."sales_order" ADD CONSTRAINT "sales_order_proforma_id_proforma_invoice_id_fk" FOREIGN KEY ("proforma_id") REFERENCES "ord"."proforma_invoice"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ord"."sales_order" ADD CONSTRAINT "sales_order_entity_id_legal_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "core"."legal_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lgx"."shipment" ADD CONSTRAINT "shipment_sales_order_id_sales_order_id_fk" FOREIGN KEY ("sales_order_id") REFERENCES "ord"."sales_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lgx"."shipment" ADD CONSTRAINT "shipment_entity_id_legal_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "core"."legal_entity"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lgx"."shipment" ADD CONSTRAINT "shipment_issue_job_id_job_run_id_fk" FOREIGN KEY ("issue_job_id") REFERENCES "core"."job_run"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc"."document" ADD CONSTRAINT "document_shipment_id_shipment_id_fk" FOREIGN KEY ("shipment_id") REFERENCES "lgx"."shipment"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doc"."document" ADD CONSTRAINT "document_entity_id_legal_entity_id_fk" FOREIGN KEY ("entity_id") REFERENCES "core"."legal_entity"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
UPDATE "core"."role"
SET "permissions" = array_append("permissions", 'sales.approve'), "updated_at" = now(), "version" = "version" + 1
WHERE "is_system" AND "key" IN ('owner', 'tenant_admin', 'sales_manager') AND NOT ('sales.approve' = ANY("permissions"));
--> statement-breakpoint
UPDATE "core"."role"
SET "permissions" = array_append("permissions", 'documents.issue'), "updated_at" = now(), "version" = "version" + 1
WHERE "is_system" AND "key" IN ('owner', 'tenant_admin', 'documentation') AND NOT ('documents.issue' = ANY("permissions"));
