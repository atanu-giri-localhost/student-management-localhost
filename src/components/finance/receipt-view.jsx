'use client';

import { formatEnumLabel, RECEIPT_STATUS_VARIANTS } from '@/components/finance/finance-helpers';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatDisplayDate } from '@/lib/dates/format';
import { formatINR } from '@/lib/money/format';
import { cn } from '@/lib/utils';

const RECEIPT_PRINT_CSS = `
@media print {
  html,
  body {
    height: auto !important;
    overflow: visible !important;
    background: #ffffff !important;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body * {
    visibility: hidden !important;
  }
  div:has(> [role="dialog"] #sms-printable-receipt),
  [role="dialog"]:has(#sms-printable-receipt) {
    position: static !important;
    inset: auto !important;
    width: auto !important;
    max-width: none !important;
    max-height: none !important;
    height: auto !important;
    overflow: visible !important;
    padding: 0 !important;
    margin: 0 !important;
    border: none !important;
    background: transparent !important;
    box-shadow: none !important;
    transform: none !important;
  }
  #sms-printable-receipt,
  #sms-printable-receipt * {
    visibility: visible !important;
  }
  #sms-printable-receipt {
    position: absolute !important;
    left: 0 !important;
    top: 0 !important;
    width: 100% !important;
    max-width: none !important;
    height: auto !important;
    overflow: visible !important;
    margin: 0 !important;
    padding: 24px !important;
    border: none !important;
    background: #ffffff !important;
    color: #0f2547 !important;
    box-shadow: none !important;
    z-index: 99999 !important;
  }
}
`;

function receiptStatusVariant(status) {
  return RECEIPT_STATUS_VARIANTS[status] ?? 'default';
}

/**
 * Printable fee receipt aligned with `GET /api/v1/finance/receipts/[id]`.
 *
 * @param {{
 *   receipt: {
 *     id?: string,
 *     receiptNumber?: string,
 *     paymentId?: string,
 *     studentId?: string,
 *     studentName?: string,
 *     admissionNumber?: string,
 *     status?: string,
 *     paymentStatus?: string,
 *     paymentMethod?: string,
 *     transactionReference?: string | null,
 *     issuedDate?: string,
 *     issuedAt?: string,
 *     voidedAt?: string | null,
 *     amountPaidPaise?: number,
 *     amountPaise?: number,
 *     allocations?: { invoiceId?: string, invoiceNumber?: string, allocatedAmountPaise?: number }[],
 *   } | null,
 *   studentName?: string,
 *   admissionNumber?: string,
 *   transactionReference?: string | null,
 *   allocations?: { invoiceId?: string, invoiceNumber?: string, allocatedAmountPaise?: number }[],
 *   instituteName?: string,
 *   variant?: 'card' | 'plain',
 *   className?: string,
 * }} props
 */
export function ReceiptView({
  receipt,
  studentName,
  admissionNumber,
  transactionReference,
  allocations: propAllocations,
  instituteName = 'Shri Ramkrishna Bhaban',
  variant = 'card',
  className,
}) {
  if (!receipt) {
    return (
      <div className="rounded-xl border border-fk-border bg-fk-surface p-6 text-center text-sm text-fk-muted">
        No receipt available.
      </div>
    );
  }

  const status = receipt.status || 'ISSUED';
  const issuedDate = receipt.issuedDate || (receipt.issuedAt ? receipt.issuedAt.slice(0, 10) : '');
  const amountPaise =
    typeof receipt.amountPaidPaise === 'number'
      ? receipt.amountPaidPaise
      : typeof receipt.amountPaise === 'number'
        ? receipt.amountPaise
        : 0;
  const resolvedStudentName = studentName || receipt.studentName || '—';
  const resolvedAdm = admissionNumber || receipt.admissionNumber || null;
  const resolvedRef = transactionReference ?? receipt.transactionReference ?? null;
  const allocations = Array.isArray(propAllocations)
    ? propAllocations
    : Array.isArray(receipt.allocations)
      ? receipt.allocations
      : [];

  const headerInner = (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-fk-blue print:text-fk-ink">
          <span className="font-serif text-sm normal-case tracking-normal">{instituteName}</span> · Fee Receipt
        </p>
        <h3 className="mt-1 font-mono text-lg font-semibold tracking-tight text-fk-ink">
          {receipt.receiptNumber || 'Receipt'}
        </h3>
        <p className="mt-1 text-sm text-fk-muted print:text-fk-ink">
          {resolvedStudentName}
          {resolvedAdm ? ` (${resolvedAdm})` : ''}
          {issuedDate ? ` · Issued ${formatDisplayDate(issuedDate)}` : ''}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Badge variant={receiptStatusVariant(status)}>{status}</Badge>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => window.print()}
          className="print:hidden"
        >
          Print Receipt
        </Button>
      </div>
    </div>
  );

  const bodyInner = (
    <>
      <div className="flex items-center justify-between rounded-lg border border-fk-border bg-fk-canvas px-4 py-3 print:border-fk-border print:bg-fk-canvas">
        <span className="text-sm font-medium text-fk-muted print:text-fk-ink">
          Amount Paid
        </span>
        <span className="text-xl font-bold text-fk-ink tabular-nums print:text-fk-ink">
          {formatINR(amountPaise)}
        </span>
      </div>

      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-fk-muted">
            Payment Method
          </p>
          <p className="mt-0.5 font-medium text-fk-ink print:text-fk-ink">
            {formatEnumLabel(receipt.paymentMethod)}
          </p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-fk-muted">
            Transaction Reference
          </p>
          <p className="mt-0.5 font-mono text-xs text-fk-ink print:text-fk-ink">
            {resolvedRef || '—'}
          </p>
        </div>
        {receipt.paymentStatus ? (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-fk-muted">
              Payment Status
            </p>
            <p className="mt-0.5 text-fk-ink print:text-fk-ink">
              {receipt.paymentStatus}
            </p>
          </div>
        ) : null}
        {status === 'VOIDED' && receipt.voidedAt ? (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-fk-danger">
              Voided At
            </p>
            <p className="mt-0.5 font-mono text-xs text-fk-danger">
              {receipt.voidedAt.slice(0, 10)}
            </p>
          </div>
        ) : null}
      </div>

      {allocations.length > 0 ? (
        <div className="overflow-hidden rounded-lg border border-fk-border print:border-fk-border">
          <Table variant="plain" className="text-sm">
            <TableHeader className="print:bg-fk-canvas print:text-fk-ink">
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-3 py-2">Invoice</TableHead>
                <TableHead className="px-3 py-2 text-right tabular-nums">Allocated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="print:divide-fk-border">
              {allocations.map((a, idx) => (
                <TableRow
                  key={a.id || a.invoiceId || a.invoiceNumber || idx}
                  className="hover:bg-transparent"
                >
                  <TableCell className="px-3 py-2 font-mono text-xs text-fk-ink print:text-fk-ink">
                    {a.invoiceNumber || '—'}
                  </TableCell>
                  <TableCell className="px-3 py-2 text-right font-medium text-fk-ink tabular-nums print:text-fk-ink">
                    {formatINR(a.allocatedAmountPaise || 0)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <p className="text-xs text-fk-muted">
          No invoice allocations linked to this receipt yet.
        </p>
      )}
    </>
  );

  return (
    <div id="sms-printable-receipt">
      <style>{RECEIPT_PRINT_CSS}</style>
      {variant === 'plain' ? (
        <div className={cn('space-y-4 print:bg-fk-surface print:text-fk-ink', className)}>
          <div className="border-b border-fk-border pb-4 print:border-fk-border">
            {headerInner}
          </div>
          <div className="space-y-4">{bodyInner}</div>
        </div>
      ) : (
        <Card className={cn('print:border-fk-border print:bg-fk-surface print:text-fk-ink', className)}>
          <CardHeader className="border-b border-fk-border print:border-fk-border">
            {headerInner}
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            {bodyInner}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
