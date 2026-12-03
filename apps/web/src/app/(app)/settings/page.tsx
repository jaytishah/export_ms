'use client';
import * as Tabs from '@radix-ui/react-tabs';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { MASTERS, MASTER_KINDS, PERMISSIONS } from '@jahaaz/shared';
import { api, qs } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useCan } from '@/lib/providers';
import { Badge, Button, Card, Dialog, Empty, ErrorNote, Field, Input, PageHeader, Select, Spinner } from '@/components/ui';

interface Role { id: string; key: string | null; name: string; permissions: string[]; scope: 'all' | 'own'; mfa_required: boolean; is_system: boolean }
interface Member { userId: string; email: string; name: string; lastLoginAt: string | null; invited: boolean; membershipId: string; roleIds: string[]; status: string }
interface CustomField { id: string; entity_type: string; key: string; label: string; type: string; options: string[] | null; required: boolean }

const tabCls = 'border-b-2 border-transparent px-3 py-2 text-[13px] text-muted data-[state=active]:border-accent-600 data-[state=active]:font-medium data-[state=active]:text-ink';

export default function SettingsPage() {
  const can = useCan();
  return (
    <>
      <PageHeader title="Settings" />
      <Tabs.Root defaultValue="workspace">
        <Tabs.List className="mb-3 flex gap-1 border-b border-line" aria-label="Settings sections">
          <Tabs.Trigger value="workspace" className={tabCls}>Workspace</Tabs.Trigger>
          {can('admin.users') && <Tabs.Trigger value="users" className={tabCls}>Users</Tabs.Trigger>}
          <Tabs.Trigger value="roles" className={tabCls}>Roles</Tabs.Trigger>
          {can('custom_fields.manage') && <Tabs.Trigger value="fields" className={tabCls}>Custom fields</Tabs.Trigger>}
        </Tabs.List>
        <Tabs.Content value="workspace"><Workspace /></Tabs.Content>
        <Tabs.Content value="users"><Users /></Tabs.Content>
        <Tabs.Content value="roles"><Roles /></Tabs.Content>
        <Tabs.Content value="fields"><CustomFields /></Tabs.Content>
      </Tabs.Root>
    </>
  );
}

function Workspace() {
  const qc = useQueryClient();
  const can = useCan();
  const s = useQuery({ queryKey: ['settings'], queryFn: () => api<{ name: string; version: number; settings: { modes: string[]; numberStyle: string; timezone: string; approvals?: { marginFloorPct?: string; valueLimitInr?: string } } }>('/v1/settings') });
  const save = useMutation({
    mutationFn: (b: unknown) => api('/v1/settings', { method: 'PATCH', json: b }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['settings'] }); qc.invalidateQueries({ queryKey: ['me'] }); },
  });
  if (!s.data) return <Spinner />;
  const d = s.data;
  return (
    <Card>
      <form className="grid max-w-xl gap-3" onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        save.mutate({ version: d.version, name: f.get('name'), settings: { modes: f.getAll('modes'), numberStyle: f.get('numberStyle'), timezone: f.get('timezone'), approvals: { marginFloorPct: String(f.get('marginFloorPct') ?? '').trim(), valueLimitInr: String(f.get('valueLimitInr') ?? '').trim() } } });
      }}>
        <Field label="Workspace name" htmlFor="ws-name"><Input id="ws-name" name="name" defaultValue={d.name} disabled={!can('admin.settings')} /></Field>
        <fieldset>
          <legend className="mb-1 text-xs font-medium text-muted">Trade modes you run (the menu adapts as modules land)</legend>
          <div className="flex flex-wrap gap-3">
            {['export', 'import', 'domestic', 'merchant', 'services'].map((m) => (
              <label key={m} className="flex items-center gap-1.5 text-[13px] capitalize">
                <input type="checkbox" name="modes" value={m} defaultChecked={d.settings.modes.includes(m)} className="accent-accent-600" disabled={!can('admin.settings')} /> {m}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Number format" htmlFor="ws-num">
          <Select id="ws-num" name="numberStyle" defaultValue={d.settings.numberStyle} disabled={!can('admin.settings')}>
            <option value="indian">Indian (12,34,567.00)</option>
            <option value="intl">International (1,234,567.00)</option>
          </Select>
        </Field>
        <Field label="Time zone" htmlFor="ws-tz"><Input id="ws-tz" name="timezone" defaultValue={d.settings.timezone} disabled={!can('admin.settings')} /></Field>
        <Field label="Quotation margin floor (%)" htmlFor="ws-floor" help="Quotes below it need exception approval. Leave empty for no floor.">
          <Input id="ws-floor" name="marginFloorPct" inputMode="decimal" defaultValue={d.settings.approvals?.marginFloorPct ?? ''} disabled={!can('admin.settings')} />
        </Field>
        <Field label="Quotation value limit (INR)" htmlFor="ws-limit" help="Quotes worth more need exception approval. Leave empty for no limit.">
          <Input id="ws-limit" name="valueLimitInr" inputMode="decimal" defaultValue={d.settings.approvals?.valueLimitInr ?? ''} disabled={!can('admin.settings')} />
        </Field>
        <ErrorNote error={save.error} />
        {can('admin.settings') && <div><Button type="submit" variant="primary" busy={save.isPending}>Save settings</Button></div>}
        {save.isSuccess && <p className="text-xs text-ok" role="status">Settings saved.</p>}
      </form>
    </Card>
  );
}

function Users() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<Member[]>('/v1/admin/users') });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api<Role[]>('/v1/admin/roles') });
  const invite = useMutation({
    mutationFn: (b: unknown) => api<{ inviteLink?: string }>('/v1/admin/users/invite', { method: 'POST', json: b }),
    onSuccess: (r) => { setLink(r.inviteLink ?? null); qc.invalidateQueries({ queryKey: ['users'] }); },
  });
  const update = useMutation({
    mutationFn: ({ id, ...b }: { id: string; roleIds?: string[]; status?: string }) => api(`/v1/admin/users/${id}`, { method: 'PATCH', json: b }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['users'] }),
  });
  const roleName = (id: string) => roles.data?.find((r) => r.id === id)?.name ?? '';
  return (
    <Card title="People in this workspace" actions={<Button variant="primary" size="sm" onClick={() => { setLink(null); invite.reset(); setOpen(true); }}>Invite person</Button>}>
      <ErrorNote error={update.error} />
      <table className="w-full text-[13px]">
        <thead><tr className="text-left text-xs text-muted"><th className="pb-1 font-medium">Name</th><th className="font-medium">Role</th><th className="font-medium">Last sign-in</th><th className="font-medium">Status</th></tr></thead>
        <tbody>
          {users.data?.map((u) => (
            <tr key={u.membershipId} className="border-t border-line">
              <td className="py-1.5"><div>{u.name}</div><div className="text-xs text-muted">{u.email}</div></td>
              <td>
                <Select aria-label={`Role for ${u.name}`} className="w-48" value={u.roleIds[0] ?? ''} onChange={(e) => update.mutate({ id: u.membershipId, roleIds: [e.target.value] })}>
                  {roles.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </Select>
                {u.roleIds.length > 1 && <span className="ml-1 text-xs text-muted">+{u.roleIds.slice(1).map(roleName).join(', ')}</span>}
              </td>
              <td className="text-xs text-muted">{u.invited ? <Badge tone="warn">Invited</Badge> : fmtDateTime(u.lastLoginAt)}</td>
              <td>
                <Button size="sm" variant="ghost" onClick={() => update.mutate({ id: u.membershipId, status: u.status === 'active' ? 'disabled' : 'active' })}>
                  {u.status === 'active' ? 'Disable' : 'Enable'}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Dialog open={open} onOpenChange={setOpen} title="Invite a person">
        {link ? (
          <div className="space-y-2 text-[13px]">
            <p>Invitation sent. In this local build you can also share the link directly:</p>
            <Input readOnly aria-label="Invitation link" value={link} onFocus={(e) => e.target.select()} className="font-mono text-xs" />
          </div>
        ) : (
          <form className="space-y-3" onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            invite.mutate({ name: f.get('name'), email: f.get('email'), roleIds: [f.get('role')] });
          }}>
            <Field label="Name" htmlFor="inv-name"><Input id="inv-name" name="name" required /></Field>
            <Field label="Work email" htmlFor="inv-email"><Input id="inv-email" name="email" type="email" required /></Field>
            <Field label="Role" htmlFor="inv-role">
              <Select id="inv-role" name="role" required>{roles.data?.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
            </Field>
            <ErrorNote error={invite.error} />
            <Button type="submit" variant="primary" busy={invite.isPending}>Send invitation</Button>
          </form>
        )}
      </Dialog>
    </Card>
  );
}

function Roles() {
  const qc = useQueryClient();
  const can = useCan();
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api<Role[]>('/v1/admin/roles') });
  const [sel, setSel] = useState<string | null>(null);
  const role = roles.data?.find((r) => r.id === (sel ?? roles.data?.[0]?.id));
  const save = useMutation({
    mutationFn: (r: Role) => api(`/v1/admin/roles/${r.id}`, { method: 'PATCH', json: { name: r.name, permissions: r.permissions, scope: r.scope, mfaRequired: r.mfa_required } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['roles'] }),
  });
  if (!roles.data || !role) return <Spinner />;
  const edit = can('admin.roles');
  const toggle = (p: string) => save.mutate({ ...role, permissions: role.permissions.includes(p) ? role.permissions.filter((x) => x !== p) : [...role.permissions, p] });
  return (
    <div className="grid gap-4 md:grid-cols-[220px_1fr]">
      <ul className="rounded-lg border border-line bg-white p-1">
        {roles.data.map((r) => (
          <li key={r.id}>
            <button className={`w-full rounded px-2 py-1.5 text-left text-[13px] ${r.id === role.id ? 'bg-accent-50 font-medium' : 'hover:bg-paper'}`} onClick={() => setSel(r.id)}>{r.name}</button>
          </li>
        ))}
      </ul>
      <Card title={role.name} actions={
        <div className="flex items-center gap-3 text-xs">
          <label className="flex items-center gap-1.5">Sees
            <Select className="h-7 w-28" value={role.scope} disabled={!edit} onChange={(e) => save.mutate({ ...role, scope: e.target.value as 'all' | 'own' })}>
              <option value="all">all records</option><option value="own">own buyers</option>
            </Select>
          </label>
          <label className="flex items-center gap-1.5"><input type="checkbox" className="accent-accent-600" checked={role.mfa_required} disabled={!edit} onChange={(e) => save.mutate({ ...role, mfa_required: e.target.checked })} /> Requires two-factor</label>
        </div>
      }>
        <ErrorNote error={save.error} />
        <ul className="grid gap-1.5 md:grid-cols-2">
          {PERMISSIONS.map((p) => (
            <li key={p.key}>
              <label className="flex items-start gap-2 text-[13px]">
                <input type="checkbox" className="mt-0.5 accent-accent-600" checked={role.permissions.includes(p.key)} disabled={!edit || save.isPending} onChange={() => toggle(p.key)} />
                <span>{p.label}<span className="block font-mono text-[11px] text-muted">{p.key}</span></span>
              </label>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function CustomFields() {
  const qc = useQueryClient();
  const [entity, setEntity] = useState('buyer');
  const defs = useQuery({ queryKey: ['custom-fields', entity], queryFn: () => api<CustomField[]>(`/v1/custom-fields${qs({ entity })}`) });
  const add = useMutation({
    mutationFn: (b: unknown) => api('/v1/custom-fields', { method: 'POST', json: b }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['custom-fields', entity] }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/v1/custom-fields/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['custom-fields', entity] }),
  });
  const [type, setType] = useState('text');
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Fields" actions={
        <Select aria-label="Record type" className="h-7 w-48" value={entity} onChange={(e) => setEntity(e.target.value)}>
          {MASTER_KINDS.map((k) => <option key={k} value={k}>{MASTERS[k].plural}</option>)}
        </Select>
      }>
        {!defs.data?.length ? <Empty title="No custom fields for this record type" /> : (
          <ul className="divide-y divide-line">
            {defs.data.map((d) => (
              <li key={d.id} className="flex items-center gap-2 py-2 text-[13px]">
                <span className="font-medium">{d.label}</span><span className="font-mono text-xs text-muted">{d.key}</span><Badge>{d.type}</Badge>
                {d.required && <Badge tone="warn">required</Badge>}
                <Button size="sm" variant="ghost" className="ml-auto" onClick={() => remove.mutate(d.id)}>Remove</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Add a field">
        <form className="grid gap-3" onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          add.mutate({
            entityType: entity, key: f.get('key'), label: f.get('label'), type, required: f.get('required') === 'on',
            options: type === 'select' ? String(f.get('options')).split(',').map((s) => s.trim()).filter(Boolean) : null,
          }, { onSuccess: () => (e.target as HTMLFormElement).reset() });
        }}>
          <Field label="Label" htmlFor="cf-label"><Input id="cf-label" name="label" required /></Field>
          <Field label="Key" htmlFor="cf-key" help="lower_snake_case, used in imports and the API"><Input id="cf-key" name="key" pattern="[a-z][a-z0-9_]{1,40}" className="font-mono" required /></Field>
          <Field label="Type" htmlFor="cf-type">
            <Select id="cf-type" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="text">Text</option><option value="decimal">Number</option><option value="date">Date</option><option value="bool">Yes / no</option><option value="select">Choice list</option>
            </Select>
          </Field>
          {type === 'select' && <Field label="Choices" htmlFor="cf-options" help="Separate with commas"><Input id="cf-options" name="options" required /></Field>}
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="required" className="accent-accent-600" /> Required</label>
          <ErrorNote error={add.error} />
          <div><Button type="submit" variant="primary" busy={add.isPending}>Add field</Button></div>
        </form>
      </Card>
    </div>
  );
}
