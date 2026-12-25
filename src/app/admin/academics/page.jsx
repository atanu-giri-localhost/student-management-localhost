'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { lazy, Suspense, useMemo, useState } from 'react';
import {
  formatClassDisplayName,
  groupClassTeachersByClassId,
  resolveDefaultAcademicsTab,
} from '@/components/academics/academics-helpers';
import { AcademicsSetupStepper } from '@/components/academics/AcademicsSetupStepper';
import { ClassesTab } from '@/components/academics/ClassesTab';
import { CurriculumTab } from '@/components/academics/CurriculumTab';
import { SessionsTab } from '@/components/academics/SessionsTab';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { PortalTabs } from '@/components/layout/portal-tabs';
import { Button } from '@/components/ui/button';
import { CalendarIcon } from '@/components/ui/icons';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const VALID_TABS = new Set(['sessions', 'classes', 'curriculum']);

const LazySessionFormDialog = lazy(() =>
  import('@/components/academics/SessionsTab').then((m) => ({
    default: m.SessionFormDialog,
  }))
);

const LazyClassFormDialog = lazy(() =>
  import('@/components/academics/ClassesTab').then((m) => ({
    default: m.ClassFormDialog,
  }))
);

function buildClassSavedToast(mode, payload) {
  if (mode === 'edit' || (payload?.name && !Array.isArray(payload?.createdItems))) {
    const label = formatClassDisplayName(payload);
    return {
      variant: 'success',
      title: 'Class updated',
      message: label ? `${label} saved.` : undefined,
    };
  }

  const createdItems = Array.isArray(payload?.createdItems) ? payload.createdItems : [];
  const skippedDuplicates = Number(payload?.skippedDuplicates || 0);
  const starterSubjectsCount = Number(payload?.starterSubjectsCount || 0);
  const count = createdItems.length;

  const subjectsSuffix =
    starterSubjectsCount > 0
      ? ` with ${starterSubjectsCount} starter ${starterSubjectsCount === 1 ? 'subject' : 'subjects'}`
      : '';
  const skippedSuffix =
    skippedDuplicates > 0
      ? ` (${skippedDuplicates} existing ${skippedDuplicates === 1 ? 'section' : 'sections'} skipped)`
      : '';

  if (count === 1) {
    const label = formatClassDisplayName(createdItems[0]) || 'Class';
    return {
      variant: 'success',
      title: 'Class created',
      message: `${label} created${subjectsSuffix}${skippedSuffix}.`,
    };
  }

  if (count > 1) {
    return {
      variant: 'success',
      title: 'Classes created',
      message: `Created ${count} classes${subjectsSuffix}${skippedSuffix}.`,
    };
  }

  return {
    variant: 'success',
    title: 'Class created',
  };
}

function AdminAcademicsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams?.get('tab');
  const hasExplicitTab = Boolean(rawTab && VALID_TABS.has(rawTab));
  const urlClassId = searchParams?.get('classId') || '';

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

  const { toast, showToast, clearToast } = useToastState();

  // Summary lookups for header counts, default tab resolution, and first-time setup stepper
  const activeSessionLookup = useApiList(
    isAuthorized ? '/api/v1/academic-sessions?isActive=true&pageSize=1' : null
  );
  const allSessions = useApiList(
    isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null
  );
  const allClasses = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const allSubjects = useApiList(isAuthorized ? '/api/v1/subjects?pageSize=100' : null);

  const activeSessionRecord = useMemo(() => {
    if (activeSessionLookup.data[0]?.isActive) {
      return activeSessionLookup.data[0];
    }
    return allSessions.data.find((s) => s.isActive) || null;
  }, [activeSessionLookup.data, allSessions.data]);

  const hasActiveSession = Boolean(
    activeSessionLookup.data[0]?.isActive || allSessions.data.some((s) => s.isActive)
  );
  const activeSessionName = activeSessionRecord?.name || '';
  const activeSessionId = activeSessionRecord?.id || allSessions.data[0]?.id || '';

  const sessionsKnown =
    !activeSessionLookup.loading ||
    Boolean(activeSessionLookup.data[0]?.isActive) ||
    !allSessions.loading;
  const waitingForDefaultTab = Boolean(isAuthorized && !hasExplicitTab && !sessionsKnown);
  const activeTab = resolveDefaultAcademicsTab(rawTab, hasActiveSession);

  const [visitedTabs, setVisitedTabs] = useState(() =>
    hasExplicitTab ? { [rawTab]: true } : {}
  );
  if (!waitingForDefaultTab && !visitedTabs[activeTab]) {
    setVisitedTabs((prev) => (prev[activeTab] ? prev : { ...prev, [activeTab]: true }));
  }

  // Tab-gated paginated lists and curriculum data
  const [sessionFilters, setSessionFilters] = useState({ isActive: '' });
  const sessions = usePaginatedList(
    isAuthorized && visitedTabs.sessions ? '/api/v1/academic-sessions' : null,
    {
      pageSize: 25,
      filters: sessionFilters,
    }
  );

  const [classFilters, setClassFilters] = useState({ gradeLevel: '' });
  const classes = usePaginatedList(
    isAuthorized && visitedTabs.classes ? '/api/v1/classes' : null,
    {
      search: true,
      pageSize: 25,
      filters: classFilters,
    }
  );

  const activeTeachers = useApiList(
    isAuthorized && visitedTabs.curriculum
      ? '/api/v1/teachers?employmentStatus=ACTIVE&pageSize=100'
      : null
  );

  // Dialog and action state
  const [sessionDialog, setSessionDialog] = useState(null);
  const [classDialog, setClassDialog] = useState(null);
  const [activatingId, setActivatingId] = useState('');

  // Curriculum scope state (manual selection takes precedence over URL lag; syncs on Back/Forward)
  const [selectedCurriculumSessionId, setSelectedCurriculumSessionId] = useState('');
  const [selectedCurriculumClassId, setSelectedCurriculumClassId] = useState(urlClassId);
  const [prevUrlClassId, setPrevUrlClassId] = useState(urlClassId);
  if (urlClassId !== prevUrlClassId) {
    setPrevUrlClassId(urlClassId);
    if (urlClassId) {
      setSelectedCurriculumClassId(urlClassId);
    }
  }

  const effectiveCurriculumSessionId = selectedCurriculumSessionId || activeSessionId;
  const effectiveCurriculumClassId =
    selectedCurriculumClassId || urlClassId || allClasses.data[0]?.id || '';

  const classTeacherAssignmentsUrl =
    isAuthorized &&
    !waitingForDefaultTab &&
    activeTab === 'classes' &&
    effectiveCurriculumSessionId
      ? `/api/v1/teacher-assignments?academicSessionId=${encodeURIComponent(
          effectiveCurriculumSessionId
        )}&responsibilityCategory=CLASS_TEACHER&pageSize=100`
      : null;
  const classTeacherAssignments = useApiList(classTeacherAssignmentsUrl);
  const classTeachersByClassId = useMemo(
    () => groupClassTeachersByClassId(classTeacherAssignments.data),
    [classTeacherAssignments.data]
  );

  const classSubjectsUrl =
    isAuthorized && visitedTabs.curriculum && effectiveCurriculumClassId
      ? `/api/v1/classes/${effectiveCurriculumClassId}/subjects${
          effectiveCurriculumSessionId
            ? `?academicSessionId=${encodeURIComponent(effectiveCurriculumSessionId)}`
            : ''
        }`
      : null;
  const classSubjects = useApiList(classSubjectsUrl);

  const curriculumAssignmentsUrl =
    isAuthorized &&
    visitedTabs.curriculum &&
    effectiveCurriculumClassId &&
    effectiveCurriculumSessionId
      ? `/api/v1/teacher-assignments?academicSessionId=${encodeURIComponent(
          effectiveCurriculumSessionId
        )}&classId=${encodeURIComponent(effectiveCurriculumClassId)}&pageSize=100`
      : null;
  const curriculumAssignments = useApiList(curriculumAssignmentsUrl);

  const selectedClassItem = useMemo(
    () =>
      allClasses.data.find((c) => c.id === effectiveCurriculumClassId) ||
      classes.data.find((c) => c.id === effectiveCurriculumClassId) ||
      null,
    [allClasses.data, classes.data, effectiveCurriculumClassId]
  );
  const selectedClassLabel = formatClassDisplayName(selectedClassItem);

  const loadingSummary =
    activeSessionLookup.loading ||
    allSessions.loading ||
    allClasses.loading ||
    allSubjects.loading;

  function navigateToTab(nextTab, nextClassId) {
    const safeTab = nextTab && VALID_TABS.has(nextTab) ? nextTab : 'sessions';
    setVisitedTabs((prev) => (prev[safeTab] ? prev : { ...prev, [safeTab]: true }));
    if (nextClassId) {
      setSelectedCurriculumClassId(nextClassId);
    }
    const params = new URLSearchParams();
    params.set('tab', safeTab);
    if (nextClassId) {
      params.set('classId', nextClassId);
    }
    router.push(`/admin/academics?${params.toString()}`);
  }

  function handleSelectCurriculumClassId(nextClassId) {
    setSelectedCurriculumClassId(nextClassId);
    const params = new URLSearchParams();
    params.set('tab', 'curriculum');
    if (nextClassId) {
      params.set('classId', nextClassId);
    }
    router.replace(`/admin/academics?${params.toString()}`);
  }

  async function handleActivateSession(sessionItem) {
    if (!sessionItem?.id || sessionItem.isActive) return;
    setActivatingId(sessionItem.id);
    try {
      await apiFetch(`/api/v1/academic-sessions/${sessionItem.id}`, {
        method: 'PATCH',
        body: { isActive: true },
      });
      if (visitedTabs.sessions) {
        sessions.reload();
      }
      activeSessionLookup.reload();
      allSessions.reload();
      showToast({
        variant: 'success',
        title: 'Active academic year updated',
        message: `${sessionItem.name} is now the active academic year.`,
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Failed to activate academic year',
        message: err?.message || 'Unable to activate academic year.',
      });
    } finally {
      setActivatingId('');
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
        <ErrorBanner
          title="Session check failed"
          message={sessionError || 'Please sign in again.'}
          onRetry={handleRetry}
        />
      </PageContainer>
    );
  }

  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';
  const sessionsCount = allSessions.total || allSessions.data.length;
  const classesCount = allClasses.total || allClasses.data.length;
  const subjectsCount = allSubjects.total || allSubjects.data.length;

  const summaryDescription = loadingSummary
    ? 'Configure academic years, classes, subjects, and teacher assignments.'
    : `${sessionsCount} ${sessionsCount === 1 ? 'Year' : 'Years'} · ${classesCount} ${
        classesCount === 1 ? 'Class' : 'Classes'
      } · ${subjectsCount} ${subjectsCount === 1 ? 'Subject' : 'Subjects'}`;

  const academicsTabs = [
    {
      key: 'sessions',
      label: 'Academic Years',
      count: loadingSummary ? undefined : sessionsCount,
    },
    {
      key: 'classes',
      label: 'Classes',
      count: loadingSummary ? undefined : classesCount,
    },
    {
      key: 'curriculum',
      label: 'Subjects & Teachers',
      count: visitedTabs.curriculum && !classSubjects.loading ? classSubjects.data.length : undefined,
    },
  ];

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Academics"
      activePath={waitingForDefaultTab ? '/admin/academics' : `/admin/academics?tab=${activeTab}`}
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
            title="Academics"
            pill={activeSessionName ? `Active: ${activeSessionName}` : undefined}
            pillIcon={activeSessionName ? <CalendarIcon className="h-3.5 w-3.5" /> : undefined}
            description={summaryDescription}
            actions={
              !waitingForDefaultTab && activeTab !== 'sessions' ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="max-sm:min-h-11"
                  onClick={() => setSessionDialog({ mode: 'create' })}
                >
                  + New Year
                </Button>
              ) : undefined
            }
          />

          <PortalTabs
            tabs={academicsTabs}
            activeKey={activeTab}
            onChange={(nextTab) => navigateToTab(nextTab)}
            ariaLabel="Academics sections"
            className="lg:hidden"
          />

          {!loadingSummary && !hasActiveSession ? (
            <AcademicsSetupStepper
              activeTab={activeTab}
              onSelectTab={(nextTab) => navigateToTab(nextTab)}
              activeSessionName={activeSessionName}
              classesCount={classesCount}
              mappedSubjectsCount={visitedTabs.curriculum ? classSubjects.data.length : 0}
              selectedClassLabel={selectedClassLabel}
              loadingSummary={loadingSummary}
            />
          ) : null}

          {toast ? (
            <ToastBanner
              variant={toast.variant}
              title={toast.title}
              message={toast.message}
              onDismiss={clearToast}
            />
          ) : null}

          {waitingForDefaultTab ? (
            <LoadingSkeleton rows={4} />
          ) : null}

          {!waitingForDefaultTab && activeTab === 'sessions' ? (
            <SessionsTab
              sessions={sessions}
              sessionFilters={sessionFilters}
              setSessionFilters={setSessionFilters}
              hasActiveSession={hasActiveSession}
              activeSessionName={activeSessionName}
              activatingId={activatingId}
              onActivateSession={handleActivateSession}
              onOpenDialog={setSessionDialog}
              onNextStep={() => navigateToTab('classes')}
            />
          ) : null}

          {!waitingForDefaultTab && activeTab === 'classes' ? (
            <ClassesTab
              classes={classes}
              classFilters={classFilters}
              setClassFilters={setClassFilters}
              classTeachersByClassId={classTeachersByClassId}
              onOpenDialog={setClassDialog}
              onOpenSubjectsForClass={(classItem) => navigateToTab('curriculum', classItem.id)}
              onNextStep={() => navigateToTab('curriculum')}
            />
          ) : null}

          {!waitingForDefaultTab && activeTab === 'curriculum' ? (
            <CurriculumTab
              sessionsList={allSessions.data}
              classesList={allClasses.data}
              subjectsList={allSubjects.data}
              teachersList={activeTeachers.data}
              teachersLoading={activeTeachers.loading}
              selectedSessionId={effectiveCurriculumSessionId}
              onSelectSessionId={setSelectedCurriculumSessionId}
              selectedClassId={effectiveCurriculumClassId}
              onSelectClassId={handleSelectCurriculumClassId}
              classSubjects={classSubjects}
              curriculumAssignments={curriculumAssignments}
              onSubjectsChanged={() => {
                allSubjects.reload();
              }}
              onGoToStep={(step) => navigateToTab(step)}
              showToast={showToast}
            />
          ) : null}
        </div>

        <Suspense fallback={null}>
          {sessionDialog ? (
            <LazySessionFormDialog
              key={sessionDialog.item?.id || 'new-session'}
              mode={sessionDialog.mode}
              item={sessionDialog.item}
              hasActiveSession={hasActiveSession}
              onClose={() => setSessionDialog(null)}
              onSaved={(saved) => {
                if (visitedTabs.sessions) {
                  sessions.reload();
                }
                activeSessionLookup.reload();
                allSessions.reload();
                showToast({
                  variant: 'success',
                  title:
                    sessionDialog.mode === 'create'
                      ? 'Academic year created'
                      : 'Academic year updated',
                  message: saved?.name ? `${saved.name} saved.` : undefined,
                });
              }}
            />
          ) : null}

          {classDialog ? (
            <LazyClassFormDialog
              key={classDialog.item?.id || 'new-class'}
              mode={classDialog.mode}
              item={classDialog.item}
              selectedSessionId={effectiveCurriculumSessionId}
              existingClasses={allClasses.data}
              subjectsList={allSubjects.data}
              onSubjectsChanged={() => {
                allSubjects.reload();
              }}
              onClose={() => setClassDialog(null)}
              onSaved={(payload) => {
                if (visitedTabs.classes) {
                  classes.reload();
                }
                allClasses.reload();
                showToast(buildClassSavedToast(classDialog.mode, payload));
              }}
              onSavedAndAssign={(firstClass, summary) => {
                if (visitedTabs.classes) {
                  classes.reload();
                }
                allClasses.reload();
                showToast(buildClassSavedToast('create', summary));
                if (firstClass?.id) {
                  navigateToTab('curriculum', firstClass.id);
                } else {
                  navigateToTab('curriculum');
                }
              }}
            />
          ) : null}
        </Suspense>
      </PortalRoleGuard>
    </PortalShell>
  );
}

export default function AdminAcademicsPage() {
  return (
    <Suspense
      fallback={
        <PageContainer size="wide" padding="default">
          <LoadingSkeleton rows={4} />
        </PageContainer>
      }
    >
      <AdminAcademicsContent />
    </Suspense>
  );
}
