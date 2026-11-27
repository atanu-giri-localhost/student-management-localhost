'use client';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { formatINR } from '@/lib/money/format';

/**
 * Presentational fee receipt for a posted payment.
 *
 * @param {{
 *   receipt: {
 *     receiptNumber?: string,
 *     studentName?: string,
 *     status?: string,
 *     issuedAt?: string,
 *     amountPaise?: number,
 *     allocations?: { invoiceNumber?: string, allocatedAmountPaise?: number }[],
 *   },
 *   className?: string,
 * }} props
 */
export function ReceiptView({ receipt, className }) {
  if (!receipt) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
        No receipt available.
      </div>
    );
  }

  const allocations = Array.isArray(receipt.allocations) ? receipt.allocations : [];
  const statusVariant = receipt.status === 'VOIDED' ? 'danger' : receipt.status === 'POSTED' ? 'success' : 'default';

  return (
    <Card className={cn(className)}>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div>
            <CardTitle>Receipt {receipt.receiptNumber || ''}</CardTitle>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {receipt.studentName || 'Student'}
              {receipt.issuedAt ? ` · ${receipt.issuedAt.slice(0, 10)}` : ''}
            </p>
          </div>
          <Badge variant={statusVariant}>{receipt.status || 'POSTED'}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700">
          <span className="text-sm text-slate-600 dark:text-slate-400">Amount Paid</span>
          <span className="text-lg font-semibold text-slate-900 dark:text-slate-100">{formatINR(receipt.amountPaise || 0)}</span>
        </div>

        {allocations.length > 0 ? (
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-full border-collapse text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2">Invoice</th>
                  <th className="px-3 py-2">Allocated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {allocations.map((a, idx) => (
                  <tr key={a.invoiceNumber || idx}>
                    <td className="px-3 py-2 font-mono text-xs text-slate-600 dark:text-slate-400">{a.invoiceNumber || '—'}</td>
                    <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{formatINR(a.allocatedAmountPaise || 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}