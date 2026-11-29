'use client';

import Link from 'next/link';
import { useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { ListControls } from '@/components/layout/list-controls';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useApiList } from '@/lib/auth/use-api-list';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { hasAnyRole } from '@/lib/portals';

function statusVariant(status) {
  return status === 'ACTIVE' ? 'success' : status === 'LEFT' ? 'danger' : 'default';
}



export default function AdminStudentsPage() {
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
  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';

  const sessions = useApiList(isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null);
  const classes = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const activeCount = useApiList(isAuthorized ? '/api/v1/students?lifecycleStatus=ACTIVE&pageSize=1' : null);
  const [filters, setFilters] = useState({
    academicSessionId: '',
    classId: '',
    rollNumber: '',
    lifecycleStatus: '',
  });
  const list = usePaginatedList(isAuthorized ? '/api/v1/students' : null, {
    search: true,
    pageSize: 25,
    filters,
  });
  const students = list.data;
  const classLabel = (id) => {
    const c = classes.data.find((x) => x.id === id);
    return c ? `${c.name}${c.section ? ` - ${c.section}` : ''}` : '—';
  };

  if (sessionLoading) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <LoadingSkeleton rows={4} />
      </main>
    );
  }

  if (sessionError || !sessionData) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <ErrorBanner
          title="Session check failed"
          message={sessionError || 'Please sign in again.'}
          onRetry={handleRetry}
        />
      </main>
    );
  }

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Students"
      activePath="/admin/students"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      {!isAuthorized ? (
        <PortalRoleGuard
          sessionData={sessionData}
          allowedRoles={['SUPER_ADMIN', 'COACHING_ADMIN']}
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Student directory and management is restricted to institute administrators."
        />
      ) : (
        <div className="space-y-3.5 sm:space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <SectionHeader
              title="Students"
              description="Manage student records, admissions, R2 documents, and session enrollments."
              className="mb-0 hidden flex-1 border-b-0 pb-0 sm:flex"
            />
            <div className="flex shrink-0 gap-2">
              <Link href="/admin/students/new" className={buttonVariants({ variant: 'default' })}>
                New Student
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4">
            <StatCard
              title="Matching Students"
              value={list.loading ? '—' : list.total}
              subtitle="Across selected filters"
            />
            <StatCard
              title="Active Students"
              value={activeCount.loading ? '—' : activeCount.total}
              subtitle="Lifecycle status ACTIVE"
            />
            <StatCard title="Classes" value={classes.loading ? '—' : classes.total} subtitle="Configured grades" />
          </div>

          <Card>
            <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
              <CardTitle>All Students</CardTitle>
              <CardDescription>Student directory across all classes and academic sessions.</CardDescription>
            </CardHeader>
            <ListControls
              filters={
                <>
                  <Select
                    value={filters.academicSessionId}
                    onChange={(e) => setFilters((f) => ({ ...f, academicSessionId: e.target.value }))}
                    className="h-9 w-full sm:w-44"
                    aria-label="Filter by academic session"
                  >
                    <option value="">All sessions</option>
                    {sessions.data.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}{s.isActive ? ' (Active)' : ''}
                      </option>
                    ))}
                  </Select>
                  <Select
                    value={filters.classId}
                    onChange={(e) => setFilters((f) => ({ ...f, classId: e.target.value }))}
                    className="h-9 w-full sm:w-44"
                    aria-label="Filter by class"
                  >
                    <option value="">All classes</option>
                    {classes.data.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}{c.section ? ` - ${c.section}` : ''}
                      </option>
                    ))}
                  </Select>
                  <Input
                    type="text"
                    value={filters.rollNumber}
                    onChange={(e) => setFilters((f) => ({ ...f, rollNumber: e.target.value }))}
                    placeholder="Roll no."
                    className="h-9 w-full sm:w-28"
                    aria-label="Filter by roll number"
                  />
                  <Select
                    value={filters.lifecycleStatus}
                    onChange={(e) => setFilters((f) => ({ ...f, lifecycleStatus: e.target.value }))}
                    className="h-9 w-full sm:w-36"
                    aria-label="Filter by status"
                  >
                    <option value="">All statuses</option>
                    <option>ACTIVE</option>
                    <option>INACTIVE</option>
                    <option>ALUMNI</option>
                    <option>LEFT</option>
                  </Select>
                </>
              }
              searchInput={list.searchInput}
              onSearchChange={list.setSearchInput}
              searchPlaceholder="Search by name or admission number…"
              page={list.page}
              totalPages={list.totalPages}
              total={list.total}
              pageSize={list.pageSize}
              onPageChange={list.setPage}
              loading={list.loading}
            />
            <CardContent className="p-0">
              {list.loading ? (
                <div className="p-4"><LoadingSkeleton rows={4} /></div>
              ) : list.errorMsg ? (
                <div className="p-4">
                  <ErrorBanner title="Could not load students" message={list.errorMsg} onRetry={list.reload} />
                </div>
              ) : students.length === 0 ? (
                <div className="p-4">
                  <EmptyState title="No students found" description="Student records will appear here once admitted." />
                </div>
              ) : (
                <div className="w-full overflow-x-auto">
                  <table className="w-full min-w-full border-collapse text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-3">Admission No</th>
                        <th className="px-4 py-3">Name</th>
                        <th className="px-4 py-3">Class</th>
                        <th className="px-4 py-3">Roll</th>
                        <th className="px-4 py-3">Gender</th>
                        <th className="px-4 py-3">Date of Birth</th>
                        <th className="px-4 py-3">Blood Group</th>
                        <th className="px-4 py-3">Phone</th>
                        <th className="px-4 py-3">Admission Date</th>
                        <th className="px-4 py-3">Emergency Contact</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                      {students.map((s) => (
                        <tr key={s.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                            {s.admissionNumber}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                            <Link
                              href={`/admin/students/${s.id}`}
                              className="hover:text-blue-600 hover:underline dark:hover:text-blue-400"
                            >
                              {s.fullName}
                            </Link>
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{classLabel(s.classId)}</td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{s.rollNumber || '—'}</td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{s.gender || '—'}</td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{s.dateOfBirth || '—'}</td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{s.bloodGroup || '—'}</td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                            {s.contactPhone || '—'}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                            {s.admissionDate || '—'}
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                            {s.emergencyContactName || '—'}
                            {s.emergencyContactPhone ? (
                              <span className="block font-mono text-xs text-slate-500 dark:text-slate-400">
                                {s.emergencyContactPhone}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant={statusVariant(s.lifecycleStatus)}>{s.lifecycleStatus}</Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

    </PortalShell>
  );
}
