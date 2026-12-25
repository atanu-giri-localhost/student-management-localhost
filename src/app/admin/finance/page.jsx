'use client';

import { Suspense, lazy, useCallback, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { InvoicesTab } from '@/components/finance/InvoicesTab';
import {
  FINANCE_TABS,
  FORM_FOOTER,
  TEXTAREA_CLASSES,
  lookupClassLabel,
  lookupSessionLabel,
  lookupStudentLabel,
  resolveFinanceTab,
} from '@/components/finance/finance-helpers';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { PortalTabs } from '@/components/layout/portal-tabs';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { CalendarIcon, PlusIcon } from '@/components/ui/icons';
import { Label } from '@/components/ui/label';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR } from '@/lib/money/format';
import { hasAnyRole } from '@/lib/portals';

const AdjustmentsTab = lazy(() =>
  import('@/components/finance/AdjustmentsTab').then((m) => ({ default: m.AdjustmentsTab }))
);
const AllocatePaymentDialog = lazy(() =>
  import('@/components/finance/AllocatePaymentDialog').then((m) => ({
    default: m.AllocatePaymentDialog,
  }))
);
const CreateAdjustmentDialog = lazy(() =>
  import('@/components/finance/CreateAdjustmentDialog').then((m) => ({
    default: m.CreateAdjustmentDialog,
  }))
);
const FeeComponentDialog = lazy(() =>
  import('@/components/finance/FeeComponentDialog').then((m) => ({
    default: m.FeeComponentDialog,
  }))
);
const FeeSetupTab = lazy(() =>
  import('@/components/finance/FeeSetupTab').then((m) => ({ default: m.FeeSetupTab }))
);
const FeeStructureDialog = lazy(() =>
  import('@/components/finance/FeeStructureDialog').then((m) => ({
    default: m.FeeStructureDialog,
  }))
);
const GenerateInvoicesDialog = lazy(() =>
  import('@/components/finance/GenerateInvoicesDialog').then((m) => ({
    default: m.GenerateInvoicesDialog,
  }))
);
const InvoiceDetailDialog = lazy(() =>
  import('@/components/finance/InvoiceDetailDialog').then((m) => ({
    default: m.InvoiceDetailDialog,
  }))
);
const PaymentsTab = lazy(() =>
  import('@/components/finance/PaymentsTab').then((m) => ({ default: m.PaymentsTab }))
);
const StudentOverrideDialog = lazy(() =>
  import('@/components/finance/StudentOverrideDialog').then((m) => ({
    default: m.StudentOverrideDialog,
  }))
);
const PaymentModal = lazy(() =>
  import('@/components/finance/payment-modal').then((m) => ({ default: m.PaymentModal }))
);
const ReceiptView = lazy(() =>
  import('@/components/finance/receipt-view').then((m) => ({ default: m.ReceiptView }))
);
const TeacherPaymentsPanel = lazy(() =>
  import('@/components/finance/teacher-payments-panel').then((m) => ({
    default: m.TeacherPaymentsPanel,
  }))
);

const EMPTY_INVOICE_FILTERS = {
  status: '',
  overdue: '',
  classId: '',
  studentId: '',
  billingMonth: '',
  billingYear: '',
};

const FINANCE_PORTAL_TABS = FINANCE_TABS.map((tab) => ({
  key: tab.id,
  label: tab.label,
}));

const STUDENT_FEES_PORTAL_TABS = [
  { key: 'bills', tab: 'invoices', label: 'Monthly Bills' },
  { key: 'adjustments', tab: 'adjustments', label: 'Discounts & Fines' },
];

export default function AdminFinancePage() {
  return (
    <Suspense
      fallback={
        <PageContainer size="wide" padding="default">
          <LoadingSkeleton rows={4} />
        </PageContainer>
      }
    >
      <AdminFinanceContent />
    </Suspense>
  );
}

function AdminFinanceContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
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

  const rawTab = searchParams?.get('tab');
  const { activeTab, studentFeesView } = resolveFinanceTab(rawTab);
  const currentViewKey = activeTab === 'invoices' ? studentFeesView : activeTab;

  const [visitedViews, setVisitedViews] = useState(() => new Set([currentViewKey]));
  const markVisited = useCallback((viewKey) => {
    setVisitedViews((prev) => {
      if (prev.has(viewKey)) return prev;
      const next = new Set(prev);
      next.add(viewKey);
      return next;
    });
  }, []);

  const billsVisited = currentViewKey === 'bills' || visitedViews.has('bills');
  const adjustmentsVisited = currentViewKey === 'adjustments' || visitedViews.has('adjustments');
  const paymentsVisited = currentViewKey === 'payments' || visitedViews.has('payments');
  const setupVisited = currentViewKey === 'setup' || visitedViews.has('setup');
  const needsSharedCatalogs =
    billsVisited || adjustmentsVisited || paymentsVisited || setupVisited;

  // Shared reference lists (`students` removed — dialogs/filters use async StudentPicker and rows hydrate server-side)
  const sessions = useApiList(
    isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null
  );
  const classes = useApiList(
    isAuthorized && needsSharedCatalogs ? '/api/v1/classes?pageSize=100' : null
  );
  const components = useApiList(
    isAuthorized && needsSharedCatalogs ? '/api/v1/finance/fee-components?pageSize=100' : null
  );

  // Lazy tab-scoped lists
  const [invoiceFilter, setInvoiceFilter] = useState(() => ({ ...EMPTY_INVOICE_FILTERS }));
  const invoices = usePaginatedList(
    isAuthorized && billsVisited ? '/api/v1/finance/invoices' : null,
    { pageSize: 25, filters: invoiceFilter }
  );

  const [paymentFilter, setPaymentFilter] = useState({ status: '', studentId: '' });
  const payments = usePaginatedList(
    isAuthorized && paymentsVisited ? '/api/v1/finance/payments' : null,
    { pageSize: 25, filters: paymentFilter }
  );
  const [receiptFilter, setReceiptFilter] = useState({ status: '' });
  const receipts = usePaginatedList(
    isAuthorized && paymentsVisited ? '/api/v1/finance/receipts' : null,
    { pageSize: 25, filters: receiptFilter }
  );
  const reversals = usePaginatedList(
    isAuthorized && paymentsVisited ? '/api/v1/finance/reversals' : null,
    { pageSize: 25 }
  );

  const [adjustmentFilter, setAdjustmentFilter] = useState({ status: '', studentId: '' });
  const adjustments = usePaginatedList(
    isAuthorized && adjustmentsVisited ? '/api/v1/finance/adjustments' : null,
    { pageSize: 25, filters: adjustmentFilter }
  );

  const [structureFilter, setStructureFilter] = useState({ academicSessionId: '', classId: '' });
  const structures = usePaginatedList(
    isAuthorized && setupVisited ? '/api/v1/finance/fee-structures' : null,
    { pageSize: 25, filters: structureFilter }
  );
  const [overrideFilter, setOverrideFilter] = useState({ enrollmentId: '' });
  const overrides = usePaginatedList(
    isAuthorized && setupVisited ? '/api/v1/finance/student-fee-assignments' : null,
    { pageSize: 25, filters: overrideFilter }
  );

  // Modal state
  const [generateOpen, setGenerateOpen] = useState(false);
  const [generateInitialContext, setGenerateInitialContext] = useState(null);
  const [detailInvoiceId, setDetailInvoiceId] = useState(null);
  const [paymentModalCtx, setPaymentModalCtx] = useState(null);
  const [allocatePaymentTarget, setAllocatePaymentTarget] = useState(null);
  const [receiptModalData, setReceiptModalData] = useState(null);
  const [receiptLoading, setReceiptLoading] = useState(false);

  const [reverseTarget, setReverseTarget] = useState(null);
  const [reverseReason, setReverseReason] = useState('');
  const {
    submit: submitReversal,
    loading: reversing,
    errorMsg: reverseError,
    reset: resetReverseError,
  } = useApiSubmit('POST');

  const [adjustmentModalCtx, setAdjustmentModalCtx] = useState(null);
  const [voidTarget, setVoidTarget] = useState(null);
  const [voidReason, setVoidReason] = useState('');
  const {
    submit: submitVoid,
    loading: voiding,
    errorMsg: voidError,
    reset: resetVoidError,
  } = useApiSubmit('POST');

  const [componentDialog, setComponentDialog] = useState(null);
  const [structureDialog, setStructureDialog] = useState(null);
  const [overrideDialog, setOverrideDialog] = useState(null);

  // Student balance lookup
  const [balanceSearch, setBalanceSearch] = useState('');
  const [balanceSessionId, setBalanceSessionId] = useState('');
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
    for (const s of balanceStudentOptions) map.set(s.id, s);
    return map;
  }, [balanceStudentOptions]);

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

  const studentLabel = useCallback((id) => lookupStudentLabel(studentMap, id), [studentMap]);
  const sessionLabel = useCallback((id) => lookupSessionLabel(sessionMap, id), [sessionMap]);
  const classLabel = useCallback((id) => lookupClassLabel(classMap, id), [classMap]);

  const receiptNumberForPayment = useCallback(
    (paymentId) => (paymentId ? receiptByPaymentMap.get(paymentId)?.receiptNumber || '—' : '—'),
    [receiptByPaymentMap]
  );

  const reloadInvoices = invoices.reload;
  const reloadPayments = payments.reload;
  const reloadReceipts = receipts.reload;
  const reloadReversals = reversals.reload;
  const reloadAdjustments = adjustments.reload;

  const reloadFinanceLedger = useCallback(
    (scope = 'all') => {
      if (
        billsVisited &&
        (scope === 'all' ||
          scope === 'payment' ||
          scope === 'allocation' ||
          scope === 'reversal' ||
          scope === 'adjustment' ||
          scope === 'invoice')
      ) {
        reloadInvoices();
      }
      if (
        paymentsVisited &&
        (scope === 'all' || scope === 'payment' || scope === 'allocation' || scope === 'reversal')
      ) {
        reloadPayments();
        reloadReceipts();
        if (scope === 'all' || scope === 'reversal') {
          reloadReversals();
        }
      }
      if (adjustmentsVisited && (scope === 'all' || scope === 'adjustment')) {
        reloadAdjustments();
      }
    },
    [
      billsVisited,
      paymentsVisited,
      adjustmentsVisited,
      reloadInvoices,
      reloadPayments,
      reloadReceipts,
      reloadReversals,
      reloadAdjustments,
    ]
  );

  async function openReceiptViewer({ receiptId, paymentId }) {
    setReceiptLoading(true);
    setReceiptModalData({ loading: true });
    try {
      let receipt = null;
      let payment = null;
      if (receiptId && paymentId) {
        const [recRes, payRes] = await Promise.all([
          apiFetch(`/api/v1/finance/receipts/${receiptId}`),
          apiFetch(`/api/v1/finance/payments/${paymentId}`),
        ]);
        receipt = recRes?.data ?? null;
        payment = payRes?.data ?? null;
      } else if (receiptId) {
        const recRes = await apiFetch(`/api/v1/finance/receipts/${receiptId}`);
        receipt = recRes?.data ?? null;
      } else if (paymentId) {
        const payRes = await apiFetch(`/api/v1/finance/payments/${paymentId}`);
        payment = payRes?.data ?? null;
        if (payment?.receipt?.id) {
          const recRes = await apiFetch(`/api/v1/finance/receipts/${payment.receipt.id}`);
          receipt = recRes?.data ?? null;
        }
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
        studentName: receipt.studentName || payment?.studentName || st?.fullName,
        admissionNumber: receipt.admissionNumber || payment?.admissionNumber || st?.admissionNumber,
        transactionReference: receipt.transactionReference ?? payment?.transactionReference ?? null,
        allocations: receipt.allocations ?? payment?.allocations ?? [],
      });
    } catch (err) {
      setReceiptModalData({ error: err?.message || 'Unable to load receipt.' });
    } finally {
      setReceiptLoading(false);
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

  async function handleSearchBalanceStudents(query, academicSessionId) {
    const nextQuery = typeof query === 'string' ? query : '';
    const nextSessionId =
      academicSessionId !== undefined ? academicSessionId : balanceSessionId;
    setBalanceSearch(nextQuery);
    if (academicSessionId !== undefined) {
      setBalanceSessionId(academicSessionId);
    }
    const trimmed = nextQuery.trim();
    if (!trimmed && !nextSessionId) {
      setBalanceStudentOptions([]);
      return;
    }
    try {
      const params = new URLSearchParams({ page: '1', pageSize: '25' });
      if (trimmed) params.set('search', trimmed);
      if (nextSessionId) params.set('academicSessionId', nextSessionId);
      const res = await apiFetch(`/api/v1/students?${params.toString()}`);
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
      if (active) setOverrideFilter({ enrollmentId: active.id });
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
  const todayIso = todayIsoDate();
  const activeSession = sessions.data.find((s) => s.isActive) || sessions.data[0] || null;
  const studentChoices = balanceStudentOptions;

  async function handleReverse() {
    if (!isSuperAdmin || !reverseTarget) return;
    try {
      await submitReversal('/api/v1/finance/reversals', {
        paymentId: reverseTarget.id,
        reason: reverseReason.trim(),
        idempotencyKey: crypto.randomUUID(),
      });
      setReverseTarget(null);
      setReverseReason('');
      reloadFinanceLedger('reversal');
      if (balanceStudentId) loadStudentBalance(balanceStudentId);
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
      if (adjustmentsVisited) reloadAdjustments();
      if (billsVisited) reloadInvoices();
      if (balanceStudentId) loadStudentBalance(balanceStudentId);
      showToast({
        variant: 'success',
        title: 'Discount / fine cancelled',
        message: 'Invoice balance and status have been recalculated.',
      });
    } catch {
      /* error shown inline */
    }
  }

  const anyDialogOpen =
    generateOpen ||
    Boolean(detailInvoiceId) ||
    Boolean(paymentModalCtx) ||
    Boolean(allocatePaymentTarget) ||
    Boolean(receiptModalData) ||
    Boolean(reverseTarget) ||
    Boolean(adjustmentModalCtx) ||
    Boolean(voidTarget) ||
    Boolean(componentDialog) ||
    Boolean(structureDialog) ||
    Boolean(overrideDialog);

  const mobileFabConfig =
    !anyDialogOpen && isAuthorized
      ? activeTab === 'invoices' && studentFeesView === 'bills'
        ? {
            label: 'Make Monthly Bills',
            onClick: () => {
              setGenerateInitialContext(null);
              setGenerateOpen(true);
            },
          }
        : activeTab === 'payments'
          ? { label: 'Collect Fee', onClick: () => setPaymentModalCtx({}) }
          : null
      : null;

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Finance & Mess Fees"
      activePath={`/admin/finance?tab=${activeTab}`}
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
        <div className="space-y-5 lg:space-y-6">
          {toast ? (
            <ToastBanner
              variant={toast.variant}
              title={toast.title}
              message={toast.message}
              onDismiss={clearToast}
            />
          ) : null}

          <PageHeader
            title="Finance & Mess Fees"
            pill={activeSession?.name}
            pillIcon={
              activeSession?.name ? (
                <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-gold-text" />
              ) : undefined
            }
            description="Manage student monthly bills, fee collections, concessions, fee rates, and teacher payouts."
            actions={
              isAuthorized && activeTab !== 'teachers' ? (
                <div className="hidden items-center gap-2 lg:flex">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setGenerateInitialContext(null);
                      setGenerateOpen(true);
                    }}
                    className="border-line bg-white text-navy hover:border-navy hover:bg-cream-2"
                  >
                    Make Monthly Bills
                  </Button>
                  <Button
                    onClick={() => setPaymentModalCtx({})}
                    className="bg-navy text-white hover:bg-navy-2"
                  >
                    <PlusIcon className="h-4 w-4" />
                    <span>Collect Fee</span>
                  </Button>
                </div>
              ) : null
            }
          />

          <PortalTabs
            tabs={FINANCE_PORTAL_TABS}
            activeKey={activeTab}
            onChange={(tabKey) => {
              markVisited(tabKey === 'invoices' ? 'bills' : tabKey);
              router.push(`/admin/finance?tab=${tabKey}`);
            }}
            ariaLabel="Finance sections"
            className="lg:hidden"
          />

          <div
            id={`finance-panel-${activeTab}`}
            role="tabpanel"
          >
            {activeTab === 'teachers' ? (
              <Suspense fallback={<LoadingSkeleton variant="table" rows={5} columns={7} />}>
                <TeacherPaymentsPanel isSuperAdmin={isSuperAdmin} sessions={sessions.data} />
              </Suspense>
            ) : activeTab === 'invoices' ? (
              <div className="space-y-5 lg:space-y-6">
                <PortalTabs
                  tabs={STUDENT_FEES_PORTAL_TABS}
                  activeKey={studentFeesView}
                  onChange={(viewKey) => {
                    const nextView = STUDENT_FEES_PORTAL_TABS.find((v) => v.key === viewKey);
                    if (!nextView) return;
                    markVisited(nextView.key);
                    router.push(`/admin/finance?tab=${nextView.tab}`);
                  }}
                  ariaLabel="Student Fees views"
                />

                <div
                  id={`student-fees-panel-${studentFeesView}`}
                  role="tabpanel"
                >
                  {studentFeesView === 'adjustments' ? (
                    <Suspense fallback={<LoadingSkeleton variant="table" rows={5} columns={7} />}>
                      <AdjustmentsTab
                        adjustments={adjustments}
                        filter={adjustmentFilter}
                        onFilterChange={setAdjustmentFilter}
                        studentMap={studentMap}
                        invoiceMap={invoiceMap}
                        onAddAdjustment={() => setAdjustmentModalCtx({})}
                        onOpenInvoice={setDetailInvoiceId}
                        onVoidAdjustment={(adj) => {
                          resetVoidError();
                          setVoidTarget(adj);
                          setVoidReason('');
                        }}
                      />
                    </Suspense>
                  ) : (
                    <InvoicesTab
                      invoices={invoices}
                      totalOutstandingPaise={invoices.meta?.totalOutstandingPaise}
                      filters={invoiceFilter}
                      onFiltersChange={setInvoiceFilter}
                      onClearFilters={() => setInvoiceFilter({ ...EMPTY_INVOICE_FILTERS })}
                      classes={classes.data}
                      studentMap={studentMap}
                      classMap={classMap}
                      todayIso={todayIso}
                      onSelectInvoice={setDetailInvoiceId}
                      onPayInvoice={setPaymentModalCtx}
                    />
                  )}
                </div>
              </div>
            ) : activeTab === 'payments' ? (
              <Suspense fallback={<LoadingSkeleton variant="table" rows={5} columns={7} />}>
                <PaymentsTab
                  payments={payments}
                  totalCollectedPaise={payments.meta?.totalCollectedPaise}
                  receipts={receipts}
                  reversals={reversals}
                  paymentFilter={paymentFilter}
                  onPaymentFilterChange={setPaymentFilter}
                  receiptFilter={receiptFilter}
                  onReceiptFilterChange={setReceiptFilter}
                  studentMap={studentMap}
                  paymentMap={paymentMap}
                  receiptByPaymentMap={receiptByPaymentMap}
                  currentUser={sessionData.user}
                  isSuperAdmin={isSuperAdmin}
                  onViewReceipt={openReceiptViewer}
                  onAllocate={setAllocatePaymentTarget}
                  onReverse={(p) => {
                    resetReverseError();
                    setReverseTarget(p);
                    setReverseReason('');
                  }}
                />
              </Suspense>
            ) : (
              <Suspense fallback={<LoadingSkeleton variant="table" rows={5} columns={7} />}>
                <FeeSetupTab
                  sessions={sessions}
                  classes={classes}
                  components={components}
                  structures={structures}
                  structureFilter={structureFilter}
                  setStructureFilter={setStructureFilter}
                  overrides={overrides}
                  overrideFilter={overrideFilter}
                  setOverrideFilter={setOverrideFilter}
                  overrideFilterStudentId={overrideFilterStudentId}
                  overrideFilterEnrollments={overrideFilterEnrollments}
                  onOverrideFilterStudentChange={handleOverrideFilterStudentChange}
                  balanceSearch={balanceSearch}
                  balanceSessionId={balanceSessionId}
                  onBalanceSessionChange={(nextSessionId) =>
                    handleSearchBalanceStudents(balanceSearch, nextSessionId)
                  }
                  studentChoices={studentChoices}
                  balanceStudentId={balanceStudentId}
                  balanceSummary={balanceSummary}
                  balanceLoading={balanceLoading}
                  balanceError={balanceError}
                  onSearchBalanceStudents={handleSearchBalanceStudents}
                  onSelectBalanceStudent={loadStudentBalance}
                  onRecordPayment={setPaymentModalCtx}
                  onGenerateInvoice={(ctx) => {
                    setGenerateInitialContext(ctx || null);
                    setGenerateOpen(true);
                  }}
                  onOpenComponentDialog={setComponentDialog}
                  onOpenStructureDialog={setStructureDialog}
                  onOpenOverrideDialog={setOverrideDialog}
                  studentMap={studentMap}
                  sessionMap={sessionMap}
                  classMap={classMap}
                  enrollmentMap={enrollmentMap}
                />
              </Suspense>
            )}
          </div>
        </div>

        {mobileFabConfig ? (
          <button
            type="button"
            onClick={mobileFabConfig.onClick}
            aria-label={mobileFabConfig.label}
            className="fixed bottom-24 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-navy text-white shadow-lg shadow-navy/30 transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 lg:hidden"
          >
            <PlusIcon className="h-6 w-6" />
          </button>
        ) : null}

        {generateOpen ? (
          <Suspense fallback={null}>
            <GenerateInvoicesDialog
              open={generateOpen}
              initialContext={generateInitialContext}
              onClose={() => {
                setGenerateOpen(false);
                setGenerateInitialContext(null);
              }}
              sessions={sessions.data}
              defaultSessionId={activeSession?.id || ''}
              classes={classes.data}
              components={components.data}
              sessionLabel={sessionLabel}
              classLabel={classLabel}
              onGenerated={(summaryText) => {
                if (billsVisited) reloadInvoices();
                if (balanceStudentId) loadStudentBalance(balanceStudentId);
                showToast({ variant: 'success', title: 'Monthly bills created', message: summaryText });
              }}
            />
          </Suspense>
        ) : null}

        {detailInvoiceId ? (
          <Suspense fallback={null}>
            <InvoiceDetailDialog
              key={detailInvoiceId}
              invoiceId={detailInvoiceId}
              onClose={() => setDetailInvoiceId(null)}
              studentLabel={studentLabel}
              studentMap={studentMap}
              receiptNumberForPayment={receiptNumberForPayment}
              todayIso={todayIso}
              onRecordPayment={(inv) => {
                setDetailInvoiceId(null);
                setPaymentModalCtx({
                  studentId: inv.studentId,
                  studentName: inv.studentName || studentLabel(inv.studentId),
                  initialInvoiceId: inv.id,
                  outstandingPaise: inv.outstandingPaise,
                });
              }}
              onAddAdjustment={(inv) => {
                setDetailInvoiceId(null);
                setAdjustmentModalCtx({
                  studentId: inv.studentId,
                  studentName: inv.studentName || '',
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
          </Suspense>
        ) : null}

        {paymentModalCtx ? (
          <Suspense fallback={null}>
            <PaymentModal
              open={Boolean(paymentModalCtx)}
              onClose={() => setPaymentModalCtx(null)}
              studentId={paymentModalCtx?.studentId || ''}
              studentName={paymentModalCtx?.studentName || ''}
              initialInvoiceId={paymentModalCtx?.initialInvoiceId || ''}
              outstandingPaise={paymentModalCtx?.outstandingPaise}
              onSuccess={(result) => {
                reloadFinanceLedger('payment');
                if (balanceStudentId) loadStudentBalance(balanceStudentId);
                showToast({
                  variant: 'success',
                  title: result?.idempotentReplay
                    ? 'Payment already recorded (idempotent)'
                    : 'Payment recorded',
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
          </Suspense>
        ) : null}

        {allocatePaymentTarget ? (
          <Suspense fallback={null}>
            <AllocatePaymentDialog
              key={allocatePaymentTarget.id}
              payment={allocatePaymentTarget}
              studentMap={studentMap}
              invoiceMap={invoiceMap}
              onClose={() => setAllocatePaymentTarget(null)}
              onAllocated={() => {
                reloadFinanceLedger('allocation');
                if (balanceStudentId) loadStudentBalance(balanceStudentId);
                showToast({
                  variant: 'success',
                  title: 'Payment allocated',
                  message: 'Invoice balance and status updated.',
                });
              }}
            />
          </Suspense>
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
              <Suspense fallback={<LoadingSkeleton variant="plain" rows={3} />}>
                <ReceiptView
                  variant="plain"
                  receipt={receiptModalData.receipt}
                  studentName={receiptModalData.studentName}
                  admissionNumber={receiptModalData.admissionNumber}
                  transactionReference={receiptModalData.transactionReference}
                  allocations={receiptModalData.allocations}
                />
              </Suspense>
            ) : null}
            <div className={FORM_FOOTER}>
              <Button type="button" variant="outline" onClick={() => setReceiptModalData(null)}>
                Close
              </Button>
            </div>
          </div>
        </Dialog>

        {isSuperAdmin ? (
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
              {reverseError ? (
                <ErrorBanner title="Payment reversal failed" message={reverseError} />
              ) : null}
              <section className="space-y-3">
                <p className="text-xs text-fk-muted">
                  Fields marked <span className="text-fk-danger">*</span> are required.
                </p>
                {reverseTarget ? (
                  <p className="text-sm text-fk-muted">
                    Reversing payment of{' '}
                    <span className="font-semibold text-fk-ink tabular-nums">
                      {formatINR(reverseTarget.amountPaidPaise)}
                    </span>{' '}
                    via {reverseTarget.paymentMethod} for{' '}
                    {reverseTarget.studentName || studentLabel(reverseTarget.studentId)}.
                  </p>
                ) : null}
                <div className="space-y-1.5">
                  <Label htmlFor="reverse-reason" required>
                    Reason
                  </Label>
                  <textarea
                    id="reverse-reason"
                    value={reverseReason}
                    onChange={(e) => setReverseReason(e.target.value)}
                    rows={3}
                    maxLength={500}
                    required
                    placeholder="Reason for reversal (required)"
                    className={TEXTAREA_CLASSES}
                  />
                </div>
              </section>
              <div className={FORM_FOOTER}>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setReverseTarget(null)}
                  disabled={reversing}
                >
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
        ) : null}

        {adjustmentModalCtx ? (
          <Suspense fallback={null}>
            <CreateAdjustmentDialog
              key={`${adjustmentModalCtx.studentId || ''}-${adjustmentModalCtx.invoiceId || ''}`}
              initialContext={adjustmentModalCtx}
              components={components.data}
              onClose={() => setAdjustmentModalCtx(null)}
              onCreated={() => {
                if (adjustmentsVisited) reloadAdjustments();
                if (billsVisited) reloadInvoices();
                if (balanceStudentId) loadStudentBalance(balanceStudentId);
                showToast({
                  variant: 'success',
                  title: 'Discount / fine saved',
                  message: 'Invoice net payable and status updated.',
                });
              }}
            />
          </Suspense>
        ) : null}

        <Dialog
          open={Boolean(voidTarget)}
          onClose={() => {
            if (!voiding) setVoidTarget(null);
          }}
          title="Cancel Discount / Fine"
          titleClassName="text-base"
          description="Cancelling reverses this discount or fine on the bill and is recorded permanently."
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              handleVoidAdjustment();
            }}
            className="space-y-6"
          >
            {voidError ? (
              <ErrorBanner title="Could not cancel discount / fine" message={voidError} />
            ) : null}
            <section className="space-y-3">
              <p className="text-xs text-fk-muted">
                Fields marked <span className="text-fk-danger">*</span> are required.
              </p>
              {voidTarget ? (
                <p className="text-sm text-fk-muted">
                  Cancelling {voidTarget.adjustmentType} of{' '}
                  <span className="font-semibold text-fk-ink tabular-nums">
                    {formatINR(voidTarget.amountPaise)}
                  </span>{' '}
                  ({voidTarget.reason}).
                </p>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="void-reason" required>
                  Reason
                </Label>
                <textarea
                  id="void-reason"
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  rows={3}
                  maxLength={500}
                  required
                  placeholder="Reason for cancelling this discount or fine"
                  className={TEXTAREA_CLASSES}
                />
              </div>
            </section>
            <div className={FORM_FOOTER}>
              <Button
                type="button"
                variant="outline"
                onClick={() => setVoidTarget(null)}
                disabled={voiding}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={voiding || !voidReason.trim()}
              >
                {voiding ? 'Cancelling…' : 'Confirm Cancel'}
              </Button>
            </div>
          </form>
        </Dialog>

        {componentDialog ? (
          <Suspense fallback={null}>
            <FeeComponentDialog
              key={componentDialog.component?.id || 'new-comp'}
              dialogState={componentDialog}
              onClose={() => setComponentDialog(null)}
              onSaved={() => {
                components.reload();
                showToast({ variant: 'success', title: 'Fee type saved' });
              }}
            />
          </Suspense>
        ) : null}

        {structureDialog ? (
          <Suspense fallback={null}>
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
                showToast({ variant: 'success', title: 'Class fee rate saved' });
              }}
            />
          </Suspense>
        ) : null}

        {overrideDialog ? (
          <Suspense fallback={null}>
            <StudentOverrideDialog
              key={overrideDialog.override?.id || 'new-override'}
              dialogState={overrideDialog}
              components={components.data}
              sessionLabel={sessionLabel}
              classLabel={classLabel}
              onClose={() => setOverrideDialog(null)}
              onSaved={() => {
                overrides.reload();
                showToast({ variant: 'success', title: 'Custom student rate saved' });
              }}
            />
          </Suspense>
        ) : null}
      </PortalRoleGuard>
    </PortalShell>
  );
}
