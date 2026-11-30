-- New permission sales.approve_exception (quotation approval rules, 8.3.2).
-- Owner and tenant admin roles carry every permission, so existing ones get it too; other roles stay as configured.
UPDATE "core"."role"
SET "permissions" = array_append("permissions", 'sales.approve_exception'), "version" = "version" + 1, "updated_at" = now()
WHERE "key" IN ('owner', 'tenant_admin') AND NOT ('sales.approve_exception' = ANY ("permissions"));
