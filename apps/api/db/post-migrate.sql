-- Runs after every migration. Idempotent. Applies tenant isolation (RLS), audit triggers and grants
-- to EVERY table that has a tenant_id column, so a new table cannot ship unprotected
-- (the isolation catalogue test also fails if one slips through).

create or replace function core.current_tenant() returns uuid
  language sql stable as $$ select nullif(current_setting('app.tenant_id', true), '')::uuid $$;
create or replace function core.current_user_id() returns uuid
  language sql stable as $$ select nullif(current_setting('app.user_id', true), '')::uuid $$;

-- Generic audit trigger (brief rule 9). SECURITY DEFINER so the app role needs no INSERT on audit_log.
create or replace function core.audit_row() returns trigger
  language plpgsql security definer set search_path = core, pg_temp as $$
declare
  j_old jsonb := case when TG_OP <> 'INSERT' then to_jsonb(OLD) end;
  j_new jsonb := case when TG_OP <> 'DELETE' then to_jsonb(NEW) end;
  t uuid;
begin
  if TG_TABLE_NAME = 'tenant' then
    t := coalesce(j_new->>'id', j_old->>'id')::uuid;
  else
    t := coalesce(j_new->>'tenant_id', j_old->>'tenant_id')::uuid;
  end if;
  if t is null then return null; end if; -- platform (global) rows are seeded content, not tenant history
  if TG_OP = 'UPDATE' and (j_old - 'updated_at' - 'updated_by' - 'version') = (j_new - 'updated_at' - 'updated_by' - 'version') then
    return null;
  end if;
  insert into core.audit_log(tenant_id, actor_type, actor_id, entity, entity_id, action, before, after, request_id)
  values (
    t,
    coalesce(nullif(current_setting('app.actor_type', true), ''), 'system'),
    nullif(current_setting('app.actor_id', true), '')::uuid,
    TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME,
    coalesce(j_new->>'id', j_old->>'id')::uuid,
    lower(TG_OP), j_old, j_new,
    nullif(current_setting('app.request_id', true), '')
  );
  return null;
end $$;

create or replace function core.reject_change() returns trigger
  language plpgsql as $$
begin
  raise exception '%.% is append-only', TG_TABLE_SCHEMA, TG_TABLE_NAME using errcode = '42501';
end $$;

drop trigger if exists audit_log_immutable on core.audit_log;
create trigger audit_log_immutable before update or delete on core.audit_log
  for each row execute function core.reject_change();

-- Tenant RLS + audit trigger on every table with tenant_id.
do $$
declare
  r record;
  no_audit text[] := array['audit_log', 'outbox_event', 'processed_event', 'background_job', 'dead_letter', 'job_run',
                           'notification', 'import_row', 'clock_event', 'search_doc', 'revision_pdf'];
  custom_policy text[] := array['membership', 'audit_log', 'search_doc'];
begin
  for r in
    select c.table_schema, c.table_name, c.is_nullable
    from information_schema.columns c
    join information_schema.tables t
      on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
    where c.table_schema in ('core', 'mdm', 'sales', 'ord', 'lgx', 'doc', 'inv', 'mfg') and c.column_name = 'tenant_id'
  loop
    execute format('alter table %I.%I enable row level security', r.table_schema, r.table_name);
    execute format('alter table %I.%I force row level security', r.table_schema, r.table_name);
    if not r.table_name = any(custom_policy) then
      execute format('drop policy if exists tenant_rw on %I.%I', r.table_schema, r.table_name);
      execute format('drop policy if exists global_read on %I.%I', r.table_schema, r.table_name);
      execute format(
        'create policy tenant_rw on %I.%I using (tenant_id = core.current_tenant()) with check (tenant_id = core.current_tenant())',
        r.table_schema, r.table_name);
      if r.is_nullable = 'YES' then
        execute format('create policy global_read on %I.%I for select using (tenant_id is null)', r.table_schema, r.table_name);
      end if;
    end if;
    execute format('drop trigger if exists audit_row on %I.%I', r.table_schema, r.table_name);
    if not r.table_name = any(no_audit) then
      execute format(
        'create trigger audit_row after insert or update or delete on %I.%I for each row execute function core.audit_row()',
        r.table_schema, r.table_name);
    end if;
  end loop;
end $$;

-- Identity tables have custom policies.
alter table core.membership enable row level security;
alter table core.membership force row level security;
drop policy if exists member_rw on core.membership;
create policy member_rw on core.membership
  using (tenant_id = core.current_tenant() or user_id = core.current_user_id())
  with check (tenant_id = core.current_tenant());

alter table core.tenant enable row level security;
alter table core.tenant force row level security;
drop policy if exists tenant_self on core.tenant;
create policy tenant_self on core.tenant
  using (id = core.current_tenant() or id in (select tenant_id from core.membership where user_id = core.current_user_id()));
drop trigger if exists audit_row on core.tenant;
create trigger audit_row after insert or update or delete on core.tenant for each row execute function core.audit_row();

alter table core."user" enable row level security;
alter table core."user" force row level security;
drop policy if exists user_read on core."user";
create policy user_read on core."user" for select
  using (id = core.current_user_id() or id in (select user_id from core.membership where tenant_id = core.current_tenant()));

drop policy if exists audit_read on core.audit_log;
create policy audit_read on core.audit_log for select using (tenant_id = core.current_tenant());

drop policy if exists search_rw on core.search_doc;
drop policy if exists search_global on core.search_doc;
create policy search_rw on core.search_doc
  using (tenant_id = core.current_tenant()) with check (tenant_id = core.current_tenant());
create policy search_global on core.search_doc for select using (tenant_id is null);

create index if not exists search_doc_title_trgm on core.search_doc using gin (title gin_trgm_ops);

drop trigger if exists quotation_revision_immutable on sales.quotation_revision;
create trigger quotation_revision_immutable before update or delete on sales.quotation_revision
  for each row execute function core.reject_change();
drop trigger if exists document_revision_immutable on doc.document_revision;
create trigger document_revision_immutable before update or delete on doc.document_revision
  for each row execute function core.reject_change();
drop trigger if exists revision_pdf_immutable on doc.revision_pdf;
create trigger revision_pdf_immutable before update or delete on doc.revision_pdf
  for each row execute function core.reject_change();

-- Grants for the app role (no BYPASSRLS).
grant usage on schema core, mdm, sales, ord, lgx, doc, inv, mfg to jahaaz_app;
grant select, insert, update, delete on all tables in schema core, mdm, sales, ord, lgx, doc, inv, mfg to jahaaz_app;
grant usage, select on all sequences in schema core, mdm, sales, ord, lgx, doc, inv, mfg to jahaaz_app;
grant execute on all functions in schema core to jahaaz_app;
revoke all on core.session, core.mfa_factor from jahaaz_app;
revoke insert, update, delete on core.audit_log from jahaaz_app;
revoke insert, delete on core.tenant, core."user" from jahaaz_app;
revoke update on core."user" from jahaaz_app;
revoke update on core.tenant from jahaaz_app;
grant update (name, settings, updated_at, updated_by, version) on core.tenant to jahaaz_app;

-- Stock ledger is insert-only (BR-13/14): corrections are new entries.
drop trigger if exists stock_entry_immutable on inv.stock_entry;
create trigger stock_entry_immutable before update or delete on inv.stock_entry
  for each row execute function core.reject_change();
