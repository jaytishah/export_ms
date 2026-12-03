'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { TradeWorkspace } from '@jahaaz/shared';
import { Button, ErrorNote, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useMe } from '@/lib/providers';
import { CommercialLines } from '../../commercial-lines';

export default function SalesPrintPage() {
  const { id, kind } = useParams<{ id: string; kind: string }>();
  const { data: me } = useMe();
  const isProforma = kind === 'proforma';
  const isSupported = kind === 'quotation' || isProforma;
  const enquiryHref = `/sales/enquiries/${id}`;
  const query = useQuery({
    queryKey: ['trade-print', me?.tenant?.id, id],
    queryFn: () => api<TradeWorkspace>(`/v1/sales/enquiries/${id}/trade`),
    enabled: !!me?.tenant && isSupported,
    staleTime: 0,
  });
  const quote = query.data?.quote;
  const proforma = query.data?.proforma;
  const printable = quote && quote.status !== 'draft' && (!isProforma || !!proforma);
  const title = isProforma ? 'Pro forma invoice' : 'Quotation';
  const back = <Link href={enquiryHref} className="text-[13px] font-medium text-accent-700 hover:underline">Back to enquiry</Link>;

  if (!isSupported) return <div className="space-y-2">{back}<ErrorNote error={new Error('This print view is unavailable.')} /></div>;
  if (query.isPending || query.isFetching) return <Spinner label="Preparing print view" />;
  if (query.error) return <div className="space-y-2">{back}<ErrorNote error={query.error} /></div>;
  if (!printable) return <div className="space-y-2">{back}<ErrorNote error={new Error(isProforma ? 'Create the pro forma invoice before printing.' : 'Approve the quotation before printing.')} /></div>;

  const snapshot = quote.snapshot;
  const number = isProforma ? proforma!.number : quote.number;
  const date = isProforma ? proforma!.createdAt : quote.history.find((revision) => revision.revision === quote.revision)?.createdAt;

  return (
    <div className="mx-auto max-w-4xl trade-print">
      <style>{`
        @media print {
          @page { size: A4; margin: 14mm; }
          html, body { background: white; }
          nav[aria-label="Main"], header:has(+ main#main) { display: none; }
          div:has(> main#main), div:has(> nav[aria-label="Main"]) { display: block; min-height: 0; }
          main#main { padding: 0; max-width: none; }
        }
      `}</style>
      <div className="mb-3 flex items-center justify-between gap-3 print:hidden">
        {back}
        <Button type="button" variant="primary" onClick={() => window.print()}>Print or save PDF</Button>
      </div>
      <article className="space-y-5 rounded-lg border border-line bg-white p-4 sm:p-8 print:rounded-none print:border-0 print:p-0">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            <p className="mt-1 font-mono text-sm">{number}</p>
          </div>
          <div className="text-sm text-muted sm:text-right">
            {date && <p>{fmtDate(date)}</p>}
            <p>{isProforma ? `Quote ${quote.number} · Revision ${quote.revision}` : `Revision ${quote.revision}`}</p>
          </div>
        </div>
        <div className="grid gap-5 sm:grid-cols-2 print:grid-cols-2">
          <div className="print:break-inside-avoid">
            <h2 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Exporter</h2>
            <p className="font-medium">{snapshot.exporter.name}</p>
            <p className="whitespace-pre-wrap">{snapshot.exporter.address}</p>
            {snapshot.exporter.iec && <p>IEC {snapshot.exporter.iec}</p>}
          </div>
          <div className="print:break-inside-avoid">
            <h2 className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Buyer</h2>
            <p className="font-medium">{snapshot.buyer.name}</p>
            <p className="whitespace-pre-wrap">{snapshot.buyer.address}</p>
            <p>{snapshot.buyer.country}</p>
          </div>
        </div>
        <dl className="grid gap-3 border-y border-line py-3 sm:grid-cols-3 print:grid-cols-3 print:break-inside-avoid">
          <div><dt className="text-xs text-muted">Incoterm</dt><dd>{snapshot.incoterm.code} · {snapshot.namedPlace}</dd></div>
          <div><dt className="text-xs text-muted">Payment terms</dt><dd>{snapshot.paymentTerms}</dd></div>
          {!isProforma && <div><dt className="text-xs text-muted">Valid until</dt><dd>{fmtDate(snapshot.validUntil)}</dd></div>}
        </dl>
        <CommercialLines snapshot={snapshot} totalLabel="Total" />
      </article>
    </div>
  );
}
