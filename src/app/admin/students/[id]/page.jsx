'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { EntityFilesPanel } from '@/components/files/entity-files-panel';
import { PageContainer } from '@/components/layout/PageContainer';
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const LIFECYCLE_STATUSES = ['ACTIVE', 'INACTIVE', 'ALUMNI', 'LEFT'];
const ENROLLMENT_STATUSES = ['ACTIVE', 'PROMOTED', 'REPEATED', 'TRANSFERRED', 'LEFT'];
const GENDERS = ['Male', 'Female', 'Other'];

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
  const sessions = useApiList(isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null);

  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [lifecycle, setLifecycle] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [customPassword, setCustomPassword] = useState('');
  const [passwordMsg, setPasswordMsg] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordErr, setPasswordErr] = useState('');
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [promoteTarget, setPromoteTarget] = useState(null);
  const [linkGuardianOpen, setLinkGuardianOpen] = useState(false);
  const [guardianActionError, setGuardianActionError] = useState('');
  const [guardianBusyId, setGuardianBusyId] = useState('');
  const [photoBroken, setPhotoBroken] = useState(false);
  const { submit, loading: saving, errorMsg: saveError } = useApiSubmit('POST');

  const load = useCallback(async () => {
    if (!studentId || !isAuthorized) return;
    setLoading(true);
    setLoadError('');
    try {
      const res = await apiFetch(`/api/v1/students/${studentId}`);
      setStudent(res?.data ?? null);
      setLifecycle(res?.data?.lifecycleStatus || '');
      setPhotoBroken(false);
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
        setPhotoBroken(false);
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

  async function handlePhotoUpdated(nextPhotoFileId) {
    if (!studentId) return;
    await apiFetch(`/api/v1/students/${studentId}`, {
      method: 'PATCH',
      body: { photoFileId: nextPhotoFileId },
    });
    setReloadKey((k) => k + 1);
  }

  async function handleUpdateGuardianLink(guardian, patch) {
    if (!studentId || !guardian?.parentProfileId) return;
    setGuardianActionError('');
    setGuardianBusyId(guardian.linkId);
    try {
      await apiFetch(`/api/v1/parents/${guardian.parentProfileId}/students/${studentId}`, {
        method: 'PATCH',
        body: patch,
      });
      setReloadKey((k) => k + 1);
    } catch (err) {
      setGuardianActionError(err?.message || 'Unable to update guardian link.');
    } finally {
      setGuardianBusyId('');
    }
  }

  async function handleUnlinkGuardian(guardian) {
    if (!studentId || !guardian?.parentProfileId) return;
    setGuardianActionError('');
    setGuardianBusyId(guardian.linkId);
    try {
      await apiFetch(`/api/v1/parents/${guardian.parentProfileId}/students/${studentId}`, {
        method: 'DELETE',
      });
      setReloadKey((k) => k + 1);
    } catch (err) {
      setGuardianActionError(err?.message || 'Unable to unlink guardian.');
    } finally {
      setGuardianBusyId('');
    }
  }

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

  const classLabel = (id) => {
    if (!id) return '—';
    const c = classes.data.find((x) => x.id === id);
    return c ? `${c.name}${c.section ? ` - ${c.section}` : ''}` : id;
  };
  const sessionLabel = (id) => {
    if (!id) return '—';
    const s = sessions.data.find((x) => x.id === id);
    return s ? `${s.name}${s.isActive ? ' (Active)' : ''}` : id;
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
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <SectionHeader
              title="Student Detail"
              description="Profile, R2 photos & documents, session enrollments, and guardians."
              className="mb-0 hidden flex-1 border-b-0 pb-0 sm:flex"
            />
            <div className="flex shrink-0 items-center gap-3">
              {student ? (
                <>
                  {student.userId ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setPasswordErr('');
                        setPasswordMsg('');
                        setCustomPassword('');
                        setPasswordOpen(true);
                      }}
                    >
                      Password
                    </Button>
                  ) : null}
                  <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>Edit</Button>
                </>
              ) : null}
              <Link href="/admin/students" className="text-sm font-medium text-fk-blue hover:underline ">
                ← Back
              </Link>
            </div>
          </div>

          {passwordOpen && student ? (
            <Dialog
              open
              onClose={() => setPasswordOpen(false)}
              title={`Student Password — ${student.fullName}`}
              description="Initial password is the student's Date of Birth (DDMMYYYY)."
            >
              <div className="space-y-4">
                {passwordErr ? <p className="text-sm text-fk-danger ">{passwordErr}</p> : null}
                {passwordMsg ? <p className="text-sm text-fk-green ">{passwordMsg}</p> : null}
                <div className="space-y-1.5">
                  <Label htmlFor="stu-new-pass">Set Custom Password</Label>
                  <Input
                    id="stu-new-pass"
                    type="password"
                    minLength={6}
                    value={customPassword}
                    onChange={(e) => setCustomPassword(e.target.value)}
                    placeholder="At least 6 characters"
                  />
                </div>
                <div className="flex flex-wrap justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setPasswordOpen(false)}>
                    Close
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={passwordBusy}
                    onClick={async () => {
                      setPasswordBusy(true);
                      setPasswordErr('');
                      setPasswordMsg('');
                      try {
                        await apiFetch(`/api/v1/students/${student.id}/password`, {
                          method: 'POST',
                          body: JSON.stringify({ resetToDob: true }),
                        });
                        setPasswordMsg('Password reset to DOB (DDMMYYYY).');
                      } catch (err) {
                        setPasswordErr(err?.message || 'Unable to reset password.');
                      } finally {
                        setPasswordBusy(false);
                      }
                    }}
                  >
                    Reset to DOB
                  </Button>
                  <Button
                    type="button"
                    disabled={passwordBusy || customPassword.length < 6}
                    onClick={async () => {
                      setPasswordBusy(true);
                      setPasswordErr('');
                      setPasswordMsg('');
                      try {
                        await apiFetch(`/api/v1/students/${student.id}/password`, {
                          method: 'POST',
                          body: JSON.stringify({ password: customPassword }),
                        });
                        setCustomPassword('');
                        setPasswordMsg('Custom password saved.');
                      } catch (err) {
                        setPasswordErr(err?.message || 'Unable to update password.');
                      } finally {
                        setPasswordBusy(false);
                      }
                    }}
                  >
                    {passwordBusy ? 'Saving…' : 'Save Password'}
                  </Button>
                </div>
              </div>
            </Dialog>
          ) : null}

          {loading ? (
            <LoadingSkeleton rows={6} />
          ) : loadError ? (
            <ErrorBanner title="Could not load student" message={loadError} onRetry={load} />
          ) : !student ? (
            <EmptyState title="Student not found" description="This student may have been removed or is outside your scope." />
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
                <StatCard title="Admission No" value={student.admissionNumber} subtitle="Permanent ID" />
                <StatCard title="Class" value={classLabel(activeEnrollment?.classId)} subtitle="Active enrollment" />
                <StatCard title="Status" value={student.lifecycleStatus} subtitle="Lifecycle" />
                <StatCard title="Enrollments" value={String(student.enrollments?.length || 0)} subtitle="All sessions" />
              </div>

              <div className="grid gap-3.5 sm:gap-6 lg:grid-cols-2 lg:items-start">
                <Card>
                  <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5 sm:py-4">
                    <div className="flex items-center gap-4">
                      {student.photoFileId && !photoBroken ? (
                        <img
                          src={`/api/v1/files/${student.photoFileId}`}
                          alt={`${student.fullName} profile`}
                          onError={() => setPhotoBroken(true)}
                          className="h-14 w-14 shrink-0 rounded-full border border-fk-border object-cover "
                        />
                      ) : null}
                      <div>
                        <CardTitle className="flex flex-wrap items-center gap-2">
                          {student.fullName}
                          <Badge variant={statusVariant(student.lifecycleStatus)}>{student.lifecycleStatus}</Badge>
                        </CardTitle>
                        <CardDescription>Permanent student profile.</CardDescription>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="grid gap-3 px-3.5 py-3 text-sm sm:grid-cols-2 sm:gap-4 sm:px-5 sm:py-4 lg:grid-cols-2">
                    <Field label="Date of Birth" value={student.dateOfBirth} />
                    <Field label="Gender" value={student.gender} />
                    <Field label="Blood Group" value={student.bloodGroup} />
                    <Field label="Contact Phone" value={student.contactPhone} mono />
                    <Field label="Admission Date" value={student.admissionDate} mono />
                    <Field label="Emergency Contact" value={student.emergencyContactName} sub={student.emergencyContactPhone} />
                    <Field label="Linked User ID" value={student.userId} mono />
                    <Field label="Photo File ID" value={student.photoFileId} mono />
                    <Field label="Residential Address" value={student.residentialAddress} className="sm:col-span-2 lg:col-span-2" />
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Lifecycle &amp; Archival</CardTitle>
                    <CardDescription>
                      Change lifecycle status (ACTIVE, INACTIVE, ALUMNI, LEFT) without deleting academic or finance history.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end lg:flex-wrap">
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
                    {saveError ? <p className="text-sm text-fk-danger ">{saveError}</p> : null}
                  </CardContent>
                </Card>
              </div>

              <EntityFilesPanel
                ownerEntityType="STUDENT"
                ownerEntityId={student.id}
                photoCategory="STUDENT_PHOTO"
                photoFileId={student.photoFileId}
                allowUpload
                allowDelete
                onPhotoUpdated={handlePhotoUpdated}
              />

              <Card>
                <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Enrollments</CardTitle>
                    <CardDescription>Session-scoped class enrollments and rollover history.</CardDescription>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => setEnrollOpen(true)}>
                    Enroll in Session
                  </Button>
                </CardHeader>
                <CardContent className="p-0">
                  {!student.enrollments || student.enrollments.length === 0 ? (
                    <div className="p-4">
                      <EmptyState variant="plain" title="No enrollments" description="Use Enroll in Session to place this student in a class." />
                    </div>
                  ) : (
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Academic Session</TableHead>
                          <TableHead>Class</TableHead>
                          <TableHead>Roll</TableHead>
                          <TableHead>Start</TableHead>
                          <TableHead>End</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {student.enrollments.map((e) => (
                          <TableRow key={e.id}>
                            <TableCell className="font-medium text-fk-ink ">
                              {sessionLabel(e.academicSessionId)}
                            </TableCell>
                            <TableCell>{classLabel(e.classId)}</TableCell>
                            <TableCell>{e.rollNumber || '—'}</TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted ">{e.startDate || '—'}</TableCell>
                            <TableCell className="font-mono text-xs text-fk-muted ">{e.endDate || '—'}</TableCell>
                            <TableCell>
                              <Badge variant={e.enrollmentStatus === 'ACTIVE' ? 'success' : 'default'}>
                                {e.enrollmentStatus}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right">
                              {e.enrollmentStatus === 'ACTIVE' ? (
                                <Button variant="outline" size="sm" onClick={() => setPromoteTarget(e)}>
                                  Promote / Repeat
                                </Button>
                              ) : (
                                <span className="text-xs text-fk-muted">Closed</span>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <CardTitle>Guardians</CardTitle>
                    <CardDescription>Link, verify, prioritize, or unlink parent/guardian relationships.</CardDescription>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => setLinkGuardianOpen(true)}>
                    Link Guardian
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3 p-0">
                  {guardianActionError ? (
                    <div className="px-4 pt-3">
                      <ErrorBanner title="Guardian update failed" message={guardianActionError} />
                    </div>
                  ) : null}
                  {!student.guardians || student.guardians.length === 0 ? (
                    <div className="p-4">
                      <EmptyState variant="plain" title="No guardians linked" description="Click Link Guardian to connect a parent profile." />
                    </div>
                  ) : (
                    <Table variant="plain">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Name</TableHead>
                          <TableHead>Phone</TableHead>
                          <TableHead>Relationship</TableHead>
                          <TableHead>Primary</TableHead>
                          <TableHead>Verification</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {student.guardians.map((g) => {
                          const busy = guardianBusyId === g.linkId;
                          const isVerified = g.verificationStatus === 'VERIFIED';
                          return (
                            <TableRow key={g.linkId}>
                              <TableCell className="font-medium text-fk-ink ">{g.fullName || '—'}</TableCell>
                              <TableCell className="font-mono text-xs text-fk-muted ">{g.phoneNormalized || '—'}</TableCell>
                              <TableCell>{g.relationshipType || '—'}</TableCell>
                              <TableCell className={g.isPrimary ? 'font-medium text-fk-ink ' : 'text-fk-muted '}>
                                {g.isPrimary ? 'Primary' : 'Secondary'}
                              </TableCell>
                              <TableCell>
                                <Badge variant={isVerified ? 'success' : 'warning'}>{g.verificationStatus}</Badge>
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="flex flex-wrap justify-end gap-1.5">
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={busy}
                                    onClick={() =>
                                      handleUpdateGuardianLink(g, {
                                        verificationStatus: isVerified ? 'PENDING' : 'VERIFIED',
                                      })
                                    }
                                  >
                                    {isVerified ? 'Set Pending' : 'Verify'}
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={busy}
                                    onClick={() =>
                                      handleUpdateGuardianLink(g, { isPrimary: !g.isPrimary })
                                    }
                                  >
                                    {g.isPrimary ? 'Unset Primary' : 'Make Primary'}
                                  </Button>
                                  <Button
                                    variant="destructive"
                                    size="sm"
                                    disabled={busy}
                                    onClick={() => handleUnlinkGuardian(g)}
                                  >
                                    Unlink
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>

              <StudentSessionHistoryCard
                studentId={student.id}
                enrollments={student.enrollments || []}
                sessionLabel={sessionLabel}
                classLabel={classLabel}
              />

              {editOpen ? (
                <EditStudentDialog
                  student={student}
                  open
                  onClose={() => setEditOpen(false)}
                  onSaved={() => setReloadKey((k) => k + 1)}
                />
              ) : null}

              {enrollOpen ? (
                <EnrollStudentDialog
                  studentId={student.id}
                  sessions={sessions.data}
                  classes={classes.data}
                  open
                  onClose={() => setEnrollOpen(false)}
                  onEnrolled={() => setReloadKey((k) => k + 1)}
                />
              ) : null}

              {promoteTarget ? (
                <PromoteEnrollmentDialog
                  enrollment={promoteTarget}
                  sessions={sessions.data}
                  classes={classes.data}
                  open
                  onClose={() => setPromoteTarget(null)}
                  onPromoted={() => setReloadKey((k) => k + 1)}
                />
              ) : null}

              {linkGuardianOpen ? (
                <LinkGuardianDialog
                  studentId={student.id}
                  open
                  onClose={() => setLinkGuardianOpen(false)}
                  onLinked={() => setReloadKey((k) => k + 1)}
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
      <div className="text-xs font-semibold uppercase tracking-wider text-fk-muted ">{label}</div>
      <div className={mono ? 'mt-1 break-all font-mono text-xs text-fk-ink ' : 'mt-1 text-fk-ink '}>
        {value || '—'}
        {sub ? <span className="block font-mono text-xs text-fk-muted ">{sub}</span> : null}
      </div>
    </div>
  );
}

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
        {errorMsg ? <p className="text-sm text-fk-danger ">{errorMsg}</p> : null}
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
              <label className="flex items-center gap-2 text-xs font-medium text-fk-muted ">
                <input
                  type="checkbox"
                  checked={form.unlinkUser}
                  onChange={(e) => set('unlinkUser', e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-fk-border text-fk-blue focus:ring-fk-blue"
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

function EnrollStudentDialog({ studentId, sessions, classes, open, onClose, onEnrolled }) {
  const defaultSessionId = sessions.find((s) => s.isActive)?.id || sessions[0]?.id || '';
  const [form, setForm] = useState({
    academicSessionId: defaultSessionId,
    classId: '',
    rollNumber: '',
    enrollmentStatus: 'ACTIVE',
    startDate: new Date().toISOString().slice(0, 10),
  });
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      await submit('/api/v1/enrollments', {
        studentId,
        academicSessionId: form.academicSessionId || defaultSessionId,
        classId: form.classId,
        rollNumber: form.rollNumber.trim() || null,
        enrollmentStatus: form.enrollmentStatus,
        startDate: form.startDate,
      });
      onEnrolled?.();
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Enroll in Session" description="Assign this student to a class for an academic session.">
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-fk-danger ">{errorMsg}</p> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="en-sess">Academic Session</Label>
            <Select
              id="en-sess"
              value={form.academicSessionId || defaultSessionId}
              onChange={(e) => set('academicSessionId', e.target.value)}
              required
            >
              <option value="">Select session…</option>
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}{s.isActive ? ' (Active)' : ''}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="en-cls">Class</Label>
            <Select id="en-cls" value={form.classId} onChange={(e) => set('classId', e.target.value)} required>
              <option value="">Select class…</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{c.section ? ` - ${c.section}` : ''}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="en-roll">Roll Number (optional)</Label>
            <Input id="en-roll" value={form.rollNumber} onChange={(e) => set('rollNumber', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="en-start">Start Date</Label>
            <Input id="en-start" type="date" value={form.startDate} onChange={(e) => set('startDate', e.target.value)} required />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="en-status">Enrollment Status</Label>
            <Select id="en-status" value={form.enrollmentStatus} onChange={(e) => set('enrollmentStatus', e.target.value)}>
              {ENROLLMENT_STATUSES.map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </Select>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Enrolling…' : 'Create Enrollment'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function PromoteEnrollmentDialog({ enrollment, sessions, classes, open, onClose, onPromoted }) {
  const [form, setForm] = useState(() => ({
    academicSessionId: sessions.find((s) => s.id !== enrollment.academicSessionId && s.isActive)?.id || '',
    classId: enrollment.classId || '',
    rollNumber: enrollment.rollNumber || '',
    startDate: new Date().toISOString().slice(0, 10),
    newStatus: 'PROMOTED',
  }));
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    try {
      await submit(`/api/v1/enrollments/${enrollment.id}/promote`, {
        academicSessionId: form.academicSessionId,
        classId: form.classId,
        rollNumber: form.rollNumber.trim() || null,
        startDate: form.startDate,
        newStatus: form.newStatus,
      });
      onPromoted?.();
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Promote / Repeat Rollover"
      description="Atomically closes the current active enrollment and opens an ACTIVE enrollment in the target session."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-fk-danger ">{errorMsg}</p> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="pr-outcome">Outcome on Current Enrollment</Label>
            <Select id="pr-outcome" value={form.newStatus} onChange={(e) => set('newStatus', e.target.value)}>
              <option value="PROMOTED">PROMOTED</option>
              <option value="REPEATED">REPEATED</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pr-sess">Target Academic Session</Label>
            <Select id="pr-sess" value={form.academicSessionId} onChange={(e) => set('academicSessionId', e.target.value)} required>
              <option value="">Select target session…</option>
              {sessions
                .filter((s) => s.id !== enrollment.academicSessionId)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}{s.isActive ? ' (Active)' : ''}
                  </option>
                ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pr-cls">Target Class</Label>
            <Select id="pr-cls" value={form.classId} onChange={(e) => set('classId', e.target.value)} required>
              <option value="">Select target class…</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{c.section ? ` - ${c.section}` : ''}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pr-roll">Target Roll Number</Label>
            <Input id="pr-roll" value={form.rollNumber} onChange={(e) => set('rollNumber', e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="pr-start">Effective Start Date</Label>
            <Input id="pr-start" type="date" value={form.startDate} onChange={(e) => set('startDate', e.target.value)} required />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading || !form.academicSessionId || !form.classId}>
            {loading ? 'Processing…' : 'Confirm Rollover'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function LinkGuardianDialog({ studentId, open, onClose, onLinked }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [parents, setParents] = useState([]);
  const [searching, setSearching] = useState(false);
  const [parentProfileId, setParentProfileId] = useState('');
  const [isPrimary, setIsPrimary] = useState(true);
  const [verificationStatus, setVerificationStatus] = useState('VERIFIED');
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 250);
    return () => clearTimeout(id);
  }, [searchTerm]);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    async function run() {
      setSearching(true);
      try {
        const qs = new URLSearchParams({ page: '1', pageSize: '25' });
        if (debouncedSearch) qs.set('search', debouncedSearch);
        const res = await apiFetch(`/api/v1/parents?${qs.toString()}`);
        if (!cancelled) {
          setParents(Array.isArray(res?.data) ? res.data : []);
        }
      } catch {
        if (!cancelled) setParents([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }
    run();
    return () => {
      cancelled = true;
    };
  }, [open, debouncedSearch]);

  async function handleSubmit(event) {
    event.preventDefault();
    if (!parentProfileId) return;
    try {
      await submit(`/api/v1/parents/${parentProfileId}/students`, {
        studentId,
        isPrimary,
        verificationStatus,
      });
      onLinked?.();
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Link Guardian" description="Search parent profiles and link one to this student.">
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-fk-danger ">{errorMsg}</p> : null}
        <div className="space-y-1.5">
          <Label htmlFor="lg-search">Search Parents (name or phone)</Label>
          <Input
            id="lg-search"
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Type name or phone…"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lg-parent">Parent Profile</Label>
          <Select id="lg-parent" value={parentProfileId} onChange={(e) => setParentProfileId(e.target.value)} required>
            <option value="">Select a parent…</option>
            {parents.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName} ({p.phoneNormalized}) — {p.relationshipType}
              </option>
            ))}
          </Select>
          {searching ? <p className="text-xs text-fk-muted">Searching parents…</p> : null}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="lg-ver">Verification Status</Label>
            <Select id="lg-ver" value={verificationStatus} onChange={(e) => setVerificationStatus(e.target.value)}>
              <option value="VERIFIED">VERIFIED</option>
              <option value="PENDING">PENDING</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lg-prim">Primary Contact</Label>
            <Select id="lg-prim" value={isPrimary ? '1' : '0'} onChange={(e) => setIsPrimary(e.target.value === '1')}>
              <option value="1">Yes</option>
              <option value="0">No</option>
            </Select>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading || !parentProfileId}>
            {loading ? 'Linking…' : 'Link Guardian'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function StudentSessionHistoryCard({ studentId, enrollments, sessionLabel, classLabel }) {
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [attendance, setAttendance] = useState([]);
  const [examResults, setExamResults] = useState([]);
  const [performance, setPerformance] = useState([]);

  const effectiveSessionId =
    selectedSessionId ||
    enrollments.find((e) => e.enrollmentStatus === 'ACTIVE')?.academicSessionId ||
    enrollments[0]?.academicSessionId ||
    '';

  useEffect(() => {
    if (!studentId || !effectiveSessionId) return;
    let cancelled = false;
    async function loadSessionHistory() {
      setLoadingHistory(true);
      setHistoryError('');
      try {
        const qs = `academicSessionId=${encodeURIComponent(effectiveSessionId)}`;
        const [attRes, resRes, perfRes] = await Promise.all([
          apiFetch(`/api/v1/attendance/students/${studentId}?${qs}&page=1&pageSize=100`),
          apiFetch(`/api/v1/performance/students/${studentId}/results?${qs}`),
          apiFetch(`/api/v1/performance/records?studentId=${encodeURIComponent(studentId)}&${qs}&page=1&pageSize=50`),
        ]);
        if (cancelled) return;
        setAttendance(Array.isArray(attRes?.data) ? attRes.data : []);
        const rawResults = resRes?.data?.results ?? resRes?.data;
        setExamResults(Array.isArray(rawResults) ? rawResults : []);
        setPerformance(Array.isArray(perfRes?.data) ? perfRes.data : []);
      } catch (err) {
        if (!cancelled) setHistoryError(err?.message || 'Unable to load session history.');
      } finally {
        if (!cancelled) setLoadingHistory(false);
      }
    }
    loadSessionHistory();
    return () => {
      cancelled = true;
    };
  }, [studentId, effectiveSessionId]);

  if (!enrollments || enrollments.length === 0) return null;

  const selectedEnrollment = enrollments.find((e) => e.academicSessionId === effectiveSessionId);
  const dailyAtt = attendance.filter((r) => r.registerType === 'DAILY' || !r.registerType);
  const presentCount = dailyAtt.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length;
  const attPct = dailyAtt.length > 0 ? `${Math.round((presentCount / dailyAtt.length) * 100)}%` : '—';

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Academic Session Records</CardTitle>
          <CardDescription>
            View stored attendance, exam results, and daily performance across current and previous academic sessions.
          </CardDescription>
        </div>
        <Select
          aria-label="Filter academic session records"
          value={effectiveSessionId}
          onChange={(e) => setSelectedSessionId(e.target.value)}
          className="h-9 w-full sm:w-64"
        >
          {enrollments.map((e) => (
            <option key={e.id} value={e.academicSessionId}>
              {sessionLabel(e.academicSessionId)} — {classLabel(e.classId)} ({e.enrollmentStatus})
            </option>
          ))}
        </Select>
      </CardHeader>
      <CardContent className="space-y-4">
        {historyError ? <ErrorBanner title="Session records error" message={historyError} /> : null}
        {loadingHistory ? (
          <LoadingSkeleton rows={3} />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard
                title="Class & Roll"
                value={selectedEnrollment ? `${classLabel(selectedEnrollment.classId)} (${selectedEnrollment.rollNumber || '—'})` : '—'}
                subtitle={selectedEnrollment?.enrollmentStatus || '—'}
              />
              <StatCard
                title="Daily Attendance"
                value={attPct}
                subtitle={`${presentCount} / ${dailyAtt.length} attended`}
              />
              <StatCard
                title="Examinations"
                value={examResults.length}
                subtitle="Recorded in session"
              />
              <StatCard
                title="Daily Evaluations"
                value={performance.length}
                subtitle="Performance notes"
              />
            </div>

            {examResults.length > 0 ? (
              <div className="w-full overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                <table className="w-full min-w-full border-collapse text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2.5">Examination</th>
                      <th className="px-3 py-2.5">Marks</th>
                      <th className="px-3 py-2.5">Percentage</th>
                      <th className="px-3 py-2.5">Grade</th>
                      <th className="px-3 py-2.5">Outcome</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                    {examResults.map((res, idx) => (
                      <tr key={res.examination?.id || idx}>
                        <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                          {res.examination?.name || 'Examination'}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {res.totalMarksObtained ?? 0} / {res.gradedMaxMarks ?? 0}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {res.percentage !== null && res.percentage !== undefined ? `${res.percentage}%` : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                          {res.grade?.gradeLabel || res.grade?.label || '—'}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant={res.overallPassed ? 'success' : res.incomplete ? 'warning' : 'danger'}>
                            {res.overallPassed ? 'PASS' : res.incomplete ? 'INCOMPLETE' : 'FAIL'}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No examination results recorded for this academic session.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
