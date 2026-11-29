'use client';

import { useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const STATUS_OPTIONS = [
  { value: 'PRESENT', label: 'P', title: 'Present (Hotkey: P)', variant: 'success' },
  { value: 'ABSENT', label: 'A', title: 'Absent (Hotkey: A)', variant: 'danger' },
  { value: 'LATE', label: 'L', title: 'Late (Hotkey: L)', variant: 'warning' },
  { value: 'LEAVE', label: 'Lv', title: 'Leave (Hotkey: V)', variant: 'purple' },
];

const BUTTON_VARIANTS = {
  success: {
    active: 'border-emerald-600 bg-emerald-600 text-white shadow-xs',
    idle: 'border-slate-200 text-slate-600 hover:border-emerald-400 hover:bg-emerald-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-emerald-950/60',
  },
  danger: {
    active: 'border-rose-600 bg-rose-600 text-white shadow-xs',
    idle: 'border-slate-200 text-slate-600 hover:border-rose-400 hover:bg-rose-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-rose-950/60',
  },
  warning: {
    active: 'border-amber-500 bg-amber-500 text-white shadow-xs',
    idle: 'border-slate-200 text-slate-600 hover:border-amber-400 hover:bg-amber-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-amber-950/60',
  },
  purple: {
    active: 'border-purple-600 bg-purple-600 text-white shadow-xs',
    idle: 'border-slate-200 text-slate-600 hover:border-purple-400 hover:bg-purple-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-purple-950/60',
  },
};

function buildInitialMaps(initialRecords) {
  const statuses = {};
  const remarks = {};
  if (Array.isArray(initialRecords)) {
    for (const rec of initialRecords) {
      const key = rec?.enrollmentId || rec?.studentId || rec?.id;
      if (!key) continue;
      if (rec.status) statuses[key] = rec.status;
      if (rec.remarks) remarks[key] = rec.remarks;
    }
  } else if (initialRecords && typeof initialRecords === 'object') {
    for (const [key, val] of Object.entries(initialRecords)) {
      if (typeof val === 'string') {
        statuses[key] = val;
      } else if (val && typeof val === 'object') {
        if (val.status) statuses[key] = val.status;
        if (val.remarks) remarks[key] = val.remarks;
      }
    }
  }
  return { statuses, remarks };
}

/**
 * Rapid period attendance entry sheet for a single subject/period scope.
 *
 * @param {{
 *   students?: { id: string, roll?: string | number | null, name: string, photoUrl?: string | null, admissionNumber?: string }[],
 *   initialRecords?: Record<string, string | { status?: string, remarks?: string | null }> | Array<{ enrollmentId: string, status: string, remarks?: string | null }>,
 *   subjectName?: string,
 *   periodLabel?: string,
 *   onSave?: (
 *     statuses: Record<string, 'PRESENT' | 'ABSENT' | 'LATE' | 'LEAVE'>,
 *     details?: { records: Array<{ enrollmentId: string, status: 'PRESENT' | 'ABSENT' | 'LATE' | 'LEAVE', remarks: string | null }> }
 *   ) => Promise<void> | void,
 *   disabled?: boolean,
 *   saving?: boolean,
 *   className?: string,
 * }} props
 */
export function PeriodRegister({
  students = [],
  initialRecords,
  subjectName,
  periodLabel,
  onSave,
  disabled = false,
  saving = false,
  className,
}) {
  const [statuses, setStatuses] = useState(() => buildInitialMaps(initialRecords).statuses);
  const [remarksById, setRemarksById] = useState(() => buildInitialMaps(initialRecords).remarks);
  const [hasChanges, setHasChanges] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [brokenPhotos, setBrokenPhotos] = useState({});

  const rowButtonRefs = useRef([]);
  const remarkInputRefs = useRef([]);

  const counts = useMemo(() => {
    const summary = { PRESENT: 0, ABSENT: 0, LATE: 0, LEAVE: 0, unmarked: 0 };
    for (const s of students) {
      const st = statuses[s.id];
      if (st && Object.prototype.hasOwnProperty.call(summary, st)) {
        summary[st] += 1;
      } else {
        summary.unmarked += 1;
      }
    }
    return summary;
  }, [students, statuses]);

  function setStatus(studentId, status) {
    if (disabled || saving || submitting) return;
    setStatuses((prev) => ({ ...prev, [studentId]: status }));
    setHasChanges(true);
  }

  function setRemark(studentId, value) {
    if (disabled || saving || submitting) return;
    setRemarksById((prev) => ({ ...prev, [studentId]: value }));
    setHasChanges(true);
  }

  function markAll(status) {
    if (disabled || saving || submitting) return;
    const next = {};
    for (const s of students) next[s.id] = status;
    setStatuses(next);
    setHasChanges(true);
  }

  function handleRowKeyDown(event, idx, studentId) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.key.toLowerCase();

    if (key === 'p') {
      event.preventDefault();
      setStatus(studentId, 'PRESENT');
    } else if (key === 'a') {
      event.preventDefault();
      setStatus(studentId, 'ABSENT');
    } else if (key === 'l') {
      event.preventDefault();
      setStatus(studentId, 'LATE');
    } else if (key === 'v') {
      event.preventDefault();
      setStatus(studentId, 'LEAVE');
    } else if (key === 'r') {
      event.preventDefault();
      remarkInputRefs.current[idx]?.focus();
    } else if (event.key === 'ArrowDown' || (event.key === 'Tab' && !event.shiftKey)) {
      if (idx + 1 < students.length) {
        event.preventDefault();
        rowButtonRefs.current[idx + 1]?.focus();
      }
    } else if (event.key === 'ArrowUp' || (event.key === 'Tab' && event.shiftKey)) {
      if (idx > 0) {
        event.preventDefault();
        rowButtonRefs.current[idx - 1]?.focus();
      }
    }
  }

  async function handleSave() {
    if (!onSave || disabled || saving || submitting) return;
    const records = [];
    for (const s of students) {
      const status = statuses[s.id];
      if (!status) continue;
      const rawRemark = remarksById[s.id];
      const trimmedRemark = typeof rawRemark === 'string' ? rawRemark.trim() : '';
      records.push({
        enrollmentId: s.id,
        status,
        remarks: trimmedRemark || null,
      });
    }

    setSubmitting(true);
    try {
      await onSave(statuses, { records });
      setHasChanges(false);
    } catch {
      /* keep hasChanges true when save fails */
    } finally {
      setSubmitting(false);
    }
  }

  if (!students.length) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
        No active students enrolled in this class for the selected session.
      </div>
    );
  }

  const isBusy = saving || submitting;

  return (
    <div className={cn('space-y-4', className)}>
      {subjectName || periodLabel ? (
        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900">
          <span className="font-medium text-slate-900 dark:text-slate-100">{subjectName || 'Subject'}</span>
          {periodLabel ? <span className="ml-2 text-slate-500 dark:text-slate-400">· {periodLabel}</span> : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={disabled || isBusy}
            onClick={() => markAll('PRESENT')}
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 dark:hover:bg-emerald-900"
          >
            Mark All Present
          </button>
          <button
            type="button"
            disabled={disabled || isBusy}
            onClick={() => markAll('ABSENT')}
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-300 dark:hover:bg-rose-900"
          >
            Mark All Absent
          </button>
          <div className="flex flex-wrap items-center gap-1.5 pl-1 text-xs">
            <Badge variant="success">P: {counts.PRESENT}</Badge>
            <Badge variant="danger">A: {counts.ABSENT}</Badge>
            <Badge variant="warning">L: {counts.LATE}</Badge>
            <span className="inline-flex items-center rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-xs font-medium text-purple-700 dark:border-purple-800 dark:bg-purple-950 dark:text-purple-300">
              Lv: {counts.LEAVE}
            </span>
            {counts.unmarked > 0 ? <Badge variant="default">Unmarked: {counts.unmarked}</Badge> : null}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {hasChanges ? <Badge variant="warning">Unsaved changes</Badge> : null}
          <button
            type="button"
            disabled={disabled || isBusy || !hasChanges}
            onClick={handleSave}
            className={cn(
              'rounded-lg px-4 py-2 text-xs font-medium transition-all duration-150',
              hasChanges && !disabled && !isBusy
                ? 'bg-blue-600 text-white hover:bg-blue-700 active:scale-[0.98]'
                : 'cursor-not-allowed bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500'
            )}
          >
            {isBusy ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </div>

      <div className="w-full overflow-x-auto rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <table className="w-full min-w-full border-collapse text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
            <tr>
              <th className="px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400">Roll</th>
              <th className="px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400">Student</th>
              {STATUS_OPTIONS.map((opt) => (
                <th key={opt.value} className="px-2 py-2 text-center text-xs font-semibold text-slate-600 dark:text-slate-400">
                  {opt.label}
                </th>
              ))}
              <th className="min-w-[160px] px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400">Remarks</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
            {students.map((student, idx) => {
              const showPhoto = Boolean(student.photoUrl) && !brokenPhotos[student.id];
              return (
                <tr key={student.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                  <td className="px-3 py-2 font-mono text-xs text-slate-700 dark:text-slate-300">
                    {student.roll ?? '—'}
                  </td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      ref={(el) => {
                        rowButtonRefs.current[idx] = el;
                      }}
                      onKeyDown={(e) => handleRowKeyDown(e, idx, student.id)}
                      className="flex w-full items-center gap-2 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                    >
                      {showPhoto ? (
                        <img
                          src={student.photoUrl}
                          alt={student.name}
                          onError={() => setBrokenPhotos((prev) => ({ ...prev, [student.id]: true }))}
                          className="h-8 w-8 shrink-0 rounded-lg border border-slate-200 object-cover dark:border-slate-700"
                        />
                      ) : (
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                          {student.name.charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-800 dark:text-slate-200">{student.name}</div>
                        {student.admissionNumber ? (
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{student.admissionNumber}</div>
                        ) : null}
                      </div>
                    </button>
                  </td>
                  {STATUS_OPTIONS.map((opt) => {
                    const style = BUTTON_VARIANTS[opt.variant] ?? BUTTON_VARIANTS.success;
                    const active = statuses[student.id] === opt.value;
                    return (
                      <td key={opt.value} className="px-2 py-2 text-center">
                        <button
                          type="button"
                          title={opt.title}
                          aria-label={opt.title}
                          aria-pressed={active}
                          disabled={disabled || isBusy}
                          onClick={() => setStatus(student.id, opt.value)}
                          onKeyDown={(e) => handleRowKeyDown(e, idx, student.id)}
                          className={cn(
                            'inline-flex h-8 w-8 items-center justify-center rounded-md border text-xs font-semibold transition-all duration-150 active:scale-90 disabled:cursor-not-allowed disabled:opacity-50',
                            active ? style.active : style.idle
                          )}
                        >
                          {opt.label}
                        </button>
                      </td>
                    );
                  })}
                  <td className="px-3 py-2">
                    <Input
                      ref={(el) => {
                        remarkInputRefs.current[idx] = el;
                      }}
                      value={remarksById[student.id] ?? ''}
                      onChange={(e) => setRemark(student.id, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          rowButtonRefs.current[idx]?.focus();
                        }
                      }}
                      disabled={disabled || isBusy}
                      maxLength={500}
                      placeholder="Optional note…"
                      aria-label={`Remarks for ${student.name}`}
                      className="h-8 text-xs"
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
