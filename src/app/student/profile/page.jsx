'use client';

import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { useStudentSessions } from '@/components/student/student-session-selector';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { resetClientSessionCache, useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { getSessionDisplayName, hasAnyRole } from '@/lib/portals';

export default function StudentProfilePage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'student' });
  const [profile, setProfile] = useState(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');

  const isAuthorized = hasAnyRole(sessionData, ['STUDENT']);
  const mustChangePassword = Boolean(sessionData?.user?.mustChangePassword);
  const studentId = sessionData?.profiles?.studentId || null;
  const { enrollments } = useStudentSessions(
    studentId,
    Boolean(sessionData && isAuthorized && !mustChangePassword)
  );

  useEffect(() => {
    if (!sessionData || !isAuthorized || !studentId || mustChangePassword) return;

    let cancelled = false;
    async function loadProfile() {
      setDataLoading(true);
      setDataError('');
      try {
        const res = await apiFetch(`/api/v1/students/${studentId}`);
        if (!cancelled) {
          setProfile(res?.data ?? null);
        }
      } catch (err) {
        if (!cancelled) {
          setDataError(err?.message || 'Unable to load student profile.');
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }

    loadProfile();
    return () => {
      cancelled = true;
    };
  }, [sessionData, isAuthorized, studentId, mustChangePassword]);

  if (loading) {
    return (
      <PageContainer size="wide" padding="default">
        <LoadingSkeleton rows={4} />
      </PageContainer>
    );
  }

  if (errorMsg || !sessionData) {
    return (
      <PageContainer size="wide" padding="default">
        <ErrorBanner
          title="Session check failed"
          message={errorMsg || 'Please sign in again.'}
          onRetry={handleRetry}
        />
      </PageContainer>
    );
  }

  if (!isAuthorized) {
    return (
      <PortalShell
        roleName="STUDENT"
        roleLabel="Student"
        pageTitle="Student Profile"
        activePath="/student/profile"
        userLabel={getSessionDisplayName(sessionData)}
        onLogout={handleLogout}
        assignedRoles={sessionData.assignedRoles}
        activeRole={sessionData.activeRole}
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <PortalRoleGuard
          sessionData={sessionData}
          allowedRoles={['STUDENT']}
          targetPortalKey="student"
          targetPortalLabel="Student"
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Student privileges are required to view this page."
        />
      </PortalShell>
    );
  }

  return (
    <PortalShell
      roleName="STUDENT"
      roleLabel="Student"
      pageTitle="Student Profile"
      activePath="/student/profile"
      userLabel={getSessionDisplayName(sessionData)}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
        {mustChangePassword ? (
          <div
            role="alert"
            className="rounded-xl border border-fk-gold bg-fk-gold/15 px-4 py-3 text-sm font-medium text-gold-text"
          >
            First-time or reset sign-in: please set a new password (8 to 15 characters, not your date of birth) to unlock your student portal.
          </div>
        ) : null}

        {!mustChangePassword && dataError ? (
          <ErrorBanner title="Profile unavailable" message={dataError} />
        ) : null}

        {mustChangePassword ? (
          <StudentChangePasswordCard
            mustChangePassword
            pwForm={pwForm}
            setPwForm={setPwForm}
            pwSaving={pwSaving}
            setPwSaving={setPwSaving}
            pwError={pwError}
            setPwError={setPwError}
            pwSuccess={pwSuccess}
            setPwSuccess={setPwSuccess}
          />
        ) : !studentId ? (
          <EmptyState
            title="No student profile linked"
            description="Contact administration to link your user account to a student record."
          />
        ) : dataLoading ? (
          <LoadingSkeleton rows={4} />
        ) : !profile ? (
          <EmptyState
            title="Profile not found"
            description="No student record details were returned."
          />
        ) : (
          <div className="space-y-3.5 sm:space-y-6 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
            <Card className="p-3.5 sm:p-5 lg:p-6">
              <div className="flex items-center gap-3 sm:gap-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-fk-blue bg-fk-blue/10 text-sm font-semibold text-fk-blue-hover    sm:h-12 sm:w-12 sm:text-base">
                  {(profile.fullName || 'S')
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((part) => part[0]?.toUpperCase() || '')
                    .join('') || 'S'}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate text-base font-semibold text-fk-ink  sm:text-lg">
                      {profile.fullName || '—'}
                    </h2>
                    <Badge
                      variant={
                        !profile.lifecycleStatus || profile.lifecycleStatus === 'ACTIVE'
                          ? 'success'
                          : 'warning'
                      }
                    >
                      {profile.lifecycleStatus || 'ACTIVE'}
                    </Badge>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-fk-muted  sm:text-sm">
                    <span>Admission: {profile.admissionNumber || '—'}</span>
                    <span>{sessionData.user.phoneNormalized}</span>
                  </div>
                </div>
              </div>
            </Card>

            <Card>
              <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                <CardTitle>Academic & Personal Details</CardTitle>
                <CardDescription className="hidden sm:block">
                  Your enrolled academic and personal details.
                </CardDescription>
              </CardHeader>
              <CardContent className="px-3.5 py-3 sm:px-5 sm:py-4">
                <dl className="divide-y divide-fk-border text-sm  sm:grid sm:grid-cols-2 sm:gap-4 lg:gap-5 sm:divide-y-0">
                  <div className="flex items-center justify-between gap-3 py-2 sm:block sm:py-0">
                    <dt className="text-fk-muted ">DOB</dt>
                    <dd className="text-right font-medium text-fk-ink  sm:mt-0.5 sm:text-left">
                      {profile.dateOfBirth || '—'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2 sm:block sm:py-0">
                    <dt className="text-fk-muted ">Gender</dt>
                    <dd className="text-right font-medium text-fk-ink  sm:mt-0.5 sm:text-left">
                      {profile.gender || '—'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2 sm:block sm:py-0">
                    <dt className="text-fk-muted ">Admission Date</dt>
                    <dd className="text-right font-medium text-fk-ink  sm:mt-0.5 sm:text-left">
                      {profile.admissionDate || '—'}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-3 py-2 sm:block sm:py-0">
                    <dt className="shrink-0 text-fk-muted ">Address</dt>
                    <dd className="break-words text-right font-medium text-fk-ink  sm:mt-0.5 sm:text-left">
                      {profile.residentialAddress || '—'}
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </Card>
            <Card className="lg:col-span-2">
              <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
                <CardTitle>Academic &amp; Enrollment History</CardTitle>
                <CardDescription className="hidden sm:block">
                  Your current and previous academic session enrollments, classes, and roll numbers.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {enrollments.length === 0 ? (
                  <div className="px-3.5 py-4 text-xs text-fk-muted">
                    No enrollment history found.
                  </div>
                ) : (
                  <div className="w-full overflow-x-auto">
                    <table className="w-full min-w-full border-collapse text-left text-sm">
                      <thead className="border-b border-fk-border bg-fk-surface text-xs font-semibold text-fk-muted">
                        <tr>
                          <th className="px-4 py-2.5">Academic Session</th>
                          <th className="px-4 py-2.5">Class</th>
                          <th className="px-4 py-2.5">Roll Number</th>
                          <th className="px-4 py-2.5">Status</th>
                          <th className="px-4 py-2.5">Dates</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-fk-border">
                        {enrollments.map((e) => (
                          <tr key={e.id}>
                            <td className="px-4 py-2.5 font-medium text-fk-ink">
                              {e.sessionName}
                            </td>
                            <td className="px-4 py-2.5 text-fk-ink">
                              {e.classLabel}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-xs text-fk-ink">
                              {e.rollNumber || '—'}
                            </td>
                            <td className="px-4 py-2.5">
                              <Badge variant={e.enrollmentStatus === 'ACTIVE' ? 'success' : 'default'}>
                                {e.enrollmentStatus}
                              </Badge>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-xs text-fk-muted">
                              {e.startDate || '—'} → {e.endDate || 'Present'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            <StudentChangePasswordCard
              mustChangePassword={mustChangePassword}
              pwForm={pwForm}
              setPwForm={setPwForm}
              pwSaving={pwSaving}
              setPwSaving={setPwSaving}
              pwError={pwError}
              setPwError={setPwError}
              pwSuccess={pwSuccess}
              setPwSuccess={setPwSuccess}
            />
          </div>
        )}
      </div>
    </PortalShell>
  );
}

function StudentChangePasswordCard({
  mustChangePassword = false,
  pwForm,
  setPwForm,
  pwSaving,
  setPwSaving,
  pwError,
  setPwError,
  pwSuccess,
  setPwSuccess,
}) {
  async function handleSubmit(event) {
    event.preventDefault();
    setPwError('');
    setPwSuccess('');

    if (pwForm.newPassword.length < 8 || pwForm.newPassword.length > 15) {
      setPwError('New password must be 8 to 15 characters.');
      return;
    }
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setPwError('New password and confirmation do not match.');
      return;
    }

    setPwSaving(true);
    try {
      await apiFetch('/api/v1/auth/student/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: pwForm.currentPassword,
          newPassword: pwForm.newPassword,
        }),
      });
      resetClientSessionCache();
      if (mustChangePassword) {
        window.location.replace('/student/dashboard');
        return;
      }
      setPwSuccess('Your password has been updated.');
      setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err) {
      setPwError(err?.message || 'Unable to change password.');
    } finally {
      setPwSaving(false);
    }
  }

  return (
    <Card className="lg:col-span-2">
      <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
        <CardTitle>Change Login Password</CardTitle>
        <CardDescription className="hidden sm:block">
          Update your password (8 to 15 characters). Your roll number and class remain the same.
        </CardDescription>
      </CardHeader>
      <CardContent className="px-3.5 py-3 sm:px-5 sm:py-4">
        <form onSubmit={handleSubmit} className="space-y-3">
          {pwError ? <ErrorBanner title="Password update failed" message={pwError} /> : null}
          {pwSuccess ? (
            <div className="rounded-lg border border-fk-green/30 bg-fk-green/10 px-3.5 py-2.5 text-sm text-fk-green">
              {pwSuccess}
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="st-cur-pw">Current Password</Label>
              <Input
                id="st-cur-pw"
                type="password"
                value={pwForm.currentPassword}
                onChange={(e) => setPwForm((f) => ({ ...f, currentPassword: e.target.value }))}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="st-new-pw">New Password (8–15 chars)</Label>
              <Input
                id="st-new-pw"
                type="password"
                minLength={8}
                maxLength={15}
                value={pwForm.newPassword}
                onChange={(e) => setPwForm((f) => ({ ...f, newPassword: e.target.value }))}
                aria-describedby="st-new-pw-help"
                required
              />
              <p id="st-new-pw-help" className="text-xs text-fk-muted">
                8 to 15 characters. Cannot match your date of birth.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="st-cfm-pw">Confirm New Password</Label>
              <Input
                id="st-cfm-pw"
                type="password"
                minLength={8}
                maxLength={15}
                value={pwForm.confirmPassword}
                onChange={(e) => setPwForm((f) => ({ ...f, confirmPassword: e.target.value }))}
                required
              />
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={pwSaving}>
              {pwSaving ? 'Updating…' : 'Update Password'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
