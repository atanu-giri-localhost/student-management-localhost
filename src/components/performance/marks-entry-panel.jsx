'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { apiFetch } from '@/lib/http/api-client';

function normalizeRosterItem(item) {
  return {
    enrollmentId: item.enrollmentId,
    rollNumber: item.rollNumber ?? '—',
    fullName: item.fullName || item.studentId || item.enrollmentId,
    admissionNumber: item.admissionNumber || '',
  };
}

/**
 * Shared examination marks entry table for Admins and assigned Class Teachers.
 *
 * When `loadRoster` is omitted:
 * - `rosterMode="admin"` fetches `/api/v1/enrollments` + `/api/v1/students`.
 * - `rosterMode="teacher"` fetches `/api/v1/teachers/me/classes/${classId}/roster` (never calls admin-only routes).
 *
 * @param {{
 *   exam: { id: string, academicSessionId: string, name: string, isPublished?: boolean },
 *   examSubject: { id: string, classId: string, subjectId: string, maxMarks: number, passingMarks: number },
 *   classLabel: string,
 *   subjectLabel: string,
 *   rosterMode?: 'admin' | 'teacher',
 *   loadRoster?: (ctx: { exam: Record<string, any>, examSubject: Record<string, any>, signal: AbortSignal }) => Promise<Array<{ enrollmentId: string, rollNumber?: string | null, fullName: string, admissionNumber?: string }>>,
 *   readOnly?: boolean,
 *   readOnlyReason?: string,
 *   onSaved: () => void,
 *   onError: (msg: string) => void,
 * }} props
 */
export function MarksEntryPanel({
  exam,
  examSubject,
  classLabel,
  subjectLabel,
  rosterMode = 'admin',
  loadRoster = null,
  readOnly = false,
  readOnlyReason = '',
  onSaved,
  onError,
}) {
  const [roster, setRoster] = useState([]);
  const [existingMarks, setExistingMarks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  const [drafts, setDrafts] = useState({});
  const [savingId, setSavingId] = useState('');
  const [savingAll, setSavingAll] = useState(false);

  const reloadAll = useCallback(() => setReloadTick((t) => t + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function fetchPanelData() {
      setLoading(true);
      setLoadError('');
      try {
        const rosterPromise = loadRoster
          ? loadRoster({ exam, examSubject, signal: controller.signal })
          : rosterMode === 'teacher'
            ? apiFetch(
                `/api/v1/teachers/me/classes/${encodeURIComponent(examSubject.classId)}/roster?academicSessionId=${encodeURIComponent(exam.academicSessionId)}&page=1&pageSize=100`,
                { signal: controller.signal }
              ).then((res) => (Array.isArray(res?.data) ? res.data : []))
            : Promise.all([
                apiFetch(
                  `/api/v1/enrollments?academicSessionId=${encodeURIComponent(exam.academicSessionId)}&classId=${encodeURIComponent(examSubject.classId)}&enrollmentStatus=ACTIVE&pageSize=100`,
                  { signal: controller.signal }
                ),
                apiFetch(
                  `/api/v1/students?academicSessionId=${encodeURIComponent(exam.academicSessionId)}&classId=${encodeURIComponent(examSubject.classId)}&pageSize=100`,
                  { signal: controller.signal }
                ),
              ]).then(([enrRes, stuRes]) => {
                const enrollments = Array.isArray(enrRes?.data) ? enrRes.data : [];
                const students = Array.isArray(stuRes?.data) ? stuRes.data : [];
                const studentById = new Map(students.map((s) => [s.id, s]));
                return enrollments.map((enr) => {
                  const stu = studentById.get(enr.studentId);
                  return {
                    enrollmentId: enr.id,
                    rollNumber: enr.rollNumber ?? stu?.rollNumber ?? '—',
                    fullName: stu?.fullName || enr.studentId,
                    admissionNumber: stu?.admissionNumber || '',
                  };
                });
              });

        const marksPromise = apiFetch(
          `/api/v1/exam-marks?examSubjectId=${encodeURIComponent(examSubject.id)}&pageSize=100`,
          { signal: controller.signal }
        ).then((res) => (Array.isArray(res?.data) ? res.data : []));

        const [rosterData, marksData] = await Promise.all([rosterPromise, marksPromise]);
        if (!active || controller.signal.aborted) return;
        setRoster(Array.isArray(rosterData) ? rosterData.map(normalizeRosterItem) : []);
        setExistingMarks(marksData);
      } catch (err) {
        if (!active || controller.signal.aborted || err?.name === 'AbortError') return;
        setLoadError(err?.message || 'Unable to load roster or exam marks.');
        setRoster([]);
        setExistingMarks([]);
      } finally {
        if (active && !controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    fetchPanelData();
    return () => {
      active = false;
      controller.abort();
    };
  }, [exam, examSubject, rosterMode, loadRoster, reloadTick]);

  const markByEnrollment = useMemo(
    () => new Map(existingMarks.map((m) => [m.enrollmentId, m])),
    [existingMarks]
  );

  const rows = useMemo(() => {
    return roster
      .map((student) => ({
        ...student,
        existing: markByEnrollment.get(student.enrollmentId) || null,
      }))
      .sort(
        (a, b) =>
          String(a.rollNumber).localeCompare(String(b.rollNumber), undefined, { numeric: true }) ||
          a.fullName.localeCompare(b.fullName)
      );
  }, [roster, markByEnrollment]);

  function getDraft(row) {
    if (drafts[row.enrollmentId]) {
      return drafts[row.enrollmentId];
    }
    const existing = row.existing;
    if (existing) {
      return {
        isAbsent: Boolean(existing.isAbsent),
        marksObtained: existing.isAbsent
          ? ''
          : existing.marksObtained !== null && existing.marksObtained !== undefined
            ? String(existing.marksObtained)
            : '',
        remarks: existing.remarks || '',
        dirty: false,
      };
    }
    return {
      isAbsent: false,
      marksObtained: '',
      remarks: '',
      dirty: false,
    };
  }

  function updateDraft(row, patch) {
    if (readOnly) return;
    setDrafts((prev) => ({
      ...prev,
      [row.enrollmentId]: { ...getDraft(row), ...patch, dirty: true },
    }));
  }

  async function saveSingleRow(row) {
    const draft = getDraft(row);
    const payload = {
      isAbsent: Boolean(draft.isAbsent),
      marksObtained: draft.isAbsent ? null : Number(draft.marksObtained),
      remarks: draft.remarks.trim() || null,
    };
    if (
      !draft.isAbsent &&
      (draft.marksObtained === '' || !Number.isFinite(payload.marksObtained))
    ) {
      onError(`Enter valid numeric marks for ${row.fullName} or check Absent.`);
      return false;
    }
    if (
      !draft.isAbsent &&
      (payload.marksObtained < 0 || payload.marksObtained > Number(examSubject.maxMarks))
    ) {
      onError(
        `Marks for ${row.fullName} must be between 0 and ${examSubject.maxMarks}.`
      );
      return false;
    }

    if (row.existing?.id) {
      await apiFetch(`/api/v1/exam-marks/${row.existing.id}`, {
        method: 'PATCH',
        body: payload,
      });
    } else {
      await apiFetch('/api/v1/exam-marks', {
        method: 'POST',
        body: {
          examSubjectId: examSubject.id,
          enrollmentId: row.enrollmentId,
          ...payload,
        },
      });
    }
    return true;
  }

  async function handleSaveRow(row) {
    if (readOnly) return;
    setSavingId(row.enrollmentId);
    try {
      const ok = await saveSingleRow(row);
      if (ok) {
        setDrafts((prev) => {
          const next = { ...prev };
          delete next[row.enrollmentId];
          return next;
        });
        reloadAll();
        onSaved();
      }
    } catch (err) {
      onError(err?.message || `Unable to save mark for ${row.fullName}.`);
    } finally {
      setSavingId('');
    }
  }

  async function handleSaveAllDirty() {
    if (readOnly) return;
    const dirtyRows = rows.filter((r) => getDraft(r).dirty);
    if (dirtyRows.length === 0) return;
    setSavingAll(true);
    const savedIds = [];
    try {
      for (const row of dirtyRows) {
        const ok = await saveSingleRow(row);
        if (!ok) {
          break;
        }
        savedIds.push(row.enrollmentId);
      }
      if (savedIds.length > 0) {
        setDrafts((prev) => {
          const next = { ...prev };
          for (const id of savedIds) delete next[id];
          return next;
        });
        reloadAll();
        onSaved();
      }
    } catch (err) {
      if (savedIds.length > 0) {
        setDrafts((prev) => {
          const next = { ...prev };
          for (const id of savedIds) delete next[id];
          return next;
        });
        reloadAll();
        onSaved();
      }
      onError(err?.message || 'Unable to save all modified marks.');
    } finally {
      setSavingAll(false);
    }
  }

  const dirtyCount = rows.filter((r) => getDraft(r).dirty).length;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <CardTitle className="text-lg text-navy">
            Marks Entry — {classLabel} · {subjectLabel}
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm">
            {exam.name} · Pass: {examSubject.passingMarks} / Max: {examSubject.maxMarks}
          </CardDescription>
        </div>
        {!readOnly ? (
          <Button
            size="sm"
            className="shrink-0 max-sm:min-h-[44px]"
            disabled={dirtyCount === 0 || savingAll}
            onClick={handleSaveAllDirty}
          >
            {savingAll ? 'Saving All…' : `Save All Modified (${dirtyCount})`}
          </Button>
        ) : (
          <Badge variant="warning">Locked</Badge>
        )}
      </CardHeader>

      {readOnly && readOnlyReason ? (
        <div className="mx-4 mb-3 rounded-lg border border-fk-gold/50 bg-fk-gold/10 px-3.5 py-2.5 text-xs text-gold-text sm:mx-5 sm:text-sm">
          {readOnlyReason}
        </div>
      ) : null}

      <CardContent className="p-0">
        {loading ? (
          <div className="p-4">
            <LoadingSkeleton rows={4} />
          </div>
        ) : loadError ? (
          <div className="p-4">
            <ErrorBanner
              title="Could not load marks entry roster"
              message={loadError}
              onRetry={reloadAll}
            />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-4">
            <EmptyState
              variant="plain"
              title="No enrolled students"
              description="No ACTIVE enrollments exist for this class and examination session."
            />
          </div>
        ) : (
          <Table variant="plain">
            <TableHeader>
              <TableRow>
                <TableHead>Roll</TableHead>
                <TableHead>Student</TableHead>
                <TableHead>Absent</TableHead>
                <TableHead>Marks (0–{examSubject.maxMarks})</TableHead>
                <TableHead>Remarks</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const d = getDraft(row);
                return (
                  <TableRow key={row.enrollmentId}>
                    <TableCell className="font-mono text-xs text-fk-muted">
                      {row.rollNumber}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium text-fk-ink">{row.fullName}</div>
                      {row.admissionNumber ? (
                        <div className="font-mono text-[11px] text-fk-muted">
                          {row.admissionNumber}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <input
                        type="checkbox"
                        checked={d.isAbsent}
                        disabled={readOnly}
                        aria-label={`Mark ${row.fullName} absent`}
                        onChange={(e) =>
                          updateDraft(row, {
                            isAbsent: e.target.checked,
                            marksObtained: e.target.checked ? '' : d.marksObtained,
                          })
                        }
                        className="h-4 w-4 rounded border-fk-border text-fk-blue focus:ring-fk-blue disabled:cursor-not-allowed disabled:opacity-60 max-sm:h-5 max-sm:w-5"
                      />
                    </TableCell>
                    <TableCell>
                      <Input
                        type="number"
                        step="0.5"
                        min="0"
                        max={examSubject.maxMarks}
                        disabled={readOnly || d.isAbsent}
                        value={d.isAbsent ? '' : d.marksObtained}
                        onChange={(e) => updateDraft(row, { marksObtained: e.target.value })}
                        placeholder={d.isAbsent ? 'AB' : 'Marks'}
                        aria-label={`Marks obtained for ${row.fullName}`}
                        className="w-28 text-xs max-sm:h-11 max-sm:text-base sm:h-8"
                      />
                    </TableCell>
                    <TableCell>
                      <Input
                        disabled={readOnly}
                        value={d.remarks}
                        onChange={(e) => updateDraft(row, { remarks: e.target.value })}
                        maxLength={500}
                        placeholder="Optional note…"
                        aria-label={`Remarks for ${row.fullName}`}
                        className="min-w-[140px] text-xs max-sm:h-11 max-sm:text-base sm:h-8"
                      />
                    </TableCell>
                    <TableCell>
                      {d.dirty ? (
                        <Badge variant="warning">Modified</Badge>
                      ) : row.existing ? (
                        <Badge variant="success">Saved</Badge>
                      ) : (
                        <Badge variant="default">Unentered</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        className="max-sm:min-h-[44px]"
                        disabled={readOnly || savingId === row.enrollmentId || savingAll}
                        onClick={() => handleSaveRow(row)}
                      >
                        {savingId === row.enrollmentId ? 'Saving…' : 'Save'}
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
