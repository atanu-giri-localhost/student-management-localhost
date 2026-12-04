'use client';

import { useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useApiList } from '@/lib/auth/use-api-list';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { formatDisplayDate, todayIsoDate } from '@/lib/dates/format';
import { toCsv } from '@/lib/export/csv';
import { apiFetch } from '@/lib/http/api-client';
import { formatINR, rupeesToPaise } from '@/lib/money/format';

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

const PAYMENT_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE'];

function monthLabel(m) {
  return MONTHS.find((x) => x.value === Number(m))?.label || String(m);
}

export function TeacherPaymentsPanel({ isSuperAdmin = false }) {
  const now = new Date();
  const teachers = useApiList('/api/v1/teachers?pageSize=100');
  const sessions = useApiList('/api/v1/academic-sessions?pageSize=50');

  const [filters, setFilters] = useState({
    teacherProfileId: '',
    billingMonth: '',
    billingYear: '',
    status: '',
  });

  const list = usePaginatedList('/api/v1/finance/teacher-payments', {
    pageSize: 25,
    filters,
  });

  const [form, setForm] = useState({
    teacherProfileId: '',
    academicSessionId: '',
    billingMonth: String(now.getMonth() + 1),
    billingYear: String(now.getFullYear()),
    amountRupees: '',
    paymentDate: todayIsoDate(),
    paymentMethod: 'BANK_TRANSFER',
    referenceNumber: '',
    notes: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState('');

  const [reverseTarget, setReverseTarget] = useState(null);
  const [reverseReason, setReverseReason] = useState('');
  const [reversing, setReversing] = useState(false);
  const [reverseError, setReverseError] = useState('');

  const [voucherTarget, setVoucherTarget] = useState(null);

  async function handleRecordPayment(event) {
    event.preventDefault();
    setSubmitError('');
    setSubmitSuccess('');

    let amountPaise = 0;
    try {
      amountPaise = rupeesToPaise(form.amountRupees);
    } catch {
      setSubmitError('Enter a valid INR amount (up to 2 decimal places).');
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
        body: JSON.stringify({
          teacherProfileId: form.teacherProfileId,
          academicSessionId: form.academicSessionId || null,
          billingMonth: Number(form.billingMonth),
          billingYear: Number(form.billingYear),
          amountPaise,
          paymentDate: form.paymentDate,
          paymentMethod: form.paymentMethod,
          referenceNumber: form.referenceNumber.trim() || null,
          notes: form.notes.trim() || null,
        }),
      });
      setSubmitSuccess(
        `Recorded teacher payment ${res?.data?.voucherNumber || ''} (${formatINR(amountPaise)}).`
      );
      setForm((prev) => ({
        ...prev,
        amountRupees: '',
        referenceNumber: '',
        notes: '',
      }));
      list.reload();
    } catch (err) {
      setSubmitError(err?.message || 'Unable to record teacher payment.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmReverse(event) {
    event.preventDefault();
    if (!reverseTarget) return;
    setReversing(true);
    setReverseError('');
    try {
      await apiFetch(`/api/v1/finance/teacher-payments/${reverseTarget.id}/reverse`, {
        method: 'POST',
        body: JSON.stringify({ reason: reverseReason.trim() }),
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

  const totalPostedLoadedPaise = list.data
    .filter((p) => p.status === 'POSTED')
    .reduce((acc, p) => acc + Number(p.amountPaise || 0), 0);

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
      Teacher: p.teacherName || p.teacherProfileId,
      EmployeeCode: p.teacherEmployeeCode || '',
      BillingPeriod: `${monthLabel(p.billingMonth)} ${p.billingYear}`,
      PaymentDate: p.paymentDate,
      PaymentMethod: p.paymentMethod,
      ReferenceNumber: p.referenceNumber || '',
      AmountINR: (Number(p.amountPaise || 0) / 100).toFixed(2),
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
  void totalPostedLoadedPaise;

  return (
    <div className="space-y-4 sm:space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Record Teacher Payment</CardTitle>
          <CardDescription>
            Record salary, honorarium, or payout made to a teacher. Generates a unique voucher number (`TCH-YYYYMM-XXXX`).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleRecordPayment} className="space-y-4">
            {submitError ? <ErrorBanner title="Payment failed" message={submitError} /> : null}
            {submitSuccess ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900">
                {submitSuccess}
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="tp-teacher">Teacher</Label>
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
                <Label htmlFor="tp-month">Billing Month</Label>
                <Select
                  id="tp-month"
                  value={form.billingMonth}
                  onChange={(e) => setForm((f) => ({ ...f, billingMonth: e.target.value }))}
                >
                  {MONTHS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tp-year">Billing Year</Label>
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
                <Label htmlFor="tp-amount">Amount (INR ₹)</Label>
                <Input
                  id="tp-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="0.00"
                  value={form.amountRupees}
                  onChange={(e) => setForm((f) => ({ ...f, amountRupees: e.target.value }))}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tp-date">Payment Date</Label>
                <Input
                  id="tp-date"
                  type="date"
                  value={form.paymentDate}
                  onChange={(e) => setForm((f) => ({ ...f, paymentDate: e.target.value }))}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tp-method">Payment Method</Label>
                <Select
                  id="tp-method"
                  value={form.paymentMethod}
                  onChange={(e) => setForm((f) => ({ ...f, paymentMethod: e.target.value }))}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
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
                  {sessions.data.map((s) => (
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
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="tp-notes">Notes (Optional)</Label>
                <Input
                  id="tp-notes"
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Monthly salary, extra class honorarium, etc."
                />
              </div>
            </div>

            {hasDuplicatePeriodPayout ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
                Note: This teacher already has a posted payout for {monthLabel(form.billingMonth)} {form.billingYear}. You can still record an additional payout if intended (e.g. bonus or advance).
              </div>
            ) : null}

            <div className="flex justify-end">
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Recording…' : 'Record Teacher Payment'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Teacher Payment Ledger</CardTitle>
              <CardDescription>
                All recorded teacher payouts. Only Super Admin can reverse a posted payout.
              </CardDescription>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              <Select
                aria-label="Filter by teacher"
                value={filters.teacherProfileId}
                onChange={(e) => setFilters((f) => ({ ...f, teacherProfileId: e.target.value }))}
                className="h-9 sm:w-48"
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
                className="h-9 sm:w-28"
              >
                <option value="">All Months</option>
                {MONTHS.map((m) => (
                  <option key={m.value} value={String(m.value)}>
                    {m.label}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Filter by status"
                value={filters.status}
                onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
                className="h-9 sm:w-32"
              >
                <option value="">All Status</option>
                <option value="POSTED">POSTED</option>
                <option value="REVERSED">REVERSED</option>
              </Select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                disabled={list.loading || list.data.length === 0}
              >
                Export CSV
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {list.errorMsg ? (
            <div className="p-4">
              <ErrorBanner title="Failed to load teacher payments" message={list.errorMsg} onRetry={list.reload} />
            </div>
          ) : list.loading ? (
            <div className="p-4">
              <LoadingSkeleton rows={4} />
            </div>
          ) : list.data.length === 0 ? (
            <div className="p-4">
              <EmptyState
                title="No teacher payments recorded"
                description="Use the form above to record a teacher payout."
              />
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Sl No</TableHead>
                    <TableHead>Voucher #</TableHead>
                    <TableHead>Teacher</TableHead>
                    <TableHead>Period</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.data.map((p, i) => (
                    <TableRow key={p.id}>
                      <TableCell className="whitespace-nowrap text-fk-muted">
                        {(list.page - 1) * list.pageSize + i + 1}
                      </TableCell>
                      <TableCell className="font-mono text-xs font-semibold">{p.voucherNumber}</TableCell>
                      <TableCell>
                        <div className="font-medium text-fk-ink">{p.teacherName || p.teacherProfileId}</div>
                        {p.teacherEmployeeCode ? (
                          <div className="font-mono text-xs text-fk-muted">{p.teacherEmployeeCode}</div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs">
                        {monthLabel(p.billingMonth)} {p.billingYear}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{formatDisplayDate(p.paymentDate)}</TableCell>
                      <TableCell className="text-xs">
                        {p.paymentMethod}
                        {p.referenceNumber ? (
                          <div className="font-mono text-[11px] text-fk-muted">{p.referenceNumber}</div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right font-mono font-semibold">
                        {formatINR(p.amountPaise)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={p.status === 'POSTED' ? 'success' : 'danger'}>{p.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button variant="outline" size="sm" onClick={() => setVoucherTarget(p)}>
                            Voucher
                          </Button>
                          {isSuperAdmin && p.status === 'POSTED' ? (
                            <Button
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
          )}
        </CardContent>
      </Card>

      {voucherTarget ? (
        <Dialog
          open
          onClose={() => setVoucherTarget(null)}
          title={`Teacher Payout Voucher — ${voucherTarget.voucherNumber}`}
          description="Official institutional payout voucher."
        >
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-fk-border p-3">
              <div>
                <span className="text-xs text-fk-muted">Teacher</span>
                <p className="font-medium text-fk-ink">
                  {voucherTarget.teacherName} ({voucherTarget.teacherEmployeeCode})
                </p>
              </div>
              <div>
                <span className="text-xs text-fk-muted">Amount</span>
                <p className="font-mono font-bold text-fk-ink">{formatINR(voucherTarget.amountPaise)}</p>
              </div>
              <div>
                <span className="text-xs text-fk-muted">Billing Period</span>
                <p>{monthLabel(voucherTarget.billingMonth)} {voucherTarget.billingYear}</p>
              </div>
              <div>
                <span className="text-xs text-fk-muted">Payment Date &amp; Mode</span>
                <p>{formatDisplayDate(voucherTarget.paymentDate)} · {voucherTarget.paymentMethod}</p>
              </div>
              {voucherTarget.referenceNumber ? (
                <div className="col-span-2">
                  <span className="text-xs text-fk-muted">Reference</span>
                  <p className="font-mono text-xs">{voucherTarget.referenceNumber}</p>
                </div>
              ) : null}
              {voucherTarget.notes ? (
                <div className="col-span-2">
                  <span className="text-xs text-fk-muted">Notes</span>
                  <p>{voucherTarget.notes}</p>
                </div>
              ) : null}
              {voucherTarget.status === 'REVERSED' ? (
                <div className="col-span-2 rounded bg-rose-50 p-2 text-xs text-rose-800">
                  <strong>REVERSED:</strong> {voucherTarget.reversalReason || '—'}
                </div>
              ) : null}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => window.print()}>Print</Button>
              <Button onClick={() => setVoucherTarget(null)}>Close</Button>
            </div>
          </div>
        </Dialog>
      ) : null}

      {reverseTarget ? (
        <Dialog
          open
          onClose={() => setReverseTarget(null)}
          title={`Reverse Payout ${reverseTarget.voucherNumber}`}
          description={`Marks ${formatINR(reverseTarget.amountPaise)} payout to ${reverseTarget.teacherName} as REVERSED without deleting the audit record.`}
        >
          <form onSubmit={handleConfirmReverse} className="space-y-3">
            {reverseError ? <ErrorBanner title="Reversal failed" message={reverseError} /> : null}
            <div className="space-y-1.5">
              <Label htmlFor="tp-rev-reason">Reversal Reason</Label>
              <Input
                id="tp-rev-reason"
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                placeholder="Reason for reversing this teacher payout"
                required
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setReverseTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={reversing || !reverseReason.trim()}>
                {reversing ? 'Reversing…' : 'Confirm Reversal'}
              </Button>
            </div>
          </form>
        </Dialog>
      ) : null}
    </div>
  );
}
