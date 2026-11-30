'use client';

import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useSession } from '@/lib/auth/use-session';
import { formatDisplayDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR } from '@/lib/money/format';
import { hasAnyRole } from '@/lib/portals';

const MONTH_NAMES = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function TeacherPaymentsPage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'teacher' });

  const [payments, setPayments] = useState([]);
  const [totalPostedPaise, setTotalPostedPaise] = useState(0);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  const isAuthorized = hasAnyRole(sessionData, ['TEACHER']);
  const teacherProfileId = sessionData?.profiles?.teacherProfileId || null;

  useEffect(() => {
    if (!sessionData || !isAuthorized || !teacherProfileId) return;
    let cancelled = false;
    async function load() {
      setDataLoading(true);
      setDataError('');
      try {
        const res = await apiFetch('/api/v1/finance/teacher-payments?page=1&pageSize=100');
        if (cancelled) return;
        const rows = Array.isArray(res?.data) ? res.data : [];
        setPayments(rows);
        setTotalPostedPaise(
          Number(
            res?.meta?.totalPostedPaise ??
              rows
                .filter((r) => r.status === 'POSTED')
                .reduce((sum, r) => sum + Number(r.amountPaise || 0), 0)
          )
        );
      } catch (err) {
        if (!cancelled) setDataError(err?.message || 'Unable to load your payment records.');
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [sessionData, isAuthorized, teacherProfileId]);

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
        <ErrorBanner
          title="Session check failed"
          message={errorMsg || 'Please sign in again.'}
          onRetry={handleRetry}
        />
      </main>
    );
  }

  return (
    <PortalShell
      roleName="TEACHER"
      roleLabel="Teacher"
      pageTitle="My Payments"
      activePath="/teacher/payments"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      {!isAuthorized ? (
        <PortalRoleGuard
          sessionData={sessionData}
          allowedRoles={['TEACHER']}
          targetPortalKey="teacher"
          targetPortalLabel="Teacher"
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Teacher privileges are required to view this page."
        />
      ) : (
        <div className="space-y-4 sm:space-y-6">
          <SectionHeader
            title="My Payments"
            description="Read-only record of your salary and remuneration payouts."
            className="hidden sm:flex"
          />

          {dataError ? <ErrorBanner title="Payments unavailable" message={dataError} /> : null}

          {!teacherProfileId ? (
            <EmptyState
              title="No teacher profile linked"
              description="An active teacher profile is required to view payout records."
            />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <StatCard
                  title="Total Received"
                  value={dataLoading ? '—' : formatINR(totalPostedPaise)}
                  subtitle="Posted payouts"
                />
                <StatCard
                  title="Payout Vouchers"
                  value={dataLoading ? '—' : payments.length}
                  subtitle="Recorded entries"
                />
              </div>

              <Card>
                <CardHeader>
                  <CardTitle>Payout History</CardTitle>
                  <CardDescription>Payments recorded for your faculty profile by administration.</CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  {dataLoading ? (
                    <div className="p-4">
                      <LoadingSkeleton rows={4} />
                    </div>
                  ) : payments.length === 0 ? (
                    <div className="p-4">
                      <EmptyState
                        title="No payouts recorded yet"
                        description="Your recorded salary/payout vouchers will appear here."
                      />
                    </div>
                  ) : (
                    <div className="w-full overflow-x-auto">
                      <table className="w-full min-w-full border-collapse text-left text-sm">
                        <thead className="border-b border-fk-border bg-fk-surface text-xs font-semibold text-fk-muted">
                          <tr>
                            <th className="px-4 py-2.5">Voucher #</th>
                            <th className="px-4 py-2.5">Period</th>
                            <th className="px-4 py-2.5">Date</th>
                            <th className="px-4 py-2.5">Method</th>
                            <th className="px-4 py-2.5 text-right">Amount</th>
                            <th className="px-4 py-2.5">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-fk-border">
                          {payments.map((p) => (
                            <tr key={p.id}>
                              <td className="px-4 py-2.5 font-mono text-xs font-semibold text-fk-ink">
                                {p.voucherNumber}
                              </td>
                              <td className="px-4 py-2.5 text-xs text-fk-ink">
                                {MONTH_NAMES[p.billingMonth] || p.billingMonth} {p.billingYear}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-xs text-fk-muted">
                                {formatDisplayDate(p.paymentDate)}
                              </td>
                              <td className="px-4 py-2.5 text-xs text-fk-ink">
                                {p.paymentMethod}
                                {p.referenceNumber ? (
                                  <div className="font-mono text-[11px] text-fk-muted">{p.referenceNumber}</div>
                                ) : null}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono font-semibold text-fk-ink">
                                {formatINR(p.amountPaise)}
                              </td>
                              <td className="px-4 py-2.5">
                                <Badge variant={p.status === 'POSTED' ? 'success' : 'danger'}>
                                  {p.status}
                                </Badge>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}
    </PortalShell>
  );
}
