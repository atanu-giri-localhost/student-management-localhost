'use client';

import Link from 'next/link';
import { useRouter, useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { EntityFilesPanel } from '@/components/files/entity-files-panel';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { CloseIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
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
const FORM_FOOTER = 'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

export default function AdminTeacherDetailPage() {
  const params = useParams();
  const teacherId = params?.id;
  const router = useRouter();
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
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [deleteErr, setDeleteErr] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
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
        <div className="space-y-5 lg:space-y-6">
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
              <PageHeader
                showTitle
                title={
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <span>{teacher.fullName || '—'}</span>
                    <Badge variant={statusVariant(teacher.employmentStatus)}>{teacher.employmentStatus}</Badge>
                  </span>
                }
                pill={teacher.employeeCode ? `Code: ${teacher.employeeCode}` : undefined}
                actions={
                  <>
                    {canManage ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="max-sm:min-h-[44px]"
                        onClick={() => setEditOpen(true)}
                      >
                        Edit
                      </Button>
                    ) : null}
                    <Link
                      href="/admin/teachers"
                      aria-label="Close and go back"
                      className={buttonVariants({ variant: 'ghost', size: 'icon' })}
                    >
                      <CloseIcon className="h-4 w-4" />
                    </Link>
                  </>
                }
              />

              <Card>
                <CardContent className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  <Field label="Employee Code" value={teacher.employeeCode} mono />
                  <Field label="Qualification" value={teacher.qualification} />
                  <Field label="Specialization" value={teacher.specialization} />
                  <Field label="Joining Date" value={teacher.joiningDate} mono />
                  <Field
                    label="Login Account"
                    value={
                      linkedUser
                        ? `${linkedUser.phoneNormalized}${linkedUser.email ? ` · ${linkedUser.email}` : ''}`
                        : '—'
                    }
                  />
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
                <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-serif text-lg font-semibold text-navy">Class &amp; Subject Assignments</h2>
                    <CardDescription>Classes and subjects this teacher is responsible for.</CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={sessionFilter}
                      onChange={(e) => setSessionFilter(e.target.value)}
                      className="w-full sm:h-9 sm:w-44"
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
                        className="w-full shrink-0 max-sm:min-h-[44px] sm:w-auto"
                        disabled={sessions.data.length === 0 || classes.data.length === 0 || subjects.data.length === 0}
                        onClick={() => setAssignOpen(true)}
                      >
                        Assign Class &amp; Subject
                      </Button>
                    ) : null}
                  </div>
                </CardHeader>
                <CardContent className="p-0">
                  {filteredAssignments.length === 0 ? (
                    <div className="p-4">
                      <EmptyState
                        variant="plain"
                        title="No assignments"
                        description="Use Assign Class & Subject above to map this teacher to classes and subjects."
                      />
                    </div>
                  ) : (
                    <>
                      <div className="hidden lg:block">
                        <Table variant="plain">
                          <TableHeader>
                            <TableRow>
                              <TableHead>Session</TableHead>
                              <TableHead>Class</TableHead>
                              <TableHead>Subject</TableHead>
                              <TableHead>Responsibility</TableHead>
                              <TableHead className="text-right">Actions</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {filteredAssignments.map((a) => (
                              <TableRow key={a.id}>
                                <TableCell>{sessionLabel(a.academicSessionId)}</TableCell>
                                <TableCell>{classLabel(a.classId)}</TableCell>
                                <TableCell>{subjectLabel(a.subjectId)}</TableCell>
                                <TableCell className={a.responsibilityCategory === 'CLASS_TEACHER' ? 'font-medium text-fk-ink' : 'text-fk-muted'}>
                                  {a.responsibilityCategory}
                                </TableCell>
                                <TableCell className="text-right">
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
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>

                      <ul className="space-y-2.5 p-3.5 sm:p-4 lg:hidden">
                        {filteredAssignments.map((a) => (
                          <li
                            key={a.id}
                            className="space-y-2.5 rounded-xl border border-line bg-cream/40 px-3.5 py-3 transition-colors hover:border-navy/30 hover:bg-cream-2"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-navy">{classLabel(a.classId)}</p>
                                <p className="text-xs text-fk-ink">{subjectLabel(a.subjectId)}</p>
                                <p className="mt-0.5 text-xs text-fk-muted">{sessionLabel(a.academicSessionId)}</p>
                              </div>
                              <Badge variant={a.responsibilityCategory === 'CLASS_TEACHER' ? 'info' : 'default'}>
                                {a.responsibilityCategory}
                              </Badge>
                            </div>
                            {canManage ? (
                              <Button
                                variant="destructive"
                                size="sm"
                                className="w-full max-sm:min-h-[44px]"
                                disabled={removingId === a.id}
                                onClick={() => handleRemoveAssignment(a.id)}
                              >
                                {removingId === a.id ? 'Removing…' : 'Remove'}
                              </Button>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </CardContent>
              </Card>

              {canManage ? (
                <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-fk-danger">Delete teacher</p>
                    <p className="text-xs text-fk-muted">
                      Permanently remove this teacher and unassign all classes/subjects. This cannot be undone.
                    </p>
                  </div>
                  <Button
                    variant="destructive"
                    size="sm"
                    className="shrink-0 max-sm:min-h-[44px]"
                    onClick={() => {
                      setDeleteText('');
                      setDeleteErr('');
                      setDeleteOpen(true);
                    }}
                  >
                    Delete teacher
                  </Button>
                </div>
              ) : null}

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
                <QuickAssignDialog
                  teacher={teacher}
                  sessions={sessions.data}
                  classes={classes.data}
                  subjects={subjects.data}
                  onClose={() => setAssignOpen(false)}
                  onAssigned={({ created, skipped }) => {
                    setReloadKey((k) => k + 1);
                    showToast({
                      variant: 'success',
                      title: 'Assignments updated',
                      message: `${created} assignment(s) created${skipped ? `, ${skipped} already existed` : ''}.`,
                    });
                  }}
                />
              ) : null}

              {deleteOpen ? (
                <Dialog
                  open
                  onClose={() => {
                    if (!deleteBusy) setDeleteOpen(false);
                  }}
                  title={`Delete ${teacher.fullName} (teacher)`}
                  titleClassName="text-base"
                  description="This permanently removes the teacher and unlinks all assignments."
                >
                  <div className="space-y-4">
                    {deleteErr ? <ErrorBanner title="Delete failed" message={deleteErr} /> : null}
                    <p className="text-sm text-fk-muted">
                      Type <span className="font-mono font-semibold text-fk-ink">{teacher.fullName}</span> to confirm.
                    </p>
                    <div className="space-y-1.5">
                      <Label htmlFor="delete-teacher-detail-confirm">Confirmation</Label>
                      <Input
                        id="delete-teacher-detail-confirm"
                        value={deleteText}
                        onChange={(e) => setDeleteText(e.target.value)}
                        placeholder={teacher.fullName}
                        hasError={Boolean(deleteErr)}
                      />
                    </div>
                    <div className={FORM_FOOTER}>
                      <Button type="button" variant="outline" disabled={deleteBusy} onClick={() => setDeleteOpen(false)}>
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        disabled={deleteBusy || deleteText !== teacher.fullName}
                        onClick={async () => {
                          setDeleteBusy(true);
                          setDeleteErr('');
                          try {
                            await apiFetch(`/api/v1/teachers/${teacher.id}`, { method: 'DELETE' });
                            setDeleteOpen(false);
                            router.push('/admin/teachers');
                          } catch (err) {
                            setDeleteErr(err?.message || 'Unable to delete teacher.');
                          } finally {
                            setDeleteBusy(false);
                          }
                        }}
                      >
                        {deleteBusy ? 'Deleting…' : 'Delete teacher'}
                      </Button>
                    </div>
                  </div>
                </Dialog>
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
      <div className="text-xs font-semibold uppercase tracking-wider text-fk-muted ">{label}</div>
      <div className={mono ? 'mt-1 break-all font-mono text-xs text-fk-ink ' : 'mt-1 text-fk-ink '}>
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
    <Dialog open={open} onClose={onClose} title="Edit Teacher" titleClassName="text-base" description="Update the teacher's profile details.">
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not save changes" message={errorMsg} /> : null}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Teacher details</h3>
          <p className="text-xs text-fk-muted">Fields marked <span className="text-fk-danger">*</span> are required.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="et-code" required>Employee Code</Label>
              <Input id="et-code" value={form.employeeCode} onChange={(e) => set('employeeCode', e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="et-name" required>Full Name</Label>
              <Input id="et-name" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="et-qual">Qualification</Label>
              <Input id="et-qual" value={form.qualification} onChange={(e) => set('qualification', e.target.value)} placeholder="M.Sc. Mathematics" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="et-spec">Specialization</Label>
              <Input id="et-spec" value={form.specialization} onChange={(e) => set('specialization', e.target.value)} placeholder="Mathematics" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="et-join" required>Joining Date</Label>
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
        </section>
        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Saving…' : 'Save Changes'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function QuickAssignDialog({ teacher, sessions, classes, subjects, onClose, onAssigned }) {
  const activeSession = sessions.find((s) => s.isActive) || sessions[0] || null;
  const [academicSessionId, setAcademicSessionId] = useState(activeSession?.id || '');
  const [selectedClassIds, setSelectedClassIds] = useState(() =>
    classes[0]?.id ? [classes[0].id] : []
  );
  const [selectedSubjectIds, setSelectedSubjectIds] = useState(() =>
    subjects[0]?.id ? [subjects[0].id] : []
  );
  const [classSearch, setClassSearch] = useState('');
  const [subjectSearch, setSubjectSearch] = useState('');
  const [responsibilityCategory, setResponsibilityCategory] = useState('REGULAR_TEACHER');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const filteredClasses = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    if (!q) return classes;
    return classes.filter((c) =>
      `${c.name || ''} ${c.section || ''}`.toLowerCase().includes(q)
    );
  }, [classes, classSearch]);

  const filteredSubjects = useMemo(() => {
    const q = subjectSearch.trim().toLowerCase();
    if (!q) return subjects;
    return subjects.filter((sub) =>
      `${sub.code || ''} ${sub.name || ''}`.toLowerCase().includes(q)
    );
  }, [subjects, subjectSearch]);

  function toggleId(setter, id) {
    setter((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  function selectAllFiltered(setter, items) {
    const ids = items.map((item) => item.id);
    setter((prev) => Array.from(new Set([...prev, ...ids])));
  }

  function clearFiltered(setter, items) {
    const removeSet = new Set(items.map((item) => item.id));
    setter((prev) => prev.filter((id) => !removeSet.has(id)));
  }

  const totalPairs = selectedClassIds.length * selectedSubjectIds.length;

  async function handleSubmit(event) {
    event.preventDefault();
    if (!teacher?.id || totalPairs === 0) return;
    setLoading(true);
    setErrorMsg('');

    let created = 0;
    let skipped = 0;
    let firstError = '';

    for (const classId of selectedClassIds) {
      for (const subjectId of selectedSubjectIds) {
        try {
          await apiFetch('/api/v1/teacher-assignments', {
            method: 'POST',
            body: JSON.stringify({
              teacherProfileId: teacher.id,
              academicSessionId,
              classId,
              subjectId,
              responsibilityCategory,
            }),
          });
          created += 1;
        } catch (err) {
          if (err?.status === 409) {
            skipped += 1;
          } else if (!firstError) {
            firstError = err?.message || 'Unable to create one or more assignments.';
          }
        }
      }
    }

    setLoading(false);

    if (firstError) {
      if (created > 0) {
        onAssigned?.({ created, skipped });
      }
      setErrorMsg(
        created > 0
          ? `${firstError} (${created} created, ${skipped} already existed)`
          : firstError
      );
      return;
    }

    onAssigned?.({ created, skipped });
    onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="Assign Class & Subject"
      titleClassName="text-base"
      description={`Create session-scoped assignments for ${teacher.fullName}.`}
      className="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Assignment failed" message={errorMsg} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Session & responsibility</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="qa-session" required>Academic Session</Label>
              <Select id="qa-session" value={academicSessionId} onChange={(e) => setAcademicSessionId(e.target.value)} required>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}{s.isActive ? ' (Active)' : ''}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="qa-role">Responsibility</Label>
              <Select
                id="qa-role"
                value={responsibilityCategory}
                onChange={(e) => setResponsibilityCategory(e.target.value)}
                required
              >
                <option value="REGULAR_TEACHER">Regular Teacher</option>
                <option value="CLASS_TEACHER">Class Teacher</option>
              </Select>
            </div>
          </div>
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Classes & subjects</h3>
          <p className="text-xs text-fk-muted">Select one or more classes and subjects to create assignments.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 rounded-lg border border-fk-border p-3">
              <div className="flex items-center justify-between gap-2">
                <Label>Classes ({selectedClassIds.length}/{classes.length})</Label>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => selectAllFiltered(setSelectedClassIds, filteredClasses)}
                    className="font-medium text-fk-blue hover:underline"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => clearFiltered(setSelectedClassIds, filteredClasses)}
                    className="font-medium text-fk-muted hover:underline"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <Input
                value={classSearch}
                onChange={(e) => setClassSearch(e.target.value)}
                placeholder="Filter classes…"
                aria-label="Filter classes"
              />
              <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                {filteredClasses.length === 0 ? (
                  <p className="py-2 text-xs text-fk-muted">No matching classes.</p>
                ) : (
                  filteredClasses.map((c) => (
                    <label
                      key={c.id}
                      className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm text-fk-ink hover:bg-fk-canvas"
                    >
                      <input
                        type="checkbox"
                        checked={selectedClassIds.includes(c.id)}
                        onChange={() => toggleId(setSelectedClassIds, c.id)}
                        className="h-4 w-4 rounded border-fk-border text-fk-blue focus:ring-fk-blue"
                      />
                      <span>{c.name}{c.section ? ` - ${c.section}` : ''}</span>
                    </label>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-fk-border p-3">
              <div className="flex items-center justify-between gap-2">
                <Label>Subjects ({selectedSubjectIds.length}/{subjects.length})</Label>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => selectAllFiltered(setSelectedSubjectIds, filteredSubjects)}
                    className="font-medium text-fk-blue hover:underline"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => clearFiltered(setSelectedSubjectIds, filteredSubjects)}
                    className="font-medium text-fk-muted hover:underline"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <Input
                value={subjectSearch}
                onChange={(e) => setSubjectSearch(e.target.value)}
                placeholder="Filter subjects…"
                aria-label="Filter subjects"
              />
              <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                {filteredSubjects.length === 0 ? (
                  <p className="py-2 text-xs text-fk-muted">No matching subjects.</p>
                ) : (
                  filteredSubjects.map((sub) => (
                    <label
                      key={sub.id}
                      className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm text-fk-ink hover:bg-fk-canvas"
                    >
                      <input
                        type="checkbox"
                        checked={selectedSubjectIds.includes(sub.id)}
                        onChange={() => toggleId(setSelectedSubjectIds, sub.id)}
                        className="h-4 w-4 rounded border-fk-border text-fk-blue focus:ring-fk-blue"
                      />
                      <span>{sub.code} — {sub.name}</span>
                    </label>
                  ))
                )}
              </div>
            </div>
          </div>
          <p className="text-xs text-fk-muted">
            Selected: <span className="font-medium text-fk-ink">{selectedClassIds.length}</span> class(es) ×{' '}
            <span className="font-medium text-fk-ink">{selectedSubjectIds.length}</span> subject(s) ={' '}
            <span className="font-medium text-fk-ink">{totalPairs}</span> assignment(s). Existing duplicates are skipped.
          </p>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading || !academicSessionId || totalPairs === 0}>
            {loading ? 'Assigning…' : `Create ${totalPairs || ''} Assignment${totalPairs === 1 ? '' : 's'}`}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
