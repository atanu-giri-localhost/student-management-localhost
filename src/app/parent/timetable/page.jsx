'use client';

import { useEffect, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { EmptyState } from '@/components/data-display/empty-state';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { StatCard } from '@/components/data-display/stat-card';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChildSwitcher } from '@/components/parent/child-switcher';
import { useSession } from '@/lib/auth/use-session';
import { useParentChildren, childId } from '@/lib/auth/use-parent-children';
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

export default function ParentTimetablePage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'parent' });
  const isAuthorized = hasAnyRole(sessionData, ['PARENT']);
  const { children, loading: childrenLoading, errorMsg: childrenError } = useParentChildren(isAuthorized);

  const [selectedId, setSelectedId] = useState('');
  const [slots, setSlots] = useState([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  const effectiveId = selectedId || (children.length > 0 ? childId(children[0]) : '');

  useEffect(() => {
    if (!isAuthorized || !effectiveId) return;
    let cancelled = false;
    async function load() {
      setDataLoading(true);
      setDataError('');
      try {
        const res = await apiFetch(`/api/v1/timetable/student/${effectiveId}`);
        const data = res?.data;
        const list = Array.isArray(data) ? data : Array.isArray(data?.slots) ? data.slots : [];
        if (!cancelled) setSlots(list);
      } catch (err) {
        if (!cancelled) setDataError(err?.message || 'Unable to load timetable.');
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [isAuthorized, effectiveId]);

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
        roleName="PARENT"
        roleLabel="Parent"
        pageTitle="Timetable"
        activePath="/parent/timetable"
        userLabel={sessionData.user.phoneNormalized}
        onLogout={handleLogout}
        assignedRoles={sessionData.assignedRoles}
        activeRole={sessionData.activeRole}
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <PortalRoleGuard
          sessionData={sessionData}
          allowedRoles={['PARENT']}
          targetPortalKey="parent"
          targetPortalLabel="Parent"
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Parent privileges are required to view this portal."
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
      roleName="PARENT"
      roleLabel="Parent"
      pageTitle="Timetable"
      activePath="/parent/timetable"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        <SectionHeader className="hidden sm:flex" title="Timetable" description="Class timetable for your verified children." />

        {childrenError ? <ErrorBanner title="Unable to load children" message={childrenError} /> : null}

        <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-2">
          <StatCard title="Weekly Slots" value={dataLoading ? '…' : String(slots.length)} subtitle="Scheduled periods" />
          <StatCard title="Days" value={dataLoading ? '…' : String(days.length)} subtitle="With classes" />
        </div>

        <Card>
          <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
            <CardTitle>Weekly Schedule</CardTitle>
            <CardDescription>Select a child to view their timetable.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 px-3.5 py-3 sm:space-y-4 sm:px-5 sm:py-4">
            {childrenLoading ? (
              <LoadingSkeleton rows={2} />
            ) : children.length === 0 ? (
              <EmptyState variant="plain" title="No verified children" description="Contact the administration to link and verify your child's profile." />
            ) : (
              <>
                <ChildSwitcher items={children} value={effectiveId} onChange={setSelectedId} />
                {dataError ? (
                  <ErrorBanner title="Could not load timetable" message={dataError} />
                ) : dataLoading ? (
                  <LoadingSkeleton rows={4} />
                ) : slots.length === 0 ? (
                  <EmptyState variant="plain" title="No scheduled periods" description="A timetable will appear once your child's classes are scheduled." />
                ) : (
                  <div className="space-y-4">
                    {days.map((day) => (
                      <div key={day} className="space-y-2">
                        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{day}</div>
                        {grouped[day].map((slot) => (
                          <div key={slot.id} className="flex flex-col gap-1 rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
                            <span className="font-medium text-slate-900 dark:text-slate-100">
                              {slot.subject?.name || slot.subjectName || slot.subjectId}
                            </span>
                            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                              <span>{slot.startTime || '—'}</span>
                              <span>→</span>
                              <span>{slot.endTime || '—'}</span>
                              {slot.roomName ? (
                                <span className="text-slate-500 dark:text-slate-400">Room: {slot.roomName}</span>
                              ) : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </PortalShell>
  );
}