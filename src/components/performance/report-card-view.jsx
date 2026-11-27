'use client';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

const SUBJECT_STATUS_VARIANT = { PASS: 'success', FAIL: 'danger', ABSENT: 'warning', MISSING: 'default' };

/**
 * Presentational report card for a single published examination result.
 *
 * @param {{
 *   result: {
 *     examination?: { name?: string, examType?: string },
 *     totalMarksObtained?: number,
 *     gradedMaxMarks?: number,
 *     percentage?: number | null,
 *     grade?: { gradeLabel?: string, label?: string } | null,
 *     overallPassed?: boolean,
 *     incomplete?: boolean,
 *     absentCount?: number,
 *     subjects?: { examSubjectId: string, subjectId: string, marksObtained: number | null, maxMarks: number, status: string }[],
 *   },
 *   studentName?: string,
 *   className?: string,
 * }} props
 */
export function ReportCardView({ result, studentName, className }) {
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

  return (
    <Card className={cn(className)}>
      <CardHeader>
        <CardTitle>{result.examination?.name || 'Examination'}</CardTitle>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {studentName ? `${studentName} · ` : ''}
          {result.examination?.examType || ''}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <SummaryTile label="Obtained" value={`${result.totalMarksObtained ?? 0} / ${result.gradedMaxMarks ?? 0}`} />
          <SummaryTile label="Percentage" value={result.percentage ?? '—'} />
          <SummaryTile label="Grade" value={result.grade?.gradeLabel || result.grade?.label || '—'} />
          <div className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700">
            <div className="text-xs text-slate-500 dark:text-slate-400">Result</div>
            <div className="mt-1">
              <Badge variant={outcomeVariant}>{outcome}</Badge>
            </div>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-full border-collapse text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2">Subject</th>
                <th className="px-3 py-2">Marks</th>
                <th className="px-3 py-2">Max</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {subjects.map((s) => (
                <tr key={s.examSubjectId}>
                  <td className="px-3 py-2 font-mono text-xs text-slate-600 dark:text-slate-400">{s.subjectId}</td>
                  <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{s.marksObtained ?? '—'}</td>
                  <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{s.maxMarks}</td>
                  <td className="px-3 py-2">
                    <Badge variant={SUBJECT_STATUS_VARIANT[s.status] || 'default'}>{s.status}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

function SummaryTile({ label, value }) {
  return (
    <div className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700">
      <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">{value}</div>
    </div>
  );
}