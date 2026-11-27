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
import { useApiList } from '@/lib/auth/use-api-list';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { ListControls } from '@/components/layout/list-controls';
import { hasAnyRole } from '@/lib/portals';

function statusVariant(status) {
  return status === 'ACTIVE' ? 'success' : 'default';
}

const EMPTY_FORM = {
  admissionNumber: '',
  fullName: '',
  dateOfBirth: '',
  gender: 'Male',
  bloodGroup: '',
  contactPhone: '',
  studentLoginPhone: '',
  linkExistingStudentUser: false,
  emergencyContactName: '',
  emergencyContactPhone: '',
  admissionDate: new Date().toISOString().slice(0, 10),
  residentialAddress: '',
  lifecycleStatus: 'ACTIVE',
  withParent: false,
  linkExistingParentUser: false,
  parentFullName: '',
  parentPhone: '',
  parentRelationship: 'Father',
};

function RegisterStudentDialog({ open, onClose, onCreated, isSuperAdmin }) {
  const [form, setForm] = useState(() => ({
    ...EMPTY_FORM,
    linkExistingStudentUser: !isSuperAdmin,
    linkExistingParentUser: !isSuperAdmin,
  }));
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      const studentLoginPhone = form.studentLoginPhone.trim();
      let studentAuthPayload = {};

      if (studentLoginPhone) {
        if (form.linkExistingStudentUser || !isSuperAdmin) {
          studentAuthPayload = { loginPhone: studentLoginPhone };
        } else {
          try {
            const studentUserRes = await submit('/api/v1/users', {
              phone: studentLoginPhone,
              email: null,
              roles: ['STUDENT'],
              isActive: true,
            });
            studentAuthPayload = { userId: studentUserRes.data.id };
          } catch (err) {
            if (err?.status !== 409) {
              throw err;
            }
            studentAuthPayload = { loginPhone: studentLoginPhone };
          }
        }
      }

      const studentRes = await submit('/api/v1/students', {
        ...studentAuthPayload,
        admissionNumber: form.admissionNumber.trim(),
        fullName: form.fullName.trim(),
        dateOfBirth: form.dateOfBirth,
        gender: form.gender,
        bloodGroup: form.bloodGroup.trim() || null,
        contactPhone: form.contactPhone.trim() || null,
        emergencyContactName: form.emergencyContactName.trim(),
        emergencyContactPhone: form.emergencyContactPhone.trim(),
        admissionDate: form.admissionDate,
        residentialAddress: form.residentialAddress.trim() || null,
        lifecycleStatus: form.lifecycleStatus,
      });

      if (form.withParent) {
        const parentPhone = form.parentPhone.trim();
        const parentPayload = {
          fullName: form.parentFullName.trim(),
          phoneNormalized: parentPhone,
          email: null,
          relationshipType: form.parentRelationship,
        };

        let parentRes;
        if (form.linkExistingParentUser || !isSuperAdmin) {
          parentRes = await submit('/api/v1/parents', parentPayload);
        } else {
          let parentUserId = null;
          try {
            const userRes = await submit('/api/v1/users', {
              phone: parentPhone,
              email: null,
              roles: ['PARENT'],
              isActive: true,
            });
            parentUserId = userRes?.data?.id ?? null;
          } catch (err) {
            if (err?.status !== 409) {
              throw err;
            }
          }
          parentRes = await submit(
            '/api/v1/parents',
            parentUserId ? { ...parentPayload, userId: parentUserId } : parentPayload
          );
        }

        await submit(`/api/v1/parents/${parentRes.data.id}/students`, {
          studentId: studentRes.data.id,
          isPrimary: true,
          verificationStatus: 'VERIFIED',
        });
      }

      setForm({
        ...EMPTY_FORM,
        linkExistingStudentUser: !isSuperAdmin,
        linkExistingParentUser: !isSuperAdmin,
      });
      onCreated();
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Register Student" description="Admit a new student. Optionally link portal logins for the student or parent.">
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="adm">Admission Number</Label>
            <Input id="adm" value={form.admissionNumber} onChange={(e) => set('admissionNumber', e.target.value)} required placeholder="ADM-2026-0001" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fn">Full Name</Label>
            <Input id="fn" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dob">Date of Birth</Label>
            <Input id="dob" type="date" value={form.dateOfBirth} onChange={(e) => set('dateOfBirth', e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gen">Gender</Label>
            <Select id="gen" value={form.gender} onChange={(e) => set('gender', e.target.value)}>
              <option>Male</option>
              <option>Female</option>
              <option>Other</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="bg">Blood Group</Label>
            <Input id="bg" value={form.bloodGroup} onChange={(e) => set('bloodGroup', e.target.value)} placeholder="O+" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cp">Contact Phone</Label>
            <Input id="cp" value={form.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} placeholder="+91…" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="slogin">Student Login Phone (optional)</Label>
            <Input
              id="slogin"
              value={form.studentLoginPhone}
              onChange={(e) => set('studentLoginPhone', e.target.value)}
              placeholder="+91… (links Student portal login)"
            />
            {form.studentLoginPhone.trim() && isSuperAdmin ? (
              <label className="mt-1.5 flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={form.linkExistingStudentUser}
                  onChange={(e) => set('linkExistingStudentUser', e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                Link to existing registered user (skip creating new user)
              </label>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ecn">Emergency Contact Name</Label>
            <Input id="ecn" value={form.emergencyContactName} onChange={(e) => set('emergencyContactName', e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ecp">Emergency Contact Phone</Label>
            <Input id="ecp" value={form.emergencyContactPhone} onChange={(e) => set('emergencyContactPhone', e.target.value)} required placeholder="+91…" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ad">Admission Date</Label>
            <Input id="ad" type="date" value={form.admissionDate} onChange={(e) => set('admissionDate', e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ls">Lifecycle Status</Label>
            <Select id="ls" value={form.lifecycleStatus} onChange={(e) => set('lifecycleStatus', e.target.value)}>
              <option>ACTIVE</option>
              <option>INACTIVE</option>
              <option>ALUMNI</option>
              <option>LEFT</option>
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="ra">Residential Address</Label>
            <Input id="ra" value={form.residentialAddress} onChange={(e) => set('residentialAddress', e.target.value)} />
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={form.withParent}
            onChange={(e) => set('withParent', e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
          />
          Also create and link a parent account
        </label>

        {form.withParent ? (
          <div className="grid gap-4 rounded-lg border border-slate-200 p-4 sm:grid-cols-2 dark:border-slate-700">
            {isSuperAdmin ? (
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 sm:col-span-2 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={form.linkExistingParentUser}
                  onChange={(e) => set('linkExistingParentUser', e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                Link parent to existing registered user (by phone)
              </label>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="pfn">Parent Full Name</Label>
              <Input id="pfn" value={form.parentFullName} onChange={(e) => set('parentFullName', e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pphone">Parent Phone (login)</Label>
              <Input id="pphone" value={form.parentPhone} onChange={(e) => set('parentPhone', e.target.value)} required placeholder="+91…" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="prel">Relationship</Label>
              <Select id="prel" value={form.parentRelationship} onChange={(e) => set('parentRelationship', e.target.value)}>
                <option>Father</option>
                <option>Mother</option>
                <option>Guardian</option>
              </Select>
            </div>
          </div>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Registering…' : 'Register Student'}</Button>
        </div>
      </form>
    </Dialog>
  );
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

  const classes = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const [filters, setFilters] = useState({ lifecycleStatus: '', classId: '', rollNumber: '' });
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
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <SectionHeader title="Students" description="Manage student records, admissions, and enrollments." />
            <div className="flex shrink-0 gap-2">
              <Button variant="outline" onClick={() => setDialogOpen(true)}>Quick Register</Button>
              <Link href="/admin/students/new" className="inline-flex h-10 items-center justify-center rounded-lg bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2">
                New Student
              </Link>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard title="Total Students" value={list.loading ? '—' : list.total} subtitle="Active enrollments" />
            <StatCard title="Loaded" value={list.loading ? '—' : students.length} subtitle="On this page" />
            <StatCard title="Status" value="Live" subtitle="Connected to DB_STUDENTS" />
            <StatCard title="Source" value="D1" subtitle="Request-scoped" />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>All Students</CardTitle>
              <CardDescription>Student directory across all classes and sessions.</CardDescription>
            </CardHeader>
            <ListControls
              filters={
                <>
                  <Select
                    value={filters.classId}
                    onChange={(e) => setFilters((f) => ({ ...f, classId: e.target.value }))}
                    className="h-9 w-full sm:w-48"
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
                    placeholder="Roll number"
                    className="h-9 w-full sm:w-32"
                    aria-label="Filter by roll number"
                  />
                  <Select
                    value={filters.lifecycleStatus}
                    onChange={(e) => setFilters((f) => ({ ...f, lifecycleStatus: e.target.value }))}
                    className="h-9 w-full sm:w-40"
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
                <div className="p-4"><ErrorBanner title="Could not load students" message={list.errorMsg} onRetry={list.reload} /></div>
              ) : students.length === 0 ? (
                <div className="p-4">
                  <EmptyState title="No students found" description="Student records will appear here once they are created." />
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
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{s.admissionNumber}</td>
                          <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">
                            <Link href={`/admin/students/${s.id}`} className="hover:text-blue-600 hover:underline dark:hover:text-blue-400">
                              {s.fullName}
                            </Link>
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{classLabel(s.classId)}</td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{s.rollNumber || '—'}</td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{s.gender || '—'}</td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{s.dateOfBirth || '—'}</td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{s.bloodGroup || '—'}</td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{s.contactPhone || '—'}</td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{s.admissionDate || '—'}</td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                            {s.emergencyContactName || '—'}
                            {s.emergencyContactPhone ? (
                              <span className="block font-mono text-xs text-slate-500 dark:text-slate-400">{s.emergencyContactPhone}</span>
                            ) : null}
                          </td>
                          <td className="px-4 py-3"><Badge variant={statusVariant(s.lifecycleStatus)}>{s.lifecycleStatus}</Badge></td>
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
        <RegisterStudentDialog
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