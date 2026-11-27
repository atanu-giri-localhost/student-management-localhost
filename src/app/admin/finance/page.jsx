'use client';

import { useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { EmptyState } from '@/components/data-display/empty-state';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { StatCard } from '@/components/data-display/stat-card';
import { PortalShell } from '@/components/layout/portal-shell';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useSession } from '@/lib/auth/use-session';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { ListControls } from '@/components/layout/list-controls';
import { formatINR } from '@/lib/money/format';
import { hasAnyRole } from '@/lib/portals';

function invoiceVariant(status) {
  if (status === 'PAID') return 'success';
  if (status === 'DUE') return 'warning';
  if (status === 'OVERDUE') return 'danger';
  return 'default';
}

export default function AdminFinancePage() {
  const { sessionData, loading: sessionLoading, errorMsg: sessionError, switchingPortal, handleRetry, handleLogout, switchPortal } = useSession({ portalKey: 'admin' });
  const isAuthorized = hasAnyRole(sessionData, ['SUPER_ADMIN', 'COACHING_ADMIN']);
  const [invoiceFilter, setInvoiceFilter] = useState({ status: '' });
  const [paymentFilter, setPaymentFilter] = useState({ status: '' });
  const invoices = usePaginatedList(isAuthorized ? '/api/v1/finance/invoices' : null, { pageSize: 25, filters: invoiceFilter });
  const payments = usePaginatedList(isAuthorized ? '/api/v1/finance/payments' : null, { pageSize: 25, filters: paymentFilter });
  const [reverseTarget, setReverseTarget] = useState(null);
  const [reverseReason, setReverseReason] = useState('');
  const { submit: submitReversal, loading: reversing, errorMsg: reverseError } = useApiSubmit('POST');

  async function handleReverse() {
    if (!reverseTarget) return;
    try {
      await submitReversal('/api/v1/finance/reversals', {
        paymentId: reverseTarget.id,
        reason: reverseReason.trim(),
        idempotencyKey: crypto.randomUUID(),
      });
      setReverseTarget(null);
      setReverseReason('');
      payments.reload();
    } catch {
      /* error shown inline */
    }
  }

  if (sessionLoading) {
    return (
      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6">
        <LoadingSkeleton rows={4} />
      </main>
    );
  }

  if (sessionError || !sessionData) {
    return (
      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6">
        <ErrorBanner title="Session check failed" message={sessionError || 'Please sign in again.'} onRetry={handleRetry} />
      </main>
    );
  }

  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';
  const loading = invoices.loading || payments.loading;
  const collected = payments.data.reduce((s, p) => s + (p.amountPaidPaise || 0), 0);

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Finance & Mess Fees"
      activePath="/admin/finance"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <PortalRoleGuard
        sessionData={sessionData}
        allowedRoles={['SUPER_ADMIN', 'COACHING_ADMIN']}
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <div className="space-y-6">
        <SectionHeader title="Finance & Mess Fees" description="Invoices, payments, allocations, and receipts (integer paise ledger)." />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard title="Invoices" value={loading ? '—' : invoices.total} subtitle="Total generated" />
          <StatCard title="Payments" value={loading ? '—' : payments.total} subtitle="Recorded" />
          <StatCard title="Collected (loaded)" value={loading ? '—' : formatINR(collected)} subtitle="This page" />
          <StatCard title="Source" value="D1" subtitle="DB_FINANCE" />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Invoices</CardTitle>
            <CardDescription>Recent invoices and their collection status.</CardDescription>
          </CardHeader>
          <ListControls
            filters={
              <Select
                value={invoiceFilter.status}
                onChange={(e) => setInvoiceFilter({ status: e.target.value })}
                className="h-9 w-full sm:w-44"
                aria-label="Filter invoices by status"
              >
                <option value="">All statuses</option>
                <option>UNPAID</option>
                <option>PARTIALLY_PAID</option>
                <option>PAID</option>
              </Select>
            }
            page={invoices.page}
            totalPages={invoices.totalPages}
            total={invoices.total}
            pageSize={invoices.pageSize}
            onPageChange={invoices.setPage}
            loading={invoices.loading}
          />
          <CardContent className="p-0">
            {invoices.loading ? (
              <div className="p-4"><LoadingSkeleton rows={4} /></div>
            ) : invoices.errorMsg ? (
              <div className="p-4"><ErrorBanner title="Could not load invoices" message={invoices.errorMsg} onRetry={invoices.reload} /></div>
            ) : invoices.data.length === 0 ? (
              <div className="p-4"><EmptyState title="No invoices" description="Invoices will appear here once they are generated." /></div>
            ) : (
              <div className="w-full overflow-x-auto">
                <table className="w-full min-w-full border-collapse text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Invoice</th>
                      <th className="px-4 py-3">Student</th>
                      <th className="px-4 py-3">Amount</th>
                      <th className="px-4 py-3">Due Date</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                    {invoices.data.map((inv) => (
                      <tr key={inv.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{inv.invoiceNumber}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{inv.studentId?.slice(0, 8) ?? '—'}…</td>
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">{formatINR(inv.totalAmountPaise)}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{inv.dueDate || '—'}</td>
                        <td className="px-4 py-3"><Badge variant={invoiceVariant(inv.status)}>{inv.status}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Payments</CardTitle>
            <CardDescription>Recorded payments and their methods.</CardDescription>
          </CardHeader>
          <ListControls
            filters={
              <Select
                value={paymentFilter.status}
                onChange={(e) => setPaymentFilter({ status: e.target.value })}
                className="h-9 w-full sm:w-44"
                aria-label="Filter payments by status"
              >
                <option value="">All statuses</option>
                <option>POSTED</option>
                <option>REVERSED</option>
              </Select>
            }
            page={payments.page}
            totalPages={payments.totalPages}
            total={payments.total}
            pageSize={payments.pageSize}
            onPageChange={payments.setPage}
            loading={payments.loading}
          />
          <CardContent className="p-0">
            {payments.loading ? (
              <div className="p-4"><LoadingSkeleton rows={3} /></div>
            ) : payments.errorMsg ? (
              <div className="p-4"><ErrorBanner title="Could not load payments" message={payments.errorMsg} onRetry={payments.reload} /></div>
            ) : payments.data.length === 0 ? (
              <div className="p-4"><EmptyState title="No payments" description="Payments will appear here once they are recorded." /></div>
            ) : (
              <div className="w-full overflow-x-auto">
                <table className="w-full min-w-full border-collapse text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Student</th>
                      <th className="px-4 py-3">Amount</th>
                      <th className="px-4 py-3">Method</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Status</th>
                      {isSuperAdmin ? <th className="px-4 py-3 text-right">Action</th> : null}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                    {payments.data.map((p) => (
                      <tr key={p.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{p.studentId?.slice(0, 8) ?? '—'}…</td>
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-slate-100">{formatINR(p.amountPaidPaise)}</td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{p.paymentMethod}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{p.paymentDate || '—'}</td>
                        <td className="px-4 py-3"><Badge variant={p.status === 'POSTED' ? 'success' : 'default'}>{p.status}</Badge></td>
                        {isSuperAdmin ? (
                          <td className="px-4 py-3 text-right">
                            {p.status === 'POSTED' ? (
                              <Button
                                variant="destructive"
                                size="sm"
                                onClick={() => {
                                  setReverseTarget(p);
                                  setReverseReason('');
                                }}
                              >
                                Reverse
                              </Button>
                            ) : null}
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title="Reverse Payment"
        description="Full reversal voids the receipt and re-opens affected invoices. This action is audited."
      >
        <div className="space-y-4">
          {reverseError ? <p className="text-sm text-rose-600 dark:text-rose-400">{reverseError}</p> : null}
          {reverseTarget ? (
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Reversing payment of <span className="font-semibold text-slate-900 dark:text-slate-100">{formatINR(reverseTarget.amountPaidPaise)}</span> via {reverseTarget.paymentMethod}.
            </p>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="reverse-reason">Reason</Label>
            <textarea
              id="reverse-reason"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              rows={3}
              required
              placeholder="Reason for reversal (required)"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setReverseTarget(null)}>Cancel</Button>
            <Button type="button" variant="destructive" onClick={handleReverse} disabled={reversing || !reverseReason.trim()}>
              {reversing ? 'Reversing…' : 'Confirm Reversal'}
            </Button>
          </div>
        </div>
      </Dialog>
      </PortalRoleGuard>
    </PortalShell>
  );
}