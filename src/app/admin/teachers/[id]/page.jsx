'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { EmptyState } from '@/components/data-display/empty-state';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { StatCard } from '@/components/data-display/stat-card';
import { PortalShell } from '@/components/layout/portal-shell';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useSession } from '@/lib/auth/use-session';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

function statusVariant(status) {
  return status === 'ACTIVE' ? 'success' : status === 'LEFT' ? 'danger' : 'default';
}

export default function AdminTeacherDetailPage() {
  const params = useParams();
  const teacherId = params?.id;
  const { sessionData, loading: sessionLoading, errorMsg: sessionError, switchingPortal, handleRetry, handleLogout, switchPortal } = useSession({ portalKey: 'admin' });
  const isAuthorized = hasAnyRole(sessionData, ['SUPER_ADMIN', 'COACHING_ADMIN']);
  const classes = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const subjects = useApiList(isAuthorized ? '/api/v1/subjects?pageSize=100' : null);

  const [teacher, setTeacher] = useState(null);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [editOpen, setEditOpen] = useState(false);

  useEffect(() => {
    if (!teacherId || !isAuthorized) return undefined;
    let cancelled = false;
    async function run() {
      setLoading(true);
      setLoadError('');
      try {
        const [teacherRes, assignRes] = await Promise.allSettled([
          apiFetch(`/api/v1/teachers/${teacherId}`),
          apiFetch(`/api/v1/teacher-assignments?teacherProfileId=${teacherId}&page=1&pageSize=100`),
        ]);
        if (cancelled) return;
        if (teacherRes.status === 'fulfilled') {
          setTeacher(teacherRes.value?.data ?? null);
        } else {
          setLoadError(teacherRes.reason?.message || 'Unable to load teacher.');
        }
        if (assignRes.status === 'fulfilled') {
          setAssignments(Array.isArray(assignRes.value?.data) ? assignRes.value.data : []);
        }
      } catch (err) {
        if (!cancelled) setLoadError(err?.message || 'Unable to load teacher.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    run();
    return () => {
      cancelled = true;
    };
  }, [teacherId, reloadKey, isAuthorized]);

  if (sessionLoading) {
    return (
      <main className="mx-auto max-w-4xl px-4 sm:px-6 py-6">
        <LoadingSkeleton rows={4} />
      </main>
    );
  }

  if (sessionError || !sessionData) {
    return (
      <main className="mx-auto max-w-4xl px-4 sm:px-6 py-6">
        <ErrorBanner title="Session check failed" message={sessionError || 'Please sign in again.'} onRetry={handleRetry} />
      </main>
    );
  }

  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';
  const canManage = hasAnyRole(sessionData, ['SUPER_ADMIN', 'COACHING_ADMIN']);

  const classLabel = (id) => {
    const c = classes.data.find((x) => x.id === id);
    return c ? `${c.name}${c.section ? ` - ${c.section}` : ''}` : id || '—';
  };
  const subjectLabel = (id) => {
    const s = subjects.data.find((x) => x.id === id);
    return s ? s.name : id || '—';
  };

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Teacher Detail"
      activePath="/admin/teachers"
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
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <div className="space-y-6">
        <div className="flex items-center justify-between gap-3">
          <SectionHeader title="Teacher Detail" description="Profile and session-scoped assignments for this teacher." />
          <div className="flex shrink-0 items-center gap-3">
            {canManage && teacher ? (
              <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>Edit</Button>
            ) : null}
            <Link href="/admin/teachers" className="text-sm font-medium text-blue-600 hover:underline dark:text-blue-400">
              ← Back
            </Link>
          </div>
        </div>

        {loading ? (
          <LoadingSkeleton rows={6} />
        ) : loadError ? (
          <ErrorBanner title="Could not load teacher" message={loadError} />
        ) : !teacher ? (
          <EmptyState title="Teacher not found" description="This teacher may have been removed or is outside your scope." />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard title="Employee Code" value={teacher.employeeCode} subtitle="Permanent ID" />
              <StatCard title="Status" value={teacher.employmentStatus} subtitle="Employment" />
              <StatCard title="Assignments" value={String(assignments.length)} subtitle="Current session" />
              <StatCard title="Source" value="D1" subtitle="DB_ACADEMICS" />
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  {teacher.fullName}
                  <Badge variant={statusVariant(teacher.employmentStatus)}>{teacher.employmentStatus}</Badge>
                </CardTitle>
                <CardDescription>Teacher profile.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 text-sm">
                <Field label="Qualification" value={teacher.qualification} />
                <Field label="Specialization" value={teacher.specialization} />
                <Field label="Joining Date" value={teacher.joiningDate} mono />
                <Field label="User ID" value={teacher.userId} mono />
                <Field label="Photo File" value={teacher.photoFileId} mono />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Assignments</CardTitle>
                <CardDescription>Class/subject responsibilities for the active session.</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {assignments.length === 0 ? (
                  <div className="p-4"><EmptyState title="No assignments" description="Assign classes/subjects from the Teachers module." /></div>
                ) : (
                  <div className="w-full overflow-x-auto">
                    <table className="w-full min-w-full border-collapse text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                        <tr>
                          <th className="px-4 py-3">Class</th>
                          <th className="px-4 py-3">Subject</th>
                          <th className="px-4 py-3">Responsibility</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                        {assignments.map((a) => (
                          <tr key={a.id}>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{classLabel(a.classId)}</td>
                            <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{subjectLabel(a.subjectId)}</td>
                            <td className="px-4 py-3"><Badge variant="info">{a.responsibilityCategory}</Badge></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            {editOpen ? (
              <EditTeacherDialog
                teacher={teacher}
                open
                onClose={() => setEditOpen(false)}
                onSaved={() => setReloadKey((k) => k + 1)}
              />
            ) : null}
          </>
        )}
      </div>
      </PortalRoleGuard>
    </PortalShell>
  );
}

function Field({ label, value, mono }) {
  return (
    <div>
      <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{label}</div>
      <div className={mono ? 'mt-1 font-mono text-xs text-slate-700 dark:text-slate-300' : 'mt-1 text-slate-700 dark:text-slate-300'}>
        {value || '—'}
      </div>
    </div>
  );
}

const EMPLOYMENT_STATUSES = ['ACTIVE', 'INACTIVE', 'LEFT'];

function toForm(teacher) {
  return {
    employeeCode: teacher?.employeeCode || '',
    fullName: teacher?.fullName || '',
    qualification: teacher?.qualification || '',
    specialization: teacher?.specialization || '',
    joiningDate: teacher?.joiningDate || '',
    employmentStatus: teacher?.employmentStatus || 'ACTIVE',
  };
}

function EditTeacherDialog({ teacher, open, onClose, onSaved }) {
  const [form, setForm] = useState(() => toForm(teacher));
  const { submit, loading, errorMsg } = useApiSubmit('PATCH');

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!teacher?.id) return;
    const payload = {};
    if (form.employeeCode.trim()) payload.employeeCode = form.employeeCode.trim();
    if (form.fullName.trim()) payload.fullName = form.fullName.trim();
    if (form.joiningDate) payload.joiningDate = form.joiningDate;
    if (form.employmentStatus) payload.employmentStatus = form.employmentStatus;
    payload.qualification = form.qualification.trim() || null;
    payload.specialization = form.specialization.trim() || null;
    try {
      await submit(`/api/v1/teachers/${teacher.id}`, payload);
      onSaved?.();
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Edit Teacher" description="Update the teacher's profile details.">
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="et-code">Employee Code</Label>
            <Input id="et-code" value={form.employeeCode} onChange={(e) => set('employeeCode', e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="et-name">Full Name</Label>
            <Input id="et-name" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="et-qual">Qualification</Label>
            <Input id="et-qual" value={form.qualification} onChange={(e) => set('qualification', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="et-spec">Specialization</Label>
            <Input id="et-spec" value={form.specialization} onChange={(e) => set('specialization', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="et-join">Joining Date</Label>
            <Input id="et-join" type="date" value={form.joiningDate} onChange={(e) => set('joiningDate', e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="et-status">Employment Status</Label>
            <Select id="et-status" value={form.employmentStatus} onChange={(e) => set('employmentStatus', e.target.value)}>
              {EMPLOYMENT_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </Select>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Saving…' : 'Save Changes'}</Button>
        </div>
      </form>
    </Dialog>
  );
}