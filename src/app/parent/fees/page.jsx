'use client';

import { useEffect, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { EmptyState } from '@/components/data-display/empty-state';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { StatCard } from '@/components/data-display/stat-card';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChildSwitcher } from '@/components/parent/child-switcher';
import { useSession } from '@/lib/auth/use-session';
import { useParentChildren, childId } from '@/lib/auth/use-parent-children';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR } from '@/lib/money/format';
import { hasAnyRole } from '@/lib/portals';

const INVOICE_STATUS_VARIANT = { PAID: 'success', PARTIALLY_PAID: 'warning', UNPAID: 'danger' };

export default function ParentFeesPage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'parent' });
  const isAuthorized = hasAnyRole(sessionData, ['PARENT']);
  const { children, loading: childrenLoading, errorMsg: childrenError } = useParentChildren(isAuthorized);

  const [selectedId, setSelectedId] = useState('');
  const [balance, setBalance] = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  const effectiveId = selectedId || (children.length > 0 ? childId(children[0]) : '');

  useEffect(() => {
    if (!isAuthorized || !effectiveId) return;
    let cancelled = false;
    async function load() {
      setDataLoading(true);
      setDataError('');
      try {
        const [balRes, invRes] = await Promise.allSettled([
          apiFetch(`/api/v1/finance/students/${effectiveId}/balance`),
          apiFetch(`/api/v1/finance/invoices?studentId=${effectiveId}&page=1&pageSize=100`),
        ]);
        if (cancelled) return;
        setBalance(balRes.status === 'fulfilled' ? balRes.value?.data ?? null : null);
        setInvoices(invRes.status === 'fulfilled' && Array.isArray(invRes.value?.data) ? invRes.value.data : []);
        if (balRes.status === 'rejected') {
          setDataError(balRes.reason?.message || 'Unable to load fee balance.');
        }
      } catch (err) {
        if (!cancelled) setDataError(err?.message || 'Unable to load fees.');
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [isAuthorized, effectiveId]);

  if (loading) {
    return (
      <main className="mx-auto max-w-5xl px-3.5 py-4 sm:px-6 sm:py-6">
        <LoadingSkeleton rows={4} />
      </main>
    );
  }

  if (errorMsg || !sessionData) {
    return (
      <main className="mx-auto max-w-5xl px-3.5 py-4 sm:px-6 sm:py-6">
        <ErrorBanner title="Session check failed" message={errorMsg || 'Please sign in again.'} onRetry={handleRetry} />
      </main>
    );
  }

  if (!isAuthorized) {
    return (
      <PortalShell
        roleName="PARENT"
        roleLabel="Parent"
        pageTitle="Fees"
        activePath="/parent/fees"
        userLabel={sessionData.user.phoneNormalized}
        onLogout={handleLogout}
        assignedRoles={sessionData.assignedRoles}
        activeRole={sessionData.activeRole}
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <PortalRoleGuard
          sessionData={sessionData}
          allowedRoles={['PARENT']}
          targetPortalKey="parent"
          targetPortalLabel="Parent"
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Parent privileges are required to view this portal."
        />
      </PortalShell>
    );
  }

  return (
    <PortalShell
      roleName="PARENT"
      roleLabel="Parent"
      pageTitle="Fees"
      activePath="/parent/fees"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6">
        <SectionHeader className="hidden sm:flex" title="Fee Status" description="Read-only fee balance and invoices for your verified children." />

        {childrenError ? <ErrorBanner title="Unable to load children" message={childrenError} /> : null}

        <Card>
          <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
            <CardTitle>Fee Overview</CardTitle>
            <CardDescription>Select a child to view their fee balance and invoices.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 px-3.5 py-3 sm:space-y-4 sm:px-5 sm:py-4">
            {childrenLoading ? (
              <LoadingSkeleton rows={2} />
            ) : children.length === 0 ? (
              <EmptyState title="No verified children" description="Contact the administration to link and verify your child's profile." />
            ) : (
              <>
                <ChildSwitcher items={children} value={effectiveId} onChange={setSelectedId} />
                {dataError ? (
                  <ErrorBanner title="Could not load fees" message={dataError} />
                ) : dataLoading ? (
                  <LoadingSkeleton rows={4} />
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
                      <StatCard title="Total Billed" value={balance ? formatINR(balance.totalBilledPaise) : '—'} subtitle="Invoices" />
                      <StatCard title="Paid" value={balance ? formatINR(balance.totalPaidPaise) : '—'} subtitle="Posted payments" />
                      <StatCard title="Adjustments" value={balance ? formatINR(balance.totalAdjustmentsPaise) : '—'} subtitle="Posted" />
                      <StatCard title="Outstanding" value={balance ? formatINR(balance.outstandingPaise) : '—'} subtitle="Payable" />
                    </div>

                    {invoices.length === 0 ? (
                      <EmptyState title="No invoices" description="Invoices will appear once generated for your child." />
                    ) : (
                      <div className="w-full overflow-x-auto">
                        <table className="w-full min-w-full border-collapse text-left text-sm">
                          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                            <tr>
                              <th className="px-4 py-3">Invoice</th>
                              <th className="px-4 py-3">Period</th>
                              <th className="px-4 py-3">Amount</th>
                              <th className="px-4 py-3">Due</th>
                              <th className="px-4 py-3">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                            {invoices.map((inv) => (
                              <tr key={inv.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                                <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{inv.invoiceNumber}</td>
                                <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{inv.billingMonth}/{inv.billingYear}</td>
                                <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{formatINR(inv.totalAmountPaise)}</td>
                                <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{inv.dueDate || '—'}</td>
                                <td className="px-4 py-3"><Badge variant={INVOICE_STATUS_VARIANT[inv.status] || 'default'}>{inv.status}</Badge></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </PortalShell>
  );
}