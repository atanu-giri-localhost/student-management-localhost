'use client';

import { useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import {
  FORM_FOOTER,
  formatEnumLabel,
  MONTHS,
  TEXTAREA_CLASSES,
} from '@/components/finance/finance-helpers';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { PlusIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { formatDisplayDate, todayIsoDate } from '@/lib/dates/format';
import { toCsv } from '@/lib/export/csv';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR, paiseToRupeesString, rupeesToPaise } from '@/lib/money/format';

const PAYMENT_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE'];
const PAYMENT_STATUSES = ['POSTED', 'REVERSED'];

const INITIAL_FILTERS = {
  teacherProfileId: '',
  billingMonth: '',
  status: '',
};

const VOUCHER_PRINT_CSS = `
@media print {
  body * {
    visibility: hidden !important;
  }
  #sms-printable-voucher,
  #sms-printable-voucher * {
    visibility: visible !important;
  }
  #sms-printable-voucher {
    position: fixed !important;
    inset: 0 !important;
    width: 100% !important;
    max-width: none !important;
    margin: 0 !important;
    padding: 24px !important;
    border: none !important;
    background: #ffffff !important;
    color: #0f2547 !important;
    box-shadow: none !important;
  }
}
`;

function monthLabel(m) {
  return MONTHS.find((x) => x.value === Number(m))?.label || String(m);
}

function buildInitialForm() {
  const now = new Date();
  return {
    teacherProfileId: '',
    academicSessionId: '',
    billingMonth: String(now.getMonth() + 1),
    billingYear: String(now.getFullYear()),
    amountRupees: '',
    paymentDate: todayIsoDate(),
    paymentMethod: 'BANK_TRANSFER',
    referenceNumber: '',
    notes: '',
  };
}

/**
 * Admin panel for recording, filtering, exporting, printing, and reversing teacher payouts.
 * Uses `POST /api/v1/finance/teacher-payments` and `GET /api/v1/finance/teacher-payments`
 * with integer paise validation (`rupeesToPaise`) and exact decimal CSV export.
 *
 * @param {{
 *   isSuperAdmin?: boolean,
 *   sessions?: Array<{ id: string, name: string, isActive?: boolean }> | { data: Array<{ id: string, name: string, isActive?: boolean }> },
 *   totalPostedPaise?: number,
 * }} [props]
 */
export function TeacherPaymentsPanel({
  isSuperAdmin = false,
  sessions: sessionsProp,
  totalPostedPaise,
}) {
  const teachers = useApiList('/api/v1/teachers?pageSize=100');
  const hasSessionsProp = sessionsProp !== undefined;
  const fetchedSessions = useApiList(
    hasSessionsProp ? null : '/api/v1/academic-sessions?pageSize=50'
  );
  const sessionList = Array.isArray(sessionsProp)
    ? sessionsProp
    : Array.isArray(sessionsProp?.data)
      ? sessionsProp.data
      : fetchedSessions.data;
  const { toast, showToast, clearToast } = useToastState();

  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [billingYearInput, setBillingYearInput] = useState('');

  const validBillingYear = useMemo(() => {
    const trimmed = billingYearInput.trim();
    if (!/^\d{4}$/.test(trimmed)) return '';
    const yearNum = Number(trimmed);
    return yearNum >= 2000 && yearNum <= 2100 ? trimmed : '';
  }, [billingYearInput]);

  const queryFilters = useMemo(
    () => ({
      ...filters,
      billingYear: validBillingYear,
    }),
    [filters, validBillingYear]
  );

  const list = usePaginatedList('/api/v1/finance/teacher-payments', {
    pageSize: 25,
    filters: queryFilters,
  });

  const [recordOpen, setRecordOpen] = useState(false);
  const [form, setForm] = useState(buildInitialForm);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const [reverseTarget, setReverseTarget] = useState(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reversing, setReversing] = useState(false);
  const [reverseError, setReverseError] = useState('');

  const [voucherTarget, setVoucherTarget] = useState(null);

  const activeFilterCount =
    (filters.teacherProfileId ? 1 : 0) +
    (filters.billingMonth ? 1 : 0) +
    (billingYearInput.trim() ? 1 : 0) +
    (filters.status ? 1 : 0);

  function handleClearFilters() {
    setFilters(INITIAL_FILTERS);
    setBillingYearInput('');
  }

  function openRecordDialog() {
    setSubmitError('');
    setRecordOpen(true);
  }

  function closeRecordDialog() {
    if (submitting) return;
    setSubmitError('');
    setRecordOpen(false);
  }

  async function handleRecordPayment(event) {
    event.preventDefault();
    setSubmitError('');

    let amountPaise = 0;
    try {
      amountPaise = rupeesToPaise(form.amountRupees, { allowNegative: false, allowZero: false });
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Enter a valid INR amount greater than zero.'
      );
      return;
    }

    if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
      setSubmitError('Payment amount must be greater than zero.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/v1/finance/teacher-payments', {
        method: 'POST',
        body: {
          teacherProfileId: form.teacherProfileId,
          academicSessionId: form.academicSessionId || null,
          billingMonth: Number(form.billingMonth),
          billingYear: Number(form.billingYear),
          amountPaise,
          paymentDate: form.paymentDate,
          paymentMethod: form.paymentMethod,
          referenceNumber: form.referenceNumber.trim() || null,
          notes: form.notes.trim() || null,
        },
      });
      const voucherLabel = res?.data?.voucherNumber
        ? `Voucher ${res.data.voucherNumber}`
        : 'Payout';
      showToast({
        variant: 'success',
        title: 'Teacher payment recorded',
        message: `${voucherLabel} (${formatINR(amountPaise)}) saved.`,
      });
      setForm((prev) => ({
        ...prev,
        amountRupees: '',
        referenceNumber: '',
        notes: '',
      }));
      setRecordOpen(false);
      list.reload();
    } catch (err) {
      setSubmitError(err?.message || 'Unable to record teacher payment.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmReverse(event) {
    event.preventDefault();
    if (!isSuperAdmin) return;
    if (!reverseTarget) return;
    setReversing(true);
    setReverseError('');
    try {
      await apiFetch(`/api/v1/finance/teacher-payments/${reverseTarget.id}/reverse`, {
        method: 'POST',
        body: { reason: reverseReason.trim() },
      });
      showToast({
        variant: 'success',
        title: 'Teacher payment reversed',
        message: `Voucher ${reverseTarget.voucherNumber} marked as reversed.`,
      });
      setReverseTarget(null);
      setReverseReason('');
      list.reload();
    } catch (err) {
      setReverseError(err?.message || 'Unable to reverse teacher payment.');
    } finally {
      setReversing(false);
    }
  }

  const resolvedTotalPostedPaise =
    typeof totalPostedPaise === 'number'
      ? totalPostedPaise
      : typeof list.meta?.totalPostedPaise === 'number'
        ? list.meta.totalPostedPaise
        : undefined;
  const hasAllFilteredPosted = typeof resolvedTotalPostedPaise === 'number';

  const hasDuplicatePeriodPayout = Boolean(
    form.teacherProfileId &&
      list.data.some(
        (p) =>
          p.status === 'POSTED' &&
          p.teacherProfileId === form.teacherProfileId &&
          Number(p.billingMonth) === Number(form.billingMonth) &&
          Number(p.billingYear) === Number(form.billingYear)
      )
  );

  function handleExportCsv() {
    const csvRows = list.data.map((p) => ({
      VoucherNumber: p.voucherNumber,
      Teacher: p.teacherName || '—',
      EmployeeCode: p.teacherEmployeeCode || '',
      BillingPeriod: `${monthLabel(p.billingMonth)} ${p.billingYear}`,
      PaymentDate: p.paymentDate,
      PaymentMethod: p.paymentMethod,
      ReferenceNumber: p.referenceNumber || '',
      AmountINR: paiseToRupeesString(Number(p.amountPaise || 0)),
      Status: p.status,
      Notes: p.notes || '',
    }));
    const csv = toCsv(csvRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `teacher-payments-${todayIsoDate()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const anyDialogOpen = recordOpen || Boolean(voucherTarget) || Boolean(reverseTarget);

  return (
    <div className="space-y-5 lg:space-y-6">
      {toast ? (
        <ToastBanner
          variant={toast.variant}
          title={toast.title}
          message={toast.message}
          onDismiss={clearToast}
        />
      ) : null}

      <section aria-label="Teacher payouts summary" className="grid grid-cols-2 gap-3 lg:gap-4">
        <StatCard
          label="Total Records"
          loading={list.loading && list.data.length === 0}
          value={list.total}
          sub="Matching current filters"
        />
        <StatCard
          label="Posted Amount"
          loading={list.loading && list.data.length === 0}
          value={hasAllFilteredPosted ? formatINR(resolvedTotalPostedPaise) : '—'}
          tone={hasAllFilteredPosted && resolvedTotalPostedPaise > 0 ? 'green' : 'navy'}
          sub="Across all filtered payouts"
        />
      </section>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <CardTitle className="text-lg text-navy">Teacher Payment Ledger</CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              All recorded teacher payouts. Only Super Admin can reverse a posted payout.
            </CardDescription>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="max-sm:min-h-[44px]"
              onClick={handleExportCsv}
              disabled={list.loading || list.data.length === 0}
            >
              Export CSV (this page)
            </Button>
            <span className="hidden lg:inline-flex">
              <Button
                type="button"
                size="sm"
                onClick={openRecordDialog}
                className="shrink-0 bg-navy text-white hover:bg-navy-2"
              >
                <PlusIcon className="mr-1.5 h-4 w-4" />
                Record Payment
              </Button>
            </span>
          </div>
        </CardHeader>

        <ListControls
          showPagination={false}
          activeFilterCount={activeFilterCount}
          onClearFilters={handleClearFilters}
          filters={
            <>
              <Select
                aria-label="Filter by teacher"
                value={filters.teacherProfileId}
                onChange={(e) => setFilters((f) => ({ ...f, teacherProfileId: e.target.value }))}
                className="w-full sm:h-9 sm:w-48"
              >
                <option value="">All Teachers</option>
                {teachers.data.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Filter by month"
                value={filters.billingMonth}
                onChange={(e) => setFilters((f) => ({ ...f, billingMonth: e.target.value }))}
                className="w-full sm:h-9 sm:w-32"
              >
                <option value="">All Months</option>
                {MONTHS.map((m) => (
                  <option key={m.value} value={String(m.value)}>
                    {m.label}
                  </option>
                ))}
              </Select>
              <Input
                type="text"
                inputMode="numeric"
                maxLength={4}
                aria-label="Filter by billing year"
                placeholder="Year (YYYY)"
                value={billingYearInput}
                onChange={(e) =>
                  setBillingYearInput(e.target.value.replace(/\D/g, '').slice(0, 4))
                }
                className="w-full sm:h-9 sm:w-32"
              />
              <Select
                aria-label="Filter by status"
                value={filters.status}
                onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
                className="w-full sm:h-9 sm:w-32"
              >
                <option value="">All Status</option>
                {PAYMENT_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {formatEnumLabel(status)}
                  </option>
                ))}
              </Select>
            </>
          }
        />

        <CardContent className="p-0">
          {list.errorMsg ? (
            <div className="p-4">
              <ErrorBanner
                title="Failed to load teacher payments"
                message={list.errorMsg}
                onRetry={list.reload}
              />
            </div>
          ) : list.loading ? (
            <div className="p-4">
              <LoadingSkeleton rows={4} />
            </div>
          ) : list.data.length === 0 ? (
            <div className="p-4">
              <EmptyState
                variant="plain"
                title="No teacher payments recorded"
                description={
                  activeFilterCount > 0
                    ? 'No payouts match the current filters. Try clearing filters.'
                    : 'Use Record Payment to log a teacher payout.'
                }
              />
            </div>
          ) : (
            <>
              <div className="space-y-3 p-4 lg:hidden">
                {list.data.map((p) => (
                  <div
                    key={p.id}
                    className="space-y-2.5 rounded-xl border border-line bg-cream/40 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-fk-ink">
                          {p.voucherNumber}
                        </p>
                        <p className="mt-0.5 truncate font-semibold text-navy">
                          {p.teacherName || '—'}
                          {p.teacherEmployeeCode ? (
                            <span className="ml-1.5 font-mono text-xs font-normal text-fk-muted">
                              {p.teacherEmployeeCode}
                            </span>
                          ) : null}
                        </p>
                        <p className="text-xs text-fk-muted">
                          {monthLabel(p.billingMonth)} {p.billingYear} · {formatDisplayDate(p.paymentDate)}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <Badge variant={p.status === 'POSTED' ? 'success' : 'danger'}>
                          {p.status}
                        </Badge>
                        <span className="font-mono font-semibold tabular-nums text-navy">
                          {formatINR(p.amountPaise)}
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-fk-muted">
                      {formatEnumLabel(p.paymentMethod)}
                      {p.referenceNumber ? ` · ${p.referenceNumber}` : ''}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="flex-1 max-sm:min-h-[44px]"
                        onClick={() => setVoucherTarget(p)}
                      >
                        Voucher
                      </Button>
                      {isSuperAdmin && p.status === 'POSTED' ? (
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          className="flex-1 max-sm:min-h-[44px]"
                          onClick={() => {
                            setReverseTarget(p);
                            setReverseReason('');
                            setReverseError('');
                          }}
                        >
                          Reverse
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden lg:block">
                <Table variant="plain">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="sticky left-0 z-10 w-14 border-r border-fk-border/60 bg-fk-canvas pl-5 pr-2">
                        Sl No
                      </TableHead>
                      <TableHead>Voucher #</TableHead>
                      <TableHead>Teacher</TableHead>
                      <TableHead>Period</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Method</TableHead>
                      <TableHead className="text-right tabular-nums">Amount</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {list.data.map((p, i) => (
                      <TableRow key={p.id} className="group">
                        <TableCell className="sticky left-0 z-10 w-14 border-r border-fk-border/60 bg-fk-surface pl-5 pr-2 whitespace-nowrap text-fk-muted tabular-nums transition group-hover:bg-fk-tint">
                          {(list.page - 1) * list.pageSize + i + 1}
                        </TableCell>
                        <TableCell className="font-mono text-xs font-semibold">
                          {p.voucherNumber}
                        </TableCell>
                        <TableCell>
                          <div className="font-medium text-fk-ink">
                            {p.teacherName || '—'}
                          </div>
                          {p.teacherEmployeeCode ? (
                            <div className="font-mono text-xs text-fk-muted">
                              {p.teacherEmployeeCode}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-xs">
                          {monthLabel(p.billingMonth)} {p.billingYear}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-fk-muted">
                          {formatDisplayDate(p.paymentDate)}
                        </TableCell>
                        <TableCell className="text-xs">
                          {formatEnumLabel(p.paymentMethod)}
                          {p.referenceNumber ? (
                            <div className="font-mono text-[11px] text-fk-muted">
                              {p.referenceNumber}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="text-right font-mono font-semibold tabular-nums">
                          {formatINR(p.amountPaise)}
                        </TableCell>
                        <TableCell>
                          <Badge variant={p.status === 'POSTED' ? 'success' : 'danger'}>
                            {p.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setVoucherTarget(p)}
                            >
                              Voucher
                            </Button>
                            {isSuperAdmin && p.status === 'POSTED' ? (
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                onClick={() => {
                                  setReverseTarget(p);
                                  setReverseReason('');
                                  setReverseError('');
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
              </div>
            </>
          )}
        </CardContent>

        <div className="border-t border-fk-border px-4 py-3 sm:px-5">
          <ListPagination
            page={list.page}
            totalPages={list.totalPages}
            total={list.total}
            pageSize={list.pageSize}
            onPageChange={list.setPage}
            loading={list.loading}
          />
        </div>
      </Card>

      <Dialog
        open={recordOpen}
        onClose={closeRecordDialog}
        title="Record Teacher Payment"
        titleClassName="text-base"
        description="Record salary, honorarium, or payout made to a teacher. Generates a unique voucher number (TCH-YYYYMM-XXXX)."
        className="max-w-xl"
      >
        <form onSubmit={handleRecordPayment} className="space-y-5">
          {submitError ? <ErrorBanner title="Payment failed" message={submitError} /> : null}

          <p className="text-xs text-fk-muted">
            Fields marked <span className="text-fk-danger">*</span> are required.
          </p>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="tp-teacher" required>
                Teacher
              </Label>
              <Select
                id="tp-teacher"
                value={form.teacherProfileId}
                onChange={(e) => setForm((f) => ({ ...f, teacherProfileId: e.target.value }))}
                required
              >
                <option value="">Select teacher…</option>
                {teachers.data.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName} ({t.employeeCode})
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tp-month" required>
                Billing Month
              </Label>
              <Select
                id="tp-month"
                value={form.billingMonth}
                onChange={(e) => setForm((f) => ({ ...f, billingMonth: e.target.value }))}
                required
              >
                {MONTHS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tp-year" required>
                Billing Year
              </Label>
              <Input
                id="tp-year"
                type="number"
                min={2000}
                max={2100}
                value={form.billingYear}
                onChange={(e) => setForm((f) => ({ ...f, billingYear: e.target.value }))}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tp-amount" required>
                Amount (INR ₹)
              </Label>
              <Input
                id="tp-amount"
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                value={form.amountRupees}
                onChange={(e) => setForm((f) => ({ ...f, amountRupees: e.target.value }))}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tp-date" required>
                Payment Date
              </Label>
              <Input
                id="tp-date"
                type="date"
                value={form.paymentDate}
                onChange={(e) => setForm((f) => ({ ...f, paymentDate: e.target.value }))}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tp-method" required>
                Payment Method
              </Label>
              <Select
                id="tp-method"
                value={form.paymentMethod}
                onChange={(e) => setForm((f) => ({ ...f, paymentMethod: e.target.value }))}
                required
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {formatEnumLabel(m)}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tp-session">Academic Session (Optional)</Label>
              <Select
                id="tp-session"
                value={form.academicSessionId}
                onChange={(e) => setForm((f) => ({ ...f, academicSessionId: e.target.value }))}
              >
                <option value="">All / General</option>
                {sessionList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="tp-ref">Reference / UTR / Cheque # (Optional)</Label>
              <Input
                id="tp-ref"
                value={form.referenceNumber}
                onChange={(e) => setForm((f) => ({ ...f, referenceNumber: e.target.value }))}
                placeholder="Bank UTR, UPI ref, or cheque number"
                maxLength={100}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="tp-notes">Notes (Optional)</Label>
              <textarea
                id="tp-notes"
                rows={2}
                maxLength={500}
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                placeholder="Monthly salary, extra class honorarium, etc."
                className={TEXTAREA_CLASSES}
              />
            </div>
          </div>

          {hasDuplicatePeriodPayout ? (
            <div className="rounded-lg border border-fk-gold bg-fk-gold/10 px-3.5 py-2 text-xs text-gold-text">
              Note: This teacher already has a posted payout for {monthLabel(form.billingMonth)}{' '}
              {form.billingYear}. You can still record an additional payout if intended (e.g. bonus
              or advance).
            </div>
          ) : null}

          <div className={FORM_FOOTER}>
            <Button
              type="button"
              variant="outline"
              onClick={closeRecordDialog}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Recording…' : 'Record Teacher Payment'}
            </Button>
          </div>
        </form>
      </Dialog>

      {voucherTarget ? (
        <Dialog
          open
          onClose={() => setVoucherTarget(null)}
          title={`Teacher Payout Voucher — ${voucherTarget.voucherNumber}`}
          titleClassName="text-base"
          description="Official institutional payout voucher."
        >
          <div id="sms-printable-voucher" className="space-y-4 text-sm">
            <style>{VOUCHER_PRINT_CSS}</style>
            <div className="flex items-start justify-between gap-3 border-b border-fk-border pb-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-fk-blue print:text-fk-ink">
                  Teacher Payout Voucher
                </p>
                <p className="mt-0.5 font-mono text-base font-semibold text-fk-ink">
                  {voucherTarget.voucherNumber}
                </p>
              </div>
              <Badge variant={voucherTarget.status === 'POSTED' ? 'success' : 'danger'}>
                {voucherTarget.status}
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-fk-border p-3">
              <div>
                <span className="text-xs text-fk-muted">Teacher</span>
                <p className="font-medium text-fk-ink">
                  {voucherTarget.teacherName || '—'}
                  {voucherTarget.teacherEmployeeCode
                    ? ` (${voucherTarget.teacherEmployeeCode})`
                    : ''}
                </p>
              </div>
              <div>
                <span className="text-xs text-fk-muted">Amount</span>
                <p className="font-mono font-bold text-fk-ink tabular-nums">
                  {formatINR(voucherTarget.amountPaise)}
                </p>
              </div>
              <div>
                <span className="text-xs text-fk-muted">Billing Period</span>
                <p className="text-fk-ink">
                  {monthLabel(voucherTarget.billingMonth)} {voucherTarget.billingYear}
                </p>
              </div>
              <div>
                <span className="text-xs text-fk-muted">Payment Date &amp; Mode</span>
                <p className="text-fk-ink">
                  {formatDisplayDate(voucherTarget.paymentDate)} ·{' '}
                  {formatEnumLabel(voucherTarget.paymentMethod)}
                </p>
              </div>
              {voucherTarget.referenceNumber ? (
                <div className="col-span-2">
                  <span className="text-xs text-fk-muted">Reference</span>
                  <p className="font-mono text-xs text-fk-ink">{voucherTarget.referenceNumber}</p>
                </div>
              ) : null}
              {voucherTarget.notes ? (
                <div className="col-span-2">
                  <span className="text-xs text-fk-muted">Notes</span>
                  <p className="text-fk-ink">{voucherTarget.notes}</p>
                </div>
              ) : null}
              {voucherTarget.status === 'REVERSED' ? (
                <div className="col-span-2 rounded border border-fk-danger bg-fk-danger/10 p-2 text-xs text-fk-danger">
                  <strong>REVERSED:</strong> {voucherTarget.reversalReason || '—'}
                </div>
              ) : null}
            </div>
          </div>
          <div className={`${FORM_FOOTER} mt-4 print:hidden`}>
            <Button type="button" variant="outline" onClick={() => window.print()}>
              Print
            </Button>
            <Button type="button" onClick={() => setVoucherTarget(null)}>
              Close
            </Button>
          </div>
        </Dialog>
      ) : null}

      {isSuperAdmin && reverseTarget ? (
        <Dialog
          open
          onClose={() => {
            if (!reversing) setReverseTarget(null);
          }}
          title={`Reverse Payout ${reverseTarget.voucherNumber}`}
          titleClassName="text-base"
          description={`Marks ${formatINR(reverseTarget.amountPaise)} payout to ${reverseTarget.teacherName || 'teacher'} as REVERSED without deleting the audit record.`}
        >
          <form onSubmit={handleConfirmReverse} className="space-y-4">
            {reverseError ? <ErrorBanner title="Reversal failed" message={reverseError} /> : null}
            <div className="space-y-1.5">
              <Label htmlFor="tp-rev-reason" required>
                Reversal Reason
              </Label>
              <textarea
                id="tp-rev-reason"
                rows={3}
                maxLength={500}
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                placeholder="Reason for reversing this teacher payout"
                className={TEXTAREA_CLASSES}
                required
              />
            </div>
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

      {!anyDialogOpen ? (
        <button
          type="button"
          onClick={openRecordDialog}
          aria-label="Record Teacher Payment"
          className="fixed bottom-24 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-navy text-white shadow-lg shadow-navy/30 transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 lg:hidden"
        >
          <PlusIcon className="h-6 w-6" />
        </button>
      ) : null}
    </div>
  );
}
