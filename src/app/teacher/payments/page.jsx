'use client';

import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatStrip } from '@/components/data-display/stat-strip';
import {
  formatBillingPeriod,
  formatEnumLabel,
  PAYMENT_STATUS_VARIANTS,
} from '@/components/finance/finance-helpers';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useSession } from '@/lib/auth/use-session';
import { formatDisplayDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR } from '@/lib/money/format';
import { getSessionDisplayName, hasAnyRole } from '@/lib/portals';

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
  const [totalCount, setTotalCount] = useState(0);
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
        setTotalCount(Number(res?.pagination?.total ?? rows.length));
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

  const latestPostedPayment = payments.find((p) => p.status === 'POSTED') || null;
  const statsPending = dataLoading || Boolean(dataError);

  return (
    <PortalShell
      roleName="TEACHER"
      roleLabel="Teacher"
      pageTitle="My Payments"
      activePath="/teacher/payments"
      userLabel={getSessionDisplayName(sessionData)}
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

          {dataError ? <ErrorBanner title="Payments unavailable" message={dataError} /> : null}

          {!teacherProfileId ? (
            <EmptyState
              title="No teacher profile linked"
              description="An active teacher profile is required to view payout records."
            />
          ) : (
            <>
              <StatStrip
                items={[
                  {
                    label: 'Total Received',
                    value: statsPending ? '—' : formatINR(totalPostedPaise),
                    color: 'green',
                  },
                  {
                    label: 'Payouts',
                    value: statsPending ? '—' : totalCount,
                    color: 'blue',
                  },
                  {
                    label: 'Latest Payout',
                    value:
                      statsPending || !latestPostedPayment
                        ? '—'
                        : formatDisplayDate(latestPostedPayment.paymentDate),
                    color: 'ink',
                  },
                ]}
              />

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
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead className="pl-4">Voucher #</TableHead>
                          <TableHead>Period</TableHead>
                          <TableHead>Date</TableHead>
                          <TableHead>Method</TableHead>
                          <TableHead className="text-right tabular-nums">Amount</TableHead>
                          <TableHead className="pr-4">Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {payments.map((p) => (
                          <TableRow key={p.id}>
                            <TableCell className="pl-4 font-mono text-xs font-semibold">
                              {p.voucherNumber}
                            </TableCell>
                            <TableCell className="text-xs">
                              {formatBillingPeriod(p.billingYear, p.billingMonth)}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted">
                              {formatDisplayDate(p.paymentDate)}
                            </TableCell>
                            <TableCell className="text-xs">
                              {formatEnumLabel(p.paymentMethod)}
                              {p.referenceNumber ? (
                                <div className="font-mono text-[11px] text-fk-muted">{p.referenceNumber}</div>
                              ) : null}
                            </TableCell>
                            <TableCell className="text-right font-mono font-semibold tabular-nums">
                              {formatINR(p.amountPaise)}
                            </TableCell>
                            <TableCell className="pr-4">
                              <Badge variant={PAYMENT_STATUS_VARIANTS[p.status] || 'danger'}>
                                {formatEnumLabel(p.status)}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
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
