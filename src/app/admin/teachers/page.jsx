'use client';

import Link from 'next/link';
import { useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { PlusIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { hasAnyRole } from '@/lib/portals';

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
        if (err?.status !== 409) {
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
  const list = usePaginatedList(isAuthorized ? '/api/v1/teachers' : null, {
    search: true,
    pageSize: 25,
    filters,
  });
  const totalLookup = useApiList(isAuthorized ? '/api/v1/teachers?pageSize=1' : null);
  const activeLookup = useApiList(isAuthorized ? '/api/v1/teachers?employmentStatus=ACTIVE&pageSize=1' : null);

  const teachers = list.data;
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
        <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
          {toast ? (
            <ToastBanner variant={toast.variant} title={toast.title} message={toast.message} onDismiss={clearToast} />
          ) : null}

          <Card>
            <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
              <div className="min-w-0">
                <CardTitle>Faculty Directory</CardTitle>
                <CardDescription className="text-xs sm:text-sm">All teachers across the institute.</CardDescription>
              </div>
              {isSuperAdmin ? (
                <span className="hidden lg:inline-flex">
                  <Button onClick={() => setDialogOpen(true)} size="sm" className="shrink-0">Register Teacher</Button>
                </span>
              ) : null}
            </CardHeader>
            <ListControls
              filters={
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Select
                    value={filters.employmentStatus}
                    onChange={(e) => setFilters((f) => ({ ...f, employmentStatus: e.target.value }))}
                    className="h-9 w-full sm:w-40"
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
                    className="h-9 w-full sm:w-40"
                  />
                  <Input
                    value={filters.specialization}
                    onChange={(e) => setFilters((f) => ({ ...f, specialization: e.target.value }))}
                    placeholder="Specialization"
                    aria-label="Filter by specialization"
                    className="h-9 w-full sm:w-40"
                  />
                </div>
              }
              searchInput={list.searchInput}
              onSearchChange={list.setSearchInput}
              searchPlaceholder="Search by name or code…"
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
                <div className="p-4"><ErrorBanner title="Could not load teachers" message={list.errorMsg} onRetry={list.reload} /></div>
              ) : teachers.length === 0 ? (
                <div className="p-4">
                  <EmptyState variant="plain" title="No teachers found" description="Teacher profiles will appear here once they are created." />
                </div>
              ) : (
                <Table variant="plain">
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
                        <TableCell className="font-mono text-xs text-fk-muted ">{t.employeeCode}</TableCell>
                        <TableCell className="font-medium text-fk-ink ">
                          <Link href={`/admin/teachers/${t.id}`} className="hover:text-fk-blue hover:underline">
                            {t.fullName}
                          </Link>
                        </TableCell>
                        <TableCell>{t.qualification || 'â€”'}</TableCell>
                        <TableCell>{t.specialization || 'â€”'}</TableCell>
                        <TableCell className="font-mono text-xs text-fk-muted ">{t.joiningDate || 'â€”'}</TableCell>
                        <TableCell><Badge variant={statusVariant(t.employmentStatus)}>{t.employmentStatus}</Badge></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
            <div className="border-t border-fk-border px-4 py-3 lg:px-5">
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

      {dialogOpen ? (
        <RegisterTeacherDialog
          open
          onClose={() => setDialogOpen(false)}
          onCreated={() => {
            list.reload();
            totalLookup.reload();
            activeLookup.reload();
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
          className="fixed bottom-24 right-4 z-50 flex h-12 w-12 items-center justify-center rounded-full bg-fk-blue text-fk-surface shadow-lg shadow-fk-blue/40 transition-transform active:scale-95 lg:hidden"
        >
          <PlusIcon className="h-6 w-6" />
        </button>
      ) : null}
    </PortalShell>
  );
}
