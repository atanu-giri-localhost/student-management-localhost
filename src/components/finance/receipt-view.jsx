'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatDisplayDate } from '@/lib/dates/format';
import { formatINR } from '@/lib/money/format';
import { cn } from '@/lib/utils';

const RECEIPT_PRINT_CSS = `
@media print {
  body * {
    visibility: hidden !important;
  }
  #sms-printable-receipt,
  #sms-printable-receipt * {
    visibility: visible !important;
  }
  #sms-printable-receipt {
    position: fixed !important;
    inset: 0 !important;
    width: 100% !important;
    max-width: none !important;
    margin: 0 !important;
    padding: 24px !important;
    border: none !important;
    background: #ffffff !important;
    color: #0f172a !important;
    box-shadow: none !important;
  }
}
`;

function receiptStatusVariant(status) {
  if (status === 'ISSUED' || status === 'POSTED') return 'success';
  if (status === 'VOIDED') return 'danger';
  return 'default';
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
  className,
}) {
  if (!receipt) {
    return (
      <div className="rounded-xl border border-fk-border bg-fk-surface p-6 text-center text-sm text-fk-muted   ">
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
  const resolvedStudentName =
    studentName ||
    receipt.studentName ||
    (receipt.studentId ? `Student (${receipt.studentId.slice(0, 8)}…)` : 'Student');
  const resolvedAdm = admissionNumber || receipt.admissionNumber || null;
  const resolvedRef = transactionReference ?? receipt.transactionReference ?? null;
  const allocations = Array.isArray(propAllocations)
    ? propAllocations
    : Array.isArray(receipt.allocations)
      ? receipt.allocations
      : [];

  return (
    <div id="sms-printable-receipt">
      <style>{RECEIPT_PRINT_CSS}</style>
      <Card className={cn('print:border-fk-border print:bg-fk-surface print:text-fk-ink', className)}>
        <CardHeader className="border-b border-fk-border  print:border-fk-border">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-fk-blue  print:text-fk-ink">
                {instituteName} · Fee Receipt
              </p>
              <CardTitle className="mt-1 font-mono text-lg">
                {receipt.receiptNumber || 'Receipt'}
              </CardTitle>
              <p className="mt-1 text-sm text-fk-muted  print:text-fk-ink">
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
        </CardHeader>
        <CardContent className="space-y-4 pt-4">
          <div className="flex items-center justify-between rounded-lg border border-fk-border bg-fk-canvas px-4 py-3   print:border-fk-border print:bg-fk-canvas">
            <span className="text-sm font-medium text-fk-muted  print:text-fk-ink">
              Amount Paid
            </span>
            <span className="text-xl font-bold text-fk-ink  print:text-fk-ink">
              {formatINR(amountPaise)}
            </span>
          </div>

          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-fk-muted ">
                Payment Method
              </p>
              <p className="mt-0.5 font-medium text-fk-ink  print:text-fk-ink">
                {receipt.paymentMethod ? receipt.paymentMethod.replace(/_/g, ' ') : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-fk-muted ">
                Transaction Reference
              </p>
              <p className="mt-0.5 font-mono text-xs text-fk-ink  print:text-fk-ink">
                {resolvedRef || '—'}
              </p>
            </div>
            {receipt.paymentStatus ? (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-fk-muted ">
                  Payment Status
                </p>
                <p className="mt-0.5 text-fk-ink  print:text-fk-ink">
                  {receipt.paymentStatus}
                </p>
              </div>
            ) : null}
            {status === 'VOIDED' && receipt.voidedAt ? (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-fk-danger ">
                  Voided At
                </p>
                <p className="mt-0.5 font-mono text-xs text-fk-danger ">
                  {receipt.voidedAt.slice(0, 10)}
                </p>
              </div>
            ) : null}
          </div>

          {allocations.length > 0 ? (
            <div className="w-full overflow-x-auto rounded-lg border border-fk-border  print:border-fk-border">
              <table className="w-full min-w-full border-collapse text-left text-sm">
                <thead className="border-b border-fk-border bg-fk-canvas text-xs font-semibold text-fk-muted    print:bg-fk-canvas print:text-fk-ink">
                  <tr>
                    <th className="px-3 py-2">Invoice</th>
                    <th className="px-3 py-2 text-right">Allocated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-fk-border  print:divide-fk-border">
                  {allocations.map((a, idx) => (
                    <tr key={a.id || a.invoiceId || a.invoiceNumber || idx}>
                      <td className="px-3 py-2 font-mono text-xs text-fk-ink  print:text-fk-ink">
                        {a.invoiceNumber || a.invoiceId || '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-medium text-fk-ink  print:text-fk-ink">
                        {formatINR(a.allocatedAmountPaise || 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-fk-muted ">
              No invoice allocations linked to this receipt yet.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
