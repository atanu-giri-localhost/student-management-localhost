'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatStrip } from '@/components/data-display/stat-strip';
import { PaymentModal } from '@/components/finance/payment-modal';
import { ReceiptView } from '@/components/finance/receipt-view';
import { TeacherPaymentsPanel } from '@/components/finance/teacher-payments-panel';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { formatDisplayDate, todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR, paiseToRupeesString, rupeesToPaise } from '@/lib/money/format';
import { hasAnyRole } from '@/lib/portals';

const TABS = [
  { id: 'invoices', label: 'Invoices & Billing' },
  { id: 'payments', label: 'Payments, Receipts & Reversals' },
  { id: 'adjustments', label: 'Fee Adjustments' },
  { id: 'setup', label: 'Fee Setup, Overrides & Balances' },
];

const MONTHS = [
  { value: 1, label: 'Jan' },
  { value: 2, label: 'Feb' },
  { value: 3, label: 'Mar' },
  { value: 4, label: 'Apr' },
  { value: 5, label: 'May' },
  { value: 6, label: 'Jun' },
  { value: 7, label: 'Jul' },
  { value: 8, label: 'Aug' },
  { value: 9, label: 'Sep' },
  { value: 10, label: 'Oct' },
  { value: 11, label: 'Nov' },
  { value: 12, label: 'Dec' },
];

const INVOICE_TYPES = ['COMBINED', 'SEPARATE_COACHING', 'SEPARATE_MESS'];
const FEE_COMPONENT_CODES = ['COACHING', 'MESS', 'OTHER'];
const ADJUSTMENT_TYPES = ['WAIVER', 'DISCOUNT', 'LATE_FINE', 'CORRECTION'];
const FORM_FOOTER = 'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

function invoiceVariant(status) {
  if (status === 'PAID') return 'success';
  if (status === 'PARTIALLY_PAID') return 'warning';
  if (status === 'UNPAID' || status === 'OVERDUE') return 'danger';
  return 'default';
}

function receiptVariant(status) {
  if (status === 'ISSUED') return 'success';
  if (status === 'VOIDED') return 'danger';
  return 'default';
}

function adjustmentVariant(type, status) {
  if (status === 'VOIDED') return 'default';
  if (type === 'LATE_FINE') return 'danger';
  if (type === 'WAIVER' || type === 'DISCOUNT') return 'success';
  return 'warning';
}

function defaultDueDateForPeriod(year, month) {
  const m = String(month).padStart(2, '0');
  return `${year}-${m}-10`;
}

function isInvoiceOverdue(inv, todayIso) {
  if (!inv) return false;
  if (typeof inv.isOverdue === 'boolean') return inv.isOverdue;
  const outstanding =
    typeof inv.outstandingPaise === 'number'
      ? inv.outstandingPaise
      : inv.status === 'PAID'
        ? 0
        : inv.totalAmountPaise || 0;
  return outstanding > 0 && Boolean(inv.dueDate) && inv.dueDate < todayIso;
}

export default function AdminFinancePage() {
  const {
    sessionData,
    loading: sessionLoading,
    errorMsg: sessionError,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'admin' });
  const isAuthorized = hasAnyRole(sessionData, ['SUPER_ADMIN', 'COACHING_ADMIN']);
  const { toast, showToast, clearToast } = useToastState();

  const [financeSection, setFinanceSection] = useState('students');
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState(() => {
    const t = searchParams.get('tab');
    return TABS.some((tab) => tab.id === t) ? t : 'invoices';
  });

  // Shared reference lists
  const sessions = useApiList(isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null);
  const classes = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const students = useApiList(isAuthorized ? '/api/v1/students?pageSize=100' : null);
  const components = useApiList(isAuthorized ? '/api/v1/finance/fee-components?pageSize=100' : null);

  // Tab 1: Invoices filters & list
  const [invoiceFilter, setInvoiceFilter] = useState({
    status: '',
    overdue: '',
    classId: '',
    studentId: '',
    billingMonth: '',
    billingYear: '',
  });
  const invoices = usePaginatedList(isAuthorized ? '/api/v1/finance/invoices' : null, {
    pageSize: 25,
    filters: invoiceFilter,
  });

  // Tab 2: Payments, Receipts, Reversals
  const [paymentFilter, setPaymentFilter] = useState({ status: '', studentId: '' });
  const payments = usePaginatedList(isAuthorized ? '/api/v1/finance/payments' : null, {
    pageSize: 25,
    filters: paymentFilter,
  });
  const [receiptFilter, setReceiptFilter] = useState({ status: '' });
  const receipts = usePaginatedList(isAuthorized ? '/api/v1/finance/receipts' : null, {
    pageSize: 25,
    filters: receiptFilter,
  });
  const reversals = usePaginatedList(isAuthorized ? '/api/v1/finance/reversals' : null, {
    pageSize: 25,
  });

  // Tab 3: Adjustments
  const [adjustmentFilter, setAdjustmentFilter] = useState({ status: '', studentId: '' });
  const adjustments = usePaginatedList(isAuthorized ? '/api/v1/finance/adjustments' : null, {
    pageSize: 25,
    filters: adjustmentFilter,
  });

  // Tab 4: Fee structures & overrides
  const [structureFilter, setStructureFilter] = useState({ academicSessionId: '', classId: '' });
  const structures = usePaginatedList(isAuthorized ? '/api/v1/finance/fee-structures' : null, {
    pageSize: 25,
    filters: structureFilter,
  });
  const [overrideFilter, setOverrideFilter] = useState({ enrollmentId: '' });
  const overrides = usePaginatedList(isAuthorized ? '/api/v1/finance/student-fee-assignments' : null, {
    pageSize: 25,
    filters: overrideFilter,
  });

  // Modal & Drawer state
  const [generateOpen, setGenerateOpen] = useState(false);
  const [detailInvoiceId, setDetailInvoiceId] = useState(null);
  const [paymentModalCtx, setPaymentModalCtx] = useState(null);
  const [allocatePaymentTarget, setAllocatePaymentTarget] = useState(null);
  const [receiptModalData, setReceiptModalData] = useState(null);
  const [receiptLoading, setReceiptLoading] = useState(false);

  const [reverseTarget, setReverseTarget] = useState(null);
  const [reverseReason, setReverseReason] = useState('');
  const { submit: submitReversal, loading: reversing, errorMsg: reverseError, reset: resetReverseError } = useApiSubmit('POST');

  const [adjustmentModalCtx, setAdjustmentModalCtx] = useState(null);
  const [voidTarget, setVoidTarget] = useState(null);
  const [voidReason, setVoidReason] = useState('');
  const { submit: submitVoid, loading: voiding, errorMsg: voidError, reset: resetVoidError } = useApiSubmit('POST');

  const [componentDialog, setComponentDialog] = useState(null);
  const [structureDialog, setStructureDialog] = useState(null);
  const [overrideDialog, setOverrideDialog] = useState(null);

  // Student balance lookup
  const [balanceSearch, setBalanceSearch] = useState('');
  const [balanceStudentOptions, setBalanceStudentOptions] = useState([]);
  const [balanceStudentId, setBalanceStudentId] = useState('');
  const [balanceSummary, setBalanceSummary] = useState(null);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [balanceError, setBalanceError] = useState('');

  // Override student -> enrollment filter helper
  const [overrideFilterStudentId, setOverrideFilterStudentId] = useState('');
  const [overrideFilterEnrollments, setOverrideFilterEnrollments] = useState([]);

  const studentMap = useMemo(() => {
    const map = new Map();
    for (const s of students.data) map.set(s.id, s);
    for (const s of balanceStudentOptions) map.set(s.id, s);
    return map;
  }, [students.data, balanceStudentOptions]);

  const sessionMap = useMemo(() => {
    const map = new Map();
    for (const s of sessions.data) map.set(s.id, s);
    return map;
  }, [sessions.data]);

  const classMap = useMemo(() => {
    const map = new Map();
    for (const c of classes.data) map.set(c.id, c);
    return map;
  }, [classes.data]);

  const invoiceMap = useMemo(() => {
    const map = new Map();
    for (const inv of invoices.data) map.set(inv.id, inv);
    return map;
  }, [invoices.data]);

  const paymentMap = useMemo(() => {
    const map = new Map();
    for (const p of payments.data) map.set(p.id, p);
    return map;
  }, [payments.data]);

  const receiptByPaymentMap = useMemo(() => {
    const map = new Map();
    for (const r of receipts.data) {
      if (r.paymentId) map.set(r.paymentId, r);
    }
    return map;
  }, [receipts.data]);

  const enrollmentMap = useMemo(() => {
    const map = new Map();
    for (const inv of invoices.data) {
      if (inv.enrollmentId && inv.studentId) {
        map.set(inv.enrollmentId, { id: inv.enrollmentId, studentId: inv.studentId });
      }
    }
    for (const enr of overrideFilterEnrollments) {
      map.set(enr.id, enr);
    }
    return map;
  }, [invoices.data, overrideFilterEnrollments]);

  const studentLabel = useCallback(
    (id) => {
      if (!id) return '—';
      const st = studentMap.get(id);
      return st ? `${st.fullName} (${st.admissionNumber})` : `${id.slice(0, 8)}…`;
    },
    [studentMap]
  );

  const sessionLabel = useCallback(
    (id) => {
      if (!id) return '—';
      return sessionMap.get(id)?.name || `${id.slice(0, 8)}…`;
    },
    [sessionMap]
  );

  const classLabel = useCallback(
    (id) => {
      if (!id) return '—';
      const c = classMap.get(id);
      return c ? `${c.name}${c.section ? ` - ${c.section}` : ''}` : `${id.slice(0, 8)}…`;
    },
    [classMap]
  );

  const invoiceLabel = useCallback(
    (id) => {
      if (!id) return '—';
      return invoiceMap.get(id)?.invoiceNumber || `${id.slice(0, 8)}…`;
    },
    [invoiceMap]
  );

  const receiptNumberForPayment = useCallback(
    (paymentId) => {
      if (!paymentId) return '—';
      return receiptByPaymentMap.get(paymentId)?.receiptNumber || `${paymentId.slice(0, 8)}…`;
    },
    [receiptByPaymentMap]
  );

  const reloadFinanceLedger = useCallback(() => {
    invoices.reload();
    payments.reload();
    receipts.reload();
    reversals.reload();
    adjustments.reload();
  }, [invoices, payments, receipts, reversals, adjustments]);

  async function openReceiptViewer({ receiptId, paymentId }) {
    setReceiptLoading(true);
    setReceiptModalData({ loading: true });
    try {
      let receipt = null;
      let payment = null;
      if (paymentId) {
        const payRes = await apiFetch(`/api/v1/finance/payments/${paymentId}`);
        payment = payRes?.data ?? null;
      }
      if (receiptId) {
        const recRes = await apiFetch(`/api/v1/finance/receipts/${receiptId}`);
        receipt = recRes?.data ?? null;
      } else if (payment?.receipt?.id) {
        const recRes = await apiFetch(`/api/v1/finance/receipts/${payment.receipt.id}`);
        receipt = recRes?.data ?? null;
      }
      if (!receipt && payment?.receipt) {
        receipt = {
          ...payment.receipt,
          studentId: payment.studentId,
          amountPaidPaise: payment.amountPaidPaise,
          paymentMethod: payment.paymentMethod,
          paymentStatus: payment.status,
          transactionReference: payment.transactionReference,
        };
      }
      if (!receipt) {
        setReceiptModalData({ error: 'No receipt was issued for this payment.' });
        return;
      }
      const st = studentMap.get(receipt.studentId);
      setReceiptModalData({
        receipt,
        studentName: st?.fullName,
        admissionNumber: st?.admissionNumber,
        transactionReference: payment?.transactionReference ?? null,
        allocations: payment?.allocations ?? [],
      });
    } catch (err) {
      setReceiptModalData({ error: err?.message || 'Unable to load receipt.' });
    } finally {
      setReceiptLoading(false);
    }
  }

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
      reloadFinanceLedger();
      if (balanceStudentId) {
        loadStudentBalance(balanceStudentId);
      }
      showToast({
        variant: 'success',
        title: 'Payment reversed',
        message: 'Receipt voided and affected invoices re-opened.',
      });
    } catch {
      /* error shown inline */
    }
  }

  async function handleVoidAdjustment() {
    if (!voidTarget) return;
    try {
      await submitVoid(`/api/v1/finance/adjustments/${voidTarget.id}/void`, {
        voidReason: voidReason.trim(),
      });
      setVoidTarget(null);
      setVoidReason('');
      adjustments.reload();
      invoices.reload();
      if (balanceStudentId) {
        loadStudentBalance(balanceStudentId);
      }
      showToast({
        variant: 'success',
        title: 'Adjustment voided',
        message: 'Invoice balance and status have been recalculated.',
      });
    } catch {
      /* error shown inline */
    }
  }

  async function loadStudentBalance(studentId) {
    setBalanceStudentId(studentId);
    if (!studentId) {
      setBalanceSummary(null);
      setBalanceError('');
      return;
    }
    setBalanceLoading(true);
    setBalanceError('');
    try {
      const res = await apiFetch(`/api/v1/finance/students/${studentId}/balance`);
      setBalanceSummary(res?.data ?? null);
    } catch (err) {
      setBalanceError(err?.message || 'Unable to load student balance.');
      setBalanceSummary(null);
    } finally {
      setBalanceLoading(false);
    }
  }

  async function handleSearchBalanceStudents(query) {
    setBalanceSearch(query);
    if (!query.trim()) {
      setBalanceStudentOptions([]);
      return;
    }
    try {
      const res = await apiFetch(
        `/api/v1/students?search=${encodeURIComponent(query.trim())}&page=1&pageSize=25`
      );
      setBalanceStudentOptions(Array.isArray(res?.data) ? res.data : []);
    } catch {
      setBalanceStudentOptions([]);
    }
  }

  async function handleOverrideFilterStudentChange(studentId) {
    setOverrideFilterStudentId(studentId);
    setOverrideFilter({ enrollmentId: '' });
    if (!studentId) {
      setOverrideFilterEnrollments([]);
      return;
    }
    try {
      const res = await apiFetch(`/api/v1/students/${studentId}/enrollments?page=1&pageSize=25`);
      const list = Array.isArray(res?.data) ? res.data : [];
      setOverrideFilterEnrollments(list);
      const active = list.find((e) => e.enrollmentStatus === 'ACTIVE') || list[0];
      if (active) {
        setOverrideFilter({ enrollmentId: active.id });
      }
    } catch {
      setOverrideFilterEnrollments([]);
    }
  }

  if (sessionLoading) {
    return (
      <PageContainer size="wide" padding="default">
        <LoadingSkeleton rows={4} />
      </PageContainer>
    );
  }

  if (sessionError || !sessionData) {
    return (
      <PageContainer size="wide" padding="default">
        <ErrorBanner
          title="Session check failed"
          message={sessionError || 'Please sign in again.'}
          onRetry={handleRetry}
        />
      </PageContainer>
    );
  }

  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';
  const loadingStats = invoices.loading || payments.loading;
  const collectedPostedPaise = payments.data
    .filter((p) => p.status === 'POSTED')
    .reduce((sum, p) => sum + (p.amountPaidPaise || 0), 0);
  const outstandingLoadedPaise = invoices.data.reduce(
    (sum, inv) =>
      sum +
      (typeof inv.outstandingPaise === 'number'
        ? inv.outstandingPaise
        : inv.status === 'PAID'
          ? 0
          : inv.totalAmountPaise || 0),
    0
  );
  void loadingStats;
  void collectedPostedPaise;
  void outstandingLoadedPaise;
  const todayIso = todayIsoDate();
  const activeSession = sessions.data.find((s) => s.isActive) || sessions.data[0] || null;
  const studentChoices = balanceStudentOptions.length > 0 ? balanceStudentOptions : students.data;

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
        targetPortalKey="admin"
        targetPortalLabel="Admin"
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
          {toast ? (
            <ToastBanner
              variant={toast.variant}
              title={toast.title}
              message={toast.message}
              onDismiss={clearToast}
            />
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Primary finance sections"
            className="grid grid-cols-2 gap-2 rounded-xl border border-fk-border bg-fk-surface p-1.5 sm:inline-flex"
          >
            <button
              type="button"
              role="tab"
              aria-selected={financeSection === 'students'}
              onClick={() => setFinanceSection('students')}
              className={
                financeSection === 'students'
                  ? 'rounded-lg bg-fk-blue px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors sm:text-sm'
                  : 'rounded-lg px-4 py-2 text-xs font-medium text-fk-ink transition-colors hover:bg-white sm:text-sm'
              }
            >
              1. Student Fees &amp; Payments
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={financeSection === 'teachers'}
              onClick={() => setFinanceSection('teachers')}
              className={
                financeSection === 'teachers'
                  ? 'rounded-lg bg-fk-blue px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors sm:text-sm'
                  : 'rounded-lg px-4 py-2 text-xs font-medium text-fk-ink transition-colors hover:bg-white sm:text-sm'
              }
            >
              2. Teacher Payments
            </button>
          </div>
          {isSuperAdmin && financeSection === 'students' ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setGenerateOpen(true)}>
                Generate Invoices
              </Button>
              <Button size="sm" onClick={() => setPaymentModalCtx({})}>
                Record Payment
              </Button>
            </div>
          ) : null}
          </div>

          {financeSection === 'teachers' ? (
            <TeacherPaymentsPanel isSuperAdmin={isSuperAdmin} />
          ) : (
            <>
          <div
            role="tablist"
            aria-label="Finance management sections"
            className="flex flex-wrap gap-2 border-b border-fk-border pb-2 "
          >
            {TABS.map((tab) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveTab(tab.id)}
                  className={
                    isSelected
                      ? 'rounded-lg bg-fk-blue px-3.5 py-2 text-xs font-semibold text-white'
                      : 'rounded-lg px-3.5 py-2 text-xs font-medium text-fk-muted transition hover:bg-fk-canvas  '
                  }
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {activeTab === 'invoices' ? (
            <Card>
              <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
                <div className="min-w-0">
                  <CardTitle>Invoices & Billing</CardTitle>
                  <CardDescription className="text-xs sm:text-sm">Click any invoice to inspect line items, payment allocations, and adjustments.</CardDescription>
                </div>
                <Button size="sm" variant="outline" className="shrink-0 lg:hidden" onClick={() => setGenerateOpen(true)}>
                  + Generate Invoices
                </Button>
              </CardHeader>
              <ListControls
                filters={
                  <div className="flex flex-wrap gap-2">
                    <Select
                      value={invoiceFilter.status}
                      onChange={(e) => setInvoiceFilter((f) => ({ ...f, status: e.target.value }))}
                      className="h-9 w-full sm:w-40"
                      aria-label="Filter invoices by status"
                    >
                      <option value="">All statuses</option>
                      <option value="UNPAID">UNPAID</option>
                      <option value="PARTIALLY_PAID">PARTIALLY PAID</option>
                      <option value="PAID">PAID</option>
                    </Select>
                    <Select
                      value={invoiceFilter.overdue}
                      onChange={(e) => setInvoiceFilter((f) => ({ ...f, overdue: e.target.value }))}
                      className="h-9 w-full sm:w-36"
                      aria-label="Filter invoices by overdue"
                    >
                      <option value="">All due states</option>
                      <option value="true">Overdue only</option>
                      <option value="false">Not overdue</option>
                    </Select>
                    <Select
                      value={invoiceFilter.classId}
                      onChange={(e) => setInvoiceFilter((f) => ({ ...f, classId: e.target.value }))}
                      className="h-9 w-full sm:w-44"
                      aria-label="Filter invoices by class"
                    >
                      <option value="">All classes</option>
                      {classes.data.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}{c.section ? ` - ${c.section}` : ''}
                        </option>
                      ))}
                    </Select>
                    <Select
                      value={invoiceFilter.studentId}
                      onChange={(e) => setInvoiceFilter((f) => ({ ...f, studentId: e.target.value }))}
                      className="h-9 w-full sm:w-48"
                      aria-label="Filter invoices by student"
                    >
                      <option value="">All students</option>
                      {students.data.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.fullName} ({st.admissionNumber})
                        </option>
                      ))}
                    </Select>
                    <Select
                      value={invoiceFilter.billingMonth}
                      onChange={(e) => setInvoiceFilter((f) => ({ ...f, billingMonth: e.target.value }))}
                      className="h-9 w-full sm:w-32"
                      aria-label="Filter invoices by billing month"
                    >
                      <option value="">All months</option>
                      {MONTHS.map((m) => (
                        <option key={m.value} value={String(m.value)}>{m.label}</option>
                      ))}
                    </Select>
                    <Input
                      type="number"
                      min="2000"
                      max="2100"
                      value={invoiceFilter.billingYear}
                      onChange={(e) => setInvoiceFilter((f) => ({ ...f, billingYear: e.target.value }))}
                      placeholder="Year"
                      aria-label="Filter invoices by billing year"
                      className="h-9 w-24"
                    />
                  </div>
                }
                page={invoices.page}
                totalPages={invoices.totalPages}
                total={invoices.total}
                pageSize={invoices.pageSize}
                onPageChange={invoices.setPage}
                loading={invoices.loading}
                showPagination={false}
              />
              <CardContent className="p-0">
                {invoices.loading ? (
                  <div className="p-4"><LoadingSkeleton rows={4} /></div>
                ) : invoices.errorMsg ? (
                  <div className="p-4">
                    <ErrorBanner title="Could not load invoices" message={invoices.errorMsg} onRetry={invoices.reload} />
                  </div>
                ) : invoices.data.length === 0 ? (
                  <div className="p-4">
                    <EmptyState
                      variant="plain"
                      title="No invoices found"
                      description="Generate monthly invoices for a class or individual student to start collecting fees."
                      action={
                        <Button size="sm" onClick={() => setGenerateOpen(true)}>
                          Generate Invoices
                        </Button>
                      }
                    />
                  </div>
                ) : (
                  <Table variant="plain">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Sl No</TableHead>
                        <TableHead>Invoice</TableHead>
                        <TableHead>Student</TableHead>
                        <TableHead>Period / Type</TableHead>
                        <TableHead className="text-right tabular-nums">Net Payable</TableHead>
                        <TableHead className="text-right tabular-nums">Paid</TableHead>
                        <TableHead className="text-right tabular-nums">Outstanding</TableHead>
                        <TableHead>Due Date</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {invoices.data.map((inv, i) => {
                        const netPayable =
                          typeof inv.netPayablePaise === 'number'
                            ? inv.netPayablePaise
                            : inv.totalAmountPaise;
                        const paid = typeof inv.paidPaise === 'number' ? inv.paidPaise : 0;
                        const outstanding =
                          typeof inv.outstandingPaise === 'number'
                            ? inv.outstandingPaise
                            : inv.status === 'PAID'
                              ? 0
                              : Math.max(0, netPayable - paid);
                        const overdue = isInvoiceOverdue(inv, todayIso);
                        return (
                          <TableRow key={inv.id}>
                            <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                              {(invoices.page - 1) * invoices.pageSize + i + 1}
                            </TableCell>
                            <TableCell>
                              <button
                                type="button"
                                onClick={() => setDetailInvoiceId(inv.id)}
                                className="font-mono text-xs font-semibold text-fk-blue hover:underline "
                              >
                                {inv.invoiceNumber}
                              </button>
                            </TableCell>
                            <TableCell>
                              <span className="text-fk-ink ">{studentLabel(inv.studentId)}</span>
                            </TableCell>
                            <TableCell className="text-xs text-fk-muted ">
                              <div>{String(inv.billingMonth).padStart(2, '0')}/{inv.billingYear}</div>
                              <div className="font-mono text-[11px]">{inv.invoiceType}</div>
                            </TableCell>
                            <TableCell className="text-right font-semibold tabular-nums">
                              <span className="text-fk-ink ">{formatINR(netPayable)}</span>
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              <span className="text-fk-green ">{formatINR(paid)}</span>
                            </TableCell>
                            <TableCell className="text-right font-semibold tabular-nums">
                              <span className="text-fk-ink ">{formatINR(outstanding)}</span>
                            </TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted ">
                              {inv.dueDate || '—'}
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                <Badge variant={invoiceVariant(inv.status)}>{inv.status}</Badge>
                                {overdue ? <Badge variant="danger">OVERDUE</Badge> : null}
                              </div>
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setDetailInvoiceId(inv.id)}
                                >
                                  Details
                                </Button>
                                {outstanding > 0 ? (
                                  <Button
                                    size="sm"
                                    onClick={() =>
                                      setPaymentModalCtx({
                                        studentId: inv.studentId,
                                        studentName: studentLabel(inv.studentId),
                                        initialInvoiceId: inv.id,
                                        outstandingPaise: outstanding,
                                      })
                                    }
                                  >
                                    Pay
                                  </Button>
                                ) : null}
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
              <div className="border-t border-fk-border px-4 py-3 lg:px-5">
                <ListPagination
                  page={invoices.page}
                  totalPages={invoices.totalPages}
                  total={invoices.total}
                  pageSize={invoices.pageSize}
                  onPageChange={invoices.setPage}
                  loading={invoices.loading}
                />
              </div>
            </Card>
          ) : null}

          {activeTab === 'payments' ? (
            <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
              <Card>
                <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
                  <div className="min-w-0">
                    <CardTitle>Payments Ledger</CardTitle>
                    <CardDescription className="text-xs sm:text-sm">Record payments, allocate unallocated amounts, view receipts, or reverse posted payments.</CardDescription>
                  </div>
                  <Button size="sm" className="shrink-0" onClick={() => setPaymentModalCtx({})}>
                    + Record Payment
                  </Button>
                </CardHeader>
                <ListControls
                  filters={
                    <div className="flex flex-wrap gap-2">
                      <Select
                        value={paymentFilter.status}
                        onChange={(e) => setPaymentFilter((f) => ({ ...f, status: e.target.value }))}
                        className="h-9 w-full sm:w-40"
                        aria-label="Filter payments by status"
                      >
                        <option value="">All statuses</option>
                        <option value="POSTED">POSTED</option>
                        <option value="REVERSED">REVERSED</option>
                      </Select>
                      <Select
                        value={paymentFilter.studentId}
                        onChange={(e) => setPaymentFilter((f) => ({ ...f, studentId: e.target.value }))}
                        className="h-9 w-full sm:w-52"
                        aria-label="Filter payments by student"
                      >
                        <option value="">All students</option>
                        {students.data.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.fullName} ({st.admissionNumber})
                          </option>
                        ))}
                      </Select>
                    </div>
                  }
                  page={payments.page}
                  totalPages={payments.totalPages}
                  total={payments.total}
                  pageSize={payments.pageSize}
                  onPageChange={payments.setPage}
                  loading={payments.loading}
                  showPagination={false}
                />
                <CardContent className="p-0">
                  {payments.loading ? (
                    <div className="p-4"><LoadingSkeleton rows={4} /></div>
                  ) : payments.errorMsg ? (
                    <div className="p-4">
                      <ErrorBanner title="Could not load payments" message={payments.errorMsg} onRetry={payments.reload} />
                    </div>
                  ) : payments.data.length === 0 ? (
                    <div className="p-4">
                      <EmptyState variant="plain" title="No payments" description="Recorded fee payments will appear here." />
                    </div>
                  ) : (
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Sl No</TableHead>
                          <TableHead>Student</TableHead>
                          <TableHead className="text-right tabular-nums">Amount</TableHead>
                          <TableHead>Method & Ref</TableHead>
                          <TableHead>Date</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {payments.data.map((p, i) => (
                          <TableRow key={p.id}>
                            <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                              {(payments.page - 1) * payments.pageSize + i + 1}
                            </TableCell>
                            <TableCell>
                              <span className="text-fk-ink ">{studentLabel(p.studentId)}</span>
                            </TableCell>
                            <TableCell className="text-right font-semibold tabular-nums">
                              <span className="text-fk-ink ">{formatINR(p.amountPaidPaise)}</span>
                            </TableCell>
                            <TableCell>
                              <div>{p.paymentMethod}</div>
                              {p.transactionReference ? (
                                <div className="font-mono text-xs text-fk-muted ">
                                  {p.transactionReference}
                                </div>
                              ) : null}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted ">
                              {p.paymentDate || '—'}
                            </TableCell>
                            <TableCell>
                              <Badge variant={p.status === 'POSTED' ? 'success' : 'danger'}>{p.status}</Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openReceiptViewer({ paymentId: p.id })}
                                >
                                  Receipt
                                </Button>
                                {p.status === 'POSTED' ? (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setAllocatePaymentTarget(p)}
                                  >
                                    Allocate
                                  </Button>
                                ) : null}
                                {isSuperAdmin && p.status === 'POSTED' ? (
                                  <Button
                                    variant="destructive"
                                    size="sm"
                                    onClick={() => {
                                      resetReverseError();
                                      setReverseTarget(p);
                                      setReverseReason('');
                                    }}
                                  >
                                    Reverse
                                  </Button>
                                ) : null}
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
                <div className="border-t border-fk-border px-4 py-3 lg:px-5">
                  <ListPagination
                    page={payments.page}
                    totalPages={payments.totalPages}
                    total={payments.total}
                    pageSize={payments.pageSize}
                    onPageChange={payments.setPage}
                    loading={payments.loading}
                  />
                </div>
              </Card>

              <Card>
                <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
                  <div className="min-w-0">
                    <CardTitle>Issued & Voided Receipts</CardTitle>
                    <CardDescription className="text-xs sm:text-sm">Formal payment receipts ready for printing or review.</CardDescription>
                  </div>
                </CardHeader>
                <ListControls
                  filters={
                    <Select
                      value={receiptFilter.status}
                      onChange={(e) => setReceiptFilter({ status: e.target.value })}
                      className="h-9 w-full sm:w-40"
                      aria-label="Filter receipts by status"
                    >
                      <option value="">All statuses</option>
                      <option value="ISSUED">ISSUED</option>
                      <option value="VOIDED">VOIDED</option>
                    </Select>
                  }
                  page={receipts.page}
                  totalPages={receipts.totalPages}
                  total={receipts.total}
                  pageSize={receipts.pageSize}
                  onPageChange={receipts.setPage}
                  loading={receipts.loading}
                  showPagination={false}
                />
                <CardContent className="p-0">
                  {receipts.loading ? (
                    <div className="p-4"><LoadingSkeleton rows={3} /></div>
                  ) : receipts.errorMsg ? (
                    <div className="p-4">
                      <ErrorBanner title="Could not load receipts" message={receipts.errorMsg} onRetry={receipts.reload} />
                    </div>
                  ) : receipts.data.length === 0 ? (
                    <div className="p-4"><EmptyState variant="plain" title="No receipts" description="Receipts appear automatically when payments are recorded." /></div>
                  ) : (
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Sl No</TableHead>
                          <TableHead>Receipt #</TableHead>
                          <TableHead>Student</TableHead>
                          <TableHead className="text-right tabular-nums">Amount</TableHead>
                          <TableHead>Method</TableHead>
                          <TableHead>Issued</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {receipts.data.map((r, i) => (
                          <TableRow key={r.id}>
                            <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                              {(receipts.page - 1) * receipts.pageSize + i + 1}
                            </TableCell>
                            <TableCell className="font-mono text-xs font-semibold">
                              <span className="text-fk-ink ">{r.receiptNumber}</span>
                            </TableCell>
                            <TableCell>{studentLabel(r.studentId)}</TableCell>
                            <TableCell className="text-right font-semibold tabular-nums">
                              <span className="text-fk-ink ">{formatINR(r.amountPaidPaise)}</span>
                            </TableCell>
                            <TableCell>{r.paymentMethod}</TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted ">
                              {r.issuedDate || '—'}
                            </TableCell>
                            <TableCell>
                              <Badge variant={receiptVariant(r.status)}>{r.status}</Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openReceiptViewer({ receiptId: r.id, paymentId: r.paymentId })}
                              >
                                View & Print
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
                <div className="border-t border-fk-border px-4 py-3 lg:px-5">
                  <ListPagination
                    page={receipts.page}
                    totalPages={receipts.totalPages}
                    total={receipts.total}
                    pageSize={receipts.pageSize}
                    onPageChange={receipts.setPage}
                    loading={receipts.loading}
                  />
                </div>
              </Card>

              <Card>
                <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
                  <div className="min-w-0">
                    <CardTitle>Payment Reversal History</CardTitle>
                    <CardDescription className="text-xs sm:text-sm">Full 1:1 payment reversals executed by Super Admins.</CardDescription>
                  </div>
                </CardHeader>
                <ListControls
                  page={reversals.page}
                  totalPages={reversals.totalPages}
                  total={reversals.total}
                  pageSize={reversals.pageSize}
                  onPageChange={reversals.setPage}
                  loading={reversals.loading}
                  showPagination={false}
                />
                <CardContent className="p-0">
                  {reversals.loading ? (
                    <div className="p-4"><LoadingSkeleton rows={2} /></div>
                  ) : reversals.errorMsg ? (
                    <div className="p-4">
                      <ErrorBanner title="Could not load reversals" message={reversals.errorMsg} onRetry={reversals.reload} />
                    </div>
                  ) : reversals.data.length === 0 ? (
                    <div className="p-4"><EmptyState variant="plain" title="No reversals" description="No posted payments have been reversed." /></div>
                  ) : (
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Sl No</TableHead>
                          <TableHead>Payment / Receipt</TableHead>
                          <TableHead className="text-right tabular-nums">Reversed Amount</TableHead>
                          <TableHead>Reason</TableHead>
                          <TableHead>Reversed By</TableHead>
                          <TableHead>Date</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {reversals.data.map((rev, i) => {
                          const linkedReceipt = receiptByPaymentMap.get(rev.paymentId);
                          const linkedPayment = paymentMap.get(rev.paymentId);
                          const linkedStudentId = linkedPayment?.studentId || linkedReceipt?.studentId;
                          const reversedByLabel =
                            rev.reversedByUserId && sessionData?.user?.id === rev.reversedByUserId
                              ? sessionData.user.fullName || sessionData.user.phoneNormalized || `${rev.reversedByUserId.slice(0, 8)}…`
                              : rev.reversedByUserId
                                ? `${rev.reversedByUserId.slice(0, 8)}…`
                                : '—';
                          return (
                            <TableRow key={rev.id}>
                              <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                                {(reversals.page - 1) * reversals.pageSize + i + 1}
                              </TableCell>
                              <TableCell>
                                {linkedReceipt?.receiptNumber ? (
                                  <div>
                                    <div className="font-mono text-xs font-semibold text-fk-ink ">
                                      {linkedReceipt.receiptNumber}
                                    </div>
                                    {linkedStudentId ? (
                                      <div className="text-xs text-fk-muted ">
                                        {studentLabel(linkedStudentId)}
                                      </div>
                                    ) : null}
                                  </div>
                                ) : linkedPayment ? (
                                  <div>
                                    <div className="text-fk-ink ">
                                      {studentLabel(linkedPayment.studentId)}
                                    </div>
                                    <div className="font-mono text-xs text-fk-muted ">
                                      {rev.paymentId?.slice(0, 8)}…
                                    </div>
                                  </div>
                                ) : (
                                  <span className="font-mono text-xs text-fk-muted ">
                                    {rev.paymentId ? `${rev.paymentId.slice(0, 8)}…` : '—'}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="text-right font-semibold tabular-nums">
                                <span className="text-fk-danger ">
                                  {formatINR(rev.reversedAmountPaise)}
                                </span>
                              </TableCell>
                              <TableCell>{rev.reason}</TableCell>
                              <TableCell className="text-xs text-fk-muted ">
                                <span className={sessionData?.user?.id === rev.reversedByUserId ? '' : 'font-mono'}>
                                  {reversedByLabel}
                                </span>
                              </TableCell>
                              <TableCell className="font-mono text-xs text-fk-muted ">
                                {rev.createdAt?.slice(0, 10) || '—'}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
                <div className="border-t border-fk-border px-4 py-3 lg:px-5">
                  <ListPagination
                    page={reversals.page}
                    totalPages={reversals.totalPages}
                    total={reversals.total}
                    pageSize={reversals.pageSize}
                    onPageChange={reversals.setPage}
                    loading={reversals.loading}
                  />
                </div>
              </Card>
            </div>
          ) : null}

          {activeTab === 'adjustments' ? (
            <Card>
              <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
                <div className="min-w-0">
                  <CardTitle>Fee Adjustments (OD-10)</CardTitle>
                  <CardDescription className="text-xs sm:text-sm">
                    Invoice-scoped waivers, discounts (negative paise), late fines (positive paise), and signed corrections.
                  </CardDescription>
                </div>
                <Button size="sm" className="shrink-0" onClick={() => setAdjustmentModalCtx({})}>
                  + Add Adjustment
                </Button>
              </CardHeader>
              <ListControls
                filters={
                  <div className="flex flex-wrap gap-2">
                    <Select
                      value={adjustmentFilter.status}
                      onChange={(e) => setAdjustmentFilter((f) => ({ ...f, status: e.target.value }))}
                      className="h-9 w-full sm:w-40"
                      aria-label="Filter adjustments by status"
                    >
                      <option value="">All statuses</option>
                      <option value="POSTED">POSTED</option>
                      <option value="VOIDED">VOIDED</option>
                    </Select>
                    <Select
                      value={adjustmentFilter.studentId}
                      onChange={(e) => setAdjustmentFilter((f) => ({ ...f, studentId: e.target.value }))}
                      className="h-9 w-full sm:w-52"
                      aria-label="Filter adjustments by student"
                    >
                      <option value="">All students</option>
                      {students.data.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.fullName} ({st.admissionNumber})
                        </option>
                      ))}
                    </Select>
                  </div>
                }
                page={adjustments.page}
                totalPages={adjustments.totalPages}
                total={adjustments.total}
                pageSize={adjustments.pageSize}
                onPageChange={adjustments.setPage}
                loading={adjustments.loading}
                showPagination={false}
              />
              <CardContent className="p-0">
                {adjustments.loading ? (
                  <div className="p-4"><LoadingSkeleton rows={4} /></div>
                ) : adjustments.errorMsg ? (
                  <div className="p-4">
                    <ErrorBanner title="Could not load adjustments" message={adjustments.errorMsg} onRetry={adjustments.reload} />
                  </div>
                ) : adjustments.data.length === 0 ? (
                  <div className="p-4">
                    <EmptyState variant="plain" title="No adjustments" description="Fee waivers, discounts, late fines, and corrections appear here." />
                  </div>
                ) : (
                  <Table variant="plain">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Sl No</TableHead>
                        <TableHead>Student</TableHead>
                        <TableHead>Invoice</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead className="text-right tabular-nums">Signed Amount</TableHead>
                        <TableHead>Reason</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Created</TableHead>
                        <TableHead className="text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {adjustments.data.map((adj, i) => (
                        <TableRow key={adj.id}>
                          <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                            {(adjustments.page - 1) * adjustments.pageSize + i + 1}
                          </TableCell>
                          <TableCell>
                            <span className="text-fk-ink ">{studentLabel(adj.studentId)}</span>
                          </TableCell>
                          <TableCell>
                            <button
                              type="button"
                              onClick={() => setDetailInvoiceId(adj.invoiceId)}
                              className="font-mono text-xs text-fk-blue hover:underline "
                            >
                              {invoiceLabel(adj.invoiceId)}
                            </button>
                          </TableCell>
                          <TableCell>
                            <Badge variant={adjustmentVariant(adj.adjustmentType, adj.status)}>
                              {adj.adjustmentType}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right font-semibold tabular-nums">
                            <span className="text-fk-ink ">{formatINR(adj.amountPaise)}</span>
                          </TableCell>
                          <TableCell>{adj.reason}</TableCell>
                          <TableCell>
                            <Badge variant={adj.status === 'POSTED' ? 'success' : 'default'}>{adj.status}</Badge>
                          </TableCell>
                          <TableCell className="font-mono text-xs text-fk-muted ">
                            {adj.createdAt?.slice(0, 10) || '—'}
                          </TableCell>
                          <TableCell className="text-right">
                            {adj.status === 'POSTED' ? (
                              <Button
                                size="sm"
                                variant="destructive"
                                onClick={() => {
                                  resetVoidError();
                                  setVoidTarget(adj);
                                  setVoidReason('');
                                }}
                              >
                                Void
                              </Button>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
              <div className="border-t border-fk-border px-4 py-3 lg:px-5">
                <ListPagination
                  page={adjustments.page}
                  totalPages={adjustments.totalPages}
                  total={adjustments.total}
                  pageSize={adjustments.pageSize}
                  onPageChange={adjustments.setPage}
                  loading={adjustments.loading}
                />
              </div>
            </Card>
          ) : null}

          {activeTab === 'setup' ? (
            <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
              <Card>
                <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
                  <div className="min-w-0">
                    <CardTitle>Student Balance Lookup</CardTitle>
                    <CardDescription className="text-xs sm:text-sm">Check total billed, posted adjustments, net payable, paid, and outstanding balance for any student.</CardDescription>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 px-3.5 py-3 sm:space-y-4 sm:px-5 sm:py-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="bal-search">Search Student (name or admission #)</Label>
                      <Input
                        id="bal-search"
                        value={balanceSearch}
                        onChange={(e) => handleSearchBalanceStudents(e.target.value)}
                        placeholder="Type to filter students…"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="bal-student">Select Student</Label>
                      <Select
                        id="bal-student"
                        value={balanceStudentId}
                        onChange={(e) => loadStudentBalance(e.target.value)}
                      >
                        <option value="">Choose a student…</option>
                        {studentChoices.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.fullName} ({st.admissionNumber})
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>

                  {balanceLoading ? (
                    <LoadingSkeleton rows={2} />
                  ) : balanceError ? (
                    <ErrorBanner title="Could not load student balance" message={balanceError} />
                  ) : balanceSummary ? (
                    <div className="space-y-3">
                      <StatStrip
                        items={[
                          { label: 'Total Billed', value: formatINR(balanceSummary.totalBilledPaise), color: 'ink' },
                          { label: 'Adjustments', value: formatINR(balanceSummary.totalAdjustmentsPaise), color: 'orange' },
                          { label: 'Net Payable', value: formatINR(balanceSummary.netPayablePaise), color: 'blue' },
                          { label: 'Total Paid', value: formatINR(balanceSummary.totalPaidPaise), color: 'green' },
                          { label: 'Outstanding', value: formatINR(balanceSummary.outstandingPaise), color: 'danger' },
                        ]}
                      />
                      {balanceSummary.outstandingPaise > 0 ? (
                        <div className="flex justify-end">
                          <Button
                            size="sm"
                            onClick={() =>
                              setPaymentModalCtx({
                                studentId: balanceStudentId,
                                studentName: studentLabel(balanceStudentId),
                                outstandingPaise: balanceSummary.outstandingPaise,
                              })
                            }
                          >
                            Record Payment for Student
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
                  <div className="min-w-0">
                    <CardTitle>Fee Components</CardTitle>
                    <CardDescription className="text-xs sm:text-sm">Canonical charge heads (COACHING, MESS, OTHER).</CardDescription>
                  </div>
                  <Button size="sm" variant="outline" className="shrink-0" onClick={() => setComponentDialog({ mode: 'create' })}>
                    + Add Component
                  </Button>
                </CardHeader>
                <CardContent className="p-0">
                  {components.loading ? (
                    <div className="p-4"><LoadingSkeleton rows={3} /></div>
                  ) : components.errorMsg ? (
                    <div className="p-4">
                      <ErrorBanner title="Could not load fee components" message={components.errorMsg} onRetry={components.reload} />
                    </div>
                  ) : components.data.length === 0 ? (
                    <div className="p-4"><EmptyState variant="plain" title="No fee components" description="Create COACHING, MESS, or OTHER components." /></div>
                  ) : (
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Code</TableHead>
                          <TableHead>Name</TableHead>
                          <TableHead>Description</TableHead>
                          <TableHead className="text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {components.data.map((c) => (
                          <TableRow key={c.id}>
                            <TableCell className="font-mono text-xs font-semibold">
                              <span className="text-fk-ink ">{c.code}</span>
                            </TableCell>
                            <TableCell className="font-medium">
                              <span className="text-fk-ink ">{c.name}</span>
                            </TableCell>
                            <TableCell className="text-fk-muted ">{c.description || '—'}</TableCell>
                            <TableCell className="text-right">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setComponentDialog({ mode: 'edit', component: c })}
                              >
                                Edit
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
                  <div className="min-w-0">
                    <CardTitle>Class Fee Structures</CardTitle>
                    <CardDescription className="text-xs sm:text-sm">Default monthly component amounts per academic session and class.</CardDescription>
                  </div>
                  <Button size="sm" variant="outline" className="shrink-0" onClick={() => setStructureDialog({ mode: 'create' })}>
                    + Add Fee Structure
                  </Button>
                </CardHeader>
                <ListControls
                  filters={
                    <div className="flex flex-wrap gap-2">
                      <Select
                        value={structureFilter.academicSessionId}
                        onChange={(e) => setStructureFilter((f) => ({ ...f, academicSessionId: e.target.value }))}
                        className="h-9 w-full sm:w-44"
                        aria-label="Filter structures by academic session"
                      >
                        <option value="">All sessions</option>
                        {sessions.data.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}{s.isActive ? ' (Active)' : ''}
                          </option>
                        ))}
                      </Select>
                      <Select
                        value={structureFilter.classId}
                        onChange={(e) => setStructureFilter((f) => ({ ...f, classId: e.target.value }))}
                        className="h-9 w-full sm:w-44"
                        aria-label="Filter structures by class"
                      >
                        <option value="">All classes</option>
                        {classes.data.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}{c.section ? ` - ${c.section}` : ''}
                          </option>
                        ))}
                      </Select>
                    </div>
                  }
                  page={structures.page}
                  totalPages={structures.totalPages}
                  total={structures.total}
                  pageSize={structures.pageSize}
                  onPageChange={structures.setPage}
                  loading={structures.loading}
                  showPagination={false}
                />
                <CardContent className="p-0">
                  {structures.loading ? (
                    <div className="p-4"><LoadingSkeleton rows={3} /></div>
                  ) : structures.errorMsg ? (
                    <div className="p-4">
                      <ErrorBanner title="Could not load fee structures" message={structures.errorMsg} onRetry={structures.reload} />
                    </div>
                  ) : structures.data.length === 0 ? (
                    <div className="p-4"><EmptyState variant="plain" title="No fee structures" description="Configure class fee defaults for an academic session." /></div>
                  ) : (
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Sl No</TableHead>
                          <TableHead>Session</TableHead>
                          <TableHead>Class</TableHead>
                          <TableHead>Component</TableHead>
                          <TableHead className="text-right tabular-nums">Default Amount</TableHead>
                          <TableHead>Effective From</TableHead>
                          <TableHead className="text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {structures.data.map((fs, i) => (
                          <TableRow key={fs.id}>
                            <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                              {(structures.page - 1) * structures.pageSize + i + 1}
                            </TableCell>
                            <TableCell>{sessionLabel(fs.academicSessionId)}</TableCell>
                            <TableCell>
                              <span className="text-fk-ink ">{classLabel(fs.classId)}</span>
                            </TableCell>
                            <TableCell>
                              <span className="font-medium text-fk-ink ">{fs.componentName}</span>{' '}
                              <span className="font-mono text-xs text-fk-muted">({fs.componentCode})</span>
                            </TableCell>
                            <TableCell className="text-right font-semibold tabular-nums">
                              <span className="text-fk-ink ">{formatINR(fs.defaultAmountPaise)}</span>
                            </TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted ">{fs.effectiveFrom}</TableCell>
                            <TableCell className="text-right">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setStructureDialog({ mode: 'edit', structure: fs })}
                              >
                                Edit
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
                <div className="border-t border-fk-border px-4 py-3 lg:px-5">
                  <ListPagination
                    page={structures.page}
                    totalPages={structures.totalPages}
                    total={structures.total}
                    pageSize={structures.pageSize}
                    onPageChange={structures.setPage}
                    loading={structures.loading}
                  />
                </div>
              </Card>

              <Card>
                <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
                  <div className="min-w-0">
                    <CardTitle>Student Fee Overrides (Custom Assignments)</CardTitle>
                    <CardDescription className="text-xs sm:text-sm">Per-enrollment custom fee amounts overriding class structure defaults (concessions / exemptions).</CardDescription>
                  </div>
                  <Button size="sm" variant="outline" className="shrink-0" onClick={() => setOverrideDialog({ mode: 'create' })}>
                    + Add Override
                  </Button>
                </CardHeader>
                <ListControls
                  filters={
                    <div className="flex flex-wrap gap-2">
                      <Select
                        value={overrideFilterStudentId}
                        onChange={(e) => handleOverrideFilterStudentChange(e.target.value)}
                        className="h-9 w-full sm:w-52"
                        aria-label="Filter overrides by student"
                      >
                        <option value="">All students</option>
                        {students.data.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.fullName} ({st.admissionNumber})
                          </option>
                        ))}
                      </Select>
                      {overrideFilterEnrollments.length > 0 ? (
                        <Select
                          value={overrideFilter.enrollmentId}
                          onChange={(e) => setOverrideFilter({ enrollmentId: e.target.value })}
                          className="h-9 w-full sm:w-56"
                          aria-label="Filter overrides by enrollment"
                        >
                          <option value="">All enrollments</option>
                          {overrideFilterEnrollments.map((enr) => (
                            <option key={enr.id} value={enr.id}>
                              {sessionLabel(enr.academicSessionId)} · {classLabel(enr.classId)} ({enr.enrollmentStatus})
                            </option>
                          ))}
                        </Select>
                      ) : null}
                    </div>
                  }
                  page={overrides.page}
                  totalPages={overrides.totalPages}
                  total={overrides.total}
                  pageSize={overrides.pageSize}
                  onPageChange={overrides.setPage}
                  loading={overrides.loading}
                  showPagination={false}
                />
                <CardContent className="p-0">
                  {overrides.loading ? (
                    <div className="p-4"><LoadingSkeleton rows={3} /></div>
                  ) : overrides.errorMsg ? (
                    <div className="p-4">
                      <ErrorBanner title="Could not load student fee overrides" message={overrides.errorMsg} onRetry={overrides.reload} />
                    </div>
                  ) : overrides.data.length === 0 ? (
                    <div className="p-4"><EmptyState variant="plain" title="No overrides" description="Student-specific fee concessions appear here." /></div>
                  ) : (
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Sl No</TableHead>
                          <TableHead>Enrollment</TableHead>
                          <TableHead>Component</TableHead>
                          <TableHead className="text-right tabular-nums">Custom Amount</TableHead>
                          <TableHead>Reason</TableHead>
                          <TableHead>Effective From</TableHead>
                          <TableHead className="text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {overrides.data.map((ov, i) => {
                          const enr = enrollmentMap.get(ov.enrollmentId);
                          return (
                            <TableRow key={ov.id}>
                              <TableCell className="whitespace-nowrap text-fk-muted tabular-nums">
                                {(overrides.page - 1) * overrides.pageSize + i + 1}
                              </TableCell>
                              <TableCell>
                                {enr ? (
                                  <div>
                                    <div className="text-fk-ink ">
                                      {studentLabel(enr.studentId)}
                                    </div>
                                    {enr.academicSessionId && enr.classId ? (
                                      <div className="text-xs text-fk-muted ">
                                        {sessionLabel(enr.academicSessionId)} · {classLabel(enr.classId)}
                                      </div>
                                    ) : null}
                                  </div>
                                ) : (
                                  <span className="font-mono text-xs text-fk-muted ">
                                    {ov.enrollmentId ? `${ov.enrollmentId.slice(0, 8)}…` : '—'}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell>
                                <span className="font-medium text-fk-ink ">{ov.componentName}</span>{' '}
                                <span className="font-mono text-xs text-fk-muted">({ov.componentCode})</span>
                              </TableCell>
                              <TableCell className="text-right font-semibold tabular-nums">
                                <span className="text-fk-ink ">{formatINR(ov.customAmountPaise)}</span>
                              </TableCell>
                              <TableCell>{ov.reason || '—'}</TableCell>
                              <TableCell className="font-mono text-xs text-fk-muted ">{ov.effectiveFrom}</TableCell>
                              <TableCell className="text-right">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setOverrideDialog({ mode: 'edit', override: ov })}
                                >
                                  Edit
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
                <div className="border-t border-fk-border px-4 py-3 lg:px-5">
                  <ListPagination
                    page={overrides.page}
                    totalPages={overrides.totalPages}
                    total={overrides.total}
                    pageSize={overrides.pageSize}
                    onPageChange={overrides.setPage}
                    loading={overrides.loading}
                  />
                </div>
              </Card>
            </div>
          ) : null}
            </>
          )}
        </div>

        {/* Modals & Drawers */}
        <GenerateInvoicesDialog
          open={generateOpen}
          onClose={() => setGenerateOpen(false)}
          sessions={sessions.data}
          defaultSessionId={activeSession?.id || ''}
          classes={classes.data}
          students={students.data}
          components={components.data}
          sessionLabel={sessionLabel}
          classLabel={classLabel}
          onGenerated={(summaryText) => {
            invoices.reload();
            if (balanceStudentId) loadStudentBalance(balanceStudentId);
            showToast({ variant: 'success', title: 'Invoices generated', message: summaryText });
          }}
        />

        {detailInvoiceId ? (
          <InvoiceDetailDialog
            key={detailInvoiceId}
            invoiceId={detailInvoiceId}
            onClose={() => setDetailInvoiceId(null)}
            studentLabel={studentLabel}
            receiptNumberForPayment={receiptNumberForPayment}
            todayIso={todayIso}
            onRecordPayment={(inv) => {
              setDetailInvoiceId(null);
              setPaymentModalCtx({
                studentId: inv.studentId,
                studentName: studentLabel(inv.studentId),
                initialInvoiceId: inv.id,
                outstandingPaise: inv.outstandingPaise,
              });
            }}
            onAddAdjustment={(inv) => {
              setDetailInvoiceId(null);
              setAdjustmentModalCtx({
                studentId: inv.studentId,
                enrollmentId: inv.enrollmentId,
                invoiceId: inv.id,
              });
            }}
            onVoidAdjustment={(adj) => {
              resetVoidError();
              setVoidTarget(adj);
              setVoidReason('');
            }}
            onViewReceipt={(paymentId) => openReceiptViewer({ paymentId })}
          />
        ) : null}

        <PaymentModal
          open={Boolean(paymentModalCtx)}
          onClose={() => setPaymentModalCtx(null)}
          studentId={paymentModalCtx?.studentId || ''}
          studentName={paymentModalCtx?.studentName || ''}
          students={students.data}
          initialInvoiceId={paymentModalCtx?.initialInvoiceId || ''}
          outstandingPaise={paymentModalCtx?.outstandingPaise}
          onSuccess={(result) => {
            reloadFinanceLedger();
            if (balanceStudentId) loadStudentBalance(balanceStudentId);
            showToast({
              variant: 'success',
              title: result?.idempotentReplay ? 'Payment already recorded (idempotent)' : 'Payment recorded',
              message: `Recorded ${formatINR(result?.payment?.amountPaidPaise || 0)}.`,
            });
          }}
          onReceiptIssued={(receipt, payment) => {
            const st = studentMap.get(payment?.studentId);
            setReceiptModalData({
              receipt: {
                ...receipt,
                studentId: payment?.studentId,
                amountPaidPaise: payment?.amountPaidPaise,
                paymentMethod: payment?.paymentMethod,
                paymentStatus: payment?.status,
                transactionReference: payment?.transactionReference,
              },
              studentName: st?.fullName,
              admissionNumber: st?.admissionNumber,
              transactionReference: payment?.transactionReference,
              allocations: payment?.allocations ?? [],
            });
          }}
        />

        {allocatePaymentTarget ? (
          <AllocatePaymentDialog
            key={allocatePaymentTarget.id}
            payment={allocatePaymentTarget}
            studentLabel={studentLabel}
            onClose={() => setAllocatePaymentTarget(null)}
            onAllocated={() => {
              reloadFinanceLedger();
              if (balanceStudentId) loadStudentBalance(balanceStudentId);
              showToast({
                variant: 'success',
                title: 'Payment allocated',
                message: 'Invoice balance and status updated.',
              });
            }}
          />
        ) : null}

        <Dialog
          open={Boolean(receiptModalData)}
          onClose={() => setReceiptModalData(null)}
          title="Payment Receipt"
          titleClassName="text-base"
          description="Printable official fee receipt."
          className="max-w-xl"
        >
          <div className="space-y-6">
            {receiptLoading || receiptModalData?.loading ? (
              <LoadingSkeleton rows={3} />
            ) : receiptModalData?.error ? (
              <ErrorBanner title="Receipt unavailable" message={receiptModalData.error} />
            ) : receiptModalData?.receipt ? (
              <ReceiptView
                receipt={receiptModalData.receipt}
                studentName={receiptModalData.studentName}
                admissionNumber={receiptModalData.admissionNumber}
                transactionReference={receiptModalData.transactionReference}
                allocations={receiptModalData.allocations}
              />
            ) : null}
            <div className={FORM_FOOTER}>
              <Button type="button" variant="outline" onClick={() => setReceiptModalData(null)}>
                Close
              </Button>
            </div>
          </div>
        </Dialog>

        <Dialog
          open={Boolean(reverseTarget)}
          onClose={() => {
            if (!reversing) setReverseTarget(null);
          }}
          title="Reverse Payment"
          titleClassName="text-base"
          description="Full reversal voids the receipt and re-opens affected invoices."
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              handleReverse();
            }}
            className="space-y-6"
          >
            {reverseError ? <ErrorBanner title="Payment reversal failed" message={reverseError} /> : null}

            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-fk-ink">Reversal confirmation</h3>
              <p className="text-xs text-fk-muted">
                Fields marked <span className="text-fk-danger">*</span> are required.
              </p>
              {reverseTarget ? (
                <p className="text-sm text-fk-muted">
                  Reversing payment of{' '}
                  <span className="font-semibold text-fk-ink tabular-nums">
                    {formatINR(reverseTarget.amountPaidPaise)}
                  </span>{' '}
                  via {reverseTarget.paymentMethod} for {studentLabel(reverseTarget.studentId)}.
                </p>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="reverse-reason" required>Reason</Label>
                <textarea
                  id="reverse-reason"
                  value={reverseReason}
                  onChange={(e) => setReverseReason(e.target.value)}
                  rows={3}
                  maxLength={500}
                  required
                  placeholder="Reason for reversal (required)"
                  className="w-full rounded-lg border border-fk-border bg-fk-surface px-3 py-2 text-sm text-fk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-blue"
                />
              </div>
            </section>

            <div className={FORM_FOOTER}>
              <Button type="button" variant="outline" onClick={() => setReverseTarget(null)} disabled={reversing}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={reversing || !reverseReason.trim()}
              >
                {reversing ? 'Reversing…' : 'Confirm Reversal'}
              </Button>
            </div>
          </form>
        </Dialog>

        {adjustmentModalCtx ? (
          <CreateAdjustmentDialog
            key={`${adjustmentModalCtx.studentId || ''}-${adjustmentModalCtx.invoiceId || ''}`}
            initialContext={adjustmentModalCtx}
            students={students.data}
            components={components.data}
            onClose={() => setAdjustmentModalCtx(null)}
            onCreated={() => {
              adjustments.reload();
              invoices.reload();
              if (balanceStudentId) loadStudentBalance(balanceStudentId);
              showToast({
                variant: 'success',
                title: 'Adjustment posted',
                message: 'Invoice net payable and status updated.',
              });
            }}
          />
        ) : null}

        <Dialog
          open={Boolean(voidTarget)}
          onClose={() => {
            if (!voiding) setVoidTarget(null);
          }}
          title="Void Fee Adjustment"
          titleClassName="text-base"
          description="Voiding reverses the adjustment effect on the invoice and is recorded permanently."
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              handleVoidAdjustment();
            }}
            className="space-y-6"
          >
            {voidError ? <ErrorBanner title="Could not void adjustment" message={voidError} /> : null}

            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-fk-ink">Void confirmation</h3>
              <p className="text-xs text-fk-muted">
                Fields marked <span className="text-fk-danger">*</span> are required.
              </p>
              {voidTarget ? (
                <p className="text-sm text-fk-muted">
                  Voiding {voidTarget.adjustmentType} of{' '}
                  <span className="font-semibold text-fk-ink tabular-nums">
                    {formatINR(voidTarget.amountPaise)}
                  </span>{' '}
                  ({voidTarget.reason}).
                </p>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="void-reason" required>Void Reason</Label>
                <textarea
                  id="void-reason"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  rows={3}
                  maxLength={500}
                  required
                  placeholder="Reason for voiding this adjustment"
                  className="w-full rounded-lg border border-fk-border bg-fk-surface px-3 py-2 text-sm text-fk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-blue"
                />
              </div>
            </section>

            <div className={FORM_FOOTER}>
              <Button type="button" variant="outline" onClick={() => setVoidTarget(null)} disabled={voiding}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={voiding || !voidReason.trim()}
              >
                {voiding ? 'Voiding…' : 'Confirm Void'}
              </Button>
            </div>
          </form>
        </Dialog>

        {componentDialog ? (
          <FeeComponentDialog
            key={componentDialog.component?.id || 'new-comp'}
            dialogState={componentDialog}
            onClose={() => setComponentDialog(null)}
            onSaved={() => {
              components.reload();
              showToast({ variant: 'success', title: 'Fee component saved' });
            }}
          />
        ) : null}

        {structureDialog ? (
          <FeeStructureDialog
            key={structureDialog.structure?.id || 'new-struct'}
            dialogState={structureDialog}
            sessions={sessions.data}
            defaultSessionId={activeSession?.id || ''}
            classes={classes.data}
            components={components.data}
            onClose={() => setStructureDialog(null)}
            onSaved={() => {
              structures.reload();
              showToast({ variant: 'success', title: 'Fee structure saved' });
            }}
          />
        ) : null}

        {overrideDialog ? (
          <StudentOverrideDialog
            key={overrideDialog.override?.id || 'new-override'}
            dialogState={overrideDialog}
            students={students.data}
            components={components.data}
            sessionLabel={sessionLabel}
            classLabel={classLabel}
            onClose={() => setOverrideDialog(null)}
            onSaved={() => {
              overrides.reload();
              showToast({ variant: 'success', title: 'Student fee override saved' });
            }}
          />
        ) : null}
      </PortalRoleGuard>
    </PortalShell>
  );
}

function GenerateInvoicesDialog({
  open,
  onClose,
  sessions,
  defaultSessionId,
  classes,
  students,
  components,
  sessionLabel,
  classLabel,
  onGenerated,
}) {
  const [mode, setMode] = useState('bulk');
  const today = todayIsoDate();
  const currentYear = Number.parseInt(today.slice(0, 4), 10);
  const currentMonth = Number.parseInt(today.slice(5, 7), 10);

  const [sessionId, setSessionId] = useState(defaultSessionId);
  const [classId, setClassId] = useState('');
  const [billingMonth, setBillingMonth] = useState(currentMonth);
  const [billingYear, setBillingYear] = useState(currentYear);
  const [invoiceType, setInvoiceType] = useState('COMBINED');
  const [dueDate, setDueDate] = useState(() => defaultDueDateForPeriod(currentYear, currentMonth));
  const [classEnrollments, setClassEnrollments] = useState([]);
  const [loadingEnrollments, setLoadingEnrollments] = useState(false);
  const [selectedStudentIds, setSelectedStudentIds] = useState([]);

  // Single student fields
  const [studentId, setStudentId] = useState('');
  const [studentEnrollments, setStudentEnrollments] = useState([]);
  const [enrollmentId, setEnrollmentId] = useState('');
  const [useCustomItems, setUseCustomItems] = useState(false);
  const [customItems, setCustomItems] = useState([{ feeComponentId: '', description: '', amountRupees: '' }]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const resolvedSessionId = sessionId || defaultSessionId;

  async function loadClassEnrollments(nextSessionId, nextClassId) {
    setSelectedStudentIds([]);
    if (!nextSessionId || !nextClassId) {
      setClassEnrollments([]);
      return;
    }
    setLoadingEnrollments(true);
    try {
      const res = await apiFetch(
        `/api/v1/enrollments?academicSessionId=${encodeURIComponent(nextSessionId)}&classId=${encodeURIComponent(nextClassId)}&enrollmentStatus=ACTIVE&page=1&pageSize=100`
      );
      setClassEnrollments(Array.isArray(res?.data) ? res.data : []);
    } catch {
      setClassEnrollments([]);
    } finally {
      setLoadingEnrollments(false);
    }
  }

  async function handleSingleStudentChange(nextStudentId) {
    setStudentId(nextStudentId);
    setEnrollmentId('');
    setStudentEnrollments([]);
    if (!nextStudentId) return;
    try {
      const res = await apiFetch(
        `/api/v1/students/${encodeURIComponent(nextStudentId)}/enrollments?enrollmentStatus=ACTIVE&page=1&pageSize=25`
      );
      const list = Array.isArray(res?.data) ? res.data : [];
      setStudentEnrollments(list);
      if (list[0]) setEnrollmentId(list[0].id);
    } catch {
      setStudentEnrollments([]);
    }
  }

  function toggleBulkStudent(id) {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');

    if (!dueDate) {
      setErrorMsg('Due date is required.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'bulk') {
        if (!resolvedSessionId || !classId) {
          setErrorMsg('Academic session and class are required.');
          setSubmitting(false);
          return;
        }
        const payload = {
          academicSessionId: resolvedSessionId,
          classId,
          billingMonth: Number(billingMonth),
          billingYear: Number(billingYear),
          invoiceType,
          dueDate,
          ...(selectedStudentIds.length > 0 ? { studentIds: selectedStudentIds } : {}),
        };
        const res = await apiFetch('/api/v1/finance/invoices/generate', {
          method: 'POST',
          body: payload,
        });
        const data = res?.data ?? {};
        onGenerated?.(
          `Generated ${data.generatedCount ?? 0} invoice(s); skipped ${data.skippedCount ?? 0} already billed.`
        );
        onClose();
      } else {
        if (!studentId || !enrollmentId) {
          setErrorMsg('Select a student with an active enrollment.');
          setSubmitting(false);
          return;
        }
        const payload = {
          studentId,
          enrollmentId,
          billingMonth: Number(billingMonth),
          billingYear: Number(billingYear),
          invoiceType,
          dueDate,
        };
        if (useCustomItems) {
          const parsedItems = [];
          for (const row of customItems) {
            if (!row.feeComponentId || !row.description.trim()) {
              setErrorMsg('Each custom item requires a fee component and description.');
              setSubmitting(false);
              return;
            }
            let paise;
            try {
              paise = rupeesToPaise(row.amountRupees, { allowNegative: false, allowZero: true });
            } catch (err) {
              setErrorMsg(err instanceof Error ? err.message : 'Invalid custom item amount.');
              setSubmitting(false);
              return;
            }
            parsedItems.push({
              feeComponentId: row.feeComponentId,
              description: row.description.trim(),
              amountPaise: paise,
            });
          }
          payload.items = parsedItems;
        }
        const res = await apiFetch('/api/v1/finance/invoices', {
          method: 'POST',
          body: payload,
        });
        const created = res?.data;
        onGenerated?.(`Invoice ${created?.invoiceNumber || ''} generated.`);
        onClose();
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to generate invoices.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Generate Monthly Invoices"
      titleClassName="text-base"
      description="Create Combined, Coaching-only, or Mess-only invoices using class fee structures and student overrides."
      className="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not generate invoices" message={errorMsg} /> : null}

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-fk-ink">
                {mode === 'bulk' ? 'Class billing scope' : 'Student billing scope'}
              </h3>
              <p className="text-xs text-fk-muted">
                Fields marked <span className="text-fk-danger">*</span> are required.
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant={mode === 'bulk' ? 'default' : 'outline'}
                onClick={() => {
                  setMode('bulk');
                  setErrorMsg('');
                }}
              >
                Bulk Class Billing
              </Button>
              <Button
                type="button"
                size="sm"
                variant={mode === 'single' ? 'default' : 'outline'}
                onClick={() => {
                  setMode('single');
                  setErrorMsg('');
                }}
              >
                Single Student
              </Button>
            </div>
          </div>

          {mode === 'bulk' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="gen-session" required>Academic Session</Label>
                <Select
                  id="gen-session"
                  value={resolvedSessionId}
                  onChange={(e) => {
                    setSessionId(e.target.value);
                    loadClassEnrollments(e.target.value, classId);
                  }}
                  required
                >
                  <option value="">Select session…</option>
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}{s.isActive ? ' (Active)' : ''}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="gen-class" required>Class</Label>
                <Select
                  id="gen-class"
                  value={classId}
                  onChange={(e) => {
                    setClassId(e.target.value);
                    loadClassEnrollments(resolvedSessionId, e.target.value);
                  }}
                  required
                >
                  <option value="">Select class…</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}{c.section ? ` - ${c.section}` : ''}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="gen-student" required>Student</Label>
                <Select
                  id="gen-student"
                  value={studentId}
                  onChange={(e) => handleSingleStudentChange(e.target.value)}
                  required
                >
                  <option value="">Select student…</option>
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.fullName} ({st.admissionNumber})
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="gen-enrollment" required>Active Enrollment</Label>
                <Select
                  id="gen-enrollment"
                  value={enrollmentId}
                  onChange={(e) => setEnrollmentId(e.target.value)}
                  required
                >
                  <option value="">Select enrollment…</option>
                  {studentEnrollments.map((enr) => (
                    <option key={enr.id} value={enr.id}>
                      {enr.academicSessionId || enr.classId
                        ? `${sessionLabel ? sessionLabel(enr.academicSessionId) : enr.academicSessionId?.slice(0, 8)} · ${classLabel ? classLabel(enr.classId) : enr.classId?.slice(0, 8)}${enr.rollNumber ? ` · Roll ${enr.rollNumber}` : ''}`
                        : `${enr.rollNumber ? `Roll ${enr.rollNumber} · ` : ''}${enr.id.slice(0, 8)}…`}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          )}
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Billing period &amp; schedule</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="gen-month" required>Billing Month</Label>
              <Select
                id="gen-month"
                value={String(billingMonth)}
                onChange={(e) => {
                  const nextMonth = Number(e.target.value);
                  setBillingMonth(nextMonth);
                  setDueDate(defaultDueDateForPeriod(billingYear, nextMonth));
                }}
                required
              >
                {MONTHS.map((m) => (
                  <option key={m.value} value={String(m.value)}>{m.label}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gen-year" required>Billing Year</Label>
              <Input
                id="gen-year"
                type="number"
                min="2000"
                max="2100"
                value={billingYear}
                onChange={(e) => {
                  const nextYear = Number(e.target.value);
                  setBillingYear(nextYear);
                  if (nextYear >= 2000 && nextYear <= 2100) {
                    setDueDate(defaultDueDateForPeriod(nextYear, billingMonth));
                  }
                }}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gen-type" required>Invoice Type</Label>
              <Select id="gen-type" value={invoiceType} onChange={(e) => setInvoiceType(e.target.value)} required>
                {INVOICE_TYPES.map((t) => (
                  <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gen-due" required>Due Date</Label>
              <Input id="gen-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
            </div>
          </div>
        </section>

        {mode === 'bulk' && classId ? (
          <>
            <div className="border-t border-fk-border" />

            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-fk-ink">Target students (optional)</h3>
                <span className="text-xs text-fk-muted">
                  {loadingEnrollments
                    ? 'Loading…'
                    : selectedStudentIds.length > 0
                      ? `${selectedStudentIds.length} selected`
                      : 'All active in class'}
                </span>
              </div>
              <div className="space-y-2 rounded-lg border border-fk-border p-3">
                {classEnrollments.length === 0 ? (
                  <p className="text-xs text-fk-muted">No active enrollments found for this class/session.</p>
                ) : (
                  <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
                    {classEnrollments.map((enr) => {
                      const st = students.find((s) => s.id === enr.studentId);
                      return (
                        <label key={enr.id} className="flex items-center gap-2 text-xs text-fk-ink">
                          <input
                            type="checkbox"
                            checked={selectedStudentIds.includes(enr.studentId)}
                            onChange={() => toggleBulkStudent(enr.studentId)}
                            className="h-3.5 w-3.5 rounded border-fk-border text-fk-blue"
                          />
                          <span>
                            {st ? `${st.fullName} (${st.admissionNumber})` : enr.studentId}
                            {enr.rollNumber ? ` · Roll ${enr.rollNumber}` : ''}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </>
        ) : null}

        {mode === 'single' ? (
          <>
            <div className="border-t border-fk-border" />

            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-fk-ink">Custom line items (optional)</h3>
              <div className="space-y-3 rounded-lg border border-fk-border p-3">
                <label className="flex items-center gap-2 text-sm text-fk-ink">
                  <input
                    type="checkbox"
                    checked={useCustomItems}
                    onChange={(e) => setUseCustomItems(e.target.checked)}
                    className="h-4 w-4 rounded border-fk-border text-fk-blue"
                  />
                  Specify custom line items (instead of class structure defaults)
                </label>
                {useCustomItems ? (
                  <div className="space-y-2">
                    {customItems.map((row, idx) => (
                      <div key={idx} className="grid gap-2 sm:grid-cols-12">
                        <Select
                          aria-label={`Item ${idx + 1} component`}
                          value={row.feeComponentId}
                          onChange={(e) =>
                            setCustomItems((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, feeComponentId: e.target.value } : item))
                            )
                          }
                          required={useCustomItems}
                          className="h-9 sm:col-span-4"
                        >
                          <option value="">Component…</option>
                          {components.map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </Select>
                        <Input
                          aria-label={`Item ${idx + 1} description`}
                          value={row.description}
                          onChange={(e) =>
                            setCustomItems((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, description: e.target.value } : item))
                            )
                          }
                          required={useCustomItems}
                          placeholder="Description"
                          className="h-9 sm:col-span-5"
                        />
                        <div className="flex gap-1 sm:col-span-3">
                          <Input
                            aria-label={`Item ${idx + 1} INR amount`}
                            inputMode="decimal"
                            value={row.amountRupees}
                            onChange={(e) =>
                              setCustomItems((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, amountRupees: e.target.value } : item))
                              )
                            }
                            required={useCustomItems}
                            placeholder="₹0.00"
                            className="h-9 tabular-nums"
                          />
                          {customItems.length > 1 ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => setCustomItems((prev) => prev.filter((_, i) => i !== idx))}
                            >
                              ×
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setCustomItems((prev) => [...prev, { feeComponentId: '', description: '', amountRupees: '' }])
                      }
                    >
                      + Add Line Item
                    </Button>
                  </div>
                ) : null}
              </div>
            </section>
          </>
        ) : null}

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="submit" disabled={submitting}>{submitting ? 'Generating…' : 'Generate'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function InvoiceDetailDialog({
  invoiceId,
  onClose,
  studentLabel,
  receiptNumberForPayment,
  todayIso,
  onRecordPayment,
  onAddAdjustment,
  onVoidAdjustment,
  onViewReceipt,
}) {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [invoice, setInvoice] = useState(null);
  const [allocations, setAllocations] = useState([]);
  const [adjustments, setAdjustments] = useState([]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch(`/api/v1/finance/invoices/${invoiceId}`),
      apiFetch(`/api/v1/finance/allocations?invoiceId=${encodeURIComponent(invoiceId)}&page=1&pageSize=50`),
      apiFetch(`/api/v1/finance/adjustments?invoiceId=${encodeURIComponent(invoiceId)}&page=1&pageSize=50`),
    ])
      .then(([invRes, allocRes, adjRes]) => {
        if (cancelled) return;
        setInvoice(invRes?.data ?? null);
        setAllocations(Array.isArray(allocRes?.data) ? allocRes.data : []);
        setAdjustments(Array.isArray(adjRes?.data) ? adjRes.data : []);
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err?.message || 'Unable to load invoice details.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [invoiceId]);

  const adjustmentTotal = invoice ? (invoice.adjustmentsPaise ?? invoice.adjustmentPaise ?? 0) : 0;
  const overdue = isInvoiceOverdue(invoice, todayIso);

  return (
    <Dialog
      open
      onClose={onClose}
      title={invoice ? `Invoice ${invoice.invoiceNumber}` : 'Invoice Details'}
      titleClassName="text-base"
      description={invoice ? `${studentLabel(invoice.studentId)} · ${String(invoice.billingMonth).padStart(2, '0')}/${invoice.billingYear} · ${invoice.invoiceType}` : 'Loading invoice breakdown…'}
      className="max-w-2xl"
    >
      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : errorMsg ? (
        <div className="space-y-6">
          <ErrorBanner title="Could not load invoice" message={errorMsg} />
          <div className={FORM_FOOTER}>
            <Button type="button" variant="outline" onClick={onClose}>Close</Button>
          </div>
        </div>
      ) : !invoice ? (
        <div className="space-y-6">
          <EmptyState title="Invoice not found" />
          <div className={FORM_FOOTER}>
            <Button type="button" variant="outline" onClick={onClose}>Close</Button>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={invoiceVariant(invoice.status)}>{invoice.status}</Badge>
                {overdue ? <Badge variant="danger">OVERDUE</Badge> : null}
                <span className="text-xs text-fk-muted">
                  Due {formatDisplayDate(invoice.dueDate)}
                </span>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => onAddAdjustment(invoice)}>
                  + Adjustment
                </Button>
                {invoice.outstandingPaise > 0 ? (
                  <Button size="sm" onClick={() => onRecordPayment(invoice)}>
                    Record Payment
                  </Button>
                ) : null}
              </div>
            </div>

            <StatStrip
              items={[
                { label: 'Billed', value: formatINR(invoice.totalAmountPaise), color: 'ink' },
                { label: 'Adjustments', value: formatINR(adjustmentTotal), color: 'orange' },
                { label: 'Net Payable', value: formatINR(invoice.netPayablePaise), color: 'blue' },
                { label: 'Paid', value: formatINR(invoice.paidPaise), color: 'green' },
                { label: 'Outstanding', value: formatINR(invoice.outstandingPaise), color: 'danger' },
              ]}
            />
          </section>

          <div className="border-t border-fk-border" />

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-fk-ink">
              Line Items ({invoice.items?.length || 0})
            </h3>
            {!invoice.items || invoice.items.length === 0 ? (
              <p className="text-xs text-fk-muted">No line items recorded.</p>
            ) : (
              <Table variant="default">
                <TableHeader>
                  <TableRow>
                    <TableHead>Component</TableHead>
                    <TableHead>Description</TableHead>
                    <TableHead className="text-right tabular-nums">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="text-xs">
                  {invoice.items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-mono">{item.componentCode}</TableCell>
                      <TableCell>{item.description}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        <span className="text-fk-ink">{formatINR(item.amountPaise)}</span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>

          <div className="border-t border-fk-border" />

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-fk-ink">
              Payment Allocations ({allocations.length})
            </h3>
            {allocations.length === 0 ? (
              <p className="text-xs text-fk-muted">No payment allocations applied to this invoice yet.</p>
            ) : (
              <Table variant="default">
                <TableHeader>
                  <TableRow>
                    <TableHead>Payment</TableHead>
                    <TableHead className="text-right tabular-nums">Allocated</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead className="text-right">Receipt</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="text-xs">
                  {allocations.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="font-mono">
                        {receiptNumberForPayment
                          ? receiptNumberForPayment(a.paymentId)
                          : a.paymentId
                            ? `${a.paymentId.slice(0, 8)}…`
                            : '—'}
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        <span className="text-fk-ink">{formatINR(a.allocatedAmountPaise)}</span>
                      </TableCell>
                      <TableCell>
                        <Badge variant={a.paymentStatus === 'POSTED' ? 'success' : 'danger'}>
                          {a.paymentStatus}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono">{a.createdAt?.slice(0, 10)}</TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="ghost" onClick={() => onViewReceipt(a.paymentId)}>
                          View
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>

          <div className="border-t border-fk-border" />

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-fk-ink">
              Fee Adjustments ({adjustments.length})
            </h3>
            {adjustments.length === 0 ? (
              <p className="text-xs text-fk-muted">No fee adjustments applied to this invoice.</p>
            ) : (
              <Table variant="default">
                <TableHeader>
                  <TableRow>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right tabular-nums">Amount</TableHead>
                    <TableHead>Reason</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="text-xs">
                  {adjustments.map((adj) => (
                    <TableRow key={adj.id}>
                      <TableCell>{adj.adjustmentType}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        <span className="text-fk-ink">{formatINR(adj.amountPaise)}</span>
                      </TableCell>
                      <TableCell>{adj.reason}</TableCell>
                      <TableCell>
                        <Badge variant={adj.status === 'POSTED' ? 'success' : 'default'}>{adj.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        {adj.status === 'POSTED' ? (
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => {
                              onClose();
                              onVoidAdjustment(adj);
                            }}
                          >
                            Void
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>

          <div className={FORM_FOOTER}>
            <Button type="button" variant="outline" onClick={onClose}>Close</Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function AllocatePaymentDialog({ payment, studentLabel, onClose, onAllocated }) {
  const [loading, setLoading] = useState(true);
  const [paymentDetail, setPaymentDetail] = useState(null);
  const [openInvoices, setOpenInvoices] = useState([]);
  const [invoiceId, setInvoiceId] = useState('');
  const [amountRupees, setAmountRupees] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch(`/api/v1/finance/payments/${payment.id}`),
      apiFetch(`/api/v1/finance/invoices?studentId=${encodeURIComponent(payment.studentId)}&page=1&pageSize=50`),
    ])
      .then(([payRes, invRes]) => {
        if (cancelled) return;
        const det = payRes?.data ?? null;
        setPaymentDetail(det);
        const alreadyAllocatedIds = new Set((det?.allocations || []).map((a) => a.invoiceId));
        const rows = (Array.isArray(invRes?.data) ? invRes.data : []).filter(
          (inv) => inv.status !== 'PAID' && !alreadyAllocatedIds.has(inv.id)
        );
        setOpenInvoices(rows);
        if (rows[0] && det?.unallocatedPaise > 0) {
          setInvoiceId(rows[0].id);
          const invOut =
            typeof rows[0].outstandingPaise === 'number'
              ? rows[0].outstandingPaise
              : rows[0].totalAmountPaise;
          setAmountRupees(paiseToRupeesString(Math.min(det.unallocatedPaise, invOut)));
        }
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err?.message || 'Unable to load unallocated payment state.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [payment.id, payment.studentId]);

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');
    if (!invoiceId) {
      setErrorMsg('Select a target invoice.');
      return;
    }
    let paise;
    try {
      paise = rupeesToPaise(amountRupees, { allowNegative: false, allowZero: false });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Enter a valid positive INR amount.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/v1/finance/allocations', {
        method: 'POST',
        body: {
          paymentId: payment.id,
          invoiceId,
          allocatedAmountPaise: paise,
        },
      });
      onAllocated?.();
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to allocate payment.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Allocate Unallocated Payment"
      titleClassName="text-base"
      description={`Payment for ${studentLabel(payment.studentId)} (${formatINR(payment.amountPaidPaise)}).`}
    >
      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          {errorMsg ? <ErrorBanner title="Allocation failed" message={errorMsg} /> : null}

          <div className="flex items-center justify-between rounded-lg border border-fk-border bg-fk-canvas px-3 py-2 text-sm">
            <span className="text-fk-muted">Remaining Unallocated</span>
            <span className="font-semibold text-fk-ink tabular-nums">
              {formatINR(paymentDetail?.unallocatedPaise ?? 0)}
            </span>
          </div>

          {paymentDetail?.unallocatedPaise <= 0 ? (
            <>
              <p className="text-sm text-fk-muted">
                This payment is already 100% allocated to invoices.
              </p>
              <div className={FORM_FOOTER}>
                <Button type="button" variant="outline" onClick={onClose}>Close</Button>
              </div>
            </>
          ) : openInvoices.length === 0 ? (
            <>
              <p className="text-sm text-fk-muted">
                No remaining unallocated open invoices found for this student.
              </p>
              <div className={FORM_FOOTER}>
                <Button type="button" variant="outline" onClick={onClose}>Close</Button>
              </div>
            </>
          ) : (
            <>
              <div className="border-t border-fk-border" />

              <section className="space-y-3">
                <h3 className="text-sm font-semibold text-fk-ink">Allocation details</h3>
                <p className="text-xs text-fk-muted">
                  Fields marked <span className="text-fk-danger">*</span> are required.
                </p>
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="alloc-inv" required>Target Invoice</Label>
                    <Select
                      id="alloc-inv"
                      value={invoiceId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setInvoiceId(nextId);
                        const inv = openInvoices.find((x) => x.id === nextId);
                        if (inv && paymentDetail?.unallocatedPaise > 0) {
                          const invOut =
                            typeof inv.outstandingPaise === 'number'
                              ? inv.outstandingPaise
                              : inv.totalAmountPaise;
                          setAmountRupees(paiseToRupeesString(Math.min(paymentDetail.unallocatedPaise, invOut)));
                        }
                      }}
                      required
                    >
                      <option value="">Select invoice…</option>
                      {openInvoices.map((inv) => {
                        const out =
                          typeof inv.outstandingPaise === 'number'
                            ? inv.outstandingPaise
                            : inv.totalAmountPaise;
                        return (
                          <option key={inv.id} value={inv.id}>
                            {inv.invoiceNumber} ({inv.billingMonth}/{inv.billingYear}) · Due {formatINR(out)}
                          </option>
                        );
                      })}
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="alloc-amt" required>Allocated Amount (INR ₹)</Label>
                    <Input
                      id="alloc-amt"
                      inputMode="decimal"
                      value={amountRupees}
                      onChange={(e) => setAmountRupees(e.target.value)}
                      required
                      placeholder="0.00"
                    />
                  </div>
                </div>
              </section>

              <div className={FORM_FOOTER}>
                <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? 'Allocating…' : 'Allocate'}
                </Button>
              </div>
            </>
          )}
        </form>
      )}
    </Dialog>
  );
}

function CreateAdjustmentDialog({ initialContext, students, components, onClose, onCreated }) {
  const [studentId, setStudentId] = useState(initialContext?.studentId || '');
  const [invoices, setInvoices] = useState([]);
  const [invoiceId, setInvoiceId] = useState(initialContext?.invoiceId || '');
  const [enrollmentId, setEnrollmentId] = useState(initialContext?.enrollmentId || '');
  const [feeComponentId, setFeeComponentId] = useState('');
  const [adjustmentType, setAdjustmentType] = useState('WAIVER');
  const [amountRupees, setAmountRupees] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!initialContext?.studentId) return undefined;
    let cancelled = false;
    apiFetch(
      `/api/v1/finance/invoices?studentId=${encodeURIComponent(initialContext.studentId)}&page=1&pageSize=50`
    )
      .then((res) => {
        if (!cancelled) setInvoices(Array.isArray(res?.data) ? res.data : []);
      })
      .catch(() => {
        if (!cancelled) setInvoices([]);
      });
    return () => {
      cancelled = true;
    };
  }, [initialContext?.studentId]);

  async function handleStudentChange(nextStudentId) {
    setStudentId(nextStudentId);
    setInvoiceId('');
    setEnrollmentId('');
    setInvoices([]);
    if (!nextStudentId) return;
    try {
      const res = await apiFetch(
        `/api/v1/finance/invoices?studentId=${encodeURIComponent(nextStudentId)}&page=1&pageSize=50`
      );
      const list = Array.isArray(res?.data) ? res.data : [];
      setInvoices(list);
      if (list[0]) {
        setInvoiceId(list[0].id);
        setEnrollmentId(list[0].enrollmentId);
      }
    } catch {
      setInvoices([]);
    }
  }

  function handleInvoiceChange(nextInvId) {
    setInvoiceId(nextInvId);
    const inv = invoices.find((x) => x.id === nextInvId);
    setEnrollmentId(inv?.enrollmentId || '');
  }

  function computeSignedPaise() {
    if (!amountRupees.trim()) return null;
    try {
      const raw = rupeesToPaise(amountRupees, { allowNegative: true, allowZero: false });
      if (adjustmentType === 'WAIVER' || adjustmentType === 'DISCOUNT') {
        return -Math.abs(raw);
      }
      if (adjustmentType === 'LATE_FINE') {
        return Math.abs(raw);
      }
      return raw;
    } catch {
      return null;
    }
  }

  const previewPaise = computeSignedPaise();

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');

    if (!studentId || !invoiceId || !enrollmentId) {
      setErrorMsg('Select a student and target invoice.');
      return;
    }

    let rawPaise;
    try {
      rawPaise = rupeesToPaise(amountRupees, { allowNegative: true, allowZero: false });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Enter a valid non-zero INR amount.');
      return;
    }

    let amountPaise = rawPaise;
    if (adjustmentType === 'WAIVER' || adjustmentType === 'DISCOUNT') {
      amountPaise = -Math.abs(rawPaise);
    } else if (adjustmentType === 'LATE_FINE') {
      if (rawPaise < 0) {
        setErrorMsg('LATE_FINE must be a positive amount.');
        return;
      }
      amountPaise = rawPaise;
    }

    if (!reason.trim()) {
      setErrorMsg('Reason is required.');
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch('/api/v1/finance/adjustments', {
        method: 'POST',
        body: {
          studentId,
          enrollmentId,
          invoiceId,
          feeComponentId: feeComponentId || null,
          adjustmentType,
          amountPaise,
          reason: reason.trim(),
          idempotencyKey: crypto.randomUUID(),
        },
      });
      onCreated?.();
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to post adjustment.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Create Fee Adjustment"
      titleClassName="text-base"
      description="Waivers/Discounts reduce invoice net payable; Late Fines increase it; Corrections accept signed amounts."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not post adjustment" message={errorMsg} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Student &amp; invoice</h3>
          <p className="text-xs text-fk-muted">
            Fields marked <span className="text-fk-danger">*</span> are required.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="adj-student" required>Student</Label>
              <Select
                id="adj-student"
                value={studentId}
                onChange={(e) => handleStudentChange(e.target.value)}
                disabled={Boolean(initialContext?.studentId)}
                required
              >
                <option value="">Select student…</option>
                {students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.fullName} ({st.admissionNumber})
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="adj-invoice" required>Target Invoice</Label>
              <Select
                id="adj-invoice"
                value={invoiceId}
                onChange={(e) => handleInvoiceChange(e.target.value)}
                disabled={Boolean(initialContext?.invoiceId)}
                required
              >
                <option value="">Select invoice…</option>
                {invoices.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.invoiceNumber} ({inv.billingMonth}/{inv.billingYear})
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Adjustment details</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="adj-type" required>Adjustment Type</Label>
              <Select
                id="adj-type"
                value={adjustmentType}
                onChange={(e) => setAdjustmentType(e.target.value)}
                required
              >
                {ADJUSTMENT_TYPES.map((t) => (
                  <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="adj-comp">Fee Component (optional)</Label>
              <Select
                id="adj-comp"
                value={feeComponentId}
                onChange={(e) => setFeeComponentId(e.target.value)}
              >
                <option value="">Invoice-wide</option>
                {components.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="adj-amt" required>
                {adjustmentType === 'WAIVER' || adjustmentType === 'DISCOUNT'
                  ? 'Waiver / Discount Amount (INR ₹, applied as negative credit)'
                  : adjustmentType === 'LATE_FINE'
                    ? 'Late Fine Amount (INR ₹, positive)'
                    : 'Signed Correction Amount (INR ₹, e.g. -250.00 or 250.00)'}
              </Label>
              <Input
                id="adj-amt"
                inputMode="decimal"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                required
                placeholder={adjustmentType === 'CORRECTION' ? '-250.00 or 250.00' : '500.00'}
              />
              {previewPaise !== null ? (
                <p className="text-xs text-fk-muted tabular-nums">
                  Ledger delta: <span className="font-semibold text-fk-ink">{formatINR(previewPaise)}</span>
                </p>
              ) : null}
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="adj-reason" required>Reason</Label>
              <textarea
                id="adj-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                maxLength={500}
                required
                placeholder="Reason for adjustment (required)"
                className="w-full rounded-lg border border-fk-border bg-fk-surface px-3 py-2 text-sm text-fk-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-blue"
              />
            </div>
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="submit" disabled={submitting}>{submitting ? 'Posting…' : 'Post Adjustment'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function FeeComponentDialog({ dialogState, onClose, onSaved }) {
  const isEdit = dialogState.mode === 'edit';
  const existing = dialogState.component;
  const [code, setCode] = useState(existing?.code || FEE_COMPONENT_CODES[0]);
  const [name, setName] = useState(existing?.name || '');
  const [description, setDescription] = useState(existing?.description || '');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');
    if (!name.trim()) {
      setErrorMsg('Component name is required.');
      return;
    }
    setSubmitting(true);
    try {
      if (isEdit) {
        await apiFetch(`/api/v1/finance/fee-components/${existing.id}`, {
          method: 'PATCH',
          body: { name: name.trim(), description: description.trim() || null },
        });
      } else {
        await apiFetch('/api/v1/finance/fee-components', {
          method: 'POST',
          body: { code, name: name.trim(), description: description.trim() || null },
        });
      }
      onSaved?.();
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to save fee component.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? `Edit ${existing.code} Component` : 'Add Fee Component'}
      titleClassName="text-base"
      description="Configure institute charge heads."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not save fee component" message={errorMsg} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Component details</h3>
          <p className="text-xs text-fk-muted">
            Fields marked <span className="text-fk-danger">*</span> are required.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {!isEdit ? (
              <div className="space-y-1.5">
                <Label htmlFor="comp-code" required>Code</Label>
                <Select id="comp-code" value={code} onChange={(e) => setCode(e.target.value)} required>
                  {FEE_COMPONENT_CODES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </Select>
              </div>
            ) : null}
            <div className={isEdit ? 'space-y-1.5 sm:col-span-2' : 'space-y-1.5'}>
              <Label htmlFor="comp-name" required>Name</Label>
              <Input id="comp-name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g. Coaching Fee" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="comp-desc">Description (optional)</Label>
              <Input id="comp-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Monthly tuition charge" />
            </div>
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="submit" disabled={submitting}>{submitting ? 'Saving…' : 'Save'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function FeeStructureDialog({ dialogState, sessions, defaultSessionId, classes, components, onClose, onSaved }) {
  const isEdit = dialogState.mode === 'edit';
  const existing = dialogState.structure;
  const [academicSessionId, setAcademicSessionId] = useState(existing?.academicSessionId || defaultSessionId || '');
  const [classId, setClassId] = useState(existing?.classId || '');
  const [feeComponentId, setFeeComponentId] = useState(existing?.feeComponentId || '');
  const [amountRupees, setAmountRupees] = useState(
    existing ? paiseToRupeesString(existing.defaultAmountPaise) : ''
  );
  const [effectiveFrom, setEffectiveFrom] = useState(existing?.effectiveFrom || todayIsoDate());
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');
    let defaultAmountPaise;
    try {
      defaultAmountPaise = rupeesToPaise(amountRupees, { allowNegative: false, allowZero: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Enter a valid non-negative INR amount.');
      return;
    }

    setSubmitting(true);
    try {
      if (isEdit) {
        await apiFetch(`/api/v1/finance/fee-structures/${existing.id}`, {
          method: 'PATCH',
          body: {
            defaultAmountPaise,
            ...(effectiveFrom ? { effectiveFrom } : {}),
          },
        });
      } else {
        if (!academicSessionId || !classId || !feeComponentId) {
          setErrorMsg('Session, class, and component are required.');
          setSubmitting(false);
          return;
        }
        await apiFetch('/api/v1/finance/fee-structures', {
          method: 'POST',
          body: {
            academicSessionId,
            classId,
            feeComponentId,
            defaultAmountPaise,
            ...(effectiveFrom ? { effectiveFrom } : {}),
          },
        });
      }
      onSaved?.();
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to save fee structure.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? `Edit Fee Structure (${existing.componentCode})` : 'Add Class Fee Structure'}
      titleClassName="text-base"
      description="Default monthly component amount in INR (stored as integer paise)."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not save fee structure" message={errorMsg} /> : null}

        {!isEdit ? (
          <>
            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-fk-ink">Class &amp; component</h3>
              <p className="text-xs text-fk-muted">
                Fields marked <span className="text-fk-danger">*</span> are required.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="fs-session" required>Academic Session</Label>
                  <Select id="fs-session" value={academicSessionId} onChange={(e) => setAcademicSessionId(e.target.value)} required>
                    <option value="">Select session…</option>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fs-class" required>Class</Label>
                  <Select id="fs-class" value={classId} onChange={(e) => setClassId(e.target.value)} required>
                    <option value="">Select class…</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="fs-comp" required>Fee Component</Label>
                  <Select id="fs-comp" value={feeComponentId} onChange={(e) => setFeeComponentId(e.target.value)} required>
                    <option value="">Select component…</option>
                    {components.map((c) => (
                      <option key={c.id} value={c.id}>{c.name} ({c.code})</option>
                    ))}
                  </Select>
                </div>
              </div>
            </section>

            <div className="border-t border-fk-border" />
          </>
        ) : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Fee amount &amp; schedule</h3>
          {isEdit ? (
            <p className="text-xs text-fk-muted">
              Fields marked <span className="text-fk-danger">*</span> are required.
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="fs-amt" required>Default Amount (INR ₹)</Label>
              <Input
                id="fs-amt"
                inputMode="decimal"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                required
                placeholder="1500.00"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fs-eff">Effective From</Label>
              <Input id="fs-eff" type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
            </div>
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="submit" disabled={submitting}>{submitting ? 'Saving…' : 'Save'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function StudentOverrideDialog({ dialogState, students, components, sessionLabel, classLabel, onClose, onSaved }) {
  const isEdit = dialogState.mode === 'edit';
  const existing = dialogState.override;
  const [studentId, setStudentId] = useState('');
  const [enrollments, setEnrollments] = useState([]);
  const [enrollmentId, setEnrollmentId] = useState(existing?.enrollmentId || '');
  const [feeComponentId, setFeeComponentId] = useState(existing?.feeComponentId || '');
  const [amountRupees, setAmountRupees] = useState(
    existing ? paiseToRupeesString(existing.customAmountPaise) : ''
  );
  const [reason, setReason] = useState(existing?.reason || '');
  const [effectiveFrom, setEffectiveFrom] = useState(existing?.effectiveFrom || todayIsoDate());
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  async function handleStudentChange(nextStudentId) {
    setStudentId(nextStudentId);
    setEnrollmentId('');
    setEnrollments([]);
    if (!nextStudentId) return;
    try {
      const res = await apiFetch(`/api/v1/students/${encodeURIComponent(nextStudentId)}/enrollments?page=1&pageSize=25`);
      const list = Array.isArray(res?.data) ? res.data : [];
      setEnrollments(list);
      const active = list.find((e) => e.enrollmentStatus === 'ACTIVE') || list[0];
      if (active) setEnrollmentId(active.id);
    } catch {
      setEnrollments([]);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');

    let customAmountPaise;
    try {
      customAmountPaise = rupeesToPaise(amountRupees, { allowNegative: false, allowZero: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Enter a valid non-negative INR amount.');
      return;
    }

    setSubmitting(true);
    try {
      if (isEdit) {
        await apiFetch(`/api/v1/finance/student-fee-assignments/${existing.id}`, {
          method: 'PATCH',
          body: {
            customAmountPaise,
            reason: reason.trim() || null,
            effectiveFrom,
          },
        });
      } else {
        if (!enrollmentId || !feeComponentId || !effectiveFrom) {
          setErrorMsg('Enrollment, fee component, and effective date are required.');
          setSubmitting(false);
          return;
        }
        await apiFetch('/api/v1/finance/student-fee-assignments', {
          method: 'POST',
          body: {
            enrollmentId,
            feeComponentId,
            customAmountPaise,
            reason: reason.trim() || null,
            effectiveFrom,
          },
        });
      }
      onSaved?.();
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to save student fee override.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? `Edit Fee Override (${existing.componentCode})` : 'Add Student Fee Override'}
      titleClassName="text-base"
      description="Override class default fee amount for a specific enrollment."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not save student fee override" message={errorMsg} /> : null}

        {!isEdit ? (
          <>
            <section className="space-y-3">
              <h3 className="text-sm font-semibold text-fk-ink">Student &amp; component</h3>
              <p className="text-xs text-fk-muted">
                Fields marked <span className="text-fk-danger">*</span> are required.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ov-student" required>Student</Label>
                  <Select id="ov-student" value={studentId} onChange={(e) => handleStudentChange(e.target.value)} required>
                    <option value="">Select student…</option>
                    {students.map((st) => (
                      <option key={st.id} value={st.id}>{st.fullName} ({st.admissionNumber})</option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ov-enr" required>Enrollment</Label>
                  <Select id="ov-enr" value={enrollmentId} onChange={(e) => setEnrollmentId(e.target.value)} required>
                    <option value="">Select enrollment…</option>
                    {enrollments.map((enr) => (
                      <option key={enr.id} value={enr.id}>
                        {sessionLabel(enr.academicSessionId)} · {classLabel(enr.classId)} ({enr.enrollmentStatus})
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="ov-comp" required>Fee Component</Label>
                  <Select id="ov-comp" value={feeComponentId} onChange={(e) => setFeeComponentId(e.target.value)} required>
                    <option value="">Select component…</option>
                    {components.map((c) => (
                      <option key={c.id} value={c.id}>{c.name} ({c.code})</option>
                    ))}
                  </Select>
                </div>
              </div>
            </section>

            <div className="border-t border-fk-border" />
          </>
        ) : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Override amount &amp; schedule</h3>
          {isEdit ? (
            <p className="text-xs text-fk-muted">
              Fields marked <span className="text-fk-danger">*</span> are required.
            </p>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ov-amt" required>Custom Amount (INR ₹)</Label>
              <Input
                id="ov-amt"
                inputMode="decimal"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                required
                placeholder="1000.00"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ov-eff" required>Effective From</Label>
              <Input id="ov-eff" type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} required />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ov-reason">Reason (optional)</Label>
              <Input id="ov-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Sibling concession / merit scholarship" />
            </div>
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>Cancel</Button>
          <Button type="submit" disabled={submitting}>{submitting ? 'Saving…' : 'Save'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
