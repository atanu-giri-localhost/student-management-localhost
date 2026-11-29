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
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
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
    <Card className={cn('print:border-slate-400 print:shadow-none print:bg-white print:text-black', className)}>
      <CardHeader className="border-b border-slate-100 dark:border-slate-800 print:border-slate-300">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400 print:text-slate-700">
              {instituteName}
            </p>
            <CardTitle className="text-lg print:text-black">
              {result.examination?.name || 'Examination'}
            </CardTitle>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400 print:text-slate-700">
              <span>Student: <strong className="text-slate-900 dark:text-slate-100 print:text-black">{resolvedStudentName}</strong></span>
              {studentMeta?.admissionNumber ? (
                <span>Adm No: <strong className="font-mono text-slate-900 dark:text-slate-100 print:text-black">{studentMeta.admissionNumber}</strong></span>
              ) : null}
              {studentMeta?.rollNumber ? (
                <span>Roll: <strong className="font-mono text-slate-900 dark:text-slate-100 print:text-black">{studentMeta.rollNumber}</strong></span>
              ) : null}
              {classLabel ? <span>Class: <strong className="text-slate-900 dark:text-slate-100 print:text-black">{classLabel}</strong></span> : null}
              {sessionName ? <span>Session: <strong className="text-slate-900 dark:text-slate-100 print:text-black">{sessionName}</strong></span> : null}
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
              className="shrink-0 print:hidden"
            >
              Print Report Card
            </Button>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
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
          <div className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700 print:border-slate-300">
            <div className="text-xs text-slate-500 dark:text-slate-400 print:text-slate-600">Result</div>
            <div className="mt-1 flex items-center gap-2">
              <Badge variant={outcomeVariant}>{outcome}</Badge>
              {typeof result.absentCount === 'number' && result.absentCount > 0 ? (
                <span className="text-xs text-amber-700 dark:text-amber-300">
                  {result.absentCount} absent
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="w-full overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700 print:border-slate-300">
          <table className="w-full min-w-full border-collapse text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 print:bg-slate-100 print:text-black">
              <tr>
                <th className="px-3 py-2">Subject</th>
                <th className="px-3 py-2">Marks</th>
                <th className="px-3 py-2">Pass</th>
                <th className="px-3 py-2">Max</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700 print:divide-slate-300">
              {subjects.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                    No exam subjects configured yet.
                  </td>
                </tr>
              ) : (
                subjects.map((s) => {
                  const sub = resolveSubjectDisplay(s, subjectMap);
                  return (
                    <tr key={s.examSubjectId}>
                      <td className="px-3 py-2 text-slate-900 dark:text-slate-100 print:text-black">
                        <span className="font-medium">{sub.name}</span>
                        {sub.code ? (
                          <span className="ml-1.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                            ({sub.code})
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-slate-800 dark:text-slate-200 print:text-black">
                        {s.isAbsent || s.status === 'ABSENT' ? 'AB (0)' : (s.marksObtained ?? '—')}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-slate-600 dark:text-slate-400 print:text-black">
                        {s.passingMarks ?? '—'}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-slate-600 dark:text-slate-400 print:text-black">
                        {s.maxMarks}
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant={SUBJECT_STATUS_VARIANT[s.status] || 'default'}>{s.status}</Badge>
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400 print:text-slate-700">
                        {s.remarks || '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 print:text-slate-600">
          Note: Passing requires meeting minimum passing marks in every scheduled subject. Absent papers count as 0 in percentage calculation.
        </p>
      </CardContent>
    </Card>
  );
}

function SummaryTile({ label, value }) {
  return (
    <div className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700 print:border-slate-300">
      <div className="text-xs text-slate-500 dark:text-slate-400 print:text-slate-600">{label}</div>
      <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100 print:text-black">{value}</div>
    </div>
  );
}
