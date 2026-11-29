'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { EntityFilesPanel } from '@/components/files/entity-files-panel';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

function statusVariant(status) {
  return status === 'ACTIVE' ? 'success' : status === 'LEFT' ? 'danger' : 'default';
}

const EMPLOYMENT_STATUSES = ['ACTIVE', 'INACTIVE', 'LEFT'];

export default function AdminTeacherDetailPage() {
  const params = useParams();
  const teacherId = params?.id;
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

  const sessions = useApiList(isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null);
  const classes = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const subjects = useApiList(isAuthorized ? '/api/v1/subjects?pageSize=100' : null);

  const [teacher, setTeacher] = useState(null);
  const [linkedUser, setLinkedUser] = useState(null);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [editOpen, setEditOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [sessionFilter, setSessionFilter] = useState('');
  const [removingId, setRemovingId] = useState('');
  const { toast, showToast, clearToast } = useToastState();

  const loadTeacherData = useCallback(async () => {
    if (!teacherId || !isAuthorized) return;
    const [teacherRes, assignRes] = await Promise.allSettled([
      apiFetch(`/api/v1/teachers/${teacherId}`),
      apiFetch(`/api/v1/teacher-assignments?teacherProfileId=${teacherId}&page=1&pageSize=100`),
    ]);

    if (teacherRes.status === 'fulfilled') {
      const t = teacherRes.value?.data ?? null;
      setTeacher(t);
      setLoadError('');
      if (isSuperAdmin && t?.userId) {
        try {
          const userRes = await apiFetch(`/api/v1/users/${t.userId}`);
          setLinkedUser(userRes?.data ?? null);
        } catch {
          setLinkedUser(null);
        }
      }
    } else {
      setLoadError(teacherRes.reason?.message || 'Unable to load teacher.');
    }

    if (assignRes.status === 'fulfilled') {
      setAssignments(Array.isArray(assignRes.value?.data) ? assignRes.value.data : []);
    }
    setLoading(false);
  }, [teacherId, isAuthorized, isSuperAdmin]);

  useEffect(() => {
    if (!teacherId || !isAuthorized) return undefined;
    let active = true;
    Promise.resolve().then(async () => {
      if (!active) return;
      await loadTeacherData();
    });
    return () => {
      active = false;
    };
  }, [teacherId, isAuthorized, reloadKey, loadTeacherData]);

  async function handlePhotoUpdated(nextPhotoFileId) {
    if (!teacher?.id) return;
    await apiFetch(`/api/v1/teachers/${teacher.id}`, {
      method: 'PATCH',
      body: { photoFileId: nextPhotoFileId },
    });
    setReloadKey((k) => k + 1);
  }

  async function handleRemoveAssignment(assignmentId) {
    if (!assignmentId) return;
    setRemovingId(assignmentId);
    try {
      await apiFetch(`/api/v1/teacher-assignments/${assignmentId}`, { method: 'DELETE' });
      setAssignments((prev) => prev.filter((a) => a.id !== assignmentId));
      showToast({
        variant: 'success',
        title: 'Assignment removed',
        message: 'Teacher class/subject assignment was deleted.',
      });
    } catch (err) {
      showToast({
        variant: 'error',
        title: 'Unable to remove assignment',
        message: err?.message || 'Delete failed.',
      });
    } finally {
      setRemovingId('');
    }
  }

  const filteredAssignments = useMemo(() => {
    if (!sessionFilter) return assignments;
    return assignments.filter((a) => a.academicSessionId === sessionFilter);
  }, [assignments, sessionFilter]);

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

  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';
  const canManage = hasAnyRole(sessionData, ['SUPER_ADMIN', 'COACHING_ADMIN']);

  const sessionLabel = (id) => {
    const s = sessions.data.find((x) => x.id === id);
    return s ? `${s.name}${s.isActive ? ' (Active)' : ''}` : id || '—';
  };
  const classLabel = (id) => {
    const c = classes.data.find((x) => x.id === id);
    return c ? `${c.name}${c.section ? ` - ${c.section}` : ''}` : id || '—';
  };
  const subjectLabel = (id) => {
    const s = subjects.data.find((x) => x.id === id);
    return s ? `${s.code} — ${s.name}` : id || '—';
  };

  const classTeacherCount = assignments.filter((a) => a.responsibilityCategory === 'CLASS_TEACHER').length;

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
        targetPortalKey="admin"
        targetPortalLabel="Admin"
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <SectionHeader title="Teacher Detail" description="Profile, R2 photo/documents, and session-scoped class assignments." />
            <div className="flex shrink-0 items-center gap-3">
              {canManage && teacher ? (
                <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>Edit Profile</Button>
              ) : null}
              <Link href="/admin/teachers" className="text-sm font-medium text-blue-600 hover:underline dark:text-blue-400">
                ← Back
              </Link>
            </div>
          </div>

          {toast ? (
            <ToastBanner variant={toast.variant} title={toast.title} message={toast.message} onDismiss={clearToast} />
          ) : null}

          {loading ? (
            <LoadingSkeleton rows={6} />
          ) : loadError ? (
            <ErrorBanner title="Could not load teacher" message={loadError} onRetry={() => setReloadKey((k) => k + 1)} />
          ) : !teacher ? (
            <EmptyState title="Teacher not found" description="This teacher may have been removed or is outside your scope." />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
                <StatCard title="Employee Code" value={teacher.employeeCode} subtitle="Permanent ID" />
                <StatCard title="Status" value={teacher.employmentStatus} subtitle="Employment" />
                <StatCard title="Assignments" value={String(assignments.length)} subtitle="Total mapped" />
                <StatCard title="Class Teacher" value={String(classTeacherCount)} subtitle="Class steward roles" />
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    {teacher.fullName}
                    <Badge variant={statusVariant(teacher.employmentStatus)}>{teacher.employmentStatus}</Badge>
                  </CardTitle>
                  <CardDescription>Teacher profile and login linkage.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 px-3.5 py-3 text-sm sm:grid-cols-2 sm:gap-4 sm:px-5 sm:py-4 lg:grid-cols-3">
                  <Field label="Qualification" value={teacher.qualification} />
                  <Field label="Specialization" value={teacher.specialization} />
                  <Field label="Joining Date" value={teacher.joiningDate} mono />
                  <Field
                    label="Login Account"
                    value={
                      linkedUser
                        ? `${linkedUser.phoneNormalized}${linkedUser.email ? ` · ${linkedUser.email}` : ''}`
                        : teacher.userId
                    }
                    mono={!linkedUser}
                  />
                  <Field label="User ID" value={teacher.userId} mono />
                  <Field label="Photo File ID" value={teacher.photoFileId} mono />
                </CardContent>
              </Card>

              <EntityFilesPanel
                ownerEntityType="TEACHER"
                ownerEntityId={teacher.id}
                photoCategory="TEACHER_PHOTO"
                photoFileId={teacher.photoFileId}
                allowUpload={canManage}
                allowDelete={canManage}
                onPhotoUpdated={handlePhotoUpdated}
              />

              <Card>
                <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Class &amp; Subject Assignments</CardTitle>
                    <CardDescription>Session-scoped REGULAR_TEACHER and CLASS_TEACHER responsibilities.</CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={sessionFilter}
                      onChange={(e) => setSessionFilter(e.target.value)}
                      className="h-9 w-48"
                      aria-label="Filter assignments by academic session"
                    >
                      <option value="">All sessions</option>
                      {sessions.data.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}{s.isActive ? ' (Active)' : ''}
                        </option>
                      ))}
                    </Select>
                    {canManage ? (
                      <Button
                        size="sm"
                        disabled={sessions.data.length === 0 || classes.data.length === 0 || subjects.data.length === 0}
                        onClick={() => setAssignOpen(true)}
                      >
                        + Assign Class &amp; Subject
                      </Button>
                    ) : null}
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  {filteredAssignments.length === 0 ? (
                    <div className="p-4">
                      <EmptyState
                        title="No assignments"
                        description="Use Assign Class & Subject above to map this teacher to classes and subjects."
                      />
                    </div>
                  ) : (
                    <div className="w-full overflow-x-auto">
                      <table className="w-full min-w-full border-collapse text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                          <tr>
                            <th className="px-4 py-3">Session</th>
                            <th className="px-4 py-3">Class</th>
                            <th className="px-4 py-3">Subject</th>
                            <th className="px-4 py-3">Responsibility</th>
                            <th className="px-4 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                          {filteredAssignments.map((a) => (
                            <tr key={a.id}>
                              <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{sessionLabel(a.academicSessionId)}</td>
                              <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{classLabel(a.classId)}</td>
                              <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{subjectLabel(a.subjectId)}</td>
                              <td className="px-4 py-3">
                                <Badge variant={a.responsibilityCategory === 'CLASS_TEACHER' ? 'success' : 'info'}>
                                  {a.responsibilityCategory}
                                </Badge>
                              </td>
                              <td className="px-4 py-3 text-right">
                                {canManage ? (
                                  <Button
                                    variant="destructive"
                                    size="sm"
                                    disabled={removingId === a.id}
                                    onClick={() => handleRemoveAssignment(a.id)}
                                  >
                                    {removingId === a.id ? 'Removing…' : 'Remove'}
                                  </Button>
                                ) : null}
                              </td>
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
                  onSaved={() => {
                    setReloadKey((k) => k + 1);
                    showToast({
                      variant: 'success',
                      title: 'Teacher updated',
                      message: 'Profile changes saved.',
                    });
                  }}
                />
              ) : null}

              {assignOpen ? (
                <AssignTeacherDialog
                  teacherId={teacher.id}
                  sessions={sessions.data}
                  classes={classes.data}
                  subjects={subjects.data}
                  onClose={() => setAssignOpen(false)}
                  onAssigned={() => {
                    setReloadKey((k) => k + 1);
                    showToast({
                      variant: 'success',
                      title: 'Assignment created',
                      message: 'Teacher assigned to class and subject.',
                    });
                  }}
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
      <div className={mono ? 'mt-1 break-all font-mono text-xs text-slate-700 dark:text-slate-300' : 'mt-1 text-slate-700 dark:text-slate-300'}>
        {value || '—'}
      </div>
    </div>
  );
}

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

function AssignTeacherDialog({ teacherId, sessions, classes, subjects, onClose, onAssigned }) {
  const activeSession = sessions.find((s) => s.isActive) || sessions[0] || null;
  const [academicSessionId, setAcademicSessionId] = useState(activeSession?.id || '');
  const [classId, setClassId] = useState(classes[0]?.id || '');
  const [subjectId, setSubjectId] = useState(subjects[0]?.id || '');
  const [responsibilityCategory, setResponsibilityCategory] = useState('REGULAR_TEACHER');
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      await submit('/api/v1/teacher-assignments', {
        teacherProfileId: teacherId,
        academicSessionId,
        classId,
        subjectId,
        responsibilityCategory,
      });
      onAssigned?.();
      onClose();
    } catch {
      /* inline error shown */
    }
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Assign Class & Subject"
      description="Grant REGULAR_TEACHER (period attendance/marks) or CLASS_TEACHER (daily attendance/class steward) access."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="as-session">Academic Session</Label>
            <Select id="as-session" value={academicSessionId} onChange={(e) => setAcademicSessionId(e.target.value)} required>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}{s.isActive ? ' (Active)' : ''}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="as-role">Responsibility Category</Label>
            <Select
              id="as-role"
              value={responsibilityCategory}
              onChange={(e) => setResponsibilityCategory(e.target.value)}
              required
            >
              <option value="REGULAR_TEACHER">REGULAR_TEACHER</option>
              <option value="CLASS_TEACHER">CLASS_TEACHER</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="as-class">Class</Label>
            <Select id="as-class" value={classId} onChange={(e) => setClassId(e.target.value)} required>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{c.section ? ` - ${c.section}` : ''}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="as-subject">Subject</Label>
            <Select id="as-subject" value={subjectId} onChange={(e) => setSubjectId(e.target.value)} required>
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.code} — {sub.name}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading || !academicSessionId || !classId || !subjectId}>
            {loading ? 'Assigning…' : 'Assign'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
