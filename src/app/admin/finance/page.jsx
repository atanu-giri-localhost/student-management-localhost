'use client';

import { Suspense, useCallback, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { AdjustmentsTab } from '@/components/finance/AdjustmentsTab';
import { AllocatePaymentDialog } from '@/components/finance/AllocatePaymentDialog';
import { CreateAdjustmentDialog } from '@/components/finance/CreateAdjustmentDialog';
import { FeeComponentDialog } from '@/components/finance/FeeComponentDialog';
import { FeeSetupTab } from '@/components/finance/FeeSetupTab';
import { FeeStructureDialog } from '@/components/finance/FeeStructureDialog';
import { GenerateInvoicesDialog } from '@/components/finance/GenerateInvoicesDialog';
import { InvoiceDetailDialog } from '@/components/finance/InvoiceDetailDialog';
import { InvoicesTab } from '@/components/finance/InvoicesTab';
import { PaymentsTab } from '@/components/finance/PaymentsTab';
import { StudentOverrideDialog } from '@/components/finance/StudentOverrideDialog';
import {
  FINANCE_TABS,
  FORM_FOOTER,
  TEXTAREA_CLASSES,
  lookupClassLabel,
  lookupSessionLabel,
  lookupStudentLabel,
  resolveFinanceTab,
} from '@/components/finance/finance-helpers';
import { PaymentModal } from '@/components/finance/payment-modal';
import { ReceiptView } from '@/components/finance/receipt-view';
import { TeacherPaymentsPanel } from '@/components/finance/teacher-payments-panel';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { PlusIcon } from '@/components/ui/icons';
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

const EMPTY_INVOICE_FILTERS = {
  status: '',
  overdue: '',
  classId: '',
  studentId: '',
  billingMonth: '',
  billingYear: '',
};

const STUDENT_FEES_VIEWS = [
  { id: 'bills', tab: 'invoices', label: 'Monthly Bills' },
  { id: 'adjustments', tab: 'adjustments', label: 'Discounts & Fines' },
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

  const mobileTabRefs = useRef({});
  const studentViewRefs = useRef({});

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

  function handleRovingKeyDown(event, items, currentId, refsMap, onSelect) {
    const currentIndex = items.findIndex((item) => item.id === currentId);
    let nextIndex = -1;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % items.length;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + items.length) % items.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = items.length - 1;
    if (nextIndex === -1) return;
    event.preventDefault();
    const nextItem = items[nextIndex];
    onSelect(nextItem);
    refsMap.current[nextItem.id]?.focus();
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
        <div className="space-y-3.5 sm:space-y-6">
          {toast ? (
            <ToastBanner
              variant={toast.variant}
              title={toast.title}
              message={toast.message}
              onDismiss={clearToast}
            />
          ) : null}

          <div
            role="tablist"
            aria-label="Finance sections"
            className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-fk-border bg-fk-surface p-1.5 lg:hidden"
          >
            {FINANCE_TABS.map((tab) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`finance-tab-${tab.id}`}
                  ref={(el) => {
                    mobileTabRefs.current[tab.id] = el;
                  }}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={`finance-panel-${tab.id}`}
                  tabIndex={isSelected ? 0 : -1}
                  onClick={() => {
                    markVisited(tab.id === 'invoices' ? 'bills' : tab.id);
                    router.push(`/admin/finance?tab=${tab.id}`);
                  }}
                  onKeyDown={(e) =>
                    handleRovingKeyDown(e, FINANCE_TABS, activeTab, mobileTabRefs, (next) => {
                      markVisited(next.id === 'invoices' ? 'bills' : next.id);
                      router.push(`/admin/finance?tab=${next.id}`);
                    })
                  }
                  className={
                    isSelected
                      ? 'shrink-0 whitespace-nowrap rounded-lg bg-fk-blue px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60'
                      : 'shrink-0 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-medium text-fk-ink transition-colors hover:bg-fk-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60'
                  }
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {isAuthorized && activeTab !== 'teachers' ? (
            <div className="hidden items-center justify-end gap-2 lg:flex">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setGenerateInitialContext(null);
                  setGenerateOpen(true);
                }}
              >
                Make Monthly Bills
              </Button>
              <Button variant="cta" size="sm" onClick={() => setPaymentModalCtx({})}>
                Collect Fee
              </Button>
            </div>
          ) : null}

          <div
            id={`finance-panel-${activeTab}`}
            role="tabpanel"
            aria-labelledby={`finance-tab-${activeTab}`}
          >
            {activeTab === 'teachers' ? (
              <TeacherPaymentsPanel isSuperAdmin={isSuperAdmin} sessions={sessions.data} />
            ) : activeTab === 'invoices' ? (
              <div className="space-y-3.5 sm:space-y-5">
                <div
                  role="tablist"
                  aria-label="Student Fees views"
                  className="inline-flex w-full items-center gap-1 rounded-xl border border-fk-border bg-fk-surface p-1 sm:w-auto"
                >
                  {STUDENT_FEES_VIEWS.map((view) => {
                    const isSelected = studentFeesView === view.id;
                    return (
                      <button
                        key={view.id}
                        id={`student-fees-view-${view.id}`}
                        ref={(el) => {
                          studentViewRefs.current[view.id] = el;
                        }}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        aria-controls={`student-fees-panel-${view.id}`}
                        tabIndex={isSelected ? 0 : -1}
                        onClick={() => {
                          markVisited(view.id);
                          router.push(`/admin/finance?tab=${view.tab}`);
                        }}
                        onKeyDown={(e) =>
                          handleRovingKeyDown(
                            e,
                            STUDENT_FEES_VIEWS,
                            studentFeesView,
                            studentViewRefs,
                            (next) => {
                              markVisited(next.id);
                              router.push(`/admin/finance?tab=${next.tab}`);
                            }
                          )
                        }
                        className={
                          isSelected
                            ? 'flex-1 whitespace-nowrap rounded-lg bg-fk-blue px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60 sm:flex-none sm:text-sm'
                            : 'flex-1 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-medium text-fk-ink transition-colors hover:bg-fk-tint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60 sm:flex-none sm:text-sm'
                        }
                      >
                        {view.label}
                      </button>
                    );
                  })}
                </div>

                <div
                  id={`student-fees-panel-${studentFeesView}`}
                  role="tabpanel"
                  aria-labelledby={`student-fees-view-${studentFeesView}`}
                >
                  {studentFeesView === 'adjustments' ? (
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
                      onOpenGenerate={() => setGenerateOpen(true)}
                      onSelectInvoice={setDetailInvoiceId}
                      onPayInvoice={setPaymentModalCtx}
                    />
                  )}
                </div>
              </div>
            ) : activeTab === 'payments' ? (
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
            ) : (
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
            )}
          </div>
        </div>

        {mobileFabConfig ? (
          <button
            type="button"
            onClick={mobileFabConfig.onClick}
            aria-label={mobileFabConfig.label}
            className="fixed bottom-24 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-fk-blue text-white shadow-lg shadow-fk-blue/25 transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60 lg:hidden"
          >
            <PlusIcon className="h-6 w-6" />
          </button>
        ) : null}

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

        {detailInvoiceId ? (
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
        ) : null}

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

        {allocatePaymentTarget ? (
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
                variant="plain"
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
          <FeeComponentDialog
            key={componentDialog.component?.id || 'new-comp'}
            dialogState={componentDialog}
            onClose={() => setComponentDialog(null)}
            onSaved={() => {
              components.reload();
              showToast({ variant: 'success', title: 'Fee type saved' });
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
              showToast({ variant: 'success', title: 'Class fee rate saved' });
            }}
          />
        ) : null}

        {overrideDialog ? (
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
        ) : null}
      </PortalRoleGuard>
    </PortalShell>
  );
}
