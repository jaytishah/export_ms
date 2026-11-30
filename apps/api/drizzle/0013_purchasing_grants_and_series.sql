-- Purchasing permissions for existing roles, matching the role templates (owner/admin get everything).
UPDATE "core"."role" SET "permissions" = (SELECT array_agg(DISTINCT p) FROM unnest("permissions" || ARRAY['purchase.read', 'purchase.write', 'purchase.approve']) p),
  "version" = "version" + 1, "updated_at" = now()
WHERE "key" IN ('owner', 'tenant_admin');
--> statement-breakpoint
UPDATE "core"."role" SET "permissions" = (SELECT array_agg(DISTINCT p) FROM unnest("permissions" || ARRAY['purchase.read', 'purchase.write']) p),
  "version" = "version" + 1, "updated_at" = now()
WHERE "key" = 'purchase';
--> statement-breakpoint
UPDATE "core"."role" SET "permissions" = (SELECT array_agg(DISTINCT p) FROM unnest("permissions" || ARRAY['purchase.read']) p),
  "version" = "version" + 1, "updated_at" = now()
WHERE "key" IN ('sales_manager', 'accounts', 'auditor');
--> statement-breakpoint
UPDATE "core"."role" SET "permissions" = (SELECT array_agg(DISTINCT p) FROM unnest("permissions" || ARRAY['partners.read', 'purchase.read']) p),
  "version" = "version" + 1, "updated_at" = now()
WHERE "key" = 'warehouse';
--> statement-breakpoint
-- Number series for purchase orders and goods receipts, FY 2026-27, for every existing legal entity.
INSERT INTO "core"."number_series" ("id", "tenant_id", "legal_entity_id", "doc_type", "fy", "prefix", "padding", "next_value")
SELECT gen_random_uuid(), e.tenant_id, e.id, d.doc_type, '2026-27', d.prefix, 3, 1
FROM "core"."legal_entity" e
CROSS JOIN (VALUES ('purchase_order', 'PO/26-27/'), ('grn', 'GRN/26-27/')) AS d(doc_type, prefix)
WHERE NOT EXISTS (SELECT 1 FROM "core"."number_series" n WHERE n.legal_entity_id = e.id AND n.doc_type = d.doc_type AND n.fy = '2026-27');
