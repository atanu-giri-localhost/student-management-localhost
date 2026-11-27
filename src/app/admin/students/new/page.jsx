'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useSession } from '@/lib/auth/use-session';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { hasAnyRole } from '@/lib/portals';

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

  const router = useRouter();
  const [form, setForm] = useState(EMPTY_FORM);
  const { submit, loading: submitting, errorMsg: submitError } = useApiSubmit('POST');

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

      router.push(`/admin/students/${studentRes.data.id}`);
    } catch {
      /* error shown inline */
    }
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-3xl px-4 sm:px-6 py-6">
        <LoadingSkeleton rows={4} />
      </main>
    );
  }

  if (errorMsg || !sessionData) {
    return (
      <main className="mx-auto max-w-3xl px-4 sm:px-6 py-6">
        <ErrorBanner title="Session check failed" message={errorMsg || 'Please sign in again.'} onRetry={handleRetry} />
      </main>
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
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-3">
            <SectionHeader title="Register Student" description="Admit a new student. Optionally link portal logins for the student or parent." />
            <Link href="/admin/students" className="shrink-0 text-sm font-medium text-blue-600 hover:underline dark:text-blue-400">
              ← Back
            </Link>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Student Details</CardTitle>
              <CardDescription>Fields marked required must be completed.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-4">
                {submitError ? <p className="text-sm text-rose-600 dark:text-rose-400">{submitError}</p> : null}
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
                  <Link href="/admin/students" className={buttonVariants({ variant: 'outline' })}>Cancel</Link>
                  <Button type="submit" disabled={submitting}>{submitting ? 'Registering…' : 'Register Student'}</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </PortalShell>
  );
}