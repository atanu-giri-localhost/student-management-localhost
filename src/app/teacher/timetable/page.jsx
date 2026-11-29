'use client';

import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { StatCard } from '@/components/data-display/stat-card';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const DAY_ORDER = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const DAY_LABELS = ['', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

function formatSlotDay(slot) {
  if (typeof slot?.dayOfWeek === 'number') {
    return DAY_LABELS[slot.dayOfWeek] || String(slot.dayOfWeek);
  }
  return slot?.dayOfWeek || slot?.day || '—';
}

export default function TeacherTimetablePage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'teacher' });
  const [slots, setSlots] = useState([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  const isAuthorized = hasAnyRole(sessionData, ['TEACHER']);
  const teacherProfileId = sessionData?.profiles?.teacherProfileId || null;

  useEffect(() => {
    if (!sessionData || !isAuthorized || !teacherProfileId) return;
    let cancelled = false;
    async function load() {
      setDataLoading(true);
      setDataError('');
      try {
        const res = await apiFetch(`/api/v1/timetable/teacher/${teacherProfileId}`);
        const rawSlots = res?.data?.slots ?? res?.data;
        if (!cancelled) setSlots(Array.isArray(rawSlots) ? rawSlots : []);
      } catch (err) {
        if (!cancelled) setDataError(err?.message || 'Unable to load your timetable.');
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [sessionData, isAuthorized, teacherProfileId]);

  if (loading) {
    return (
      <main className="mx-auto max-w-5xl px-3.5 py-4 sm:px-6 sm:py-6">
        <LoadingSkeleton rows={4} />
      </main>
    );
  }

  if (errorMsg || !sessionData) {
    return (
      <main className="mx-auto max-w-5xl px-3.5 py-4 sm:px-6 sm:py-6">
        <ErrorBanner title="Session check failed" message={errorMsg || 'Please sign in again.'} onRetry={handleRetry} />
      </main>
    );
  }

  if (!isAuthorized) {
    return (
      <PortalShell
        roleName="TEACHER"
        roleLabel="Teacher"
        pageTitle="Timetable"
        activePath="/teacher/timetable"
        userLabel={sessionData.user.phoneNormalized}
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
          targetPortalLabel="Teacher"
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Teacher privileges are required to view this page."
        />
      </PortalShell>
    );
  }

  const grouped = slots.reduce((acc, slot) => {
    const day = formatSlotDay(slot);
    (acc[day] = acc[day] || []).push(slot);
    return acc;
  }, {});
  const days = Object.keys(grouped).sort((a, b) => DAY_ORDER.indexOf(a) - DAY_ORDER.indexOf(b));

  return (
    <PortalShell
      roleName="TEACHER"
      roleLabel="Teacher"
      pageTitle="Timetable"
      activePath="/teacher/timetable"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6">
        <SectionHeader className="hidden sm:flex" title="My Timetable" description="Your weekly teaching schedule for the active session." />

        {dataError ? <ErrorBanner title="Unable to load timetable" message={dataError} /> : null}
        {!teacherProfileId && !dataError ? (
          <ErrorBanner title="No teacher profile" message="A teacher profile is not linked to this account." />
        ) : null}

        <div className="grid grid-cols-3 gap-2 sm:gap-4">
          <StatCard title="Weekly Slots" value={dataLoading ? '…' : String(slots.length)} subtitle="Scheduled periods" />
          <StatCard title="Days" value={dataLoading ? '…' : String(days.length)} subtitle="With classes" />
          <StatCard title="Source" value="D1" subtitle="DB_TIMETABLE" />
        </div>

        <Card>
          <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
            <CardTitle>Weekly Schedule</CardTitle>
            <CardDescription>Loaded from GET /api/v1/timetable/teacher/{'{teacherId}'}</CardDescription>
          </CardHeader>
          <CardContent>
            {dataLoading ? (
              <LoadingSkeleton rows={4} />
            ) : slots.length === 0 ? (
              <EmptyState title="No scheduled periods" description="No timetable slots are assigned to you for the active session." />
            ) : (
              <div className="space-y-4">
                {days.map((day) => (
                  <div key={day} className="space-y-2">
                    <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{day}</div>
                    {grouped[day].map((slot) => (
                      <div key={slot.id} className="flex flex-col gap-1 rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {slot.classInfo?.name || slot.className || slot.classId} —{' '}
                          {slot.subject?.name || slot.subjectName || slot.subjectId}
                        </span>
                        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                          <span>{slot.startTime || slot.startTimeLabel || '—'}</span>
                          <span>→</span>
                          <span>{slot.endTime || slot.endTimeLabel || '—'}</span>
                          {slot.roomName ? <Badge variant="default">{slot.roomName}</Badge> : null}
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </PortalShell>
  );
}