'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const SUBJECT_STATUS_VARIANT = { PASS: 'success', FAIL: 'danger', ABSENT: 'warning', MISSING: 'default' };

function resolveSubjectDisplay(subject, subjectMap) {
  if (subject?.subjectName) {
    return {
      name: subject.subjectName,
      code: subject.subjectCode || null,
    };
  }
  const mapped = subjectMap?.[subject?.subjectId];
  if (typeof mapped === 'string') {
    return { name: mapped, code: null };
  }
  if (mapped && typeof mapped === 'object') {
    return { name: mapped.name || subject?.subjectId || '—', code: mapped.code || null };
  }
  return { name: subject?.subjectId || '—', code: null };
}

/**
 * Printable presentational report card for a single examination result.
 *
 * @param {{
 *   result: {
 *     examination?: { name?: string, examType?: string, startDate?: string, endDate?: string, isPublished?: boolean },
 *     totalMarksObtained?: number,
 *     gradedMaxMarks?: number,
 *     totalScheduledMaxMarks?: number,
 *     percentage?: number | null,
 *     grade?: { gradeLabel?: string, label?: string, gradePoint?: number | null } | null,
 *     overallPassed?: boolean,
 *     incomplete?: boolean,
 *     absentCount?: number,
 *     subjects?: {
 *       examSubjectId: string,
 *       subjectId: string,
 *       subjectName?: string,
 *       subjectCode?: string,
 *       examDate?: string,
 *       marksObtained: number | null,
 *       maxMarks: number,
 *       passingMarks?: number,
 *       isAbsent?: boolean,
 *       status: string,
 *       remarks?: string | null,
 *     }[],
 *   },
 *   studentName?: string,
 *   studentMeta?: { fullName?: string, admissionNumber?: string, rollNumber?: string | null },
 *   sessionName?: string,
 *   classLabel?: string,
 *   instituteName?: string,
 *   subjectMap?: Record<string, string | { name?: string, code?: string }>,
 *   showPrintButton?: boolean,
 *   className?: string,
 * }} props
 */
export function ReportCardView({
  result,
  studentName,
  studentMeta,
  sessionName,
  classLabel,
  instituteName = 'Academic Examination Report Card',
  subjectMap,
  showPrintButton = true,
  className,
}) {
  if (!result) {
    return (
      <div className="rounded-xl border border-line bg-fk-surface p-6 text-center text-sm text-fk-muted">
        No result available.
      </div>
    );
  }

  const subjects = Array.isArray(result.subjects) ? result.subjects : [];
  const outcome = result.overallPassed ? 'PASS' : result.incomplete ? 'INCOMPLETE' : 'FAIL';
  const outcomeVariant = result.overallPassed ? 'success' : result.incomplete ? 'warning' : 'danger';
  const resolvedStudentName = studentMeta?.fullName || studentName || 'Student';
  const gradeDisplay = result.grade?.gradeLabel || result.grade?.label || '—';

  return (
    <Card className={cn('print:border-fk-border print:bg-white print:text-black print:shadow-none', className)}>
      <CardHeader className="border-b border-line print:border-fk-border">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-gold-text print:text-fk-ink">
              {instituteName}
            </p>
            <CardTitle className="text-lg text-navy print:text-black">
              {result.examination?.name || 'Examination'}
            </CardTitle>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fk-muted print:text-fk-ink">
              <span>Student: <strong className="text-fk-ink print:text-black">{resolvedStudentName}</strong></span>
              {studentMeta?.admissionNumber ? (
                <span>Adm No: <strong className="font-mono text-fk-ink print:text-black">{studentMeta.admissionNumber}</strong></span>
              ) : null}
              {studentMeta?.rollNumber ? (
                <span>Roll: <strong className="font-mono text-fk-ink print:text-black">{studentMeta.rollNumber}</strong></span>
              ) : null}
              {classLabel ? <span>Class: <strong className="text-fk-ink print:text-black">{classLabel}</strong></span> : null}
              {sessionName ? <span>Session: <strong className="text-fk-ink print:text-black">{sessionName}</strong></span> : null}
              {result.examination?.examType ? <span>Type: {result.examination.examType}</span> : null}
            </div>
          </div>

          {showPrintButton ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                if (typeof window !== 'undefined' && typeof window.print === 'function') {
                  window.print();
                }
              }}
              className="shrink-0 max-sm:min-h-[44px] print:hidden"
            >
              Print Report Card
            </Button>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <SummaryTile
            label="Obtained"
            value={`${result.totalMarksObtained ?? 0} / ${result.gradedMaxMarks ?? 0}`}
          />
          <SummaryTile
            label="Percentage"
            value={
              result.percentage !== null && result.percentage !== undefined
                ? `${result.percentage}%`
                : '—'
            }
          />
          <SummaryTile
            label="Grade"
            value={
              result.grade?.gradePoint !== null && result.grade?.gradePoint !== undefined
                ? `${gradeDisplay} (${result.grade.gradePoint} GP)`
                : gradeDisplay
            }
          />
          <div className="rounded-xl border border-line bg-cream/40 px-3.5 py-2.5 print:border-fk-border print:bg-white">
            <div className="text-xs font-medium text-fk-muted print:text-fk-muted">Result</div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <Badge variant={outcomeVariant}>{outcome}</Badge>
              {typeof result.absentCount === 'number' && result.absentCount > 0 ? (
                <span className="text-xs text-gold-text">
                  {result.absentCount} absent
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="w-full overflow-x-auto rounded-xl border border-line print:border-fk-border">
          <table className="w-full min-w-full border-collapse text-left text-sm">
            <thead className="border-b border-line bg-cream/60 text-xs font-semibold text-fk-muted print:bg-fk-canvas print:text-black">
              <tr>
                <th className="px-3 py-2">Subject</th>
                <th className="px-3 py-2">Marks</th>
                <th className="px-3 py-2">Pass</th>
                <th className="px-3 py-2">Max</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line print:divide-fk-border">
              {subjects.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-4 text-center text-xs text-fk-muted">
                    No exam subjects configured yet.
                  </td>
                </tr>
              ) : (
                subjects.map((s) => {
                  const sub = resolveSubjectDisplay(s, subjectMap);
                  return (
                    <tr key={s.examSubjectId}>
                      <td className="px-3 py-2 text-fk-ink print:text-black">
                        <span className="font-medium">{sub.name}</span>
                        {sub.code ? (
                          <span className="ml-1.5 font-mono text-xs text-fk-muted">
                            ({sub.code})
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-fk-ink tabular-nums print:text-black">
                        {s.isAbsent || s.status === 'ABSENT' ? 'AB (0)' : (s.marksObtained ?? '—')}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-fk-muted tabular-nums print:text-black">
                        {s.passingMarks ?? '—'}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-fk-muted tabular-nums print:text-black">
                        {s.maxMarks}
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant={SUBJECT_STATUS_VARIANT[s.status] || 'default'}>{s.status}</Badge>
                      </td>
                      <td className="px-3 py-2 text-xs text-fk-muted print:text-fk-ink">
                        {s.remarks || '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <p className="text-[11px] text-fk-muted print:text-fk-muted">
          Note: Passing requires meeting minimum passing marks in every scheduled subject. Absent papers count as 0 in percentage calculation.
        </p>
      </CardContent>
    </Card>
  );
}

function SummaryTile({ label, value }) {
  return (
    <div className="rounded-xl border border-line bg-cream/40 px-3.5 py-2.5 print:border-fk-border print:bg-white">
      <div className="text-xs font-medium text-fk-muted print:text-fk-muted">{label}</div>
      <div className="mt-1 font-semibold tabular-nums text-navy print:text-black">{value}</div>
    </div>
  );
}
