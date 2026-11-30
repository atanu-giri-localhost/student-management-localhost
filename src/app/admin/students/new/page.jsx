'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const TODAY = new Date().toISOString().slice(0, 10);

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
  admissionDate: TODAY,
  residentialAddress: '',
  lifecycleStatus: 'ACTIVE',
  withEnrollment: true,
  academicSessionId: '',
  classId: '',
  rollNumber: '',
  enrollmentStartDate: TODAY,
  withParent: false,
  linkExistingParentUser: false,
  parentFullName: '',
  parentPhone: '',
  parentRelationship: 'Father',
};

export default function AdminNewStudentPage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'admin' });
  const isAuthorized = hasAnyRole(sessionData, ['SUPER_ADMIN', 'COACHING_ADMIN']);
  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';

  const sessions = useApiList(isAuthorized ? '/api/v1/academic-sessions?pageSize=100' : null);
  const classes = useApiList(isAuthorized ? '/api/v1/classes?pageSize=100' : null);
  const activeSession = sessions.data.find((s) => s.isActive) || sessions.data[0] || null;

  const router = useRouter();
  const [form, setForm] = useState(EMPTY_FORM);
  const [validationMsg, setValidationMsg] = useState('');
  const [createdStudentId, setCreatedStudentId] = useState('');
  const { submit, loading: submitting, errorMsg: submitError } = useApiSubmit('POST');

  function set(field, value) {
    setValidationMsg('');
    setForm((f) => ({ ...f, [field]: value }));
  }

  const effectiveSessionId = form.academicSessionId || activeSession?.id || '';

  useEffect(() => {
    if (!isAuthorized || !form.withEnrollment || !effectiveSessionId || !form.classId) {
      return undefined;
    }
    let cancelled = false;
    apiFetch(
      `/api/v1/enrollments/next-roll?academicSessionId=${encodeURIComponent(
        effectiveSessionId
      )}&classId=${encodeURIComponent(form.classId)}`
    )
      .then((res) => {
        if (!cancelled && res?.data?.nextRollNumber) {
          setForm((f) => ({ ...f, rollNumber: res.data.nextRollNumber }));
        }
      })
      .catch(() => {
        /* manual roll number entry remains available */
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthorized, form.withEnrollment, effectiveSessionId, form.classId]);

  async function handleSubmit(event) {
    event.preventDefault();
    setValidationMsg('');

    if (form.withEnrollment) {
      if (!effectiveSessionId || !form.classId) {
        setValidationMsg('Select both an academic session and a class for initial enrollment.');
        return;
      }
    }

    try {
      let studentId = createdStudentId;

      if (!studentId) {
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
          ...(!studentLoginPhone ? { autoCreateLogin: true } : {}),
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

        studentId = studentRes.data.id;
        setCreatedStudentId(studentId);
      }

      if (form.withEnrollment) {
        await submit('/api/v1/enrollments', {
          studentId,
          academicSessionId: effectiveSessionId,
          classId: form.classId,
          rollNumber: form.rollNumber.trim() || null,
          enrollmentStatus: 'ACTIVE',
          startDate: form.enrollmentStartDate || form.admissionDate,
        });
      }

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
          studentId,
          isPrimary: true,
          verificationStatus: 'VERIFIED',
        });
      }

      router.push(`/admin/students/${studentId}`);
    } catch {
      /* error shown inline */
    }
  }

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

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="New Student"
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
          restrictedMessage="Student management is restricted to institute administrators."
        />
      ) : (
        <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <SectionHeader
              title="Register Student"
              description="Admit a new student with optional initial class enrollment and guardian linking."
              className="mb-0 hidden flex-1 border-b-0 pb-0 sm:flex"
            />
            <Link href="/admin/students" className="shrink-0 text-sm font-medium text-blue-600 hover:underline dark:text-blue-400">
              ← Back
            </Link>
          </div>

          <div>
            <Card>
            <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
              <CardTitle>Student Details</CardTitle>
              <CardDescription>Fields marked required must be completed. Upload photos/documents on the student detail page after saving.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-5">
                {validationMsg || submitError ? (
                  <ErrorBanner title="Registration warning" message={validationMsg || submitError} />
                ) : null}
                {createdStudentId ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200">
                    <span>Student record was created ({createdStudentId}). You can fix the remaining step or open the profile directly.</span>
                    <Link
                      href={`/admin/students/${createdStudentId}`}
                      className="font-semibold underline"
                    >
                      View Created Student →
                    </Link>
                  </div>
                ) : null}

                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        1. Class &amp; Auto Roll Number
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Select the class first. Roll number auto-fills as the next serial number in the class, and the initial login password is set to the student&apos;s Date of Birth (DDMMYYYY).
                      </p>
                    </div>
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={form.withEnrollment}
                        onChange={(e) => set('withEnrollment', e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                      />
                      Enroll on registration
                    </label>
                  </div>

                  {form.withEnrollment ? (
                    <div className="grid gap-4 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2 dark:border-slate-700 dark:bg-slate-900">
                      <div className="space-y-1.5">
                        <Label htmlFor="enr-session">Academic Session</Label>
                        <Select
                          id="enr-session"
                          value={effectiveSessionId}
                          onChange={(e) => set('academicSessionId', e.target.value)}
                          required
                        >
                          <option value="">Select session…</option>
                          {sessions.data.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}{s.isActive ? ' (Active)' : ''}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="enr-class">Class</Label>
                        <Select
                          id="enr-class"
                          value={form.classId}
                          onChange={(e) => set('classId', e.target.value)}
                          required
                        >
                          <option value="">Select class…</option>
                          {classes.data.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}{c.section ? ` - ${c.section}` : ''}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="enr-roll">Roll Number (Auto Serial)</Label>
                        <Input
                          id="enr-roll"
                          value={form.rollNumber}
                          onChange={(e) => set('rollNumber', e.target.value)}
                          placeholder="Select class to auto-fill…"
                          required
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="enr-start">Enrollment Start Date</Label>
                        <Input
                          id="enr-start"
                          type="date"
                          value={form.enrollmentStartDate}
                          onChange={(e) => set('enrollmentStartDate', e.target.value)}
                          required
                        />
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="adm">Admission Number</Label>
                    <Input id="adm" value={form.admissionNumber} onChange={(e) => set('admissionNumber', e.target.value)} required placeholder="ADM-2026-0001" disabled={Boolean(createdStudentId)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="fn">Full Name</Label>
                    <Input id="fn" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} required disabled={Boolean(createdStudentId)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dob">Date of Birth</Label>
                    <Input id="dob" type="date" value={form.dateOfBirth} onChange={(e) => set('dateOfBirth', e.target.value)} required disabled={Boolean(createdStudentId)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="gen">Gender</Label>
                    <Select id="gen" value={form.gender} onChange={(e) => set('gender', e.target.value)} disabled={Boolean(createdStudentId)}>
                      <option>Male</option>
                      <option>Female</option>
                      <option>Other</option>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="bg">Blood Group</Label>
                    <Input id="bg" value={form.bloodGroup} onChange={(e) => set('bloodGroup', e.target.value)} placeholder="O+" disabled={Boolean(createdStudentId)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="cp">Contact Phone</Label>
                    <Input id="cp" value={form.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} placeholder="+91…" disabled={Boolean(createdStudentId)} />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="slogin">Student Login Phone (optional)</Label>
                    <Input
                      id="slogin"
                      value={form.studentLoginPhone}
                      onChange={(e) => set('studentLoginPhone', e.target.value)}
                      placeholder="+91… (links Student portal login)"
                      disabled={Boolean(createdStudentId)}
                    />
                    {form.studentLoginPhone.trim() && isSuperAdmin && !createdStudentId ? (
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
                    <Input id="ecn" value={form.emergencyContactName} onChange={(e) => set('emergencyContactName', e.target.value)} required disabled={Boolean(createdStudentId)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ecp">Emergency Contact Phone</Label>
                    <Input id="ecp" value={form.emergencyContactPhone} onChange={(e) => set('emergencyContactPhone', e.target.value)} required placeholder="+91…" disabled={Boolean(createdStudentId)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ad">Admission Date</Label>
                    <Input id="ad" type="date" value={form.admissionDate} onChange={(e) => set('admissionDate', e.target.value)} required disabled={Boolean(createdStudentId)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ls">Lifecycle Status</Label>
                    <Select id="ls" value={form.lifecycleStatus} onChange={(e) => set('lifecycleStatus', e.target.value)} disabled={Boolean(createdStudentId)}>
                      <option>ACTIVE</option>
                      <option>INACTIVE</option>
                      <option>ALUMNI</option>
                      <option>LEFT</option>
                    </Select>
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="ra">Residential Address</Label>
                    <Input id="ra" value={form.residentialAddress} onChange={(e) => set('residentialAddress', e.target.value)} disabled={Boolean(createdStudentId)} />
                  </div>
                </div>

                <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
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
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <Link href="/admin/students" className={buttonVariants({ variant: 'outline' })}>Cancel</Link>
                  <Button type="submit" disabled={submitting}>
                    {submitting ? 'Registering…' : createdStudentId ? 'Retry Remaining Steps' : 'Register Student'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
          </div>
        </div>
      )}
    </PortalShell>
  );
}
