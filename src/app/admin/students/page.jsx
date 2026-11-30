'use client';

import Link from 'next/link';
import { useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useApiList } from '@/lib/auth/use-api-list';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { hasAnyRole } from '@/lib/portals';

function statusVariant(status) {
  return status === 'ACTIVE' ? 'success' : status === 'LEFT' ? 'danger' : 'default';
}

const EMPTY_FILTERS = {
  academicSessionId: '',
  classId: '',
  rollNumber: '',
  lifecycleStatus: '',
  gender: '',
  bloodGroup: '',
};

const GENDERS = ['Male', 'Female', 'Other'];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Other'];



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
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const list = usePaginatedList(isAuthorized ? '/api/v1/students' : null, {
    search: true,
    pageSize: 25,
    filters,
  });
  const students = list.data;
  const activeFilterCount =
    Object.values(filters).filter((value) => value !== '').length + (list.searchInput.trim() ? 1 : 0);
  const clearFilters = () => {
    setFilters(EMPTY_FILTERS);
    list.setSearchInput('');
  };
  const classLabel = (id) => {
    const c = classes.data.find((x) => x.id === id);
    return c ? `${c.name}${c.section ? ` - ${c.section}` : ''}` : '—';
  };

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
        <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <SectionHeader
              title="Students"
              description="Manage student records, admissions, R2 documents, and session enrollments."
              className="mb-0 hidden flex-1 border-b-0 pb-0 sm:flex"
            />
            <div className="flex shrink-0 gap-2">
              {activeFilterCount > 0 ? (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-sm font-medium text-slate-600 hover:text-slate-900 hover:underline dark:text-slate-300 dark:hover:text-slate-100"
                >
                  Clear filters ({activeFilterCount})
                </button>
              ) : null}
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
                    value={filters.gender}
                    onChange={(e) => setFilters((f) => ({ ...f, gender: e.target.value }))}
                    className="h-9 w-full sm:w-32"
                    aria-label="Filter by gender"
                  >
                    <option value="">Any gender</option>
                    {GENDERS.map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </Select>
                  <Select
                    value={filters.bloodGroup}
                    onChange={(e) => setFilters((f) => ({ ...f, bloodGroup: e.target.value }))}
                    className="h-9 w-full sm:w-32"
                    aria-label="Filter by blood group"
                  >
                    <option value="">Any blood group</option>
                    {BLOOD_GROUPS.map((b) => (
                      <option key={b}>{b}</option>
                    ))}
                  </Select>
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
              searchPlaceholder="Search name, mobile, roll, admission no…"
              page={list.page}
              totalPages={list.totalPages}
              total={list.total}
              pageSize={list.pageSize}
              onPageChange={list.setPage}
              loading={list.loading}
              showPagination={false}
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
                  <EmptyState variant="plain" title="No students found" description="Student records will appear here once admitted." />
                </div>
              ) : (
                <Table variant="plain">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Admission No</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Class</TableHead>
                      <TableHead>Roll</TableHead>
                      <TableHead>Gender</TableHead>
                      <TableHead>Date of Birth</TableHead>
                      <TableHead>Blood Group</TableHead>
                      <TableHead>Phone</TableHead>
                      <TableHead>Admission Date</TableHead>
                      <TableHead>Emergency Contact</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {students.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell className="font-mono text-xs text-slate-600 dark:text-slate-400">
                          {s.admissionNumber}
                        </TableCell>
                        <TableCell className="font-medium text-slate-900 dark:text-slate-100">
                          <Link
                            href={`/admin/students/${s.id}`}
                            className="hover:text-blue-600 hover:underline dark:hover:text-blue-400"
                          >
                            {s.fullName}
                          </Link>
                        </TableCell>
                        <TableCell>{classLabel(s.classId)}</TableCell>
                        <TableCell>{s.rollNumber || '—'}</TableCell>
                        <TableCell>{s.gender || '—'}</TableCell>
                        <TableCell>{s.dateOfBirth || '—'}</TableCell>
                        <TableCell>{s.bloodGroup || '—'}</TableCell>
                        <TableCell className="font-mono text-xs text-slate-600 dark:text-slate-400">
                          {s.contactPhone || '—'}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-slate-600 dark:text-slate-400">
                          {s.admissionDate || '—'}
                        </TableCell>
                        <TableCell>
                          {s.emergencyContactName || '—'}
                          {s.emergencyContactPhone ? (
                            <span className="block font-mono text-xs text-slate-500 dark:text-slate-400">
                              {s.emergencyContactPhone}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <Badge variant={statusVariant(s.lifecycleStatus)}>{s.lifecycleStatus}</Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
            <div className="border-t border-slate-100 px-4 py-3 lg:px-5 dark:border-slate-700">
              <ListPagination
                page={list.page}
                totalPages={list.totalPages}
                total={list.total}
                pageSize={list.pageSize}
                onPageChange={list.setPage}
                loading={list.loading}
              />
            </div>
          </Card>
        </div>
      )}

    </PortalShell>
  );
}
