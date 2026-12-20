'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { AcademicsSetupStepper } from '@/components/academics/AcademicsSetupStepper';
import { ClassesTab, ClassFormDialog } from '@/components/academics/ClassesTab';
import { CurriculumTab } from '@/components/academics/CurriculumTab';
import { SessionFormDialog, SessionsTab } from '@/components/academics/SessionsTab';
import { SubjectFormDialog, SubjectsTab } from '@/components/academics/SubjectsTab';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const VALID_TABS = new Set(['sessions', 'classes', 'subjects', 'curriculum']);

function formatClassLabel(cls) {
  if (!cls?.name) return '';
  return cls.section ? `${cls.name} - ${cls.section}` : cls.name;
}

function buildClassSavedToast(mode, payload) {
  if (mode === 'edit' || (payload?.name && !Array.isArray(payload?.createdItems))) {
    const label = formatClassLabel(payload);
    return {
      variant: 'success',
      title: 'Class updated',
      message: label ? `${label} saved.` : undefined,
    };
  }

  const createdItems = Array.isArray(payload?.createdItems) ? payload.createdItems : [];
  const skippedDuplicates = Number(payload?.skippedDuplicates || 0);
  const count = createdItems.length;
  const skippedSuffix =
    skippedDuplicates > 0
      ? ` (${skippedDuplicates} existing ${skippedDuplicates === 1 ? 'section' : 'sections'} skipped)`
      : '';

  if (count === 1) {
    const label = formatClassLabel(createdItems[0]) || 'Class';
    return {
      variant: 'success',
      title: 'Class created',
      message: `${label} created${skippedSuffix}.`,
    };
  }

  if (count > 1) {
    return {
      variant: 'success',
      title: 'Classes created',
      message: `Created ${count} classes${skippedSuffix}.`,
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
  const activeTab = rawTab && VALID_TABS.has(rawTab) ? rawTab : 'sessions';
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

  const [visitedTabs, setVisitedTabs] = useState(() => ({ [activeTab]: true }));
  if (!visitedTabs[activeTab]) {
    setVisitedTabs((prev) => (prev[activeTab] ? prev : { ...prev, [activeTab]: true }));
  }

  const { toast, showToast, clearToast } = useToastState();

  // Always-on summary queries so the setup stepper shows real progress across Steps 1–3
  const activeSessionLookup = useApiList(
    isAuthorized ? '/api/v1/academic-sessions?isActive=true&pageSize=1' : null
  );
  const allSessions = useApiList(
    isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null
  );
  const allClasses = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const allSubjects = useApiList(isAuthorized ? '/api/v1/subjects?pageSize=100' : null);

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

  const subjects = usePaginatedList(
    isAuthorized && visitedTabs.subjects ? '/api/v1/subjects' : null,
    {
      search: true,
      pageSize: 25,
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
  const [subjectDialog, setSubjectDialog] = useState(null);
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

  const effectiveCurriculumSessionId = selectedCurriculumSessionId || activeSessionId;
  const effectiveCurriculumClassId =
    selectedCurriculumClassId || urlClassId || allClasses.data[0]?.id || '';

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

  const existingSubjectCodes = useMemo(() => {
    const codes = new Set();
    for (const sub of allSubjects.data || []) {
      if (sub?.code) codes.add(sub.code);
    }
    for (const sub of subjects.data || []) {
      if (sub?.code) codes.add(sub.code);
    }
    return Array.from(codes);
  }, [allSubjects.data, subjects.data]);

  const selectedClassItem = useMemo(
    () =>
      allClasses.data.find((c) => c.id === effectiveCurriculumClassId) ||
      classes.data.find((c) => c.id === effectiveCurriculumClassId) ||
      null,
    [allClasses.data, classes.data, effectiveCurriculumClassId]
  );
  const selectedClassLabel = formatClassLabel(selectedClassItem);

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

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Academics"
      activePath={`/admin/academics?tab=${activeTab}`}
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
        <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
          <AcademicsSetupStepper
            activeTab={activeTab}
            onSelectTab={(nextTab) => navigateToTab(nextTab)}
            activeSessionName={activeSessionName}
            classesCount={allClasses.total || allClasses.data.length}
            subjectsCount={allSubjects.total || allSubjects.data.length}
            mappedSubjectsCount={visitedTabs.curriculum ? classSubjects.data.length : 0}
            selectedClassLabel={selectedClassLabel}
            loadingSummary={loadingSummary}
          />

          {toast ? (
            <ToastBanner
              variant={toast.variant}
              title={toast.title}
              message={toast.message}
              onDismiss={clearToast}
            />
          ) : null}

          {activeTab === 'sessions' ? (
            <SessionsTab
              sessions={sessions}
              sessionFilters={sessionFilters}
              setSessionFilters={setSessionFilters}
              hasActiveSession={hasActiveSession}
              activatingId={activatingId}
              onActivateSession={handleActivateSession}
              onOpenDialog={setSessionDialog}
              onNextStep={() => navigateToTab('classes')}
            />
          ) : null}

          {activeTab === 'classes' ? (
            <ClassesTab
              classes={classes}
              classFilters={classFilters}
              setClassFilters={setClassFilters}
              onOpenDialog={setClassDialog}
              onOpenSubjectsForClass={(classItem) => navigateToTab('curriculum', classItem.id)}
              onNextStep={() => navigateToTab('subjects')}
            />
          ) : null}

          {activeTab === 'subjects' ? (
            <SubjectsTab
              subjects={subjects}
              allSubjects={allSubjects}
              onOpenDialog={setSubjectDialog}
              onNextStep={() => navigateToTab('curriculum')}
            />
          ) : null}

          {activeTab === 'curriculum' ? (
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
                if (visitedTabs.subjects) {
                  subjects.reload();
                }
              }}
              onGoToStep={(step) => navigateToTab(step)}
              showToast={showToast}
            />
          ) : null}
        </div>

        {sessionDialog ? (
          <SessionFormDialog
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
          <ClassFormDialog
            key={classDialog.item?.id || 'new-class'}
            mode={classDialog.mode}
            item={classDialog.item}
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

        {subjectDialog ? (
          <SubjectFormDialog
            key={subjectDialog.item?.id || 'new-subject'}
            mode={subjectDialog.mode}
            item={subjectDialog.item}
            existingCodes={existingSubjectCodes}
            onClose={() => setSubjectDialog(null)}
            onSaved={(saved, meta) => {
              if (visitedTabs.subjects) {
                subjects.reload();
              }
              allSubjects.reload();
              if (visitedTabs.curriculum) {
                classSubjects.reload();
              }
              const label =
                saved?.code && saved?.name
                  ? `${saved.code} — ${saved.name}`
                  : saved?.name || '';
              showToast({
                variant: 'success',
                title:
                  subjectDialog.mode === 'create' ? 'Subject created' : 'Subject updated',
                message: label
                  ? meta?.addAnother
                    ? `${label} saved. Add another subject below.`
                    : `${label} saved.`
                  : undefined,
              });
            }}
          />
        ) : null}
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
