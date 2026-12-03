'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Badge, Card, PageHeader } from '@/components/ui';
import { api } from '@/lib/api';

type Status = 'live' | 'files' | 'off';
const STATUS: Record<Status, { label: string; tone: 'ok' | 'accent' | 'neutral' }> = {
  live: { label: 'Working', tone: 'ok' }, files: { label: 'File exchange', tone: 'accent' }, off: { label: 'Not connected', tone: 'neutral' },
};

interface Connector { name: string; does: string; today: string; status: Status; href?: string }

const GROUPS: { title: string; items: Connector[] }[] = [
  { title: 'Government and customs', items: [
    { name: 'GST e-invoice (IRP)', does: 'IRN and signed QR on export and domestic invoices', today: 'Invoices carry the data; generate the IRN on the IRP portal and record it.', status: 'off' },
    { name: 'E-way bill', does: 'Generate, extend and cancel e-way bills for factory-to-port moves', today: 'Prepare from the packing list; file on the e-way bill portal.', status: 'off' },
    { name: 'ICEGATE', does: 'Shipping bill, LEO, EGM and RoDTEP/drawback scrolls', today: 'Record LEO and departure as shipment milestones; estimate incentives on Finance.', status: 'files', href: '/shipments' },
    { name: 'DGFT', does: 'IEC, RCMC, authorisations and self-certified e-BRC', today: 'Licence expiries and the IEC annual update are tracked with deadline clocks.', status: 'files', href: '/masters/exporter_licence' },
  ] },
  { title: 'Banking and payments', items: [
    { name: 'Bank statements', does: 'Import credits and match UTR/SWIFT to buyer payments', today: 'Record payments and allocate them to shipments on Finance.', status: 'files', href: '/finance' },
    { name: 'EDPMS and eBRC', does: 'Realisation status from the AD bank', today: 'Each shipment gets FEMA realisation and Reg 13 deadline clocks.', status: 'files', href: '/finance' },
  ] },
  { title: 'Communication', items: [
    { name: 'Email (SMTP)', does: 'Invitations, alerts and documents by email', today: 'Sends through SMTP when configured; otherwise saved as .eml files on the server.', status: 'live' },
    { name: 'WhatsApp Business', does: 'Template messages, opt-in and delivery status', today: 'Prepare audiences and templates on Campaigns.', status: 'off', href: '/campaigns' },
    { name: 'Gmail and Microsoft 365', does: 'Shared buyer inbox and thread sync', today: 'Not available yet.', status: 'off' },
  ] },
  { title: 'Data in and out', items: [
    { name: 'CSV and Excel import', does: 'Buyers, products, contacts and other masters with mapping and rollback', today: 'Available now.', status: 'live', href: '/imports' },
    { name: 'PDF documents', does: 'Quotation, pro forma, commercial invoice, packing list and purchase orders', today: 'Available now.', status: 'live', href: '/documents' },
    { name: 'Partner and CHA access', does: 'Scoped logins for forwarders, CHAs and buyers', today: 'Invite users with limited roles in Settings.', status: 'files', href: '/settings' },
  ] },
];

function Row({ c }: { c: Connector }) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="text-[13px] font-medium">{c.name}</span>
        <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge>
      </div>
      <p className="mt-0.5 text-xs text-muted">{c.does}</p>
      <p className="mt-1 text-xs">{c.today}</p>
    </>
  );
  return c.href ? <Link href={c.href} className="block rounded-md border border-line p-3 hover:bg-paper">{body}</Link> : <div className="rounded-md border border-line p-3">{body}</div>;
}

export default function IntegrationsPage() {
  const ai = useQuery({ queryKey: ['ai-status'], queryFn: () => api<{ enabled: boolean; model: string }>('/v1/ai/status'), retry: false });
  const groups = [...GROUPS, { title: 'Intelligence', items: [{
    name: 'Claude (Anthropic)', does: 'AI drafting, document reading and documentation answers, with a person approving every use',
    today: ai.data?.enabled ? `Connected (${ai.data.model}).` : 'Set ANTHROPIC_API_KEY on the API server to connect.', status: (ai.data?.enabled ? 'live' : 'off') as Status, href: '/assistant',
  }] }];
  return (
    <div className="space-y-4">
      <PageHeader title="Integrations"><p className="mt-0.5 text-[13px] text-muted">How Jahaaz connects to portals, banks and channels, and what to do where a live connection is not available yet.</p></PageHeader>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {groups.map((g) => (
          <Card key={g.title} title={g.title}>
            <div className="space-y-2">{g.items.map((c) => <Row key={c.name} c={c} />)}</div>
          </Card>
        ))}
      </div>
    </div>
  );
}
