'use client';

import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatStrip } from '@/components/data-display/stat-strip';
import { ReceiptView } from '@/components/finance/receipt-view';
import { ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { ChildSwitcher } from '@/components/parent/child-switcher';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { childId, childName, useParentChildren } from '@/lib/auth/use-parent-children';
import { useSession } from '@/lib/auth/use-session';
import { formatDisplayDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR } from '@/lib/money/format';
import { getSessionDisplayName, hasAnyRole } from '@/lib/portals';

const STATUS_VARIANT = {
  PAID: 'success', PARTIALLY_PAID: 'warning', UNPAID: 'danger',
  POSTED: 'success', REVERSED: 'danger',
};

export default function ParentFeesPage() {
  const {
    sessionData, loading, errorMsg, switchingPortal, handleRetry, handleLogout, switchPortal,
  } = useSession({ portalKey: 'parent' });
  const isAuthorized = hasAnyRole(sessionData, ['PARENT']);
  const { children, loading: childrenLoading, errorMsg: childrenError } = useParentChildren(isAuthorized);
  const [selectedId, setSelectedId] = useState('');
  const child = children.find((item) => childId(item) === selectedId) ?? children[0];

  if (loading) {
    return <PageContainer size="wide"><LoadingSkeleton rows={4} /></PageContainer>;
  }
  if (errorMsg || !sessionData) {
    return (
      <PageContainer size="wide">
        <ErrorBanner title="Session check failed" message={errorMsg || 'Please sign in again.'} onRetry={handleRetry} />
      </PageContainer>
    );
  }

  return (
    <PortalShell
      roleName="PARENT"
      roleLabel="Parent"
      pageTitle="Fee Statement"
      activePath="/parent/fees"
      userLabel={getSessionDisplayName(sessionData)}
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
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
        restrictedMessage="Parent privileges are required to view the fee statement."
      >
        {childrenLoading ? <LoadingSkeleton rows={3} /> : childrenError ? (
          <ErrorBanner title="Unable to load linked children" message={childrenError} />
        ) : child ? (
          <div className="space-y-4 sm:space-y-6">
            <ChildSwitcher items={children} value={childId(child)} onChange={setSelectedId} />
            <FeeStatement key={childId(child)} child={child} />
          </div>
        ) : (
          <EmptyState title="No verified children" description="Contact the institute office to verify a child’s link to your account." />
        )}
      </PortalRoleGuard>
    </PortalShell>
  );
}

function FeeStatement({ child }) {
  const studentId = childId(child);
  const invoices = usePaginatedList('/api/v1/finance/invoices', { filters: { studentId }, pageSize: 15 });
  const payments = usePaginatedList('/api/v1/finance/payments', { filters: { studentId }, pageSize: 15 });
  const [receiptId, setReceiptId] = useState(null);

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Fee Balance</CardTitle>
          <CardDescription>All billing periods</CardDescription>
        </CardHeader>
        <CardContent><FeeBalance studentId={studentId} /></CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Invoices</CardTitle></CardHeader>
        <CardContent>
          <StatementList list={invoices} label="invoices">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Invoice</TableHead>
                  <TableHead scope="col">Period</TableHead>
                  <TableHead scope="col">Due date</TableHead>
                  <TableHead scope="col" className="text-right">Net amount</TableHead>
                  <TableHead scope="col" className="text-right">Outstanding</TableHead>
                  <TableHead scope="col">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoices.data.map((invoice) => (
                  <TableRow key={invoice.id}>
                    <TableCell className="whitespace-nowrap font-medium">{invoice.invoiceNumber}</TableCell>
                    <TableCell>{invoice.billingMonth}/{invoice.billingYear}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatDisplayDate(invoice.dueDate)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(invoice.netPayablePaise)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(invoice.outstandingPaise)}</TableCell>
                    <TableCell><StatusBadge status={invoice.isOverdue ? 'OVERDUE' : invoice.status} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </StatementList>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Payment History</CardTitle></CardHeader>
        <CardContent>
          <StatementList list={payments} label="payments">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Payment date</TableHead>
                  <TableHead scope="col">Method</TableHead>
                  <TableHead scope="col" className="text-right">Amount</TableHead>
                  <TableHead scope="col">Status</TableHead>
                  <TableHead scope="col">Receipt</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.data.map((payment) => (
                  <TableRow key={payment.id}>
                    <TableCell className="whitespace-nowrap">{formatDisplayDate(payment.paymentDate)}</TableCell>
                    <TableCell>{payment.paymentMethod.replaceAll('_', ' ')}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(payment.amountPaidPaise)}</TableCell>
                    <TableCell><StatusBadge status={payment.status} /></TableCell>
                    <TableCell>
                      {payment.receipt ? (
                        <Button type="button" size="sm" variant="outline"
                          onClick={() => setReceiptId(payment.receipt.id)}>
                          {payment.receipt.receiptNumber}
                        </Button>
                      ) : <span className="text-fk-muted">Not issued</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </StatementList>
        </CardContent>
      </Card>

      {receiptId ? <ReceiptDialog key={receiptId} receiptId={receiptId} child={child} onClose={() => setReceiptId(null)} /> : null}
    </>
  );
}

function StatusBadge({ status }) {
  return <Badge variant={status === 'OVERDUE' ? 'danger' : STATUS_VARIANT[status]}>{status.replaceAll('_', ' ')}</Badge>;
}

function StatementList({ list, label, children }) {
  if (list.loading) return <LoadingSkeleton rows={3} />;
  if (list.errorMsg) return <ErrorBanner title={`Unable to load ${label}`} message={list.errorMsg} onRetry={list.reload} />;
  if (list.total === 0) return <EmptyState variant="plain" title={`No ${label} yet`} />;
  return (
    <div className="space-y-3">
      {children}
      {list.totalPages > 1 ? <ListPagination {...list} onPageChange={list.setPage} /> : null}
    </div>
  );
}

function FeeBalance({ studentId }) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    apiFetch(`/api/v1/finance/students/${encodeURIComponent(studentId)}/balance`)
      .then(({ data }) => { if (active) setResult({ data }); })
      .catch((error) => { if (active) setResult({ error: error.message }); });
    return () => { active = false; };
  }, [studentId, attempt]);

  if (!result) return <LoadingSkeleton rows={2} />;
  if (!result.data) return (
    <ErrorBanner title="Unable to load the balance" message={result.error} onRetry={() => {
      setResult(null);
      setAttempt((value) => value + 1);
    }} />
  );

  return <StatStrip items={[
    { label: 'Outstanding', value: formatINR(result.data.outstandingPaise), color: 'danger' },
    { label: 'Net billed', value: formatINR(result.data.netPayablePaise), color: 'ink' },
    { label: 'Payments allocated', value: formatINR(result.data.totalPaidPaise), color: 'green' },
  ]} />;
}

function ReceiptDialog({ receiptId, child, onClose }) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    apiFetch(`/api/v1/finance/receipts/${encodeURIComponent(receiptId)}`)
      .then(({ data }) => { if (active) setResult({ data }); })
      .catch((error) => { if (active) setResult({ error: error.message }); });
    return () => { active = false; };
  }, [receiptId, attempt]);

  return (
    <Dialog open title="Payment Receipt" onClose={onClose} className="max-w-2xl">
      {!result ? <LoadingSkeleton rows={3} /> : result.data ? (
        <ReceiptView receipt={result.data} studentName={childName(child)} admissionNumber={child.admissionNumber} />
      ) : (
        <ErrorBanner title="Unable to load the receipt" message={result.error} onRetry={() => {
          setResult(null);
          setAttempt((value) => value + 1);
        }} />
      )}
    </Dialog>
  );
}
