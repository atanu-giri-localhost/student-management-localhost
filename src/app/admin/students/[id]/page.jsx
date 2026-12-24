'use client';

import Link from 'next/link';
import { useRouter, useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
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

const FORM_FOOTER = 'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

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
  const router = useRouter();
  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const canManage = hasAnyRole(sessionData, ['SUPER_ADMIN', 'COACHING_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';

  const classes = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const sessions = useApiList(isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null);

  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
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
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [deleteErr, setDeleteErr] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);

  const load = useCallback(async () => {
    if (!studentId || !isAuthorized) return;
    setLoading(true);
    setLoadError('');
    try {
      const res = await apiFetch(`/api/v1/students/${studentId}`);
      setStudent(res?.data ?? null);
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
        <div className="space-y-5 lg:space-y-6">
          <PageHeader
            showTitle
            title={
              student ? (
                <span className="inline-flex flex-wrap items-center gap-2">
                  <span>{student.fullName || ''}</span>
                  <Badge variant={statusVariant(student.lifecycleStatus)}>{student.lifecycleStatus}</Badge>
                </span>
              ) : (
                ''
              )
            }
            pill={student?.admissionNumber ? `Adm. No: ${student.admissionNumber}` : undefined}
            actions={
              <>
                {student ? (
                  <>
                    {student.userId ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="max-sm:min-h-[44px]"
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
                    <Button
                      variant="outline"
                      size="sm"
                      className="max-sm:min-h-[44px]"
                      onClick={() => setEditOpen(true)}
                    >
                      Edit
                    </Button>
                  </>
                ) : null}
                <Link
                  href="/admin/students"
                  aria-label="Close and go back"
                  className={buttonVariants({ variant: 'ghost', size: 'icon' })}
                >
                  <CloseIcon className="h-4 w-4" />
                </Link>
              </>
            }
          />

          {passwordOpen && student ? (
            <Dialog
              open
              onClose={() => setPasswordOpen(false)}
              title="Reset Password"
              titleClassName="text-base"
              description="Set a new password or reset to date of birth."
            >
              <div className="space-y-6">
                {passwordErr ? <ErrorBanner title="Password update failed" message={passwordErr} /> : null}
                {passwordMsg ? (
                  <div className="rounded-lg border border-fk-green bg-fk-green/10 px-3 py-2 text-sm text-fk-green">
                    {passwordMsg}
                  </div>
                ) : null}
                <section className="space-y-3">
                  <p className="text-xs text-fk-muted">
                    Leave blank to keep the current password, or enter at least 6 characters.
                  </p>
                  <div className="space-y-1.5">
                    <Label htmlFor="stu-new-pass">New Password</Label>
                    <Input
                      id="stu-new-pass"
                      type="password"
                      minLength={6}
                      value={customPassword}
                      onChange={(e) => setCustomPassword(e.target.value)}
                      placeholder="At least 6 characters"
                    />
                  </div>
                </section>
                <div className={FORM_FOOTER}>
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
                        setPasswordMsg('Password reset to date of birth (DDMMYYYY).');
                      } catch (err) {
                        setPasswordErr(err?.message || 'Unable to reset password.');
                      } finally {
                        setPasswordBusy(false);
                      }
                    }}
                  >
                    Reset to Date of Birth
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
              <Card>
                <CardContent className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
                  <Field label="Date of Birth" value={student.dateOfBirth} />
                  <Field label="Gender" value={student.gender} />
                  <Field label="Blood Group" value={student.bloodGroup} />
                  <Field label="Contact Phone" value={student.contactPhone} mono />
                  <Field label="Admission Date" value={student.admissionDate} mono />
                  <Field label="Emergency Contact" value={student.emergencyContactName} sub={student.emergencyContactPhone} />
                  <Field label="Residential Address" value={student.residentialAddress} className="sm:col-span-2 lg:col-span-3" />
                </CardContent>
              </Card>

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
                <CardHeader className="flex flex-col gap-2 pb-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-serif text-lg font-semibold text-navy">Enrollments</h2>
                    <CardDescription>Session-scoped class enrollments and rollover history.</CardDescription>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0 max-sm:min-h-[44px]"
                    onClick={() => setEnrollOpen(true)}
                  >
                    Enroll in Session
                  </Button>
                </CardHeader>
                <CardContent className="p-0">
                  {!student.enrollments || student.enrollments.length === 0 ? (
                    <div className="p-4">
                      <EmptyState
                        variant="plain"
                        title="No enrollments yet"
                        description="Use Enroll in Session above to assign this student to a class."
                      />
                    </div>
                  ) : (
                    <>
                      <div className="hidden lg:block">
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
                                <TableCell className="font-medium text-fk-ink">
                                  {sessionLabel(e.academicSessionId)}
                                </TableCell>
                                <TableCell>{classLabel(e.classId)}</TableCell>
                                <TableCell>{e.rollNumber || '—'}</TableCell>
                                <TableCell className="font-mono text-xs text-fk-muted">{e.startDate || '—'}</TableCell>
                                <TableCell className="font-mono text-xs text-fk-muted">{e.endDate || '—'}</TableCell>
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
                      </div>

                      <ul className="space-y-2.5 p-3.5 sm:p-4 lg:hidden">
                        {student.enrollments.map((e) => (
                          <li
                            key={e.id}
                            className="space-y-2.5 rounded-xl border border-line bg-cream/40 px-3.5 py-3 transition-colors hover:border-navy/30 hover:bg-cream-2"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-navy">{sessionLabel(e.academicSessionId)}</p>
                                <p className="text-xs text-fk-ink">
                                  {classLabel(e.classId)} · Roll: {e.rollNumber || '—'}
                                </p>
                              </div>
                              <Badge variant={e.enrollmentStatus === 'ACTIVE' ? 'success' : 'default'}>
                                {e.enrollmentStatus}
                              </Badge>
                            </div>
                            <p className="font-mono text-xs text-fk-muted">
                              {e.startDate || '—'} → {e.endDate || 'Present'}
                            </p>
                            {e.enrollmentStatus === 'ACTIVE' ? (
                              <Button
                                variant="outline"
                                size="sm"
                                className="w-full max-sm:min-h-[44px]"
                                onClick={() => setPromoteTarget(e)}
                              >
                                Promote / Repeat
                              </Button>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-col gap-2 pb-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-serif text-lg font-semibold text-navy">Guardians</h2>
                    <CardDescription>Link, verify, prioritize, or unlink parent/guardian relationships.</CardDescription>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0 max-sm:min-h-[44px]"
                    onClick={() => setLinkGuardianOpen(true)}
                  >
                    Link Guardian
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3 p-0">
                  {guardianActionError ? (
                    <div className="px-4 pt-3 sm:px-5">
                      <ErrorBanner title="Guardian update failed" message={guardianActionError} />
                    </div>
                  ) : null}
                  {!student.guardians || student.guardians.length === 0 ? (
                    <div className="p-4">
                      <EmptyState
                        variant="plain"
                        title="No guardian linked yet"
                        description="Use Link Guardian above to connect a parent or guardian."
                      />
                    </div>
                  ) : (
                    <>
                      <div className="hidden lg:block">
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
                                  <TableCell className="font-medium text-fk-ink">{g.fullName || '—'}</TableCell>
                                  <TableCell className="font-mono text-xs text-fk-muted">{g.phoneNormalized || '—'}</TableCell>
                                  <TableCell>{g.relationshipType || '—'}</TableCell>
                                  <TableCell className={g.isPrimary ? 'font-medium text-fk-ink' : 'text-fk-muted'}>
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
                      </div>

                      <ul className="space-y-2.5 p-3.5 sm:p-4 lg:hidden">
                        {student.guardians.map((g) => {
                          const busy = guardianBusyId === g.linkId;
                          const isVerified = g.verificationStatus === 'VERIFIED';
                          return (
                            <li
                              key={g.linkId}
                              className="space-y-2.5 rounded-xl border border-line bg-cream/40 px-3.5 py-3 transition-colors hover:border-navy/30 hover:bg-cream-2"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-navy">{g.fullName || '—'}</p>
                                  <p className="font-mono text-xs text-fk-muted">{g.phoneNormalized || '—'}</p>
                                  <p className="mt-0.5 text-xs text-fk-muted">
                                    {g.relationshipType || 'Guardian'} · {g.isPrimary ? 'Primary' : 'Secondary'}
                                  </p>
                                </div>
                                <Badge variant={isVerified ? 'success' : 'warning'}>{g.verificationStatus}</Badge>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="flex-1 max-sm:min-h-[44px]"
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
                                  className="flex-1 max-sm:min-h-[44px]"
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
                                  className="w-full max-sm:min-h-[44px]"
                                  disabled={busy}
                                  onClick={() => handleUnlinkGuardian(g)}
                                >
                                  Unlink
                                </Button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  )}
                </CardContent>
              </Card>

              <StudentSessionHistoryCard
                studentId={student.id}
                enrollments={student.enrollments || []}
                sessionLabel={sessionLabel}
                classLabel={classLabel}
              />

              {student.updatedAt ? (
                <p className="text-center text-xs text-fk-muted">
                  Last updated {new Date(student.updatedAt).toLocaleString()}
                  {student.updatedByLabel ? ` by ${student.updatedByLabel}` : ''}
                </p>
              ) : null}

              {canManage ? (
                <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-fk-danger">Delete student</p>
                    <p className="text-xs text-fk-muted">
                      Permanently remove this student and all linked records. This cannot be undone.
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
                    Delete student
                  </Button>
                </div>
              ) : null}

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

              {deleteOpen ? (
                <Dialog
                  open
                  onClose={() => {
                    if (!deleteBusy) setDeleteOpen(false);
                  }}
                  title={`Delete ${student.fullName} (student)`}
                  titleClassName="text-base"
                  description="This permanently removes the student and all linked records."
                >
                  <div className="space-y-4">
                    {deleteErr ? <ErrorBanner title="Delete failed" message={deleteErr} /> : null}
                    <p className="text-sm text-fk-muted">
                      Type <span className="font-mono font-semibold text-fk-ink">{student.fullName}</span> to confirm.
                    </p>
                    <div className="space-y-1.5">
                      <Label htmlFor="delete-confirm">Confirmation</Label>
                      <Input
                        id="delete-confirm"
                        value={deleteText}
                        onChange={(e) => setDeleteText(e.target.value)}
                        placeholder={student.fullName}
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
                        disabled={deleteBusy || deleteText !== student.fullName}
                        onClick={async () => {
                          setDeleteBusy(true);
                          setDeleteErr('');
                          try {
                            await apiFetch(`/api/v1/students/${student.id}`, { method: 'DELETE' });
                            setDeleteOpen(false);
                            router.push('/admin/students');
                          } catch (err) {
                            setDeleteErr(err?.message || 'Unable to delete student.');
                          } finally {
                            setDeleteBusy(false);
                          }
                        }}
                      >
                        {deleteBusy ? 'Deleting…' : 'Delete student'}
                      </Button>
                    </div>
                  </div>
                </Dialog>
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
      <div className={mono ? 'mt-1 break-all font-mono text-sm text-fk-ink ' : 'mt-1 text-sm text-fk-ink '}>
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
    lifecycleStatus: student?.lifecycleStatus || 'ACTIVE',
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
    if (form.gender) payload.gender = form.gender;
    if (form.lifecycleStatus) payload.lifecycleStatus = form.lifecycleStatus;
    if (form.emergencyContactName.trim()) payload.emergencyContactName = form.emergencyContactName.trim();
    if (form.emergencyContactPhone.trim()) payload.emergencyContactPhone = form.emergencyContactPhone.trim();
    try {
      await submit(`/api/v1/students/${student.id}`, payload);
      onSaved?.();
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Edit Student" description="Update student details." className="max-w-2xl sm:max-h-[92vh]">
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not save changes" message={errorMsg} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Student details</h3>
          <p className="text-xs text-fk-muted">Fields marked <span className="text-fk-danger">*</span> are required.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="e-fullName" required>Full Name</Label>
              <Input id="e-fullName" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="e-dob" required>Date of Birth</Label>
              <Input id="e-dob" type="date" value={form.dateOfBirth} onChange={(e) => set('dateOfBirth', e.target.value)} required disabled />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="e-gender" required>Gender</Label>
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
              <Label htmlFor="e-lifecycle">Lifecycle Status</Label>
              <Select id="e-lifecycle" value={form.lifecycleStatus} onChange={(e) => set('lifecycleStatus', e.target.value)}>
                {LIFECYCLE_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="e-phone">Contact Phone</Label>
              <Input id="e-phone" value={form.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} placeholder="10-digit mobile or +91…" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="e-ecname">Emergency Contact Name</Label>
              <Input id="e-ecname" value={form.emergencyContactName} onChange={(e) => set('emergencyContactName', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="e-ecphone">Emergency Contact Phone</Label>
              <Input id="e-ecphone" value={form.emergencyContactPhone} onChange={(e) => set('emergencyContactPhone', e.target.value)} placeholder="10-digit mobile or +91…" />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="e-address">Residential Address</Label>
              <Input id="e-address" value={form.residentialAddress} onChange={(e) => set('residentialAddress', e.target.value)} />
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
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not enroll student" message={errorMsg} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Class &amp; session</h3>
          <p className="text-xs text-fk-muted">
            Fields marked <span className="text-fk-danger">*</span> are required. The student signs in with Class + Roll Number.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="en-sess" required>Academic Session</Label>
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
              <Label htmlFor="en-cls" required>Class</Label>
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
              <Input id="en-roll" value={form.rollNumber} onChange={(e) => set('rollNumber', e.target.value)} placeholder="Auto or manual" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="en-start" required>Start Date</Label>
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
        </section>

        <div className={FORM_FOOTER}>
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
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not roll over enrollment" message={errorMsg} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">1. Outcome</h3>
          <p className="text-xs text-fk-muted">
            This closes the current active enrollment and opens a new one in the target session.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor="pr-outcome">Result on Current Enrollment</Label>
            <Select id="pr-outcome" value={form.newStatus} onChange={(e) => set('newStatus', e.target.value)}>
              <option value="PROMOTED">Promoted</option>
              <option value="REPEATED">Repeated</option>
            </Select>
          </div>
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">2. Target class &amp; session</h3>
          <p className="text-xs text-fk-muted">Fields marked <span className="text-fk-danger">*</span> are required.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pr-sess" required>Target Academic Session</Label>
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
              <Label htmlFor="pr-cls" required>Target Class</Label>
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
            <div className="space-y-1.5">
              <Label htmlFor="pr-start" required>Effective Start Date</Label>
              <Input id="pr-start" type="date" value={form.startDate} onChange={(e) => set('startDate', e.target.value)} required />
            </div>
          </div>
        </section>

        <div className={FORM_FOOTER}>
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
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not link guardian" message={errorMsg} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">1. Find the parent</h3>
          <p className="text-xs text-fk-muted">Search by name or phone, then pick the matching parent profile.</p>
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
            <Label htmlFor="lg-parent" required>Parent Profile</Label>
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
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">2. Link settings</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="lg-ver">Verification Status</Label>
              <Select id="lg-ver" value={verificationStatus} onChange={(e) => setVerificationStatus(e.target.value)}>
                <option value="VERIFIED">Verified</option>
                <option value="PENDING">Pending</option>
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
        </section>

        <div className={FORM_FOOTER}>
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
        const [attRes, resRes] = await Promise.all([
          apiFetch(`/api/v1/attendance/students/${studentId}?${qs}&page=1&pageSize=100`),
          apiFetch(`/api/v1/performance/students/${studentId}/results?${qs}`),
        ]);
        if (cancelled) return;
        setAttendance(Array.isArray(attRes?.data) ? attRes.data : []);
        const rawResults = resRes?.data?.results ?? resRes?.data;
        setExamResults(Array.isArray(rawResults) ? rawResults : []);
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

  const dailyAtt = attendance.filter((r) => r.registerType === 'DAILY' || !r.registerType);
  const presentCount = dailyAtt.filter((r) => r.status === 'PRESENT' || r.status === 'LATE').length;
  const attPctNum = dailyAtt.length > 0 ? Math.round((presentCount / dailyAtt.length) * 100) : 0;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-serif text-lg font-semibold text-navy">Academic Session Records</h2>
          <CardDescription>
            View stored attendance and exam results across current and previous academic sessions.
          </CardDescription>
        </div>
        <Select
          aria-label="Filter academic session records"
          value={effectiveSessionId}
          onChange={(e) => setSelectedSessionId(e.target.value)}
          className="w-full sm:h-9 sm:w-64"
        >
          {enrollments.map((e) => (
            <option key={e.id} value={e.academicSessionId}>
              {sessionLabel(e.academicSessionId)} — {classLabel(e.classId)} ({e.enrollmentStatus})
            </option>
          ))}
        </Select>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        {historyError ? <ErrorBanner title="Session records error" message={historyError} /> : null}
        {loadingHistory ? (
          <LoadingSkeleton rows={3} />
        ) : (
          <>
            {dailyAtt.length > 0 ? (
              <div>
                <div className="flex items-center justify-between text-xs text-fk-muted">
                  <span>Attendance</span>
                  <span className="tabular-nums">
                    {presentCount}/{dailyAtt.length} days ({attPctNum}%)
                  </span>
                </div>
                <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-cream-2">
                  <div className="h-full rounded-full bg-fk-green" style={{ width: `${attPctNum}%` }} />
                </div>
              </div>
            ) : null}

            {examResults.length > 0 ? (
              <>
                <div className="hidden lg:block">
                  <Table variant="plain">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Examination</TableHead>
                        <TableHead>Marks</TableHead>
                        <TableHead>Percentage</TableHead>
                        <TableHead>Grade</TableHead>
                        <TableHead>Outcome</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {examResults.map((res, idx) => (
                        <TableRow key={res.examination?.id || idx}>
                          <TableCell className="font-medium text-fk-ink">
                            {res.examination?.name || 'Examination'}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-fk-muted">
                            {res.totalMarksObtained ?? 0} / {res.gradedMaxMarks ?? 0}
                          </TableCell>
                          <TableCell className="font-mono text-xs text-fk-muted">
                            {res.percentage !== null && res.percentage !== undefined ? `${res.percentage}%` : '—'}
                          </TableCell>
                          <TableCell className="text-fk-ink">
                            {res.grade?.gradeLabel || res.grade?.label || '—'}
                          </TableCell>
                          <TableCell>
                            <Badge variant={res.overallPassed ? 'success' : res.incomplete ? 'warning' : 'danger'}>
                              {res.overallPassed ? 'PASS' : res.incomplete ? 'INCOMPLETE' : 'FAIL'}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                <ul className="space-y-2.5 lg:hidden">
                  {examResults.map((res, idx) => (
                    <li
                      key={res.examination?.id || idx}
                      className="rounded-xl border border-line bg-cream/40 px-3.5 py-3 transition-colors hover:border-navy/30 hover:bg-cream-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-semibold text-navy">
                          {res.examination?.name || 'Examination'}
                        </p>
                        <Badge variant={res.overallPassed ? 'success' : res.incomplete ? 'warning' : 'danger'}>
                          {res.overallPassed ? 'PASS' : res.incomplete ? 'INCOMPLETE' : 'FAIL'}
                        </Badge>
                      </div>
                      <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <dt className="text-fk-muted">Marks</dt>
                          <dd className="font-mono text-fk-ink">
                            {res.totalMarksObtained ?? 0}/{res.gradedMaxMarks ?? 0}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-fk-muted">Percent</dt>
                          <dd className="font-mono text-fk-ink">
                            {res.percentage !== null && res.percentage !== undefined ? `${res.percentage}%` : '—'}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-fk-muted">Grade</dt>
                          <dd className="text-fk-ink">{res.grade?.gradeLabel || res.grade?.label || '—'}</dd>
                        </div>
                      </dl>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-xs text-fk-muted">
                No examination results recorded for this academic session.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
