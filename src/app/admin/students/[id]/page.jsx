'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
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
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const LIFECYCLE_STATUSES = ['ACTIVE', 'INACTIVE', 'ALUMNI', 'LEFT'];

function statusVariant(status) {
  return status === 'ACTIVE' ? 'success' : status === 'LEFT' ? 'danger' : 'default';
}

export default function AdminStudentDetailPage() {
  const params = useParams();
  const studentId = params?.id;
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

  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [lifecycle, setLifecycle] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const { submit, loading: saving, errorMsg: saveError } = useApiSubmit('POST');

  const load = useCallback(async () => {
    if (!studentId || !isAuthorized) return;
    setLoading(true);
    setLoadError('');
    try {
      const res = await apiFetch(`/api/v1/students/${studentId}`);
      setStudent(res?.data ?? null);
      setLifecycle(res?.data?.lifecycleStatus || '');
    } catch (err) {
      setLoadError(err?.message || 'Unable to load student.');
    } finally {
      setLoading(false);
    }
  }, [studentId, isAuthorized]);

  useEffect(() => {
    if (!studentId || !isAuthorized) return undefined;
    let cancelled = false;
    async function run() {
      setLoading(true);
      try {
        const res = await apiFetch(`/api/v1/students/${studentId}`);
        if (cancelled) return;
        setStudent(res?.data ?? null);
        setLifecycle(res?.data?.lifecycleStatus || '');
        setLoadError('');
      } catch (err) {
        if (!cancelled) setLoadError(err?.message || 'Unable to load student.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    run();
    return () => {
      cancelled = true;
    };
  }, [studentId, isAuthorized, reloadKey]);

  async function handleLifecycleSave() {
    if (!studentId || !lifecycle) return;
    try {
      await submit(`/api/v1/students/${studentId}/lifecycle`, { lifecycleStatus: lifecycle });
      setReloadKey((k) => k + 1);
    } catch {
      /* error shown inline */
    }
  }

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

  const classLabel = (id) => {
    if (!id) return '—';
    const c = classes.data.find((x) => x.id === id);
    return c ? `${c.name}${c.section ? ` - ${c.section}` : ''}` : id;
  };
  const activeEnrollment = student?.enrollments?.find((e) => e.enrollmentStatus === 'ACTIVE') || null;

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Student Detail"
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
          restrictedMessage="Student record details are restricted to institute administrators."
        />
      ) : (
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-3">
            <SectionHeader title="Student Detail" description="Profile, enrollments, and guardians for this student." />
            <div className="flex shrink-0 items-center gap-3">
              {student ? (
                <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>Edit</Button>
              ) : null}
              <Link href="/admin/students" className="text-sm font-medium text-blue-600 hover:underline dark:text-blue-400">
                ← Back
              </Link>
            </div>
          </div>

          {loading ? (
            <LoadingSkeleton rows={6} />
          ) : loadError ? (
            <ErrorBanner title="Could not load student" message={loadError} onRetry={load} />
          ) : !student ? (
            <EmptyState title="Student not found" description="This student may have been removed or is outside your scope." />
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard title="Admission No" value={student.admissionNumber} subtitle="Permanent ID" />
                <StatCard title="Class" value={classLabel(activeEnrollment?.classId)} subtitle="Current" />
                <StatCard title="Status" value={student.lifecycleStatus} subtitle="Lifecycle" />
                <StatCard title="Enrollments" value={String(student.enrollments?.length || 0)} subtitle="All sessions" />
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    {student.fullName}
                    <Badge variant={statusVariant(student.lifecycleStatus)}>{student.lifecycleStatus}</Badge>
                  </CardTitle>
                  <CardDescription>Permanent student profile.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 text-sm">
                  <Field label="Date of Birth" value={student.dateOfBirth} />
                  <Field label="Gender" value={student.gender} />
                  <Field label="Blood Group" value={student.bloodGroup} />
                  <Field label="Contact Phone" value={student.contactPhone} mono />
                  <Field label="Admission Date" value={student.admissionDate} mono />
                  <Field label="Emergency Contact" value={student.emergencyContactName} sub={student.emergencyContactPhone} />
                  <Field label="Linked User ID" value={student.userId} mono />
                  <Field label="Residential Address" value={student.residentialAddress} className="sm:col-span-2" />
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Lifecycle</CardTitle>
                  <CardDescription>Change lifecycle status without deleting history.</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="space-y-1.5">
                    <Label htmlFor="lifecycle">Status</Label>
                    <Select id="lifecycle" value={lifecycle} onChange={(e) => setLifecycle(e.target.value)} className="h-9 w-full sm:w-48">
                      {LIFECYCLE_STATUSES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </Select>
                  </div>
                  <Button onClick={handleLifecycleSave} disabled={saving || !lifecycle || lifecycle === student.lifecycleStatus}>
                    {saving ? 'Saving…' : 'Update Status'}
                  </Button>
                  {saveError ? <p className="text-sm text-rose-600 dark:text-rose-400">{saveError}</p> : null}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Enrollments</CardTitle>
                  <CardDescription>Session-scoped class enrollments.</CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  {!student.enrollments || student.enrollments.length === 0 ? (
                    <div className="p-4"><EmptyState title="No enrollments" description="This student has no session enrollments yet." /></div>
                  ) : (
                    <div className="w-full overflow-x-auto">
                      <table className="w-full min-w-full border-collapse text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                          <tr>
                            <th className="px-4 py-3">Class</th>
                            <th className="px-4 py-3">Roll</th>
                            <th className="px-4 py-3">Start</th>
                            <th className="px-4 py-3">End</th>
                            <th className="px-4 py-3">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                          {student.enrollments.map((e) => (
                            <tr key={e.id}>
                              <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{classLabel(e.classId)}</td>
                              <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{e.rollNumber || '—'}</td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{e.startDate || '—'}</td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{e.endDate || '—'}</td>
                              <td className="px-4 py-3"><Badge variant={e.enrollmentStatus === 'ACTIVE' ? 'success' : 'default'}>{e.enrollmentStatus}</Badge></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Guardians</CardTitle>
                  <CardDescription>Verified parent/guardian links.</CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  {!student.guardians || student.guardians.length === 0 ? (
                    <div className="p-4"><EmptyState title="No guardians linked" description="Link a verified parent from the Parents module." /></div>
                  ) : (
                    <div className="w-full overflow-x-auto">
                      <table className="w-full min-w-full border-collapse text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                          <tr>
                            <th className="px-4 py-3">Name</th>
                            <th className="px-4 py-3">Phone</th>
                            <th className="px-4 py-3">Relationship</th>
                            <th className="px-4 py-3">Primary</th>
                            <th className="px-4 py-3">Verified</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                          {student.guardians.map((g) => (
                            <tr key={g.linkId}>
                              <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{g.fullName || '—'}</td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{g.phoneNormalized || '—'}</td>
                              <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{g.relationshipType || '—'}</td>
                              <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{g.isPrimary ? 'Yes' : 'No'}</td>
                              <td className="px-4 py-3"><Badge variant={g.verificationStatus === 'VERIFIED' ? 'success' : 'warning'}>{g.verificationStatus}</Badge></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>

              {editOpen ? (
                <EditStudentDialog
                  student={student}
                  open
                  onClose={() => setEditOpen(false)}
                  onSaved={() => setReloadKey((k) => k + 1)}
                />
              ) : null}
            </>
          )}
        </div>
      )}
    </PortalShell>
  );
}

function Field({ label, value, sub, mono, className }) {
  return (
    <div className={className}>
      <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{label}</div>
      <div className={mono ? 'mt-1 font-mono text-xs text-slate-700 dark:text-slate-300' : 'mt-1 text-slate-700 dark:text-slate-300'}>
        {value || '—'}
        {sub ? <span className="block font-mono text-xs text-slate-500 dark:text-slate-400">{sub}</span> : null}
      </div>
    </div>
  );
}

const GENDERS = ['Male', 'Female', 'Other'];

function toForm(student) {
  return {
    fullName: student?.fullName || '',
    dateOfBirth: student?.dateOfBirth || '',
    gender: student?.gender || '',
    bloodGroup: student?.bloodGroup || '',
    contactPhone: student?.contactPhone || '',
    residentialAddress: student?.residentialAddress || '',
    emergencyContactName: student?.emergencyContactName || '',
    emergencyContactPhone: student?.emergencyContactPhone || '',
    loginPhone: '',
    unlinkUser: false,
  };
}

function EditStudentDialog({ student, open, onClose, onSaved }) {
  const [form, setForm] = useState(() => toForm(student));
  const { submit, loading, errorMsg } = useApiSubmit('PATCH');

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!student?.id) return;
    const payload = {
      bloodGroup: form.bloodGroup.trim() || null,
      contactPhone: form.contactPhone.trim() || null,
      residentialAddress: form.residentialAddress.trim() || null,
    };
    if (form.fullName.trim()) payload.fullName = form.fullName.trim();
    if (form.dateOfBirth) payload.dateOfBirth = form.dateOfBirth;
    if (form.gender) payload.gender = form.gender;
    if (form.emergencyContactName.trim()) payload.emergencyContactName = form.emergencyContactName.trim();
    if (form.emergencyContactPhone.trim()) payload.emergencyContactPhone = form.emergencyContactPhone.trim();
    if (form.unlinkUser) {
      payload.userId = null;
    } else if (form.loginPhone.trim()) {
      payload.loginPhone = form.loginPhone.trim();
    }
    try {
      await submit(`/api/v1/students/${student.id}`, payload);
      onSaved?.();
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Edit Student" description="Update student details or link an existing login phone.">
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="e-fullName">Full Name</Label>
            <Input id="e-fullName" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="e-dob">Date of Birth</Label>
            <Input id="e-dob" type="date" value={form.dateOfBirth} onChange={(e) => set('dateOfBirth', e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="e-gender">Gender</Label>
            <Select id="e-gender" value={form.gender} onChange={(e) => set('gender', e.target.value)} required>
              <option value="">Select…</option>
              {GENDERS.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="e-blood">Blood Group</Label>
            <Input id="e-blood" value={form.bloodGroup} onChange={(e) => set('bloodGroup', e.target.value)} placeholder="e.g. O+" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="e-phone">Contact Phone</Label>
            <Input id="e-phone" value={form.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} placeholder="+91…" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="e-ecname">Emergency Contact Name</Label>
            <Input id="e-ecname" value={form.emergencyContactName} onChange={(e) => set('emergencyContactName', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="e-ecphone">Emergency Contact Phone</Label>
            <Input id="e-ecphone" value={form.emergencyContactPhone} onChange={(e) => set('emergencyContactPhone', e.target.value)} placeholder="+91…" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="e-login">Link Login Phone (optional)</Label>
            <Input
              id="e-login"
              value={form.loginPhone}
              onChange={(e) => set('loginPhone', e.target.value)}
              disabled={form.unlinkUser}
              placeholder={student?.userId ? 'Enter new login phone to relink…' : '+91…'}
            />
          </div>
          {student?.userId ? (
            <div className="sm:col-span-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={form.unlinkUser}
                  onChange={(e) => set('unlinkUser', e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                Unlink current login account ({student.userId})
              </label>
            </div>
          ) : null}
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="e-address">Residential Address</Label>
            <Input id="e-address" value={form.residentialAddress} onChange={(e) => set('residentialAddress', e.target.value)} />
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