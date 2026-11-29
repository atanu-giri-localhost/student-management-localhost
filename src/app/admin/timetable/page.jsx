'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { ListControls } from '@/components/layout/list-controls';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { WeeklyMatrix } from '@/components/timetable/weekly-matrix';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const TABS = [
  { id: 'matrix', label: 'Weekly Matrix & Slots' },
  { id: 'rooms', label: 'Rooms Catalog' },
  { id: 'calendar', label: 'Academic Calendar & Holidays' },
];

const DAY_NAMES = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const CALENDAR_DAY_TYPES = ['WORKING', 'HOLIDAY', 'EXAM_DAY', 'SPECIAL_EVENT'];

function slotsTimeOverlap(a, b) {
  if (a.dayOfWeek !== b.dayOfWeek) return false;
  if (a.periodNumber === b.periodNumber) return true;
  if (a.startTime && a.endTime && b.startTime && b.endTime) {
    return a.startTime < b.endTime && a.endTime > b.startTime;
  }
  return false;
}

export default function AdminTimetablePage() {
  const {
    sessionData,
    loading: sessionLoading,
    errorMsg: sessionError,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'admin' });
  const isAuthorized = hasAnyRole(sessionData, ['SUPER_ADMIN', 'COACHING_ADMIN']);

  const [activeTab, setActiveTab] = useState('matrix');
  const { toast, showToast, clearToast } = useToastState();

  const sessions = useApiList(isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null);
  const classes = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const subjects = useApiList(isAuthorized ? '/api/v1/subjects?pageSize=100' : null);
  const teachers = useApiList(isAuthorized ? '/api/v1/teachers?pageSize=100' : null);
  const allRooms = useApiList(isAuthorized ? '/api/v1/timetable/rooms?pageSize=100' : null);

  const activeSession = sessions.data.find((s) => s.isActive) || sessions.data[0] || null;
  const sessionMap = useMemo(() => new Map(sessions.data.map((s) => [s.id, s.name])), [sessions.data]);
  const subjectMap = useMemo(
    () => Object.fromEntries(subjects.data.map((s) => [s.id, { name: s.name, code: s.code }])),
    [subjects.data]
  );
  const teacherMap = useMemo(
    () => Object.fromEntries(teachers.data.map((t) => [t.id, t.fullName])),
    [teachers.data]
  );
  const classMap = useMemo(
    () => Object.fromEntries(classes.data.map((c) => [c.id, `${c.name}${c.section ? ` - ${c.section}` : ''}`])),
    [classes.data]
  );
  const roomMap = useMemo(
    () => Object.fromEntries(allRooms.data.map((r) => [r.id, `${r.name} (${r.code})`])),
    [allRooms.data]
  );

  // Tab 1: Matrix & Slots
  const [matrixSessionId, setMatrixSessionId] = useState('');
  const [viewBy, setViewBy] = useState('class'); // 'class' | 'teacher'
  const [selectedClassId, setSelectedClassId] = useState('');
  const [selectedTeacherId, setSelectedTeacherId] = useState('');

  const effectiveSessionId = matrixSessionId || activeSession?.id || '';
  const effectiveClassId = selectedClassId || classes.data[0]?.id || '';
  const effectiveTeacherId = selectedTeacherId || teachers.data[0]?.id || '';

  const [matrixSlots, setMatrixSlots] = useState([]);
  const [matrixLoading, setMatrixLoading] = useState(false);
  const [matrixError, setMatrixError] = useState('');
  const [slotDialog, setSlotDialog] = useState(null); // { mode: 'create' | 'edit', slot?, preset? }

  // Session-wide slots to detect cross-class room overlap warnings per SUB-TT-01
  const sessionSlots = useApiList(
    isAuthorized && effectiveSessionId
      ? `/api/v1/timetable/slots?academicSessionId=${effectiveSessionId}&pageSize=100`
      : null
  );
  const todayDaily = useApiList(
    isAuthorized && effectiveSessionId
      ? `/api/v1/timetable/daily?academicSessionId=${effectiveSessionId}&date=${todayIsoDate()}`
      : null
  );

  const loadMatrix = useCallback(async () => {
    if (!isAuthorized || !effectiveSessionId) {
      setMatrixSlots([]);
      return;
    }
    const endpoint =
      viewBy === 'class' && effectiveClassId
        ? `/api/v1/timetable/class/${effectiveClassId}?academicSessionId=${effectiveSessionId}`
        : viewBy === 'teacher' && effectiveTeacherId
          ? `/api/v1/timetable/teacher/${effectiveTeacherId}?academicSessionId=${effectiveSessionId}`
          : null;

    if (!endpoint) {
      setMatrixSlots([]);
      return;
    }

    setMatrixLoading(true);
    setMatrixError('');
    try {
      const res = await apiFetch(endpoint);
      setMatrixSlots(Array.isArray(res?.data?.slots) ? res.data.slots : []);
    } catch (err) {
      setMatrixError(err?.message || 'Unable to load timetable schedule.');
      setMatrixSlots([]);
    } finally {
      setMatrixLoading(false);
    }
  }, [isAuthorized, effectiveSessionId, viewBy, effectiveClassId, effectiveTeacherId]);

  useEffect(() => {
    if (activeTab !== 'matrix') return undefined;
    let active = true;
    Promise.resolve().then(async () => {
      if (!active) return;
      await loadMatrix();
    });
    return () => {
      active = false;
    };
  }, [activeTab, loadMatrix]);

  const externalWarningsBySlotId = useMemo(() => {
    const warnings = {};
    for (const slot of matrixSlots) {
      if (!slot.roomId) continue;
      const roomMatches = sessionSlots.data.filter(
        (other) =>
          other.id !== slot.id &&
          other.roomId === slot.roomId &&
          slotsTimeOverlap(slot, other)
      );
      if (roomMatches.length > 0) {
        const classNames = roomMatches
          .map((m) => classMap[m.classId] || m.classId.slice(0, 8))
          .join(', ');
        warnings[slot.id] = [`Room shared with ${classNames}`];
      }
    }
    return warnings;
  }, [matrixSlots, sessionSlots.data, classMap]);

  // Tab 2: Rooms Catalog
  const [roomFilters, setRoomFilters] = useState({ isActive: '' });
  const rooms = usePaginatedList(isAuthorized ? '/api/v1/timetable/rooms' : null, {
    search: true,
    pageSize: 25,
    filters: roomFilters,
  });
  const [roomDialog, setRoomDialog] = useState(null); // { mode, item? }
  const [deletingRoomId, setDeletingRoomId] = useState('');

  // Tab 3: Academic Calendar & Holidays
  const [calendarFilters, setCalendarFilters] = useState({
    academicSessionId: '',
    dayType: '',
    fromDate: '',
    toDate: '',
  });
  const calendarDateError =
    calendarFilters.fromDate &&
    calendarFilters.toDate &&
    calendarFilters.toDate < calendarFilters.fromDate
      ? 'To date must be on or after From date.'
      : '';
  const effectiveCalendarFilters = useMemo(
    () => ({
      ...calendarFilters,
      toDate: calendarDateError ? '' : calendarFilters.toDate,
    }),
    [calendarFilters, calendarDateError]
  );
  const calendar = usePaginatedList(
    isAuthorized && !calendarDateError ? '/api/v1/timetable/calendar' : null,
    { pageSize: 25, filters: effectiveCalendarFilters }
  );
  const [calendarDialog, setCalendarDialog] = useState(null); // { mode, item? }
  const [deletingCalendarId, setDeletingCalendarId] = useState('');

  async function handleDeleteRoom(room) {
    if (!room?.id) return;
    setDeletingRoomId(room.id);
    try {
      await apiFetch(`/api/v1/timetable/rooms/${room.id}`, { method: 'DELETE' });
      rooms.reload();
      allRooms.reload();
      showToast({ variant: 'success', title: 'Room deleted', message: `${room.name} removed.` });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Cannot delete room',
        message: err?.message || 'Room may still be referenced by timetable slots.',
      });
    } finally {
      setDeletingRoomId('');
    }
  }

  async function handleDeleteCalendarEntry(entry) {
    if (!entry?.id) return;
    setDeletingCalendarId(entry.id);
    try {
      await apiFetch(`/api/v1/timetable/calendar/${entry.id}`, { method: 'DELETE' });
      calendar.reload();
      todayDaily.reload();
      showToast({ variant: 'success', title: 'Calendar entry deleted', message: entry.title });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Delete failed',
        message: err?.message || 'Unable to delete calendar entry.',
      });
    } finally {
      setDeletingCalendarId('');
    }
  }

  if (sessionLoading) {
    return (
      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6">
        <LoadingSkeleton rows={4} />
      </main>
    );
  }

  if (sessionError || !sessionData) {
    return (
      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6">
        <ErrorBanner title="Session check failed" message={sessionError || 'Please sign in again.'} onRetry={handleRetry} />
      </main>
    );
  }

  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';
  const todayCalEntry = todayDaily.data?.calendarEntry || null;

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Timetable"
      activePath="/admin/timetable"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <PortalRoleGuard
        sessionData={sessionData}
        allowedRoles={['SUPER_ADMIN', 'COACHING_ADMIN']}
        targetPortalKey="admin"
        targetPortalLabel="Admin"
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <div className="space-y-3.5 sm:space-y-6">
          <SectionHeader className="hidden sm:flex"
            title="Timetable & Academic Calendar"
            description="Configure weekly Mon–Sat schedules with conflict detection, manage rooms, and maintain holiday calendars."
          />

          {toast ? (
            <ToastBanner variant={toast.variant} title={toast.title} message={toast.message} onDismiss={clearToast} />
          ) : null}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
            <StatCard title="Active Session" value={activeSession?.name || 'None'} subtitle="Timetable scope" />
            <StatCard title="Scheduled Slots" value={sessionSlots.loading ? '—' : sessionSlots.total} subtitle="In selected session" />
            <StatCard title="Rooms" value={rooms.loading ? '—' : rooms.total} subtitle="Classrooms & labs" />
            <StatCard title="Calendar Events" value={calendar.loading ? '—' : calendar.total} subtitle="Holidays & working days" />
          </div>

          <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2 dark:border-slate-800" role="tablist" aria-label="Timetable sections">
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={
                    active
                      ? 'rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white'
                      : 'rounded-lg px-3.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* TAB 1: WEEKLY MATRIX & SLOTS */}
          {activeTab === 'matrix' ? (
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>Weekly Timetable Matrix</CardTitle>
                  <CardDescription>
                    Click any slot card to edit or delete, or click + Add in an empty cell. Class &amp; teacher overlaps block (`409`); room overlaps warn (`SUB-TT-01`).
                  </CardDescription>
                </div>
                <Button
                  size="sm"
                  disabled={!effectiveSessionId || classes.data.length === 0 || subjects.data.length === 0 || teachers.data.length === 0}
                  onClick={() =>
                    setSlotDialog({
                      mode: 'create',
                      preset: {
                        classId: viewBy === 'class' ? effectiveClassId : undefined,
                        teacherProfileId: viewBy === 'teacher' ? effectiveTeacherId : undefined,
                      },
                    })
                  }
                >
                  + Add Slot
                </Button>
              </CardHeader>
              <CardContent className="space-y-3 px-3.5 py-3 sm:space-y-4 sm:px-5 sm:py-4">
                <div className="grid grid-cols-3 gap-2 sm:gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="tt-session">Academic Session</Label>
                    <Select id="tt-session" value={effectiveSessionId} onChange={(e) => setMatrixSessionId(e.target.value)}>
                      {sessions.data.length === 0 ? <option value="">No sessions</option> : null}
                      {sessions.data.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tt-viewby">Schedule Scope</Label>
                    <Select id="tt-viewby" value={viewBy} onChange={(e) => setViewBy(e.target.value)}>
                      <option value="class">By Class</option>
                      <option value="teacher">By Teacher</option>
                    </Select>
                  </div>
                  {viewBy === 'class' ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="tt-class">Class</Label>
                      <Select id="tt-class" value={effectiveClassId} onChange={(e) => setSelectedClassId(e.target.value)}>
                        {classes.data.length === 0 ? <option value="">No classes</option> : null}
                        {classes.data.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
                        ))}
                      </Select>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Label htmlFor="tt-teacher">Teacher</Label>
                      <Select id="tt-teacher" value={effectiveTeacherId} onChange={(e) => setSelectedTeacherId(e.target.value)}>
                        {teachers.data.length === 0 ? <option value="">No teachers</option> : null}
                        {teachers.data.map((t) => (
                          <option key={t.id} value={t.id}>{t.fullName} ({t.employeeCode})</option>
                        ))}
                      </Select>
                    </div>
                  )}
                </div>

                {todayCalEntry ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-800/50">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Today ({todayCalEntry.calendarDate}):</span>
                    <Badge variant={todayCalEntry.dayType === 'HOLIDAY' ? 'warning' : 'info'}>{todayCalEntry.dayType}</Badge>
                    <span className="text-slate-600 dark:text-slate-400">{todayCalEntry.title}</span>
                  </div>
                ) : null}

                {matrixLoading ? (
                  <LoadingSkeleton rows={5} />
                ) : matrixError ? (
                  <ErrorBanner title="Could not load timetable" message={matrixError} onRetry={loadMatrix} />
                ) : !effectiveSessionId || (viewBy === 'class' && !effectiveClassId) || (viewBy === 'teacher' && !effectiveTeacherId) ? (
                  <EmptyState title="Select session and scope" description="Ensure sessions, classes, and teachers exist to manage timetable slots." />
                ) : (
                  <WeeklyMatrix
                    slots={matrixSlots}
                    subjectMap={subjectMap}
                    teacherMap={teacherMap}
                    classMap={classMap}
                    roomMap={roomMap}
                    externalWarningsBySlotId={externalWarningsBySlotId}
                    onSlotClick={(slot) => setSlotDialog({ mode: 'edit', slot })}
                    onEmptyCellClick={(cell) =>
                      setSlotDialog({
                        mode: 'create',
                        preset: {
                          dayOfWeek: cell.dayOfWeek,
                          periodNumber: cell.periodNumber,
                          classId: viewBy === 'class' ? effectiveClassId : undefined,
                          teacherProfileId: viewBy === 'teacher' ? effectiveTeacherId : undefined,
                        },
                      })
                    }
                  />
                )}
              </CardContent>
            </Card>
          ) : null}

          {/* TAB 2: ROOMS CATALOG */}
          {activeTab === 'rooms' ? (
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>Rooms Catalog</CardTitle>
                  <CardDescription>Classrooms and laboratories available for timetable scheduling.</CardDescription>
                </div>
                <Button size="sm" onClick={() => setRoomDialog({ mode: 'create' })}>
                  + Add Room
                </Button>
              </CardHeader>
              <ListControls
                filters={
                  <Select
                    value={roomFilters.isActive}
                    onChange={(e) => setRoomFilters({ isActive: e.target.value })}
                    className="h-9 w-40"
                    aria-label="Filter rooms by active state"
                  >
                    <option value="">All rooms</option>
                    <option value="true">Active</option>
                    <option value="false">Inactive</option>
                  </Select>
                }
                searchInput={rooms.searchInput}
                onSearchChange={rooms.setSearchInput}
                searchPlaceholder="Search by room name or code…"
                page={rooms.page}
                totalPages={rooms.totalPages}
                total={rooms.total}
                pageSize={rooms.pageSize}
                onPageChange={rooms.setPage}
                loading={rooms.loading}
              />
              <CardContent className="p-0">
                {rooms.loading ? (
                  <div className="p-4"><LoadingSkeleton rows={4} /></div>
                ) : rooms.errorMsg ? (
                  <div className="p-4"><ErrorBanner title="Could not load rooms" message={rooms.errorMsg} onRetry={rooms.reload} /></div>
                ) : rooms.data.length === 0 ? (
                  <div className="p-4"><EmptyState title="No rooms" description="Add classrooms or labs to assign them to timetable slots." /></div>
                ) : (
                  <div className="w-full overflow-x-auto">
                    <table className="w-full min-w-full border-collapse text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3">Code</th>
                          <th className="px-4 py-3">Name</th>
                          <th className="px-4 py-3">Capacity</th>
                          <th className="px-4 py-3">Floor / Building</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                        {rooms.data.map((r) => (
                          <tr key={r.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                            <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{r.code}</td>
                            <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{r.name}</td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{r.capacity ?? '—'}</td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{r.floorOrBuilding || '—'}</td>
                            <td className="px-4 py-3">
                              <Badge variant={r.isActive ? 'success' : 'default'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-2">
                                <Button variant="outline" size="sm" onClick={() => setRoomDialog({ mode: 'edit', item: r })}>
                                  Edit
                                </Button>
                                <Button
                                  variant="destructive"
                                  size="sm"
                                  disabled={deletingRoomId === r.id}
                                  onClick={() => handleDeleteRoom(r)}
                                >
                                  {deletingRoomId === r.id ? 'Deleting…' : 'Delete'}
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}

          {/* TAB 3: ACADEMIC CALENDAR & HOLIDAYS */}
          {activeTab === 'calendar' ? (
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>Academic Calendar &amp; Holidays</CardTitle>
                  <CardDescription>Manage working days, holidays, exam days, and special events (`OD-06`).</CardDescription>
                </div>
                <Button
                  size="sm"
                  disabled={sessions.data.length === 0}
                  onClick={() => setCalendarDialog({ mode: 'create' })}
                >
                  + Add Calendar Event
                </Button>
              </CardHeader>
              <ListControls
                filters={
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={calendarFilters.academicSessionId}
                      onChange={(e) => setCalendarFilters((f) => ({ ...f, academicSessionId: e.target.value }))}
                      className="h-9 w-40"
                      aria-label="Filter calendar by academic session"
                    >
                      <option value="">All sessions</option>
                      {sessions.data.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                      ))}
                    </Select>
                    <Select
                      value={calendarFilters.dayType}
                      onChange={(e) => setCalendarFilters((f) => ({ ...f, dayType: e.target.value }))}
                      className="h-9 w-40"
                      aria-label="Filter by day type"
                    >
                      <option value="">All day types</option>
                      {CALENDAR_DAY_TYPES.map((dt) => (
                        <option key={dt} value={dt}>{dt}</option>
                      ))}
                    </Select>
                    <Input
                      type="date"
                      value={calendarFilters.fromDate}
                      onChange={(e) => setCalendarFilters((f) => ({ ...f, fromDate: e.target.value }))}
                      aria-label="Calendar from date"
                      className="h-9 w-36"
                    />
                    <Input
                      type="date"
                      value={calendarFilters.toDate}
                      onChange={(e) => setCalendarFilters((f) => ({ ...f, toDate: e.target.value }))}
                      aria-label="Calendar to date"
                      className="h-9 w-36"
                    />
                  </div>
                }
                page={calendar.page}
                totalPages={calendar.totalPages}
                total={calendar.total}
                pageSize={calendar.pageSize}
                onPageChange={calendar.setPage}
                loading={calendar.loading}
              />
              <CardContent className="p-0">
                {calendarDateError ? (
                  <div className="p-4"><ErrorBanner title="Invalid date range" message={calendarDateError} /></div>
                ) : calendar.loading ? (
                  <div className="p-4"><LoadingSkeleton rows={4} /></div>
                ) : calendar.errorMsg ? (
                  <div className="p-4"><ErrorBanner title="Could not load calendar" message={calendar.errorMsg} onRetry={calendar.reload} /></div>
                ) : calendar.data.length === 0 ? (
                  <div className="p-4"><EmptyState title="No calendar entries" description="Add holidays, exam days, and special events above." /></div>
                ) : (
                  <div className="w-full overflow-x-auto">
                    <table className="w-full min-w-full border-collapse text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3">Date</th>
                          <th className="px-4 py-3">Session</th>
                          <th className="px-4 py-3">Day Type</th>
                          <th className="px-4 py-3">Title</th>
                          <th className="px-4 py-3">Notes</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                        {calendar.data.map((c) => (
                          <tr key={c.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                            <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{c.calendarDate}</td>
                            <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                              {sessionMap.get(c.academicSessionId) || c.academicSessionId.slice(0, 8)}
                            </td>
                            <td className="px-4 py-3">
                              <Badge variant={c.dayType === 'HOLIDAY' ? 'warning' : c.dayType === 'EXAM_DAY' ? 'danger' : 'info'}>
                                {c.dayType}
                              </Badge>
                            </td>
                            <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{c.title || '—'}</td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{c.notes || '—'}</td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-2">
                                <Button variant="outline" size="sm" onClick={() => setCalendarDialog({ mode: 'edit', item: c })}>
                                  Edit
                                </Button>
                                <Button
                                  variant="destructive"
                                  size="sm"
                                  disabled={deletingCalendarId === c.id}
                                  onClick={() => handleDeleteCalendarEntry(c)}
                                >
                                  {deletingCalendarId === c.id ? 'Deleting…' : 'Delete'}
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>

        {slotDialog ? (
          <TimetableSlotDialog
            key={slotDialog.slot?.id || `new-${slotDialog.preset?.dayOfWeek || ''}-${slotDialog.preset?.periodNumber || ''}`}
            mode={slotDialog.mode}
            slot={slotDialog.slot}
            preset={slotDialog.preset}
            defaultSessionId={effectiveSessionId}
            sessions={sessions.data}
            classes={classes.data}
            subjects={subjects.data}
            teachers={teachers.data}
            rooms={allRooms.data}
            onClose={() => setSlotDialog(null)}
            onSaved={async (saved, action) => {
              await loadMatrix();
              sessionSlots.reload();
              const warnings = Array.isArray(saved?.warnings) ? saved.warnings : [];
              if (warnings.length > 0) {
                showToast({
                  variant: 'warning',
                  title: action === 'create' ? 'Slot created with warning' : 'Slot updated with warning',
                  message: warnings.map((w) => (typeof w === 'string' ? w : w?.message || 'Room overlap')).join(' · '),
                });
              } else {
                showToast({
                  variant: 'success',
                  title:
                    action === 'delete'
                      ? 'Timetable slot deleted'
                      : action === 'create'
                        ? 'Timetable slot created'
                        : 'Timetable slot updated',
                });
              }
            }}
          />
        ) : null}

        {roomDialog ? (
          <RoomFormDialog
            key={roomDialog.item?.id || 'new-room'}
            mode={roomDialog.mode}
            item={roomDialog.item}
            onClose={() => setRoomDialog(null)}
            onSaved={() => {
              rooms.reload();
              allRooms.reload();
              showToast({
                variant: 'success',
                title: roomDialog.mode === 'create' ? 'Room created' : 'Room updated',
              });
            }}
          />
        ) : null}

        {calendarDialog ? (
          <CalendarFormDialog
            key={calendarDialog.item?.id || 'new-cal'}
            mode={calendarDialog.mode}
            item={calendarDialog.item}
            sessions={sessions.data}
            defaultSessionId={activeSession?.id || ''}
            onClose={() => setCalendarDialog(null)}
            onSaved={() => {
              calendar.reload();
              todayDaily.reload();
              showToast({
                variant: 'success',
                title: calendarDialog.mode === 'create' ? 'Calendar entry added' : 'Calendar entry updated',
              });
            }}
          />
        ) : null}
      </PortalRoleGuard>
    </PortalShell>
  );
}

function TimetableSlotDialog({
  mode,
  slot,
  preset,
  defaultSessionId,
  sessions,
  classes,
  subjects,
  teachers,
  rooms,
  onClose,
  onSaved,
}) {
  const isEdit = mode === 'edit';
  const [academicSessionId, setAcademicSessionId] = useState(
    slot?.academicSessionId || defaultSessionId || sessions[0]?.id || ''
  );
  const [classId, setClassId] = useState(slot?.classId || preset?.classId || classes[0]?.id || '');
  const [subjectId, setSubjectId] = useState(slot?.subjectId || '');
  const [teacherProfileId, setTeacherProfileId] = useState(
    slot?.teacherProfileId || preset?.teacherProfileId || ''
  );
  const [roomId, setRoomId] = useState(slot?.roomId || '');
  const [roomName, setRoomName] = useState(slot?.roomName || '');
  const [dayOfWeek, setDayOfWeek] = useState(String(slot?.dayOfWeek || preset?.dayOfWeek || 1));
  const [periodNumber, setPeriodNumber] = useState(String(slot?.periodNumber || preset?.periodNumber || 1));
  const [startTime, setStartTime] = useState(slot?.startTime || '09:00');
  const [endTime, setEndTime] = useState(slot?.endTime || '09:45');
  const [deleting, setDeleting] = useState(false);
  const { submit, loading, errorMsg } = useApiSubmit(isEdit ? 'PATCH' : 'POST');

  const mappedSubjects = useApiList(
    academicSessionId && classId
      ? `/api/v1/classes/${classId}/subjects?academicSessionId=${academicSessionId}`
      : null
  );
  const subjectOptions =
    mappedSubjects.data.length > 0
      ? mappedSubjects.data.map((m) => ({
          id: m.subjectId,
          label: `${m.subjectCode || ''} — ${m.subjectName || m.subjectId}`,
        }))
      : subjects.map((s) => ({ id: s.id, label: `${s.code} — ${s.name}` }));
  const effectiveSubjectId = subjectId || subjectOptions[0]?.id || '';

  const matchingAssignments = useApiList(
    academicSessionId && classId && effectiveSubjectId
      ? `/api/v1/teacher-assignments?academicSessionId=${academicSessionId}&classId=${classId}&subjectId=${effectiveSubjectId}&pageSize=50`
      : null
  );
  const assignedTeacherIds = new Set(matchingAssignments.data.map((a) => a.teacherProfileId));
  const activeTeachers = teachers.filter((t) => t.employmentStatus === 'ACTIVE');
  const sortedTeachers = [
    ...activeTeachers.filter((t) => assignedTeacherIds.has(t.id)),
    ...activeTeachers.filter((t) => !assignedTeacherIds.has(t.id)),
  ];
  const effectiveTeacherId = teacherProfileId || sortedTeachers[0]?.id || '';

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      const selectedRoom = rooms.find((r) => r.id === roomId) || null;
      const resolvedRoomName = roomName.trim() || selectedRoom?.name || null;

      if (isEdit) {
        const res = await submit(`/api/v1/timetable/slots/${slot.id}`, {
          subjectId: effectiveSubjectId,
          teacherProfileId: effectiveTeacherId,
          roomId: roomId || null,
          roomName: resolvedRoomName,
          dayOfWeek: Number.parseInt(dayOfWeek, 10),
          periodNumber: Number.parseInt(periodNumber, 10),
          startTime,
          endTime,
        });
        await onSaved(res?.data, 'edit');
      } else {
        const res = await submit('/api/v1/timetable/slots', {
          academicSessionId,
          classId,
          subjectId: effectiveSubjectId,
          teacherProfileId: effectiveTeacherId,
          roomId: roomId || null,
          roomName: resolvedRoomName,
          dayOfWeek: Number.parseInt(dayOfWeek, 10),
          periodNumber: Number.parseInt(periodNumber, 10),
          startTime,
          endTime,
        });
        await onSaved(res?.data, 'create');
      }
      onClose();
    } catch {
      /* inline error shown */
    }
  }

  async function handleDelete() {
    if (!slot?.id) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/v1/timetable/slots/${slot.id}`, { method: 'DELETE' });
      await onSaved(null, 'delete');
      onClose();
    } catch {
      setDeleting(false);
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? 'Edit Timetable Slot' : 'Add Timetable Slot'}
      description="Subject must be mapped in Class Curriculum and teacher must be assigned to the class & subject."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="sl-session">Academic Session</Label>
            <Select
              id="sl-session"
              disabled={isEdit}
              value={academicSessionId}
              onChange={(e) => {
                setAcademicSessionId(e.target.value);
                setSubjectId('');
              }}
              required
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sl-class">Class</Label>
            <Select
              id="sl-class"
              disabled={isEdit}
              value={classId}
              onChange={(e) => {
                setClassId(e.target.value);
                setSubjectId('');
              }}
              required
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name}{c.section ? ` - ${c.section}` : ''}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sl-subject">Subject</Label>
            <Select
              id="sl-subject"
              value={effectiveSubjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              required
            >
              {subjectOptions.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sl-teacher">Teacher</Label>
            <Select
              id="sl-teacher"
              value={effectiveTeacherId}
              onChange={(e) => setTeacherProfileId(e.target.value)}
              required
            >
              {sortedTeachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {assignedTeacherIds.has(t.id) ? '★ ' : ''}{t.fullName} ({t.employeeCode})
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sl-day">Day of Week</Label>
            <Select id="sl-day" value={dayOfWeek} onChange={(e) => setDayOfWeek(e.target.value)} required>
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <option key={d} value={d}>{DAY_NAMES[d]}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sl-period">Period Number</Label>
            <Input
              id="sl-period"
              type="number"
              min={1}
              max={24}
              value={periodNumber}
              onChange={(e) => setPeriodNumber(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sl-start">Start Time (HH:MM)</Label>
            <Input id="sl-start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sl-end">End Time (HH:MM)</Label>
            <Input id="sl-end" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sl-room">Room (optional)</Label>
            <Select
              id="sl-room"
              value={roomId}
              onChange={(e) => {
                const nextId = e.target.value;
                setRoomId(nextId);
                const found = rooms.find((r) => r.id === nextId);
                if (found) setRoomName(found.name);
              }}
            >
              <option value="">No assigned room</option>
              {rooms
                .filter((r) => r.isActive || r.id === slot?.roomId)
                .map((r) => (
                  <option key={r.id} value={r.id}>{r.code} — {r.name}</option>
                ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sl-room-name">Room Label (optional)</Label>
            <Input id="sl-room-name" value={roomName} onChange={(e) => setRoomName(e.target.value)} placeholder="Room 101" />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <div>
            {isEdit ? (
              <Button type="button" variant="destructive" size="sm" disabled={deleting || loading} onClick={handleDelete}>
                {deleting ? 'Deleting…' : 'Delete Slot'}
              </Button>
            ) : null}
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={loading || deleting || !effectiveSubjectId || !effectiveTeacherId}>
              {loading ? 'Saving…' : isEdit ? 'Save Slot' : 'Create Slot'}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}

function RoomFormDialog({ mode, item, onClose, onSaved }) {
  const isEdit = mode === 'edit';
  const [name, setName] = useState(item?.name || '');
  const [code, setCode] = useState(item?.code || '');
  const [capacity, setCapacity] = useState(item?.capacity !== null && item?.capacity !== undefined ? String(item.capacity) : '');
  const [floorOrBuilding, setFloorOrBuilding] = useState(item?.floorOrBuilding || '');
  const [isActive, setIsActive] = useState(item?.isActive !== undefined ? Boolean(item.isActive) : true);
  const { submit, loading, errorMsg } = useApiSubmit(isEdit ? 'PATCH' : 'POST');

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      const payload = {
        name: name.trim(),
        code: code.trim(),
        capacity: capacity.trim() ? Number.parseInt(capacity, 10) : null,
        floorOrBuilding: floorOrBuilding.trim() || null,
        isActive,
      };
      const url = isEdit ? `/api/v1/timetable/rooms/${item.id}` : '/api/v1/timetable/rooms';
      await submit(url, payload);
      onSaved();
      onClose();
    } catch {
      /* inline error shown */
    }
  }

  return (
    <Dialog open onClose={onClose} title={isEdit ? 'Edit Room' : 'Add Room'}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="rm-code">Room Code</Label>
            <Input id="rm-code" value={code} onChange={(e) => setCode(e.target.value)} required placeholder="R-101" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rm-name">Room Name</Label>
            <Input id="rm-name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="Lecture Hall 1" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rm-cap">Capacity (optional)</Label>
            <Input id="rm-cap" type="number" min={1} value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="40" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rm-floor">Floor / Building</Label>
            <Input id="rm-floor" value={floorOrBuilding} onChange={(e) => setFloorOrBuilding(e.target.value)} placeholder="1st Floor, Main Block" />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
          />
          Room is active for scheduling
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Saving…' : isEdit ? 'Save Changes' : 'Add Room'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function CalendarFormDialog({ mode, item, sessions, defaultSessionId, onClose, onSaved }) {
  const isEdit = mode === 'edit';
  const [academicSessionId, setAcademicSessionId] = useState(
    item?.academicSessionId || defaultSessionId || sessions[0]?.id || ''
  );
  const [calendarDate, setCalendarDate] = useState(item?.calendarDate || todayIsoDate());
  const [dayType, setDayType] = useState(item?.dayType || 'HOLIDAY');
  const [title, setTitle] = useState(item?.title || '');
  const [notes, setNotes] = useState(item?.notes || '');
  const { submit, loading, errorMsg } = useApiSubmit(isEdit ? 'PATCH' : 'POST');

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      const payload = isEdit
        ? { calendarDate, dayType, title: title.trim(), notes: notes.trim() || null }
        : { academicSessionId, calendarDate, dayType, title: title.trim(), notes: notes.trim() || null };
      const url = isEdit ? `/api/v1/timetable/calendar/${item.id}` : '/api/v1/timetable/calendar';
      await submit(url, payload);
      onSaved();
      onClose();
    } catch {
      /* inline error shown */
    }
  }

  return (
    <Dialog open onClose={onClose} title={isEdit ? 'Edit Calendar Event' : 'Add Calendar Event'}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        {!isEdit ? (
          <div className="space-y-1.5">
            <Label htmlFor="cal-session">Academic Session</Label>
            <Select id="cal-session" value={academicSessionId} onChange={(e) => setAcademicSessionId(e.target.value)} required>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
              ))}
            </Select>
          </div>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="cal-date">Date</Label>
            <Input id="cal-date" type="date" value={calendarDate} onChange={(e) => setCalendarDate(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cal-type">Day Type</Label>
            <Select id="cal-type" value={dayType} onChange={(e) => setDayType(e.target.value)} required>
              {CALENDAR_DAY_TYPES.map((dt) => (
                <option key={dt} value={dt}>{dt}</option>
              ))}
            </Select>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cal-title">Title</Label>
          <Input id="cal-title" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Republic Day Holiday" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cal-notes">Notes (optional)</Label>
          <Input id="cal-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="Institute closed" />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Saving…' : isEdit ? 'Save Changes' : 'Add Event'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
