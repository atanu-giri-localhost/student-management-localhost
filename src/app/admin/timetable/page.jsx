'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { PortalTabs } from '@/components/layout/portal-tabs';
import { WeeklyMatrix } from '@/components/timetable/weekly-matrix';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { CalendarIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { todayIsoDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const TABS = [
  { key: 'matrix', label: 'Weekly Matrix & Slots' },
  { key: 'rooms', label: 'Rooms Catalog' },
  { key: 'calendar', label: 'Academic Calendar' },
];

const VALID_TABS = new Set(['matrix', 'rooms', 'calendar']);


const CALENDAR_DAY_TYPES = ['WORKING', 'HOLIDAY', 'EXAM_DAY', 'SPECIAL_EVENT'];
const DAY_OPTIONS = [
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
  { value: 7, label: 'Sunday' },
];
const FORM_FOOTER = 'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

function formatMinutesHHMM(totalMinutes) {
  const clamped = Math.max(0, Math.min(totalMinutes, 23 * 60 + 59));
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function defaultTimesForPeriod(periodNumber) {
  const safePeriod = Math.max(1, Number.parseInt(periodNumber, 10) || 1);
  const maxEndMinutes = 23 * 60 + 59;
  const startMinutes = Math.min(9 * 60 + (safePeriod - 1) * 45, maxEndMinutes - 1);
  const endMinutes = Math.min(startMinutes + 45, maxEndMinutes);
  return {
    startTime: formatMinutesHHMM(startMinutes),
    endTime: formatMinutesHHMM(endMinutes),
  };
}

function formatDayType(dayType) {
  if (!dayType) return '';
  return String(dayType)
    .toLowerCase()
    .split('_')
    .map((part) => (part ? `${part[0].toUpperCase()}${part.slice(1)}` : ''))
    .join(' ');
}

function slotsTimeOverlap(a, b) {
  if (a.dayOfWeek !== b.dayOfWeek) return false;
  if (a.periodNumber === b.periodNumber) return true;
  if (a.startTime && a.endTime && b.startTime && b.endTime) {
    return a.startTime < b.endTime && a.endTime > b.startTime;
  }
  return false;
}

function AdminTimetableContent() {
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

  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams?.get('tab');
  const activeTab = rawTab && VALID_TABS.has(rawTab) ? rawTab : 'matrix';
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

  const resolvedTeacherMap = useMemo(() => {
    const map = { ...teacherMap };
    for (const slot of matrixSlots) {
      if (slot.teacherProfileId && !map[slot.teacherProfileId]) {
        map[slot.teacherProfileId] =
          slot.teacher?.fullName ||
          slot.teacherName ||
          `${slot.teacherProfileId.slice(0, 8)}…`;
      }
    }
    return map;
  }, [teacherMap, matrixSlots]);

  const resolvedRoomMap = useMemo(() => {
    const map = { ...roomMap };
    for (const slot of matrixSlots) {
      if (slot.roomId && !map[slot.roomId]) {
        map[slot.roomId] = slot.roomName || `${slot.roomId.slice(0, 8)}…`;
      }
    }
    return map;
  }, [roomMap, matrixSlots]);

  const resolvedClassMap = useMemo(() => {
    const map = { ...classMap };
    for (const slot of matrixSlots) {
      if (slot.classId && !map[slot.classId]) {
        map[slot.classId] = slot.classInfo
          ? `${slot.classInfo.name}${slot.classInfo.section ? ` - ${slot.classInfo.section}` : ''}`
          : `${slot.classId.slice(0, 8)}…`;
      }
    }
    return map;
  }, [classMap, matrixSlots]);

  const resolvedSubjectMap = useMemo(() => {
    const map = { ...subjectMap };
    for (const slot of matrixSlots) {
      if (slot.subjectId && !map[slot.subjectId]) {
        map[slot.subjectId] = slot.subject
          ? { name: slot.subject.name, code: slot.subject.code }
          : { name: `${slot.subjectId.slice(0, 8)}…`, code: null };
      }
    }
    return map;
  }, [subjectMap, matrixSlots]);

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
          .map((m) => classMap[m.classId] || (m.classId ? `${m.classId.slice(0, 8)}…` : 'Unknown'))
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
  const activeCalendarFilterCount = [
    calendarFilters.academicSessionId,
    calendarFilters.dayType,
    calendarFilters.fromDate,
    calendarFilters.toDate,
  ].filter(Boolean).length;

  function clearCalendarFilters() {
    setCalendarFilters({
      academicSessionId: '',
      dayType: '',
      fromDate: '',
      toDate: '',
    });
  }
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
      <PageContainer size="wide" padding="default">
        <LoadingSkeleton rows={4} />
      </PageContainer>
    );
  }

  if (sessionError || !sessionData) {
    return (
      <PageContainer size="wide" padding="default">
        <ErrorBanner title="Session check failed" message={sessionError || 'Please sign in again.'} onRetry={handleRetry} />
      </PageContainer>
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
      activePath={`/admin/timetable?tab=${activeTab}`}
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
        <div className="space-y-5 lg:space-y-6">
          <PageHeader
            title="Timetable"
            pill={activeSession?.name ? `Active: ${activeSession.name}` : undefined}
            pillIcon={activeSession?.name ? <CalendarIcon className="h-3.5 w-3.5" /> : undefined}
            description="Manage weekly class schedules, rooms, and academic calendar events."
          />

          <PortalTabs
            tabs={TABS}
            activeKey={activeTab}
            onChange={(nextTab) => router.push(`/admin/timetable?tab=${nextTab}`)}
            ariaLabel="Timetable sections"
            className="lg:hidden"
          />

          {toast ? (
            <ToastBanner variant={toast.variant} title={toast.title} message={toast.message} onDismiss={clearToast} />
          ) : null}

          {/* TAB 1: WEEKLY MATRIX & SLOTS */}
          {activeTab === 'matrix' ? (
            <Card>
              <CardHeader>
                <CardTitle className="font-serif text-lg font-semibold text-navy">Weekly Timetable Matrix</CardTitle>
                <CardDescription className="text-xs sm:text-sm">
                  Click any empty cell to add a slot, or click an existing slot to edit. Conflicts are flagged automatically.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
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
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-fk-border bg-fk-canvas px-3 py-2 text-xs  ">
                    <span className="font-semibold text-fk-ink ">Today ({todayCalEntry.calendarDate}):</span>
                    {todayCalEntry.dayType === 'HOLIDAY' || todayCalEntry.dayType === 'EXAM_DAY' ? (
                      <Badge variant={todayCalEntry.dayType === 'HOLIDAY' ? 'warning' : 'danger'}>
                        {todayCalEntry.dayType}
                      </Badge>
                    ) : (
                      <span className="text-xs font-medium text-fk-muted ">
                        {todayCalEntry.dayType}
                      </span>
                    )}
                    <span className="text-fk-muted ">{todayCalEntry.title}</span>
                  </div>
                ) : null}

                {matrixLoading ? (
                  <LoadingSkeleton rows={5} />
                ) : matrixError ? (
                  <ErrorBanner title="Could not load timetable" message={matrixError} onRetry={loadMatrix} />
                ) : !effectiveSessionId || (viewBy === 'class' && !effectiveClassId) || (viewBy === 'teacher' && !effectiveTeacherId) ? (
                  <EmptyState variant="plain" title="Select session and scope" description="Ensure sessions, classes, and teachers exist to manage timetable slots." />
                ) : (
                  <WeeklyMatrix
                    slots={matrixSlots}
                    subjectMap={resolvedSubjectMap}
                    teacherMap={resolvedTeacherMap}
                    classMap={resolvedClassMap}
                    roomMap={resolvedRoomMap}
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
                <div className="min-w-0">
                  <CardTitle className="font-serif text-lg font-semibold text-navy">Rooms Catalog</CardTitle>
                  <CardDescription className="text-xs sm:text-sm">Classrooms and laboratories available for timetable scheduling.</CardDescription>
                </div>
                <Button size="sm" className="shrink-0 max-sm:min-h-[44px]" onClick={() => setRoomDialog({ mode: 'create' })}>
                  + Add Room
                </Button>
              </CardHeader>
              <ListControls
                filters={
                  <Select
                    value={roomFilters.isActive}
                    onChange={(e) => setRoomFilters({ isActive: e.target.value })}
                    className="w-full sm:h-9 sm:w-40"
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
                showPagination={false}
              />
              <CardContent className="p-0">
                {rooms.loading ? (
                  <div className="p-4"><LoadingSkeleton rows={4} /></div>
                ) : rooms.errorMsg ? (
                  <div className="p-4"><ErrorBanner title="Could not load rooms" message={rooms.errorMsg} onRetry={rooms.reload} /></div>
                ) : rooms.data.length === 0 ? (
                  <div className="p-4"><EmptyState variant="plain" title="No rooms" description="Add classrooms or labs to assign them to timetable slots." /></div>
                ) : (
                  <>
                    <div className="hidden lg:block">
                      <Table variant="plain">
                        <TableHeader>
                          <TableRow className="hover:bg-transparent">
                            <TableHead className="pl-5">Sl No</TableHead>
                            <TableHead>Code</TableHead>
                            <TableHead>Name</TableHead>
                            <TableHead>Capacity</TableHead>
                            <TableHead>Floor / Building</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead className="pr-5 text-right">Actions</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {rooms.data.map((r, i) => (
                            <TableRow key={r.id}>
                              <TableCell className="whitespace-nowrap pl-5 text-fk-muted tabular-nums">
                                {(rooms.page - 1) * rooms.pageSize + i + 1}
                              </TableCell>
                              <TableCell className="font-mono text-xs text-fk-muted">{r.code}</TableCell>
                              <TableCell className="font-medium text-fk-ink">{r.name}</TableCell>
                              <TableCell className="tabular-nums">{r.capacity ?? '—'}</TableCell>
                              <TableCell>{r.floorOrBuilding || '—'}</TableCell>
                              <TableCell>
                                <Badge variant={r.isActive ? 'success' : 'default'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge>
                              </TableCell>
                              <TableCell className="pr-5 text-right">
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
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>

                    <div className="space-y-2.5 p-4 lg:hidden">
                      {rooms.data.map((r) => (
                        <div
                          key={r.id}
                          className="space-y-3 rounded-xl border border-line bg-cream/40 p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-navy">{r.name}</p>
                              <p className="mt-0.5 font-mono text-xs text-fk-muted">{r.code}</p>
                            </div>
                            <Badge variant={r.isActive ? 'success' : 'default'}>
                              {r.isActive ? 'ACTIVE' : 'INACTIVE'}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fk-muted">
                            <span className="tabular-nums">Capacity: {r.capacity ?? '—'}</span>
                            <span>{r.floorOrBuilding || 'Location not set'}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              className="flex-1 max-sm:min-h-[44px]"
                              onClick={() => setRoomDialog({ mode: 'edit', item: r })}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="destructive"
                              size="sm"
                              className="flex-1 max-sm:min-h-[44px]"
                              disabled={deletingRoomId === r.id}
                              onClick={() => handleDeleteRoom(r)}
                            >
                              {deletingRoomId === r.id ? 'Deleting…' : 'Delete'}
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </CardContent>
              <div className="border-t border-line px-4 py-3 sm:px-5">
                <ListPagination
                  page={rooms.page}
                  totalPages={rooms.totalPages}
                  total={rooms.total}
                  pageSize={rooms.pageSize}
                  onPageChange={rooms.setPage}
                  loading={rooms.loading}
                />
              </div>
            </Card>
          ) : null}

          {/* TAB 3: ACADEMIC CALENDAR & HOLIDAYS */}
          {activeTab === 'calendar' ? (
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <CardTitle className="font-serif text-lg font-semibold text-navy">Academic Calendar &amp; Holidays</CardTitle>
                  <CardDescription className="text-xs sm:text-sm">Manage working days, holidays, exam days, and special events.</CardDescription>
                </div>
                <Button
                  size="sm"
                  className="shrink-0 max-sm:min-h-[44px]"
                  disabled={sessions.data.length === 0}
                  onClick={() => setCalendarDialog({ mode: 'create' })}
                >
                  + Add Calendar Event
                </Button>
              </CardHeader>
              <ListControls
                filters={
                  <>
                    <Select
                      value={calendarFilters.academicSessionId}
                      onChange={(e) => setCalendarFilters((f) => ({ ...f, academicSessionId: e.target.value }))}
                      className="w-full sm:h-9 sm:w-44"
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
                      className="w-full sm:h-9 sm:w-40"
                      aria-label="Filter by day type"
                    >
                      <option value="">All day types</option>
                      {CALENDAR_DAY_TYPES.map((dt) => (
                        <option key={dt} value={dt}>{formatDayType(dt)}</option>
                      ))}
                    </Select>
                    <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                      <Input
                        type="date"
                        value={calendarFilters.fromDate}
                        onChange={(e) => setCalendarFilters((f) => ({ ...f, fromDate: e.target.value }))}
                        placeholder="From date"
                        aria-label="From date"
                        className="w-full sm:h-9 sm:w-40"
                      />
                      <Input
                        type="date"
                        value={calendarFilters.toDate}
                        onChange={(e) => setCalendarFilters((f) => ({ ...f, toDate: e.target.value }))}
                        placeholder="To date"
                        aria-label="To date"
                        className="w-full sm:h-9 sm:w-40"
                      />
                    </div>
                  </>
                }
                activeFilterCount={activeCalendarFilterCount}
                onClearFilters={clearCalendarFilters}
                showPagination={false}
              />
              <CardContent className="p-0">
                {calendarDateError ? (
                  <div className="p-4"><ErrorBanner title="Invalid date range" message={calendarDateError} /></div>
                ) : calendar.loading ? (
                  <div className="p-4"><LoadingSkeleton rows={4} /></div>
                ) : calendar.errorMsg ? (
                  <div className="p-4"><ErrorBanner title="Could not load calendar" message={calendar.errorMsg} onRetry={calendar.reload} /></div>
                ) : calendar.data.length === 0 ? (
                  <div className="p-4"><EmptyState variant="plain" title="No calendar entries" description="Add holidays, exam days, and special events above." /></div>
                ) : (
                  <>
                    <div className="hidden lg:block">
                      <Table variant="plain">
                        <TableHeader>
                          <TableRow className="hover:bg-transparent">
                            <TableHead className="pl-5">Sl No</TableHead>
                            <TableHead>Date</TableHead>
                            <TableHead>Session</TableHead>
                            <TableHead>Day Type</TableHead>
                            <TableHead>Title</TableHead>
                            <TableHead>Notes</TableHead>
                            <TableHead className="pr-5 text-right">Actions</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {calendar.data.map((c, i) => (
                            <TableRow key={c.id}>
                              <TableCell className="whitespace-nowrap pl-5 text-fk-muted tabular-nums">
                                {(calendar.page - 1) * calendar.pageSize + i + 1}
                              </TableCell>
                              <TableCell className="font-mono text-xs text-fk-muted">{c.calendarDate}</TableCell>
                              <TableCell className="text-xs text-fk-muted">
                                {sessionMap.get(c.academicSessionId) || (c.academicSessionId ? `${c.academicSessionId.slice(0, 8)}…` : '—')}
                              </TableCell>
                              <TableCell>
                                {c.dayType === 'HOLIDAY' || c.dayType === 'EXAM_DAY' ? (
                                  <Badge variant={c.dayType === 'HOLIDAY' ? 'warning' : 'danger'}>
                                    {formatDayType(c.dayType)}
                                  </Badge>
                                ) : (
                                  <span className="text-xs text-fk-muted">
                                    {formatDayType(c.dayType)}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="font-medium text-fk-ink">{c.title || '—'}</TableCell>
                              <TableCell>{c.notes || '—'}</TableCell>
                              <TableCell className="pr-5 text-right">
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
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>

                    <div className="space-y-2.5 p-4 lg:hidden">
                      {calendar.data.map((c) => (
                        <div
                          key={c.id}
                          className="space-y-3 rounded-xl border border-line bg-cream/40 p-3.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-navy">{c.title || '—'}</p>
                              <p className="mt-0.5 font-mono text-xs text-fk-muted">
                                {c.calendarDate}
                                {sessionMap.get(c.academicSessionId) ? ` · ${sessionMap.get(c.academicSessionId)}` : ''}
                              </p>
                            </div>
                            <Badge variant={c.dayType === 'HOLIDAY' ? 'warning' : c.dayType === 'EXAM_DAY' ? 'danger' : 'default'}>
                              {formatDayType(c.dayType)}
                            </Badge>
                          </div>
                          {c.notes ? <p className="text-xs text-fk-ink">{c.notes}</p> : null}
                          <div className="flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              className="flex-1 max-sm:min-h-[44px]"
                              onClick={() => setCalendarDialog({ mode: 'edit', item: c })}
                            >
                              Edit
                            </Button>
                            <Button
                              variant="destructive"
                              size="sm"
                              className="flex-1 max-sm:min-h-[44px]"
                              disabled={deletingCalendarId === c.id}
                              onClick={() => handleDeleteCalendarEntry(c)}
                            >
                              {deletingCalendarId === c.id ? 'Deleting…' : 'Delete'}
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </CardContent>
              <div className="border-t border-line px-4 py-3 sm:px-5">
                <ListPagination
                  page={calendar.page}
                  totalPages={calendar.totalPages}
                  total={calendar.total}
                  pageSize={calendar.pageSize}
                  onPageChange={calendar.setPage}
                  loading={calendar.loading}
                />
              </div>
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

export default function AdminTimetablePage() {
  return (
    <Suspense
      fallback={
        <PageContainer size="wide" padding="default">
          <LoadingSkeleton rows={4} />
        </PageContainer>
      }
    >
      <AdminTimetableContent />
    </Suspense>
  );
}

function TimetableSlotDialog({
  mode,
  slot,
  preset,
  defaultSessionId,
  sessions,
  classes,
  teachers,
  rooms,
  onClose,
  onSaved,
}) {
  const isEdit = mode === 'edit';
  const initialPeriod = Number(slot?.periodNumber || preset?.periodNumber || 1);
  const initialDefaults = defaultTimesForPeriod(initialPeriod);
  const [academicSessionId] = useState(
    slot?.academicSessionId || defaultSessionId || sessions[0]?.id || ''
  );
  const [classId] = useState(slot?.classId || preset?.classId || classes[0]?.id || '');
  const [subjectId, setSubjectId] = useState(slot?.subjectId || '');
  const [teacherProfileId, setTeacherProfileId] = useState(
    slot?.teacherProfileId || preset?.teacherProfileId || ''
  );
  const [roomId, setRoomId] = useState(slot?.roomId || '');
  const [roomName, setRoomName] = useState(slot?.roomName || '');
  const [dayOfWeek, setDayOfWeek] = useState(String(slot?.dayOfWeek || preset?.dayOfWeek || 1));
  const [periodNumber, setPeriodNumber] = useState(String(initialPeriod));
  const [startTime, setStartTime] = useState(
    isEdit ? slot?.startTime || initialDefaults.startTime : initialDefaults.startTime
  );
  const [endTime, setEndTime] = useState(
    isEdit ? slot?.endTime || initialDefaults.endTime : initialDefaults.endTime
  );
  const [timesEdited, setTimesEdited] = useState(isEdit);
  const [validationError, setValidationError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const { submit, loading, errorMsg } = useApiSubmit(isEdit ? 'PATCH' : 'POST');

  const periodOptions = useMemo(() => {
    const options = Array.from({ length: 10 }, (_, idx) => idx + 1);
    const currentPeriod = Number.parseInt(periodNumber, 10);
    const originalPeriod = Number.parseInt(slot?.periodNumber, 10);
    if (Number.isInteger(currentPeriod) && currentPeriod > 10 && !options.includes(currentPeriod)) {
      options.push(currentPeriod);
    }
    if (Number.isInteger(originalPeriod) && originalPeriod > 10 && !options.includes(originalPeriod)) {
      options.push(originalPeriod);
    }
    return options.sort((a, b) => a - b);
  }, [periodNumber, slot?.periodNumber]);

  const roomOptions = useMemo(() => {
    const active = rooms.filter((r) => Boolean(r.isActive));
    const currentRoomId = slot?.roomId || roomId;
    if (currentRoomId && !active.some((r) => r.id === currentRoomId)) {
      const assigned = rooms.find((r) => r.id === currentRoomId);
      if (assigned) {
        return [...active, assigned];
      }
      return [
        ...active,
        {
          id: currentRoomId,
          name: slot?.roomName || `${currentRoomId.slice(0, 8)}…`,
          code: '',
          isActive: false,
        },
      ];
    }
    return active;
  }, [rooms, slot?.roomId, slot?.roomName, roomId]);

  const mappedSubjects = useApiList(
    academicSessionId && classId
      ? `/api/v1/classes/${classId}/subjects?academicSessionId=${academicSessionId}`
      : null
  );
  const subjectOptions =
    mappedSubjects.data.length > 0
      ? mappedSubjects.data.map((m) => ({
          id: m.subjectId,
          label: `${m.subjectCode || ''} — ${m.subjectName || `${m.subjectId.slice(0, 8)}…`}`,
        }))
      : [];
  const effectiveSubjectId = subjectId || subjectOptions[0]?.id || '';

  const matchingAssignments = useApiList(
    academicSessionId && classId && effectiveSubjectId
      ? `/api/v1/teacher-assignments?academicSessionId=${academicSessionId}&classId=${classId}&subjectId=${effectiveSubjectId}&pageSize=50`
      : null
  );
  const assignedTeacherIds = new Set(matchingAssignments.data.map((a) => a.teacherProfileId));
  const activeTeachers = teachers.filter((t) => t.employmentStatus === 'ACTIVE');
  const sortedTeachers = activeTeachers.filter((t) => assignedTeacherIds.has(t.id));
  const effectiveTeacherId = teacherProfileId || sortedTeachers[0]?.id || '';

  function handlePeriodChange(nextPeriod) {
    setPeriodNumber(nextPeriod);
    if (!timesEdited) {
      const nextDefaults = defaultTimesForPeriod(Number(nextPeriod));
      setStartTime(nextDefaults.startTime);
      setEndTime(nextDefaults.endTime);
      setValidationError('');
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!startTime || !endTime || endTime <= startTime) {
      setValidationError('End time must be after start time.');
      return;
    }
    setValidationError('');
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

  const displayedError = validationError || errorMsg;

  return (
    <Dialog
      open
      onClose={loading || deleting ? undefined : onClose}
      title={isEdit ? 'Edit Timetable Slot' : 'Add Timetable Slot'}
      titleClassName="text-base"
      description="Subject must be mapped in Class Curriculum and teacher must be assigned to the class & subject."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {displayedError ? (
          <ErrorBanner
            title={
              validationError
                ? 'Invalid schedule timing'
                : isEdit
                  ? 'Could not update slot'
                  : 'Could not create slot'
            }
            message={displayedError}
          />
        ) : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Slot assignment</h3>
          <p className="text-xs text-fk-muted">
            Fields marked <span className="text-fk-danger">*</span> are required.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sl-subject" required>Subject</Label>
              <Select
                id="sl-subject"
                value={effectiveSubjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                required
              >
                {subjectOptions.length === 0 ? <option value="">No subjects mapped to this class</option> : null}
                {subjectOptions.map((o) => (
                  <option key={o.id} value={o.id}>{o.label}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sl-teacher" required>Teacher</Label>
              <Select
                id="sl-teacher"
                value={effectiveTeacherId}
                onChange={(e) => setTeacherProfileId(e.target.value)}
                required
              >
                {sortedTeachers.length === 0 ? <option value="">No teachers assigned to this subject</option> : null}
                {sortedTeachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName} ({t.employeeCode})
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Schedule &amp; Timing</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sl-day" required>Day</Label>
              <Select
                id="sl-day"
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(e.target.value)}
                required
              >
                {DAY_OPTIONS.map((option) => (
                  <option key={option.value} value={String(option.value)}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sl-period" required>Period</Label>
              <Select
                id="sl-period"
                value={periodNumber}
                onChange={(e) => handlePeriodChange(e.target.value)}
                required
              >
                {periodOptions.map((period) => (
                  <option key={period} value={String(period)}>
                    Period {period}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sl-start-time" required>Start Time</Label>
              <Input
                id="sl-start-time"
                type="time"
                value={startTime}
                onChange={(e) => {
                  setStartTime(e.target.value);
                  setTimesEdited(true);
                  setValidationError('');
                }}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sl-end-time" required>End Time</Label>
              <Input
                id="sl-end-time"
                type="time"
                value={endTime}
                onChange={(e) => {
                  setEndTime(e.target.value);
                  setTimesEdited(true);
                  setValidationError('');
                }}
                required
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="sl-room">Room (Optional)</Label>
              <Select
                id="sl-room"
                value={roomId}
                onChange={(e) => {
                  setRoomId(e.target.value);
                  setRoomName('');
                }}
              >
                <option value="">No room</option>
                {roomOptions.map((room) => (
                  <option key={room.id} value={room.id}>
                    {room.code ? `${room.name} (${room.code})` : room.name}
                    {room.isActive ? '' : ' (Inactive)'}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </section>

        <div className="flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            {isEdit ? (
              <Button type="button" variant="destructive" size="sm" disabled={deleting || loading} onClick={handleDelete}>
                {deleting ? 'Deleting…' : 'Delete Slot'}
              </Button>
            ) : null}
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" disabled={loading || deleting} onClick={onClose}>Cancel</Button>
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
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? 'Edit Room' : 'Add Room'}
      titleClassName="text-base"
      description="Configure classroom or lab code, capacity, and scheduling availability."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? (
          <ErrorBanner
            title={isEdit ? 'Could not update room' : 'Could not add room'}
            message={errorMsg}
          />
        ) : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Room details</h3>
          <p className="text-xs text-fk-muted">
            Fields marked <span className="text-fk-danger">*</span> are required.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="rm-code" required>Room Code</Label>
              <Input id="rm-code" value={code} onChange={(e) => setCode(e.target.value)} required placeholder="R-101" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rm-name" required>Room Name</Label>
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
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Availability</h3>
          <label className="flex items-center gap-2 text-sm font-medium text-fk-ink">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 rounded border-fk-border text-fk-blue focus:ring-fk-blue"
            />
            Room is active for scheduling
          </label>
        </section>

        <div className={FORM_FOOTER}>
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
    <Dialog
      open
      onClose={onClose}
      title={isEdit ? 'Edit Calendar Event' : 'Add Calendar Event'}
      titleClassName="text-base"
      description="Set working days, holidays, exam days, and special events."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? (
          <ErrorBanner
            title={isEdit ? 'Could not update calendar event' : 'Could not add calendar event'}
            message={errorMsg}
          />
        ) : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Schedule &amp; classification</h3>
          <p className="text-xs text-fk-muted">
            Fields marked <span className="text-fk-danger">*</span> are required.
          </p>
          {!isEdit ? (
            <div className="space-y-1.5">
              <Label htmlFor="cal-session" required>Academic Session</Label>
              <Select id="cal-session" value={academicSessionId} onChange={(e) => setAcademicSessionId(e.target.value)} required>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}{s.isActive ? ' (Active)' : ''}</option>
                ))}
              </Select>
            </div>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="cal-date" required>Date</Label>
              <Input id="cal-date" type="date" value={calendarDate} onChange={(e) => setCalendarDate(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cal-type" required>Day Type</Label>
              <Select id="cal-type" value={dayType} onChange={(e) => setDayType(e.target.value)} required>
                {CALENDAR_DAY_TYPES.map((dt) => (
                  <option key={dt} value={dt}>{dt}</option>
                ))}
              </Select>
            </div>
          </div>
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Event details</h3>
          <div className="space-y-1.5">
            <Label htmlFor="cal-title" required>Title</Label>
            <Input id="cal-title" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Republic Day Holiday" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cal-notes">Notes (optional)</Label>
            <Input id="cal-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="Institute closed" />
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Saving…' : isEdit ? 'Save Changes' : 'Add Event'}</Button>
        </div>
      </form>
    </Dialog>
  );
}
