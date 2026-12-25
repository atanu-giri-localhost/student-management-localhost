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
import { Button, PRIMARY_ACTION_CLASS } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { PlusIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { hasAnyRole } from '@/lib/portals';
import { cn } from '@/lib/utils';

function statusVariant(status) {
  return status === 'ACTIVE' ? 'success' : status === 'LEFT' ? 'danger' : 'default';
}

const FORM_FOOTER = 'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

const EMPTY_FORM = {
  phone: '',
  email: '',
  employeeCode: '',
  fullName: '',
  qualification: '',
  specialization: '',
  joiningDate: new Date().toISOString().slice(0, 10),
  employmentStatus: 'ACTIVE',
};

function RegisterTeacherDialog({ open, onClose, onCreated }) {
  const [form, setForm] = useState(() => ({ ...EMPTY_FORM }));
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const phone = form.phone.trim();
    const profilePayload = {
      employeeCode: form.employeeCode.trim(),
      fullName: form.fullName.trim(),
      qualification: form.qualification.trim() || null,
      specialization: form.specialization.trim() || null,
      joiningDate: form.joiningDate,
      employmentStatus: form.employmentStatus,
    };

    try {
      let userId = null;
      try {
        const userRes = await submit('/api/v1/users', {
          phone,
          email: form.email.trim() || null,
          roles: ['TEACHER'],
          isActive: true,
        });
        userId = userRes?.data?.id ?? null;
      } catch (err) {
        if (err?.status !== 409 || /email/i.test(err?.message || '')) {
          throw err;
        }
      }

      await submit(
        '/api/v1/teachers',
        userId ? { ...profilePayload, userId } : { ...profilePayload, loginPhone: phone }
      );

      setForm({ ...EMPTY_FORM });
      onCreated();
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Register Teacher"
      titleClassName="text-base"
      description="Add a teacher; a login account is created automatically."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not register teacher" message={errorMsg} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Teacher details</h3>
          <p className="text-xs text-fk-muted">Fields marked <span className="text-fk-danger">*</span> are required.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="tfn" required>Full Name</Label>
              <Input id="tfn" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ecode" required>Employee Code</Label>
              <Input id="ecode" value={form.employeeCode} onChange={(e) => set('employeeCode', e.target.value)} required placeholder="TCH-001" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tq">Qualification</Label>
              <Input id="tq" value={form.qualification} onChange={(e) => set('qualification', e.target.value)} placeholder="M.Sc. Mathematics" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ts">Specialization</Label>
              <Input id="ts" value={form.specialization} onChange={(e) => set('specialization', e.target.value)} placeholder="Mathematics" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tjd" required>Joining Date</Label>
              <Input id="tjd" type="date" value={form.joiningDate} onChange={(e) => set('joiningDate', e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="tes">Employment Status</Label>
              <Select id="tes" value={form.employmentStatus} onChange={(e) => set('employmentStatus', e.target.value)}>
                <option>ACTIVE</option>
                <option>INACTIVE</option>
                <option>LEFT</option>
              </Select>
            </div>
          </div>
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Login account</h3>
          <p className="text-xs text-fk-muted">A login with the TEACHER role is created automatically from the phone.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="tphone" required>Phone (login)</Label>
              <Input id="tphone" value={form.phone} onChange={(e) => set('phone', e.target.value)} required placeholder="10-digit mobile number" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="temail">Email</Label>
              <Input id="temail" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="name@example.com" />
            </div>
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Registering…' : 'Register Teacher'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

export default function AdminTeachersPage() {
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

  const [filters, setFilters] = useState({ employmentStatus: '', qualification: '', specialization: '' });
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const list = usePaginatedList(isAuthorized ? '/api/v1/teachers' : null, {
    search: true,
    pageSize: 25,
    filters,
  });

  const teachers = list.data;
  const dropdownFilterCount = Object.values(filters).filter((v) => v !== '').length;
  const activeFilterCount = dropdownFilterCount + (list.searchInput.trim() ? 1 : 0);
  const clearFilters = () => {
    setFilters({ employmentStatus: '', qualification: '', specialization: '' });
    list.setSearchInput('');
  };
  const [dialogOpen, setDialogOpen] = useState(false);
  const { toast, showToast, clearToast } = useToastState();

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

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Teachers"
      activePath="/admin/teachers"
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
          targetPortalKey="admin"
          targetPortalLabel="Admin"
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Teacher management is restricted to institute administrators."
        />
      ) : (
        <div className="space-y-5 lg:space-y-6">
          {toast ? (
            <ToastBanner variant={toast.variant} title={toast.title} message={toast.message} onDismiss={clearToast} />
          ) : null}

          <PageHeader
            title="Teachers"
            description="All teachers across the institute."
            actions={
              isSuperAdmin ? (
                <span className="hidden shrink-0 lg:inline-flex">
                  <button
                    type="button"
                    onClick={() => setDialogOpen(true)}
                    className={PRIMARY_ACTION_CLASS}
                  >
                    <PlusIcon className="h-4 w-4" />
                    <span>Register Teacher</span>
                  </button>
                </span>
              ) : null
            }
          />

          <Card>
            <CardHeader className="pb-3">
              <h2 className="font-serif text-lg font-semibold text-navy">Faculty Directory</h2>
              <CardDescription className="text-xs sm:text-sm">
                {list.total > 0
                  ? `${list.total} teacher profile${list.total === 1 ? '' : 's'} registered.`
                  : 'Search and manage teacher profiles.'}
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
                      value={filters.employmentStatus}
                      onChange={(e) => setFilters((f) => ({ ...f, employmentStatus: e.target.value }))}
                      className="w-full sm:h-9 sm:w-40"
                      aria-label="Filter by employment status"
                    >
                      <option value="">All statuses</option>
                      <option>ACTIVE</option>
                      <option>INACTIVE</option>
                      <option>LEFT</option>
                    </Select>
                    <Input
                      value={filters.qualification}
                      onChange={(e) => setFilters((f) => ({ ...f, qualification: e.target.value }))}
                      placeholder="Qualification"
                      aria-label="Filter by qualification"
                      className="w-full sm:h-9 sm:w-40"
                    />
                    <Input
                      value={filters.specialization}
                      onChange={(e) => setFilters((f) => ({ ...f, specialization: e.target.value }))}
                      placeholder="Specialization"
                      aria-label="Filter by specialization"
                      className="w-full sm:h-9 sm:w-40"
                    />
                  </div>
                </>
              }
              searchInput={list.searchInput}
              onSearchChange={list.setSearchInput}
              searchPlaceholder="Search by name or code…"
              activeFilterCount={activeFilterCount}
              onClearFilters={clearFilters}
              page={list.page}
              totalPages={list.totalPages}
              total={list.total}
              pageSize={list.pageSize}
              onPageChange={list.setPage}
              loading={Boolean(list.isFetching)}
              refreshing={Boolean(list.isRefreshing)}
              showPagination={false}
            />
            <CardContent className="p-0">
              {list.loading ? (
                <LoadingSkeleton variant="table" rows={6} columns={7} />
              ) : list.errorMsg ? (
                <div className="p-4"><ErrorBanner title="Could not load teachers" message={list.errorMsg} onRetry={list.reload} /></div>
              ) : teachers.length === 0 ? (
                <div className="p-4">
                  <EmptyState variant="plain" title="No teachers found" description="Teacher profiles will appear here once they are created." />
                </div>
              ) : (
                <>
                  <div className="hidden lg:block">
                    <Table variant="plain" refreshing={Boolean(list.isRefreshing)}>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Sl No</TableHead>
                          <TableHead>Employee Code</TableHead>
                          <TableHead>Name</TableHead>
                          <TableHead>Qualification</TableHead>
                          <TableHead>Specialization</TableHead>
                          <TableHead>Joining Date</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {teachers.map((t, i) => (
                          <TableRow key={t.id}>
                            <TableCell className="whitespace-nowrap text-fk-muted">
                              {(list.page - 1) * list.pageSize + i + 1}
                            </TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted">{t.employeeCode}</TableCell>
                            <TableCell className="font-medium text-fk-ink">
                              <Link href={`/admin/teachers/${t.id}`} className="hover:text-fk-blue hover:underline">
                                {t.fullName}
                              </Link>
                            </TableCell>
                            <TableCell>{t.qualification || '—'}</TableCell>
                            <TableCell>{t.specialization || '—'}</TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted">{t.joiningDate || '—'}</TableCell>
                            <TableCell><Badge variant={statusVariant(t.employmentStatus)}>{t.employmentStatus}</Badge></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>

                  <ul className={cn('space-y-2.5 p-3.5 transition-opacity duration-150 sm:p-4 lg:hidden', list.isRefreshing && 'opacity-60')}>
                    {teachers.map((t) => (
                      <li
                        key={t.id}
                        className="sms-cv-row rounded-xl border border-line bg-cream/40 px-3.5 py-3 transition-colors hover:border-navy/30 hover:bg-cream-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Link
                              href={`/admin/teachers/${t.id}`}
                              className="inline-flex min-h-[28px] items-center text-sm font-semibold text-navy hover:text-fk-blue hover:underline"
                            >
                              {t.fullName}
                            </Link>
                            <p className="font-mono text-xs text-fk-muted">{t.employeeCode}</p>
                          </div>
                          <Badge variant={statusVariant(t.employmentStatus)} className="shrink-0">
                            {t.employmentStatus}
                          </Badge>
                        </div>
                        <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                          <div>
                            <dt className="text-fk-muted">Qualification</dt>
                            <dd className="text-fk-ink">{t.qualification || '—'}</dd>
                          </div>
                          <div>
                            <dt className="text-fk-muted">Specialization</dt>
                            <dd className="text-fk-ink">{t.specialization || '—'}</dd>
                          </div>
                          <div className="col-span-2">
                            <dt className="text-fk-muted">Joined</dt>
                            <dd className="font-mono text-fk-ink">{t.joiningDate || '—'}</dd>
                          </div>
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
                loading={Boolean(list.isFetching)}
                refreshing={Boolean(list.isRefreshing)}
              />
            </div>
          </Card>
        </div>
      )}

      {dialogOpen ? (
        <RegisterTeacherDialog
          open
          onClose={() => setDialogOpen(false)}
          onCreated={() => {
            list.reload();
            showToast({
              variant: 'success',
              title: 'Teacher registered',
              message: 'Open the teacher profile to upload a photo and assign classes.',
            });
          }}
        />
      ) : null}

      {isSuperAdmin && !dialogOpen ? (
        <button
          type="button"
          onClick={() => setDialogOpen(true)}
          aria-label="Register Teacher"
          className="fixed bottom-24 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-fk-blue text-fk-surface shadow-lg shadow-fk-blue/40 transition-transform active:scale-95 lg:hidden"
        >
          <PlusIcon className="h-6 w-6" />
        </button>
      ) : null}
    </PortalShell>
  );
}
