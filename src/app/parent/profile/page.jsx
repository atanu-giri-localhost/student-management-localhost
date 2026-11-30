'use client';

import { useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { ChildSwitcher } from '@/components/parent/child-switcher';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { childId, useParentChildren } from '@/lib/auth/use-parent-children';
import { useSession } from '@/lib/auth/use-session';
import { formatDisplayDate } from '@/lib/dates/format';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const LIFECYCLE_VARIANT = {
  ACTIVE: 'success',
  ALUMNI: 'info',
  INACTIVE: 'warning',
  LEFT: 'danger',
};

const ENROLLMENT_VARIANT = {
  ACTIVE: 'success',
  PROMOTED: 'info',
  COMPLETED: 'default',
  WITHDRAWN: 'danger',
};

export default function ParentProfilePage() {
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
  const {
    children,
    loading: childrenLoading,
    errorMsg: childrenError,
  } = useParentChildren(isAuthorized);

  const [selectedId, setSelectedId] = useState('');
  const [profile, setProfile] = useState(null);
  const [classes, setClasses] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  const effectiveId = selectedId || (children.length > 0 ? childId(children[0]) : '');

  useEffect(() => {
    if (!isAuthorized) return;
    let cancelled = false;
    async function loadReferenceData() {
      const [classesRes, sessionsRes] = await Promise.allSettled([
        apiFetch('/api/v1/classes?page=1&pageSize=100'),
        apiFetch('/api/v1/academic-sessions?page=1&pageSize=50'),
      ]);
      if (cancelled) return;
      if (classesRes.status === 'fulfilled') {
        setClasses(Array.isArray(classesRes.value?.data) ? classesRes.value.data : []);
      }
      if (sessionsRes.status === 'fulfilled') {
        setSessions(Array.isArray(sessionsRes.value?.data) ? sessionsRes.value.data : []);
      }
    }
    loadReferenceData();
    return () => {
      cancelled = true;
    };
  }, [isAuthorized]);

  useEffect(() => {
    if (!isAuthorized || !effectiveId) return;
    let cancelled = false;
    async function loadChildProfile() {
      setDataLoading(true);
      setDataError('');
      try {
        const res = await apiFetch(`/api/v1/students/${effectiveId}`);
        if (!cancelled) {
          setProfile(res?.data ?? null);
        }
      } catch (err) {
        if (!cancelled) {
          setProfile(null);
          setDataError(err?.message || 'Unable to load child profile.');
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }
    loadChildProfile();
    return () => {
      cancelled = true;
    };
  }, [isAuthorized, effectiveId]);

  const classMap = useMemo(() => {
    const map = new Map();
    for (const cls of classes) {
      map.set(cls.id, `${cls.name}${cls.section ? ` (${cls.section})` : ''}`);
    }
    return map;
  }, [classes]);

  const sessionMap = useMemo(() => {
    const map = new Map();
    for (const sess of sessions) {
      map.set(sess.id, sess.name);
    }
    return map;
  }, [sessions]);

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
        roleName="PARENT"
        roleLabel="Parent"
        pageTitle="Child Profile"
        activePath="/parent/profile"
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

  const enrollments = Array.isArray(profile?.enrollments) ? profile.enrollments : [];
  const activeEnrollment = enrollments.find((item) => item.enrollmentStatus === 'ACTIVE') ?? null;

  return (
    <PortalShell
      roleName="PARENT"
      roleLabel="Parent"
      pageTitle="Child Profile"
      activePath="/parent/profile"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        <SectionHeader className="hidden sm:flex"
          title="Child Profile"
          description="Student record, personal details, and session-scoped enrollments for your verified children."
        />

        {childrenError ? <ErrorBanner title="Unable to load children" message={childrenError} /> : null}

        <Card>
          <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
            <CardTitle>Linked Child Record</CardTitle>
            <CardDescription>Select a verified child to inspect their profile and enrollments.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3.5 sm:space-y-6 lg:space-y-6">
            {childrenLoading ? (
              <LoadingSkeleton rows={3} />
            ) : children.length === 0 ? (
              <EmptyState
                variant="plain"
                title="No verified children"
                description="Contact the administration to link and verify your child's profile."
              />
            ) : (
              <>
                <ChildSwitcher items={children} value={effectiveId} onChange={setSelectedId} />

                {dataError ? (
                  <ErrorBanner title="Could not load child profile" message={dataError} />
                ) : dataLoading ? (
                  <LoadingSkeleton rows={4} />
                ) : !profile ? (
                  <EmptyState
                    variant="plain"
                    title="Profile not found"
                    description="No student record details were returned for the selected child."
                  />
                ) : (
                  <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4">
                      <StatCard
                        title="Student Name"
                        value={profile.fullName || '—'}
                        subtitle={`Admission: ${profile.admissionNumber || '—'}`}
                        className="col-span-2 sm:col-span-1"
                      />
                      <StatCard
                        title="Current Class"
                        value={
                          activeEnrollment
                            ? classMap.get(activeEnrollment.classId) || activeEnrollment.classId
                            : 'Unassigned'
                        }
                        subtitle={
                          activeEnrollment?.rollNumber
                            ? `Roll No: ${activeEnrollment.rollNumber}`
                            : 'Active enrollment'
                        }
                      />
                      <StatCard
                        title="Lifecycle Status"
                        value={profile.lifecycleStatus || 'ACTIVE'}
                        subtitle={`${enrollments.length} enrollment record${enrollments.length === 1 ? '' : 's'}`}
                      />
                    </div>

                    <div className="rounded-xl border border-slate-200 p-3.5 sm:p-4 lg:p-5 dark:border-slate-800">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          Personal &amp; Contact Details
                        </h3>
                        <Badge variant={LIFECYCLE_VARIANT[profile.lifecycleStatus] || 'default'}>
                          {profile.lifecycleStatus || 'ACTIVE'}
                        </Badge>
                      </div>
                      <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-2 lg:gap-4">
                        <div>
                          <dt className="text-xs text-slate-500 dark:text-slate-400">Date of Birth</dt>
                          <dd className="font-medium text-slate-900 dark:text-slate-100">
                            {formatDisplayDate(profile.dateOfBirth)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-slate-500 dark:text-slate-400">Gender</dt>
                          <dd className="font-medium text-slate-900 dark:text-slate-100">
                            {profile.gender || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-slate-500 dark:text-slate-400">Blood Group</dt>
                          <dd className="font-medium text-slate-900 dark:text-slate-100">
                            {profile.bloodGroup || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-slate-500 dark:text-slate-400">Admission Date</dt>
                          <dd className="font-medium text-slate-900 dark:text-slate-100">
                            {formatDisplayDate(profile.admissionDate)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-slate-500 dark:text-slate-400">Contact Phone</dt>
                          <dd className="font-medium text-slate-900 dark:text-slate-100">
                            {profile.contactPhone || '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs text-slate-500 dark:text-slate-400">Emergency Contact</dt>
                          <dd className="font-medium text-slate-900 dark:text-slate-100">
                            {profile.emergencyContactName
                              ? `${profile.emergencyContactName}${
                                  profile.emergencyContactPhone
                                    ? ` (${profile.emergencyContactPhone})`
                                    : ''
                                }`
                              : profile.emergencyContactPhone || '—'}
                          </dd>
                        </div>
                        <div className="sm:col-span-2 lg:col-span-2">
                          <dt className="text-xs text-slate-500 dark:text-slate-400">Residential Address</dt>
                          <dd className="font-medium text-slate-900 dark:text-slate-100">
                            {profile.residentialAddress || '—'}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="space-y-3">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Enrollments
                      </h3>
                      {enrollments.length === 0 ? (
                        <EmptyState
                          variant="plain"
                          title="No enrollment records"
                          description="Enrollment history will appear once the student is enrolled in an academic session."
                        />
                      ) : (
                        <Table variant="default">
                          <TableHeader>
                            <TableRow>
                              <TableHead>Session</TableHead>
                              <TableHead>Class</TableHead>
                              <TableHead>Roll No</TableHead>
                              <TableHead>Start Date</TableHead>
                              <TableHead>End Date</TableHead>
                              <TableHead>Status</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {enrollments.map((enr) => (
                              <TableRow key={enr.id}>
                                <TableCell className="font-medium text-slate-900 dark:text-slate-100">
                                  {sessionMap.get(enr.academicSessionId) || enr.academicSessionId}
                                </TableCell>
                                <TableCell>{classMap.get(enr.classId) || enr.classId}</TableCell>
                                <TableCell>{enr.rollNumber || '—'}</TableCell>
                                <TableCell className="font-mono text-xs text-slate-600 dark:text-slate-400">
                                  {enr.startDate || '—'}
                                </TableCell>
                                <TableCell className="font-mono text-xs text-slate-600 dark:text-slate-400">
                                  {enr.endDate || '—'}
                                </TableCell>
                                <TableCell>
                                  <Badge variant={ENROLLMENT_VARIANT[enr.enrollmentStatus] || 'default'}>
                                    {enr.enrollmentStatus}
                                  </Badge>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      )}
                    </div>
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
