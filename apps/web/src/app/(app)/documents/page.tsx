'use client';

import Link from 'next/link';
import { EXPORT_DOCUMENT_LABELS, type DocumentListRow } from '@jahaaz/shared';
import { Register } from '@/components/register';
import { Badge } from '@/components/ui';
import { fmtDateTime } from '@/lib/format';

export default function DocumentsPage() {
  return (
    <Register<DocumentListRow>
      title="Document vault" endpoint="/v1/sales/documents" searchLabel="Search documents" placeholder="Search document, order, shipment or buyer"
      intro="Every issued export document revision, filed by shipment. Issued revisions never change; out-of-date ones are kept for the record."
      empty="No documents issued yet" rowKey={(row) => row.revisionId}
      emptyHint={<>Commercial invoices and packing lists are issued from a sales order once packing is recorded. See <Link className="font-medium text-accent-700 hover:underline" href="/sales/orders">Sales orders</Link>.</>}
      columns={[
        { header: 'Document', cell: (row) => (
          <>
            <a className="ref font-medium text-accent-700 hover:underline" href={`/api/v1/sales/enquiries/${row.enquiryId}/trade/documents/${row.revisionId}/pdf`}
              aria-label={`Download ${EXPORT_DOCUMENT_LABELS[row.kind].toLowerCase()} ${row.number} revision ${row.revision}`}>{row.number}</a>
            <p className="text-xs text-muted">{EXPORT_DOCUMENT_LABELS[row.kind]} · revision {row.revision}</p>
          </>
        ) },
        { header: 'Shipment', cell: (row) => (
          <Link className="hover:underline" href={`/sales/enquiries/${row.enquiryId}`}>{row.shipmentNumber}<span className="block text-xs text-muted">{row.orderNumber}</span></Link>
        ) },
        { header: 'Buyer', cell: (row) => row.buyerName },
        { header: 'Status', cell: (row) => !row.latest ? <Badge>Superseded</Badge> : row.current ? <Badge tone="ok">Current</Badge> : <Badge tone="warn">Out of date</Badge> },
        { header: 'Issued', cell: (row) => fmtDateTime(row.issuedAt) },
      ]}
    />
  );
}
