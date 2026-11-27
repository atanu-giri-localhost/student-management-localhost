'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { EmptyState } from '@/components/data-display/empty-state';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { StatCard } from '@/components/data-display/stat-card';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useSession } from '@/lib/auth/use-session';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { ListControls } from '@/components/layout/list-controls';
import { hasAnyRole } from '@/lib/portals';

function statusVariant(status) {
  return status === 'ACTIVE' ? 'success' : 'default';
}

const EMPTY_FORM = {
  linkExisting: false,
  phone: '',
  email: '',
  employeeCode: '',
  fullName: '',
  qualification: '',
  specialization: '',
  joiningDate: new Date().toISOString().slice(0, 10),
  employmentStatus: 'ACTIVE',
};

function RegisterTeacherDialog({ open, onClose, onCreated, isSuperAdmin }) {
  const [form, setForm] = useState(() => ({ ...EMPTY_FORM, linkExisting: !isSuperAdmin }));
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
      if (form.linkExisting || !isSuperAdmin) {
        await submit('/api/v1/teachers', {
          ...profilePayload,
          loginPhone: phone,
        });
      } else {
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
      }

      setForm({ ...EMPTY_FORM, linkExisting: !isSuperAdmin });
      onCreated();
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  const linkingExisting = form.linkExisting || !isSuperAdmin;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Register Teacher"
      description="Create a teacher profile linked to a new or existing registered user phone."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}

        {isSuperAdmin ? (
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={form.linkExisting}
              onChange={(e) => set('linkExisting', e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            Link to existing registered user (by phone)
          </label>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Links to an existing login account by phone. Ask a Super Admin to create new user accounts or grant the TEACHER role first.
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="tphone">{linkingExisting ? 'Existing Login Phone' : 'Phone (login)'}</Label>
            <Input id="tphone" value={form.phone} onChange={(e) => set('phone', e.target.value)} required placeholder="+91…" />
          </div>
          {!linkingExisting ? (
            <div className="space-y-1.5">
              <Label htmlFor="temail">Email</Label>
              <Input id="temail" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} />
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label htmlFor="ecode">Employee Code</Label>
            <Input id="ecode" value={form.employeeCode} onChange={(e) => set('employeeCode', e.target.value)} required placeholder="TCH-001" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tfn">Full Name</Label>
            <Input id="tfn" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} required />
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
            <Label htmlFor="tjd">Joining Date</Label>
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

        {linkingExisting ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ensure the target user holds the TEACHER role in Users &amp; Admins to access the Teacher portal.
          </p>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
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

  const [filters, setFilters] = useState({ employmentStatus: '' });
  const list = usePaginatedList(isAuthorized ? '/api/v1/teachers' : null, {
    search: true,
    pageSize: 25,
    filters,
  });
  const teachers = list.data;
  const [dialogOpen, setDialogOpen] = useState(false);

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
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Teacher management is restricted to institute administrators."
        />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <SectionHeader title="Teachers" description="Manage faculty, qualifications, and employment status." />
            <Button onClick={() => setDialogOpen(true)} className="shrink-0">Register Teacher</Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard title="Total Teachers" value={list.loading ? '—' : list.total} subtitle="In DB_ACADEMICS" />
            <StatCard title="Loaded" value={list.loading ? '—' : teachers.length} subtitle="On this page" />
            <StatCard title="Status" value="Live" subtitle="Connected" />
            <StatCard title="Source" value="D1" subtitle="Request-scoped" />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Faculty Directory</CardTitle>
              <CardDescription>Teachers and their current employment details.</CardDescription>
            </CardHeader>
            <ListControls
              filters={
                <Select
                  value={filters.employmentStatus}
                  onChange={(e) => setFilters((f) => ({ ...f, employmentStatus: e.target.value }))}
                  className="h-9 w-full sm:w-44"
                  aria-label="Filter by employment status"
                >
                  <option value="">All statuses</option>
                  <option>ACTIVE</option>
                  <option>INACTIVE</option>
                  <option>LEFT</option>
                </Select>
              }
              searchInput={list.searchInput}
              onSearchChange={list.setSearchInput}
              searchPlaceholder="Search by name or employee code…"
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
                <div className="p-4"><ErrorBanner title="Could not load teachers" message={list.errorMsg} onRetry={list.reload} /></div>
              ) : teachers.length === 0 ? (
                <div className="p-4">
                  <EmptyState title="No teachers found" description="Teacher profiles will appear here once they are created." />
                </div>
              ) : (
                <div className="w-full overflow-x-auto">
                  <table className="w-full min-w-full border-collapse text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-3">Employee Code</th>
                        <th className="px-4 py-3">Name</th>
                        <th className="px-4 py-3">Qualification</th>
                        <th className="px-4 py-3">Specialization</th>
                        <th className="px-4 py-3">Joining Date</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                      {teachers.map((t) => (
                        <tr key={t.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{t.employeeCode}</td>
                          <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                            <Link href={`/admin/teachers/${t.id}`} className="hover:text-blue-600 hover:underline dark:hover:text-blue-400">
                              {t.fullName}
                            </Link>
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{t.qualification || '—'}</td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{t.specialization || '—'}</td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{t.joiningDate || '—'}</td>
                          <td className="px-4 py-3"><Badge variant={statusVariant(t.employmentStatus)}>{t.employmentStatus}</Badge></td>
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

      {dialogOpen ? (
        <RegisterTeacherDialog
          key={isSuperAdmin ? 'sa' : 'ca'}
          open
          onClose={() => setDialogOpen(false)}
          onCreated={list.reload}
          isSuperAdmin={isSuperAdmin}
        />
      ) : null}
    </PortalShell>
  );
}