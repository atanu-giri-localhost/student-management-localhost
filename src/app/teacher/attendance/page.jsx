'use client';

import { useEffect, useState } from 'react';
import { DailyRegister } from '@/components/attendance/daily-register';
import { PeriodRegister } from '@/components/attendance/period-register';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useApiList } from '@/lib/auth/use-api-list';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { getSessionDisplayName, hasAnyRole } from '@/lib/portals';

export default function TeacherAttendancePage() {
  const {
    sessionData, loading, errorMsg, handleRetry, handleLogout, switchPortal, switchingPortal,
  } = useSession({ portalKey: 'teacher' });
  const isAuthorized = hasAnyRole(sessionData, ['TEACHER']);
  const assignments = useApiList(isAuthorized ? '/api/v1/teachers/me/assignments' : null);

  if (loading) {
    return <PageContainer size="wide"><LoadingSkeleton rows={4} /></PageContainer>;
  }
  if (errorMsg || !sessionData) {
    return (
      <PageContainer size="wide">
        <ErrorBanner title="Session check failed" message={errorMsg || 'Please sign in again.'} onRetry={handleRetry} />
      </PageContainer>
    );
  }

  return (
    <PortalShell
      roleName="TEACHER"
      roleLabel="Teacher"
      pageTitle="Attendance"
      activePath="/teacher/attendance"
      userLabel={getSessionDisplayName(sessionData)}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <PortalRoleGuard
        sessionData={sessionData}
        allowedRoles={['TEACHER']}
        targetPortalKey="teacher"
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
        restrictedMessage="Teacher privileges are required to view this page."
      >
        {assignments.loading ? <LoadingSkeleton rows={3} /> : assignments.errorMsg ? (
          <ErrorBanner title="Unable to load assignments" message={assignments.errorMsg} onRetry={assignments.reload} />
        ) : (
          <AttendanceWorkspace assignments={assignments.data} />
        )}
      </PortalRoleGuard>
    </PortalShell>
  );
}

function AttendanceWorkspace({ assignments }) {
  const dailyAssignments = [...new Map(
    assignments.filter((assignment) => assignment.responsibilityCategory === 'CLASS_TEACHER')
      .map((assignment) => [assignment.classId, assignment])
  ).values()];
  const periodAssignments = [...new Map(
    assignments.filter((assignment) => assignment.subjectId)
      .map((assignment) => [`${assignment.classId}:${assignment.subjectId}`, assignment])
  ).values()];

  const [selectedMode, setSelectedMode] = useState('');
  const [assignmentId, setAssignmentId] = useState('');
  const [date, setDate] = useState(todayIsoDate);
  const [periodNumber, setPeriodNumber] = useState(1);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);

  const mode = selectedMode || (dailyAssignments.length ? 'daily' : 'period');
  const options = mode === 'daily' ? dailyAssignments : periodAssignments;
  const assignment = options.find((item) => item.id === assignmentId) ?? options[0];

  function changeSelection(change) {
    if (busy || (dirty && !window.confirm('Discard unsaved attendance changes?'))) return;
    setDirty(false);
    change();
  }

  if (!assignment) {
    return <EmptyState title="No attendance assignments" description="No classes or subjects are assigned to you for the active academic session." />;
  }

  return (
    <Card>
      <CardHeader><CardTitle>{mode === 'daily' ? 'Daily Attendance' : 'Period Attendance'}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {dailyAssignments.length > 0 && periodAssignments.length > 0 ? (
            <div className="space-y-1.5">
              <Label htmlFor="ta-mode">Register type</Label>
              <Select id="ta-mode" value={mode} disabled={busy} onChange={(event) => {
                const value = event.target.value;
                changeSelection(() => { setSelectedMode(value); setAssignmentId(''); });
              }}>
                <option value="daily">Daily</option>
                <option value="period">Period</option>
              </Select>
            </div>
          ) : null}
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="ta-class">{mode === 'daily' ? 'Class' : 'Class and subject'}</Label>
            <Select id="ta-class" value={assignment.id} disabled={busy} onChange={(event) => {
              const value = event.target.value;
              changeSelection(() => setAssignmentId(value));
            }}>
              {options.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.className || 'Class'}{item.classSection ? ` - ${item.classSection}` : ''}
                  {mode === 'period' ? ` · ${item.subjectName || 'Subject'}` : ''}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ta-date">Attendance date</Label>
            <Input id="ta-date" type="date" value={date} disabled={busy} onChange={(event) => {
              const value = event.target.value;
              changeSelection(() => setDate(value));
            }} />
          </div>
          {mode === 'period' ? (
            <div className="space-y-1.5">
              <Label htmlFor="ta-period">Period</Label>
              <Select id="ta-period" value={periodNumber} disabled={busy} onChange={(event) => {
                const value = Number(event.target.value);
                changeSelection(() => setPeriodNumber(value));
              }}>
                {Array.from({ length: 24 }, (_, index) => (
                  <option key={index + 1} value={index + 1}>{index + 1}</option>
                ))}
              </Select>
            </div>
          ) : null}
        </div>

        {date ? (
          <TeacherRegister
            key={`${mode}:${assignment.id}:${date}:${periodNumber}`}
            mode={mode}
            assignment={assignment}
            date={date}
            periodNumber={periodNumber}
            busy={busy}
            setBusy={setBusy}
            onDirtyChange={setDirty}
            changeSelection={changeSelection}
          />
        ) : <p className="text-sm text-fk-muted">Select an attendance date.</p>}
      </CardContent>
    </Card>
  );
}

function TeacherRegister({ mode, assignment, date, periodNumber, busy, setBusy, onDirtyChange, changeSelection }) {
  const { academicSessionId, classId, subjectId, subjectName } = assignment;
  const roster = usePaginatedList(
    `/api/v1/teachers/me/classes/${encodeURIComponent(classId)}/roster`,
    { pageSize: 50, filters: { academicSessionId } }
  );
  const baseUrl = `/api/v1/attendance/${mode}/registers`;
  const isPeriod = mode === 'period';
  const [register, setRegister] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [writeError, setWriteError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function loadRegister() {
      const query = new URLSearchParams({ academicSessionId, classId, attendanceDate: date, pageSize: '1' });
      if (isPeriod) {
        query.set('subjectId', subjectId);
        query.set('periodNumber', String(periodNumber));
      }
      try {
        const { data } = await apiFetch(`${baseUrl}?${query}`);
        const detail = data[0] ? await apiFetch(`${baseUrl}/${data[0].id}`) : null;
        if (!cancelled) setRegister(detail?.data ?? null);
      } catch (error) {
        if (!cancelled) setLoadError(error.message || 'Unable to load the register.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadRegister();
    return () => { cancelled = true; };
  }, [academicSessionId, classId, date, isPeriod, subjectId, periodNumber, baseUrl, attempt]);

  function reloadRegister() {
    setLoading(true);
    setLoadError('');
    setAttempt((value) => value + 1);
  }

  async function createRegister() {
    setBusy(true);
    setWriteError('');
    try {
      const { data } = await apiFetch(baseUrl, {
        method: 'POST',
        body: {
          academicSessionId, classId, attendanceDate: date,
          ...(isPeriod ? { subjectId, periodNumber } : {}),
        },
      });
      setRegister(data);
    } catch (error) {
      if (error.status === 409) reloadRegister();
      else setWriteError(error.message || 'Unable to create the register.');
    } finally {
      setBusy(false);
    }
  }

  async function saveRecords(_statuses, { records }) {
    const savedById = new Map(register.records.map((record) => [record.enrollmentId, record]));
    const changed = records.filter(({ enrollmentId, status, remarks }) => {
      const saved = savedById.get(enrollmentId);
      return status !== saved?.status || remarks !== (saved?.remarks ?? null);
    });
    if (!changed.length) return;
    setBusy(true);
    setWriteError('');
    try {
      const { data } = await apiFetch(`${baseUrl}/${register.id}/records`, {
        method: 'PUT',
        body: { records: changed },
      });
      setRegister(data);
    } catch (error) {
      setWriteError(error.message || 'Unable to save attendance.');
      throw error;
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingSkeleton rows={4} />;
  if (loadError) return <ErrorBanner title="Unable to load attendance" message={loadError} onRetry={reloadRegister} />;

  const Register = isPeriod ? PeriodRegister : DailyRegister;
  const students = roster.data.map((row) => ({
    id: row.enrollmentId,
    roll: row.rollNumber,
    name: row.fullName,
    admissionNumber: row.admissionNumber,
    photoUrl: row.photoFileId ? `/api/v1/files/${row.photoFileId}` : null,
  }));

  return (
    <div className="space-y-4">
      {writeError ? <ErrorBanner title="Attendance error" message={writeError} /> : null}
      {!register ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-fk-border p-4">
          <p className="text-sm text-fk-muted">No register exists for this selection.</p>
          <Button type="button" onClick={createRegister} disabled={busy}>
            {busy ? 'Creating…' : 'Create Register'}
          </Button>
        </div>
      ) : (
        <>
          {register.isLocked ? <p className="flex items-center gap-2 text-sm text-fk-muted">
            <Badge variant="warning">Locked</Badge> Contact an administrator for corrections.
          </p> : null}
          {roster.loading ? <LoadingSkeleton rows={4} /> : roster.errorMsg ? (
            <ErrorBanner title="Unable to load the roster" message={roster.errorMsg} onRetry={roster.reload} />
          ) : (
            <Register
              key={roster.page}
              students={students}
              initialRecords={register.records}
              pageScoped={roster.totalPages > 1}
              subjectName={subjectName}
              periodLabel={`Period ${periodNumber}`}
              disabled={register.isLocked}
              onSave={saveRecords}
              onDirtyChange={onDirtyChange}
              saving={busy}
            />
          )}
          {roster.totalPages > 1 ? (
            <ListPagination {...roster} loading={busy || roster.loading}
              onPageChange={(page) => changeSelection(() => { setWriteError(''); roster.setPage(page); })} />
          ) : null}
        </>
      )}
    </div>
  );
}
