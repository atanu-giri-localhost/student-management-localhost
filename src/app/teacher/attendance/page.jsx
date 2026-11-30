'use client';

import { useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { DailyRegister } from '@/components/attendance/daily-register';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const TODAY = new Date().toISOString().slice(0, 10);

export default function TeacherAttendancePage() {
  const {
    sessionData,
    loading,
    errorMsg,
    handleRetry,
    handleLogout,
  } = useSession({ portalKey: 'teacher' });

  const isAuthorized = hasAnyRole(sessionData, ['TEACHER']);

  const [assignments, setAssignments] = useState([]);
  const [assignmentsLoading, setAssignmentsLoading] = useState(true);
  const [assignmentsError, setAssignmentsError] = useState('');
  const [selectedKey, setSelectedKey] = useState('');
  const [attendanceDate, setAttendanceDate] = useState(TODAY);

  const [students, setStudents] = useState([]);
  const [register, setRegister] = useState(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isAuthorized) return undefined;
    let cancelled = false;
    apiFetch('/api/v1/teachers/me/assignments')
      .then((res) => {
        if (cancelled) return;
        const rows = Array.isArray(res?.data) ? res.data : [];
        setAssignments(rows);
        setAssignmentsError('');
        if (rows.length > 0) {
          setSelectedKey((prev) => prev || rows[0].id);
        }
      })
      .catch((err) => {
        if (!cancelled) setAssignmentsError(err?.message || 'Unable to load assignments.');
      })
      .finally(() => {
        if (!cancelled) setAssignmentsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthorized]);

  const selected = useMemo(
    () => assignments.find((a) => a.id === selectedKey) || null,
    [assignments, selectedKey]
  );

  const classId = selected?.classId || '';
  const academicSessionId = selected?.academicSessionId || '';

  useEffect(() => {
    if (!classId || !academicSessionId) return undefined;

    let cancelled = false;

    async function load() {
      setDataLoading(true);
      setDataError('');
      try {
        const rosterRes = await apiFetch(
          `/api/v1/teachers/me/classes/${encodeURIComponent(classId)}/roster?academicSessionId=${encodeURIComponent(academicSessionId)}&pageSize=100`
        );
        const rosterRows = Array.isArray(rosterRes?.data) ? rosterRes.data : [];
        const roster = rosterRows.map((r) => ({
          id: r.enrollmentId,
          roll: r.rollNumber ?? null,
          name: r.fullName || 'Student',
          admissionNumber: r.admissionNumber || null,
          photoUrl: r.photoFileId ? `/api/v1/files/${r.photoFileId}` : null,
        }));

        const regRes = await apiFetch(
          `/api/v1/attendance/daily/registers?academicSessionId=${encodeURIComponent(academicSessionId)}&classId=${encodeURIComponent(classId)}&fromDate=${attendanceDate}&toDate=${attendanceDate}`
        );
        const existing = Array.isArray(regRes?.data) ? (regRes.data[0] ?? null) : null;

        if (cancelled) return;
        setStudents(roster);
        if (existing?.id) {
          const detail = await apiFetch(`/api/v1/attendance/daily/registers/${existing.id}`);
          if (!cancelled) setRegister(detail?.data ?? existing);
        } else {
          setRegister(null);
        }
      } catch (err) {
        if (!cancelled) setDataError(err?.message || 'Unable to load attendance data.');
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [classId, academicSessionId, selectedKey, attendanceDate]);

  async function handleCreateRegister() {
    if (!selected) return;
    setSaving(true);
    setDataError('');
    try {
      const res = await apiFetch('/api/v1/attendance/daily/registers', {
        method: 'POST',
        body: {
          academicSessionId: selected.academicSessionId,
          classId: selected.classId,
          attendanceDate,
        },
      });
      setRegister(res?.data ?? null);
      if (res?.data?.id) {
        const detail = await apiFetch(`/api/v1/attendance/daily/registers/${res.data.id}`);
        setRegister(detail?.data ?? res.data);
      }
    } catch (err) {
      setDataError(err?.message || 'Unable to create register.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveRecords(_statuses, { records }) {
    if (!register?.id || !records?.length) return;
    setSaving(true);
    setDataError('');
    try {
      const res = await apiFetch(`/api/v1/attendance/daily/registers/${register.id}/records`, {
        method: 'PUT',
        body: { records },
      });
      setRegister(res?.data ?? register);
    } catch (err) {
      setDataError(err?.message || 'Unable to save attendance.');
      throw err;
    } finally {
      setSaving(false);
    }
  }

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
        <ErrorBanner title="Session check failed" message={errorMsg || 'Please sign in again.'} onRetry={handleRetry} />
      </PageContainer>
    );
  }

  if (!isAuthorized) {
    return (
      <PortalShell
        roleName="TEACHER"
        roleLabel="Teacher"
        pageTitle="Attendance"
        activePath="/teacher/attendance"
        userLabel={sessionData.user.phoneNormalized}
        onLogout={handleLogout}
      >
        <PortalRoleGuard
          sessionData={sessionData}
          allowedRoles={['TEACHER']}
          restrictedMessage="Teacher privileges are required to view this page."
        />
      </PortalShell>
    );
  }

  const initialRecords = Array.isArray(register?.records)
    ? register.records.map((r) => ({
        enrollmentId: r.enrollmentId || r.enrollment_id,
        status: r.status,
        remarks: r.remarks ?? null,
      }))
    : [];

  return (
    <PortalShell
      roleName="TEACHER"
      roleLabel="Teacher"
      pageTitle="Attendance"
      activePath="/teacher/attendance"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        <SectionHeader className="hidden sm:flex" title="Attendance" description="Mark daily attendance for your assigned classes." />

        {assignmentsError ? <ErrorBanner title="Unable to load classes" message={assignmentsError} /> : null}
        {dataError ? <ErrorBanner title="Attendance error" message={dataError} /> : null}

        <div className="grid grid-cols-3 gap-2 sm:gap-4">
          <StatCard title="Classes" value={assignmentsLoading ? '…' : String(assignments.length)} subtitle="Assigned" />
          <StatCard title="Roster" value={dataLoading ? '…' : String(students.length)} subtitle="Active" />
          <StatCard
            title="Register"
            value={register ? (register.isLocked ? 'Locked' : 'Open') : 'None'}
            subtitle={attendanceDate}
          />
        </div>

        {assignmentsLoading ? (
          <LoadingSkeleton rows={3} />
        ) : assignments.length === 0 ? (
          <EmptyState
            title="No assigned classes"
            description="Attendance registers are scoped to your assigned classes. No active assignments were found for the current session."
          />
        ) : (
          <Card>
            <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
              <CardTitle>Mark Daily Attendance</CardTitle>
              <CardDescription>Select a class and date, then mark the roster.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 p-4 sm:p-5">
              <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="ta-class">Assigned Class</Label>
                  <Select
                    id="ta-class"
                    value={selectedKey}
                    onChange={(e) => setSelectedKey(e.target.value)}
                    className="h-11 min-w-0 truncate sm:h-9"
                  >
                    {assignments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {(a.className || 'Class') +
                          (a.classSection ? ` - ${a.classSection}` : '') +
                          ' — ' +
                          (a.subjectName || a.responsibilityCategory || 'Attendance')}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="ta-date">Attendance Date</Label>
                  <Input
                    id="ta-date"
                    type="date"
                    value={attendanceDate}
                    onChange={(e) => setAttendanceDate(e.target.value)}
                    className="h-11 sm:h-9"
                  />
                </div>
              </div>

              {dataLoading ? (
                <LoadingSkeleton rows={4} />
              ) : !register ? (
                <div className="flex flex-col items-stretch gap-3 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700">
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    No register exists for this class on {attendanceDate}. Create one to start marking.
                  </p>
                  <Button onClick={handleCreateRegister} disabled={saving} className="h-11 w-full sm:h-9 sm:w-auto">
                    {saving ? 'Creating…' : 'Create Register'}
                  </Button>
                </div>
              ) : register.isLocked ? (
                <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                  <Badge variant="warning">Locked</Badge>
                  This register is locked. Ask an administrator to unlock it for corrections.
                </div>
              ) : (
                <DailyRegister
                  key={`${classId}:${selected?.subjectId || ''}:${attendanceDate}:${register.id}`}
                  students={students}
                  initialRecords={initialRecords}
                  onSave={handleSaveRecords}
                  saving={saving}
                />
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </PortalShell>
  );
}