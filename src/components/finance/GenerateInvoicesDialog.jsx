'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { rupeesToPaise } from '@/lib/money/format';
import { StudentPicker } from './StudentPicker';
import {
  FINANCE_MODAL_INPUT_CLASS,
  FORM_FOOTER,
  INVOICE_TYPES,
  INVOICE_TYPE_LABELS,
  MONTHS,
  defaultDueDateForPeriod,
  formatEnumLabel,
  formatFinanceLabel,
  lookupClassLabel,
  lookupSessionLabel,
  lookupStudentLabel,
  resolveStudentDisplay,
} from './finance-helpers';

let customItemSeq = 0;

function createCustomItem() {
  customItemSeq += 1;
  const id =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `custom-item-${customItemSeq}`;
  return { id, feeComponentId: '', description: '', amountRupees: '' };
}

function buildLookupMap(items) {
  const map = new Map();
  for (const item of items) {
    if (item?.id) map.set(item.id, item);
  }
  return map;
}

function formatBulkGenerateSummary(data, studentMap) {
  const generatedCount = data?.generatedCount ?? 0;
  const skippedCount = data?.skippedCount ?? 0;
  const parts = [`Created ${generatedCount} monthly bill(s); skipped ${skippedCount}.`];

  const skippedList = Array.isArray(data?.skipped) ? data.skipped : [];
  if (skippedList.length > 0) {
    const reasonCounts = new Map();
    for (const entry of skippedList) {
      const reasonText = entry?.reason ? formatEnumLabel(entry.reason) : 'Skipped';
      const existingTypes = Array.isArray(entry?.existingTypes)
        ? entry.existingTypes
            .map((t) => formatFinanceLabel(t, INVOICE_TYPE_LABELS))
            .filter((label) => label && label !== '—')
        : [];
      const key =
        existingTypes.length > 0 ? `${reasonText} (${existingTypes.join(', ')})` : reasonText;
      reasonCounts.set(key, (reasonCounts.get(key) || 0) + 1);
    }
    const reasonParts = Array.from(reasonCounts.entries()).map(
      ([label, count]) => `${label}: ${count}`
    );
    parts.push(`Skipped reasons: ${reasonParts.join('; ')}.`);
  }

  const unmatchedIds = Array.isArray(data?.unmatchedStudentIds) ? data.unmatchedStudentIds : [];
  if (unmatchedIds.length > 0) {
    const resolvedLabels = unmatchedIds
      .map((id) => lookupStudentLabel(studentMap, id))
      .filter((label) => label && label !== '—');
    if (resolvedLabels.length > 0 && resolvedLabels.length <= 3 && resolvedLabels.length === unmatchedIds.length) {
      parts.push(`Unmatched students (not active in class/session): ${resolvedLabels.join(', ')}.`);
    } else {
      parts.push(`Unmatched students (not active in class/session): ${unmatchedIds.length}.`);
    }
  }

  return parts.join(' ');
}

function GenerateInvoicesForm({
  onClose,
  initialStudentId,
  initialStudentName,
  initialSessionId,
  sessions,
  defaultSessionId,
  classes,
  students,
  components,
  sessionLabel,
  classLabel,
  onGenerated,
}) {
  const initialDate = todayIsoDate();
  const initialYear = Number.parseInt(initialDate.slice(0, 4), 10);
  const initialMonth = Number.parseInt(initialDate.slice(5, 7), 10);

  const [mode, setMode] = useState(() => (initialStudentId ? 'single' : 'bulk'));
  const [sessionId, setSessionId] = useState(() => initialSessionId || defaultSessionId || '');
  const [classId, setClassId] = useState('');
  const [billingMonth, setBillingMonth] = useState(initialMonth);
  const [billingYear, setBillingYear] = useState(initialYear);
  const [invoiceType, setInvoiceType] = useState('COMBINED');
  const [dueDate, setDueDate] = useState(() => defaultDueDateForPeriod(initialYear, initialMonth));
  const [classEnrollments, setClassEnrollments] = useState([]);
  const [loadingEnrollments, setLoadingEnrollments] = useState(false);
  const [selectedStudentIds, setSelectedStudentIds] = useState([]);

  // Single student fields
  const [studentId, setStudentId] = useState(() => initialStudentId || '');
  const [studentEnrollments, setStudentEnrollments] = useState([]);
  const [enrollmentId, setEnrollmentId] = useState('');
  const [useCustomItems, setUseCustomItems] = useState(false);
  const [customItems, setCustomItems] = useState(() => [createCustomItem()]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const enrollmentReqRef = useRef(0);

  const resolvedSessionId = sessionId || defaultSessionId;

  const sessionMap = useMemo(() => buildLookupMap(sessions), [sessions]);
  const classMap = useMemo(() => buildLookupMap(classes), [classes]);
  const studentMap = useMemo(() => buildLookupMap(students), [students]);

  const initialSelectedLabel = useMemo(() => {
    if (!studentId) return '';
    if (studentId === initialStudentId && initialStudentName) return initialStudentName;
    const label = lookupStudentLabel(studentMap, studentId);
    return label !== '—' ? label : '';
  }, [studentId, initialStudentId, initialStudentName, studentMap]);

  function resolveSessionName(id) {
    if (sessionLabel) return sessionLabel(id);
    return lookupSessionLabel(sessionMap, id);
  }

  function resolveClassName(id) {
    if (classLabel) return classLabel(id);
    return lookupClassLabel(classMap, id);
  }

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

  const loadStudentEnrollments = useCallback(async (nextStudentId, preferredSessionId = '') => {
    const reqId = enrollmentReqRef.current + 1;
    enrollmentReqRef.current = reqId;
    setStudentId(nextStudentId);
    setEnrollmentId('');
    setStudentEnrollments([]);
    if (!nextStudentId) return;
    try {
      const res = await apiFetch(
        `/api/v1/students/${encodeURIComponent(nextStudentId)}/enrollments?enrollmentStatus=ACTIVE&page=1&pageSize=25`
      );
      if (enrollmentReqRef.current !== reqId) return;
      const list = Array.isArray(res?.data) ? res.data : [];
      setStudentEnrollments(list);
      const matched = preferredSessionId
        ? list.find((enr) => enr.academicSessionId === preferredSessionId)
        : null;
      const selected = matched || list[0];
      if (selected) setEnrollmentId(selected.id);
    } catch {
      if (enrollmentReqRef.current !== reqId) return;
      setStudentEnrollments([]);
    }
  }, []);

  useEffect(() => {
    if (!initialStudentId) return undefined;

    let cancelled = false;
    const reqId = enrollmentReqRef.current + 1;
    enrollmentReqRef.current = reqId;

    apiFetch(
      `/api/v1/students/${encodeURIComponent(initialStudentId)}/enrollments?enrollmentStatus=ACTIVE&page=1&pageSize=25`
    )
      .then((res) => {
        if (cancelled || enrollmentReqRef.current !== reqId) return;
        const list = Array.isArray(res?.data) ? res.data : [];
        setStudentEnrollments(list);
        const matched = initialSessionId
          ? list.find((enr) => enr.academicSessionId === initialSessionId)
          : null;
        const selected = matched || list[0];
        if (selected) setEnrollmentId(selected.id);
      })
      .catch(() => {
        if (cancelled || enrollmentReqRef.current !== reqId) return;
        setStudentEnrollments([]);
      });

    return () => {
      cancelled = true;
    };
  }, [initialStudentId, initialSessionId]);

  function handleSingleStudentChange(nextStudentId) {
    loadStudentEnrollments(nextStudentId);
  }

  function toggleBulkStudent(id) {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function updateCustomItem(itemId, patch) {
    setCustomItems((prev) =>
      prev.map((item) => (item.id === itemId ? { ...item, ...patch } : item))
    );
  }

  function removeCustomItem(itemId) {
    setCustomItems((prev) => prev.filter((item) => item.id !== itemId));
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
        onGenerated?.(formatBulkGenerateSummary(data, studentMap));
        onClose();
      } else {
        if (!studentId || !enrollmentId) {
          setErrorMsg('Select a student with an active class enrollment.');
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
              setErrorMsg('Each custom line item needs a fee type and description.');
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
        onGenerated?.(`Monthly bill ${created?.invoiceNumber || ''} created.`);
        onClose();
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to create monthly bills.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {errorMsg ? <ErrorBanner title="Could not create monthly bills" message={errorMsg} /> : null}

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
              Whole Class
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
              <Label htmlFor="gen-session" required>
                Academic Session
              </Label>
              <Select
                id="gen-session"
                className={FINANCE_MODAL_INPUT_CLASS}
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
                    {s.name}
                    {s.isActive ? ' (Active)' : ''}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gen-class" required>
                Class
              </Label>
              <Select
                id="gen-class"
                className={FINANCE_MODAL_INPUT_CLASS}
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
                    {c.name}
                    {c.section ? ` - ${c.section}` : ''}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="gen-student" required>
                Student
              </Label>
              <StudentPicker
                id="gen-student"
                value={studentId}
                selectedLabel={initialSelectedLabel}
                onChange={(nextId) => handleSingleStudentChange(nextId)}
                placeholder="Search student…"
                aria-label="Select student for monthly bill"
                inputClassName={FINANCE_MODAL_INPUT_CLASS}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gen-enrollment" required>
                Active Enrollment
              </Label>
              <Select
                id="gen-enrollment"
                className={FINANCE_MODAL_INPUT_CLASS}
                value={enrollmentId}
                onChange={(e) => setEnrollmentId(e.target.value)}
                required
              >
                <option value="">Select enrollment…</option>
                {studentEnrollments.map((enr) => {
                  const sName = enr.academicSessionId
                    ? resolveSessionName(enr.academicSessionId)
                    : '—';
                  const cName = enr.classId ? resolveClassName(enr.classId) : '—';
                  const parts = [
                    sName !== '—' ? sName : null,
                    cName !== '—' ? cName : null,
                    enr.rollNumber ? `Roll ${enr.rollNumber}` : null,
                  ].filter(Boolean);
                  return (
                    <option key={enr.id} value={enr.id}>
                      {parts.length > 0 ? parts.join(' · ') : 'Active enrollment'}
                    </option>
                  );
                })}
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
            <Label htmlFor="gen-month" required>
              Billing Month
            </Label>
            <Select
              id="gen-month"
              className={FINANCE_MODAL_INPUT_CLASS}
              value={String(billingMonth)}
              onChange={(e) => {
                const nextMonth = Number(e.target.value);
                setBillingMonth(nextMonth);
                setDueDate(defaultDueDateForPeriod(billingYear, nextMonth));
              }}
              required
            >
              {MONTHS.map((m) => (
                <option key={m.value} value={String(m.value)}>
                  {m.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gen-year" required>
              Billing Year
            </Label>
            <Input
              id="gen-year"
              type="number"
              min="2000"
              max="2100"
              className={FINANCE_MODAL_INPUT_CLASS}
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
            <Label htmlFor="gen-type" required>
              Bill Type
            </Label>
            <Select
              id="gen-type"
              className={FINANCE_MODAL_INPUT_CLASS}
              value={invoiceType}
              onChange={(e) => setInvoiceType(e.target.value)}
              required
            >
              {INVOICE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {formatFinanceLabel(t, INVOICE_TYPE_LABELS)}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gen-due" required>
              Due Date
            </Label>
            <Input
              id="gen-due"
              type="date"
              className={FINANCE_MODAL_INPUT_CLASS}
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              required
            />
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
                <p className="text-xs text-fk-muted">
                  No active students found for this class and session.
                </p>
              ) : (
                <div className="max-h-36 space-y-1 overflow-y-auto pr-1">
                  {classEnrollments.map((enr) => {
                    const label = resolveStudentDisplay(enr, studentMap);
                    return (
                      <label key={enr.id} className="flex items-center gap-2 text-xs text-fk-ink">
                        <input
                          type="checkbox"
                          checked={selectedStudentIds.includes(enr.studentId)}
                          onChange={() => toggleBulkStudent(enr.studentId)}
                          className="h-3.5 w-3.5 rounded border-fk-border text-fk-blue"
                        />
                        <span>
                          {label !== '—' ? label : 'Student'}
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
                Specify custom line items (instead of default class rates)
              </label>
              {useCustomItems ? (
                <div className="space-y-2">
                  {customItems.map((row, idx) => (
                    <div key={row.id} className="grid gap-2 sm:grid-cols-12">
                      <Select
                        aria-label={`Item ${idx + 1} fee type`}
                        value={row.feeComponentId}
                        onChange={(e) =>
                          updateCustomItem(row.id, { feeComponentId: e.target.value })
                        }
                        required={useCustomItems}
                        className="h-9 sm:col-span-4"
                      >
                        <option value="">Fee type…</option>
                        {components.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </Select>
                      <Input
                        aria-label={`Item ${idx + 1} description`}
                        value={row.description}
                        onChange={(e) =>
                          updateCustomItem(row.id, { description: e.target.value })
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
                            updateCustomItem(row.id, { amountRupees: e.target.value })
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
                            aria-label="Remove custom item"
                            title="Remove custom item"
                            className="h-9 px-2 text-fk-muted hover:text-fk-danger"
                            onClick={() => removeCustomItem(row.id)}
                          >
                            <span aria-hidden="true">×</span>
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setCustomItems((prev) => [...prev, createCustomItem()])}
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
        <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting ? 'Creating…' : mode === 'single' ? 'Make Bill' : 'Make Bills'}
        </Button>
      </div>
    </form>
  );
}

/**
 * Dialog for bulk class invoice generation and single-student invoice creation
 * (including optional custom line items priced in integer paise via `rupeesToPaise`).
 *
 * @param {{
 *   open: boolean,
 *   onClose: () => void,
 *   initialContext?: { studentId?: string, studentName?: string, academicSessionId?: string } | null,
 *   sessions?: Array<{ id: string, name: string, isActive?: boolean }>,
 *   defaultSessionId?: string,
 *   classes?: Array<{ id: string, name: string, section?: string | null }>,
 *   students?: Array<{ id: string, fullName: string, admissionNumber?: string }>,
 *   components?: Array<{ id: string, name: string, code?: string }>,
 *   sessionLabel?: (id: string) => string,
 *   classLabel?: (id: string) => string,
 *   onGenerated?: (summaryText: string) => void,
 * }} props
 */
export function GenerateInvoicesDialog({
  open,
  onClose,
  initialContext = null,
  sessions = [],
  defaultSessionId = '',
  classes = [],
  students = [],
  components = [],
  sessionLabel,
  classLabel,
  onGenerated,
}) {
  const initialStudentId = initialContext?.studentId || '';
  const initialStudentName = initialContext?.studentName || '';
  const initialSessionId = initialContext?.academicSessionId || '';
  const formKey = `${initialStudentId}-${initialSessionId}-${defaultSessionId}`;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Make Monthly Bills"
      titleClassName="text-base"
      description="Create Combined, Coaching-only, or Mess-only bills using class rates and any custom student rates."
      className="max-w-xl"
    >
      {open ? (
        <GenerateInvoicesForm
          key={formKey}
          onClose={onClose}
          initialStudentId={initialStudentId}
          initialStudentName={initialStudentName}
          initialSessionId={initialSessionId}
          sessions={sessions}
          defaultSessionId={defaultSessionId}
          classes={classes}
          students={students}
          components={components}
          sessionLabel={sessionLabel}
          classLabel={classLabel}
          onGenerated={onGenerated}
        />
      ) : null}
    </Dialog>
  );
}
