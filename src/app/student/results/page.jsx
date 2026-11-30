'use client';

import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { ReportCardView } from '@/components/performance/report-card-view';
import {
  StudentSessionSelector,
  useStudentSessions,
} from '@/components/student/student-session-selector';
import { Badge } from '@/components/ui/badge';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const SUBJECT_STATUS_VARIANT = {
  PASS: 'success',
  FAIL: 'danger',
  ABSENT: 'warning',
  MISSING: 'default',
};

function MobileResultCard({ result }) {
  const subjects = Array.isArray(result?.subjects) ? result.subjects : [];
  const outcome = result?.overallPassed ? 'PASS' : result?.incomplete ? 'INCOMPLETE' : 'FAIL';
  const outcomeVariant = result?.overallPassed ? 'success' : result?.incomplete ? 'warning' : 'danger';
  const gradeDisplay = result?.grade?.gradeLabel || result?.grade?.label || '—';
  const percentageDisplay =
    result?.percentage !== null && result?.percentage !== undefined ? `${result.percentage}%` : '—';

  return (
    <div className="md:hidden rounded-xl border border-fk-border bg-fk-surface p-3.5 shadow-sm  ">
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-fk-ink ">
            {result?.examination?.name || 'Examination'}
          </h3>
          {result?.examination?.examType ? (
            <p className="mt-0.5 text-xs text-fk-muted ">
              {result.examination.examType}
            </p>
          ) : null}
        </div>
        <Badge variant={outcomeVariant} className="shrink-0">
          {outcome}
        </Badge>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="rounded-lg border border-fk-border bg-fk-canvas/70 px-2.5 py-2  ">
          <div className="text-[11px] text-fk-muted ">Obtained</div>
          <div className="mt-0.5 text-xs font-semibold text-fk-ink ">
            {result?.totalMarksObtained ?? 0} / {result?.gradedMaxMarks ?? 0}
          </div>
        </div>
        <div className="rounded-lg border border-fk-border bg-fk-canvas/70 px-2.5 py-2  ">
          <div className="text-[11px] text-fk-muted ">Percentage</div>
          <div className="mt-0.5 text-xs font-semibold text-fk-ink ">
            {percentageDisplay}
          </div>
        </div>
        <div className="rounded-lg border border-fk-border bg-fk-canvas/70 px-2.5 py-2  ">
          <div className="text-[11px] text-fk-muted ">Grade</div>
          <div className="mt-0.5 truncate text-xs font-semibold text-fk-ink ">
            {gradeDisplay}
          </div>
        </div>
      </div>

      <div className="mt-3 divide-y divide-fk-border rounded-lg border border-fk-border  ">
        {subjects.length === 0 ? (
          <div className="px-3 py-3 text-center text-xs text-fk-muted ">
            No exam subjects configured yet.
          </div>
        ) : (
          subjects.map((s) => {
            const marksText =
              s.isAbsent || s.status === 'ABSENT'
                ? `AB / ${s.maxMarks}`
                : `${s.marksObtained ?? '—'} / ${s.maxMarks}`;

            return (
              <div key={s.examSubjectId} className="px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="block truncate text-xs font-medium text-fk-ink ">
                      {s.subjectName || s.subjectId || '—'}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-xs text-fk-ink ">
                      {marksText}
                    </span>
                    <Badge variant={SUBJECT_STATUS_VARIANT[s.status] || 'default'}>
                      {s.status}
                    </Badge>
                  </div>
                </div>
                {s.remarks ? (
                  <p className="mt-1 text-[11px] text-fk-muted ">
                    {s.remarks}
                  </p>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export default function StudentResultsPage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'student' });
  const [results, setResults] = useState([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  const isAuthorized = hasAnyRole(sessionData, ['STUDENT']);
  const studentId = sessionData?.profiles?.studentId || null;
  const {
    enrollments,
    selectedSessionId,
    setSelectedSessionId,
    selectedEnrollment,
  } = useStudentSessions(studentId, Boolean(sessionData && isAuthorized));

  useEffect(() => {
    if (!sessionData || !isAuthorized || !studentId) return;

    let cancelled = false;
    async function loadResults() {
      setDataLoading(true);
      setDataError('');
      try {
        const sessionParam = selectedSessionId
          ? `?academicSessionId=${encodeURIComponent(selectedSessionId)}`
          : '';
        const res = await apiFetch(`/api/v1/performance/students/${studentId}/results${sessionParam}`);
        if (!cancelled) {
          const rawResults = res?.data?.results ?? res?.data;
          setResults(Array.isArray(rawResults) ? rawResults : []);
        }
      } catch (err) {
        if (!cancelled) {
          setDataError(err?.message || 'Unable to load published exam results.');
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }

    loadResults();
    return () => {
      cancelled = true;
    };
  }, [sessionData, isAuthorized, studentId, selectedSessionId]);

  if (loading) {
    return (
      <PageContainer size="wide" padding="default">
        <LoadingSkeleton rows={4} />
      </PageContainer>
    );
  }

  if (errorMsg || !sessionData) {
    return (
      <PageContainer size="wide" padding="default">
        <ErrorBanner
          title="Session check failed"
          message={errorMsg || 'Please sign in again.'}
          onRetry={handleRetry}
        />
      </PageContainer>
    );
  }

  if (!isAuthorized) {
    return (
      <PortalShell
        roleName="STUDENT"
        roleLabel="Student"
        pageTitle="Exam Results"
        activePath="/student/results"
        userLabel={sessionData.user.phoneNormalized}
        onLogout={handleLogout}
        assignedRoles={sessionData.assignedRoles}
        activeRole={sessionData.activeRole}
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <PortalRoleGuard
          sessionData={sessionData}
          allowedRoles={['STUDENT']}
          targetPortalKey="student"
          targetPortalLabel="Student"
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Student privileges are required to view this page."
        />
      </PortalShell>
    );
  }

  return (
    <PortalShell
      roleName="STUDENT"
      roleLabel="Student"
      pageTitle="Exam Results"
      activePath="/student/results"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        <SectionHeader
          title="Exam Results"
          description="Published examination results."
          className="hidden sm:flex"
        />

        <StudentSessionSelector
          enrollments={enrollments}
          selectedSessionId={selectedSessionId}
          onChange={setSelectedSessionId}
          selectedEnrollment={selectedEnrollment}
        />

        {dataError ? <ErrorBanner title="Results unavailable" message={dataError} /> : null}

        {!studentId ? (
          <EmptyState
            title="No student profile linked"
            description="An active student profile is required to view exam results."
          />
        ) : dataLoading ? (
          <LoadingSkeleton rows={4} />
        ) : results.length === 0 ? (
          <EmptyState
            title="No published results yet"
            description="Published exam marks and grades will appear here once released."
          />
        ) : (
          <div className="space-y-3.5 sm:space-y-4 lg:space-y-6">
            {results.map((item, idx) => {
              const itemKey = item.id || item.examination?.id || item.examinationId || idx;
              return (
                <div key={itemKey}>
                  <MobileResultCard result={item} />
                  <div className="hidden md:block">
                    <ReportCardView
                      result={item}
                      studentName={sessionData.user?.fullName || sessionData.user?.phoneNormalized}
                      studentMeta={{
                        fullName: sessionData.user?.fullName,
                        admissionNumber: item.admissionNumber ?? undefined,
                        rollNumber: item.rollNumber ?? undefined,
                      }}
                      sessionName={item.sessionName ?? undefined}
                      classLabel={item.classLabel ?? undefined}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </PortalShell>
  );
}
