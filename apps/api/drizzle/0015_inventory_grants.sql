-- Inventory permissions for existing roles, matching the role templates.
UPDATE "core"."role" SET "permissions" = (SELECT array_agg(DISTINCT p) FROM unnest("permissions" || ARRAY['inventory.read', 'inventory.write']) p),
  "version" = "version" + 1, "updated_at" = now()
WHERE "key" IN ('owner', 'tenant_admin', 'warehouse');
--> statement-breakpoint
UPDATE "core"."role" SET "permissions" = (SELECT array_agg(DISTINCT p) FROM unnest("permissions" || ARRAY['inventory.read']) p),
  "version" = "version" + 1, "updated_at" = now()
WHERE "key" IN ('purchase', 'production');
