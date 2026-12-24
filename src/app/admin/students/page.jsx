'use client';

import Link from 'next/link';
import { useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import {
  Button,
  PRIMARY_ACTION_CLASS,
  SECONDARY_ACTION_CLASS,
} from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { PlusIcon } from '@/components/ui/icons';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useApiList } from '@/lib/auth/use-api-list';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { cn } from '@/lib/utils';
import { hasAnyRole } from '@/lib/portals';

function statusVariant(status) {
  return status === 'ACTIVE' ? 'success' : status === 'LEFT' ? 'danger' : 'default';
}

const EMPTY_FILTERS = {
  academicSessionId: '',
  classId: '',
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
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const list = usePaginatedList(isAuthorized ? '/api/v1/students' : null, {
    search: true,
    pageSize: 25,
    filters,
  });
  const students = list.data;
  const dropdownFilterCount = Object.values(filters).filter((value) => value !== '').length;
  const activeFilterCount = dropdownFilterCount + (list.searchInput.trim() ? 1 : 0);
  const clearFilters = () => {
    setFilters(EMPTY_FILTERS);
    list.setSearchInput('');
  };
  const classLabel = (id) => {
    const c = classes.data.find((x) => x.id === id);
    return c ? `${c.name}${c.section ? ` - ${c.section}` : ''}` : '—';
  };
  const exportParams = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value) exportParams.set(key, value);
  });
  if (list.searchInput.trim()) exportParams.set('search', list.searchInput.trim());
  const exportHref = `/api/v1/students/export?${exportParams.toString()}`;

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
        <div className="space-y-5 lg:space-y-6">
          <PageHeader
            title="Students"
            description="Student directory across all classes and academic sessions."
            actions={
              <>
                <a href={exportHref} className={SECONDARY_ACTION_CLASS}>
                  Export
                </a>
                {isSuperAdmin ? (
                  <>
                    <Link href="/admin/students/upgrade" className={SECONDARY_ACTION_CLASS}>
                      Session Upgrade
                    </Link>
                    <span className="hidden lg:inline-flex">
                      <Link href="/admin/students/new" className={PRIMARY_ACTION_CLASS}>
                        <PlusIcon className="h-4 w-4" />
                        <span>New Student</span>
                      </Link>
                    </span>
                  </>
                ) : null}
              </>
            }
          />

          <Card>
            <CardHeader className="pb-3">
              <CardDescription className="text-xs sm:text-sm">
                {list.total > 0 ? `${list.total} student record${list.total === 1 ? '' : 's'} matching current view.` : 'Browse, filter, and open student profiles.'}
              </CardDescription>
            </CardHeader>
            <ListControls
              filters={
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setMobileFiltersOpen((open) => !open)}
                    className="w-full justify-between max-sm:min-h-[44px] sm:hidden"
                    aria-expanded={mobileFiltersOpen}
                  >
                    <span>Filters{dropdownFilterCount > 0 ? ` (${dropdownFilterCount})` : ''}</span>
                    <span className="text-xs text-fk-muted">{mobileFiltersOpen ? 'Hide' : 'Show'}</span>
                  </Button>
                  <div
                    className={cn(
                      'grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center',
                      mobileFiltersOpen ? 'grid' : 'hidden sm:flex'
                    )}
                  >
                    <Select
                      value={filters.academicSessionId}
                      onChange={(e) => setFilters((f) => ({ ...f, academicSessionId: e.target.value }))}
                      className="w-full sm:h-9 sm:w-44"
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
                      className="w-full sm:h-9 sm:w-44"
                      aria-label="Filter by class"
                    >
                      <option value="">All classes</option>
                      {classes.data.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}{c.section ? ` - ${c.section}` : ''}
                        </option>
                      ))}
                    </Select>
                    <Select
                      value={filters.gender}
                      onChange={(e) => setFilters((f) => ({ ...f, gender: e.target.value }))}
                      className="w-full sm:h-9 sm:w-32"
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
                      className="w-full sm:h-9 sm:w-32"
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
                      className="w-full sm:h-9 sm:w-36"
                      aria-label="Filter by status"
                    >
                      <option value="">All statuses</option>
                      <option>ACTIVE</option>
                      <option>INACTIVE</option>
                      <option>ALUMNI</option>
                      <option>LEFT</option>
                    </Select>
                  </div>
                </>
              }
              searchInput={list.searchInput}
              onSearchChange={list.setSearchInput}
              searchPlaceholder="Search by name…"
              activeFilterCount={activeFilterCount}
              onClearFilters={clearFilters}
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
                <>
                  <div className="hidden lg:block">
                    <Table variant="plain" className="text-xs">
                      <TableHeader>
                        <TableRow>
                          <TableHead className="px-2">Sl No</TableHead>
                          <TableHead className="px-2">Adm. No</TableHead>
                          <TableHead className="px-2">Name</TableHead>
                          <TableHead className="px-2">Class</TableHead>
                          <TableHead className="px-2">Roll</TableHead>
                          <TableHead className="px-2">Gender</TableHead>
                          <TableHead className="px-2">DOB</TableHead>
                          <TableHead className="px-2">Blood</TableHead>
                          <TableHead className="px-2">Adm. Date</TableHead>
                          <TableHead className="px-2">Emergency</TableHead>
                          <TableHead className="px-2">Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody className="text-xs">
                        {students.map((s, i) => (
                          <TableRow key={s.id}>
                            <TableCell className="whitespace-nowrap px-2 text-fk-muted">
                              {(list.page - 1) * list.pageSize + i + 1}
                            </TableCell>
                            <TableCell className="whitespace-nowrap px-2 font-mono text-fk-muted">
                              {s.admissionNumber}
                            </TableCell>
                            <TableCell className="whitespace-nowrap px-2 font-medium text-fk-ink">
                              <Link
                                href={`/admin/students/${s.id}`}
                                title={s.fullName}
                                className="inline-block max-w-[10rem] truncate align-middle hover:text-fk-blue hover:underline"
                              >
                                {s.fullName}
                              </Link>
                            </TableCell>
                            <TableCell className="whitespace-nowrap px-2">{classLabel(s.classId)}</TableCell>
                            <TableCell className="whitespace-nowrap px-2 text-fk-muted">{s.rollNumber || '—'}</TableCell>
                            <TableCell className="whitespace-nowrap px-2">{s.gender || '—'}</TableCell>
                            <TableCell className="whitespace-nowrap px-2">{s.dateOfBirth || '—'}</TableCell>
                            <TableCell className="whitespace-nowrap px-2">{s.bloodGroup || '—'}</TableCell>
                            <TableCell className="whitespace-nowrap px-2 font-mono text-fk-muted">
                              {s.admissionDate || '—'}
                            </TableCell>
                            <TableCell className="whitespace-nowrap px-2">
                              {s.emergencyContactName || '—'}
                              {s.emergencyContactPhone ? (
                                <span className="ml-1 font-mono text-fk-muted">
                                  {s.emergencyContactPhone}
                                </span>
                              ) : null}
                            </TableCell>
                            <TableCell className="whitespace-nowrap px-2">
                              <Badge variant={statusVariant(s.lifecycleStatus)} className="px-1.5 py-0 text-[11px] leading-4">{s.lifecycleStatus}</Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>

                  <ul className="space-y-2.5 p-3.5 sm:p-4 lg:hidden">
                    {students.map((s) => (
                      <li
                        key={s.id}
                        className="rounded-xl border border-line bg-cream/40 px-3.5 py-3 transition-colors hover:border-navy/30 hover:bg-cream-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Link
                              href={`/admin/students/${s.id}`}
                              className="inline-flex min-h-[28px] items-center text-sm font-semibold text-navy hover:text-fk-blue hover:underline"
                            >
                              {s.fullName}
                            </Link>
                            <p className="font-mono text-xs text-fk-muted">{s.admissionNumber}</p>
                          </div>
                          <Badge variant={statusVariant(s.lifecycleStatus)} className="shrink-0">
                            {s.lifecycleStatus}
                          </Badge>
                        </div>
                        <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                          <div>
                            <dt className="text-fk-muted">Class</dt>
                            <dd className="font-medium text-fk-ink">{classLabel(s.classId)}</dd>
                          </div>
                          <div>
                            <dt className="text-fk-muted">Roll</dt>
                            <dd className="font-mono text-fk-ink">{s.rollNumber || '—'}</dd>
                          </div>
                          <div>
                            <dt className="text-fk-muted">Gender · Blood</dt>
                            <dd className="text-fk-ink">
                              {s.gender || '—'}{s.bloodGroup ? ` · ${s.bloodGroup}` : ''}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-fk-muted">DOB</dt>
                            <dd className="font-mono text-fk-ink">{s.dateOfBirth || '—'}</dd>
                          </div>
                          {s.emergencyContactName || s.emergencyContactPhone ? (
                            <div className="col-span-2">
                              <dt className="text-fk-muted">Emergency</dt>
                              <dd className="text-fk-ink">
                                {s.emergencyContactName || '—'}
                                {s.emergencyContactPhone ? (
                                  <span className="ml-1 font-mono text-fk-muted">{s.emergencyContactPhone}</span>
                                ) : null}
                              </dd>
                            </div>
                          ) : null}
                        </dl>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </CardContent>
            <div className="border-t border-fk-border px-4 py-3 sm:px-5">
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

      {isSuperAdmin ? (
        <Link
          href="/admin/students/new"
          aria-label="New Student"
          className="fixed bottom-24 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-fk-blue text-fk-surface shadow-lg shadow-fk-blue/40 transition-transform active:scale-95 lg:hidden"
        >
          <PlusIcon className="h-6 w-6" />
        </Link>
      ) : null}
    </PortalShell>
  );
}
