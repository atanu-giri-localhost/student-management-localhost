'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { CloseIcon } from '@/components/ui/icons';
import { useToast } from '@/components/ui/toast';
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';
import { normalizePhoneToE164 } from '@/lib/validation/common';

const TODAY = new Date().toISOString().slice(0, 10);

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Other'];

const EMPTY_FORM = {
  admissionNumber: '',
  fullName: '',
  dateOfBirth: '',
  gender: 'Male',
  bloodGroup: '',
  contactPhone: '',
  emergencyContactName: '',
  emergencyContactPhone: '',
  admissionDate: TODAY,
  residentialAddress: '',
  lifecycleStatus: 'ACTIVE',
  academicSessionId: '',
  classId: '',
  rollNumber: '',
  enrollmentStartDate: TODAY,
  parentFullName: '',
  parentPhone: '',
  parentEmail: '',
  parentRelationship: 'Father',
};

const FIELD_ALIAS = {
  startDate: 'enrollmentStartDate',
  phoneNormalized: 'parentPhone',
};

function suggestAdmissionNumber() {
  const year = new Date().getFullYear();
  const suffix = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0');
  return `ADM-${year}-${suffix}`;
}

function FieldError({ message }) {
  if (!message) return null;
  return <p className="text-xs font-medium text-fk-danger">{message}</p>;
}

function stripIndianCountryCode(raw) {
  const cleaned = (raw || '').trim();
  if (!cleaned) return '';
  const compact = cleaned.replace(/[\s\-()]/g, '');
  const match = compact.match(/^\+91([6-9]\d{9})$/);
  if (match) return match[1];
  return cleaned.slice(0, 20);
}

function AdminNewStudentContent() {
  const searchParams = useSearchParams();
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
  const { showToast } = useToast();
  const [form, setForm] = useState(() => ({
    ...EMPTY_FORM,
    admissionNumber: suggestAdmissionNumber(),
    fullName: (searchParams.get('fullName') || '').trim().slice(0, 120),
    contactPhone: stripIndianCountryCode(searchParams.get('contactPhone')),
    parentFullName: (searchParams.get('parentFullName') || '').trim().slice(0, 120),
    parentPhone: stripIndianCountryCode(searchParams.get('parentPhone')),
  }));
  const [validationMsg, setValidationMsg] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [createdStudentId, setCreatedStudentId] = useState('');
  const [parentMatchNote, setParentMatchNote] = useState('');
  const [parentChecking, setParentChecking] = useState(false);
  const { submit, loading: submitting, errorMsg: submitError } = useApiSubmit('POST');

  function norm(value) {
    return (value || '').trim().toLowerCase();
  }

  async function findExistingParent({ phone, email }) {
    if (phone) {
      try {
        const res = await apiFetch(`/api/v1/parents?search=${encodeURIComponent(phone)}&pageSize=100`);
        const rows = Array.isArray(res?.data) ? res.data : [];
        const byPhone = rows.find((p) => p.phoneNormalized === phone);
        if (byPhone) return byPhone;
      } catch {
        /* fall through to email */
      }
    }
    if (email) {
      try {
        const res = await apiFetch(`/api/v1/parents?search=${encodeURIComponent(email)}&pageSize=100`);
        const rows = Array.isArray(res?.data) ? res.data : [];
        const byEmail = rows.find((p) => norm(p.email) === norm(email));
        if (byEmail) return byEmail;
      } catch {
        /* ignore */
      }
    }
    return null;
  }

  async function handleParentPhoneBlur() {
    setParentMatchNote('');
    const raw = form.parentPhone.trim();
    if (!raw) return;
    let phone;
    try {
      phone = normalizePhoneToE164(raw);
    } catch {
      return;
    }
    setParentChecking(true);
    const existing = await findExistingParent({ phone, email: form.parentEmail.trim() || null });
    setParentChecking(false);
    if (!existing) return;
    if (norm(form.parentFullName) && norm(existing.fullName) !== norm(form.parentFullName)) {
      setFieldErrors((prev) => ({
        ...prev,
        parentPhone: 'This number belongs to a different parent. Use another number.',
      }));
      return;
    }
    setParentMatchNote('Using existing parent account');
  }

  function set(field, value) {
    setValidationMsg('');
    setFieldErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
    if (field === 'parentPhone' || field === 'parentEmail' || field === 'parentFullName') {
      setParentMatchNote('');
    }
    setForm((f) => ({ ...f, [field]: value }));
  }

  const effectiveSessionId = form.academicSessionId || activeSession?.id || '';

  useEffect(() => {
    if (!isAuthorized || !effectiveSessionId || !form.classId) {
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
  }, [isAuthorized, effectiveSessionId, form.classId]);

  async function handleSubmit(event) {
    event.preventDefault();
    const addAnother = event.nativeEvent?.submitter?.value === 'add-another';
    setValidationMsg('');
    setFieldErrors({});

    if (!effectiveSessionId || !form.classId) {
      setValidationMsg('Select an academic session and a class.');
      return;
    }

    if (!form.parentFullName.trim() || !form.parentPhone.trim()) {
      setValidationMsg('Enter the parent or guardian name and phone number.');
      return;
    }

    try {
      let studentId = createdStudentId;

      if (!studentId) {
        const studentRes = await submit('/api/v1/students', {
          autoCreateLogin: true,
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

      await submit('/api/v1/enrollments', {
        studentId,
        academicSessionId: effectiveSessionId,
        classId: form.classId,
        rollNumber: form.rollNumber.trim() || null,
        enrollmentStatus: 'ACTIVE',
        startDate: form.enrollmentStartDate || form.admissionDate,
      });

      const parentName = form.parentFullName.trim();
      let parentPhone;
      try {
        parentPhone = normalizePhoneToE164(form.parentPhone.trim());
      } catch {
        setFieldErrors({ parentPhone: 'Enter a valid phone number.' });
        return;
      }
      const parentEmail = form.parentEmail.trim() || null;

      const existingParent = await findExistingParent({ phone: parentPhone, email: parentEmail });

      const baseParentPayload = {
        fullName: parentName,
        phoneNormalized: parentPhone,
        email: parentEmail,
        relationshipType: form.parentRelationship,
      };

      let parentRes;
      if (existingParent) {
        if (norm(existingParent.fullName) !== norm(parentName)) {
          setFieldErrors({ parentPhone: 'This number belongs to a different parent. Use another number.' });
          return;
        }
        setParentMatchNote('Using existing parent account');
        parentRes = existingParent;
      } else if (!isSuperAdmin) {
        parentRes = await submit('/api/v1/parents', baseParentPayload);
      } else {
        let parentUserId = null;
        try {
          const userRes = await submit('/api/v1/users', {
            phone: parentPhone,
            email: parentEmail,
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
          parentUserId ? { ...baseParentPayload, userId: parentUserId } : baseParentPayload
        );
      }

      await submit(`/api/v1/parents/${parentRes.data.id}/students`, {
        studentId,
        isPrimary: true,
        verificationStatus: 'VERIFIED',
      });

      if (addAnother) {
        showToast({
          variant: 'success',
          title: `${form.fullName.trim()} registered`,
          message: 'Default password is the student’s Date of Birth (DDMMYYYY). Students can sign in immediately and change it in the Student Portal. Use Recover Account on the student profile if they forget it.',
        });
        setCreatedStudentId('');
        setParentMatchNote('');
        setForm((f) => ({
          ...EMPTY_FORM,
          admissionNumber: suggestAdmissionNumber(),
          academicSessionId: f.academicSessionId,
          classId: f.classId,
          enrollmentStartDate: f.enrollmentStartDate,
        }));
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      router.push(`/admin/students/${studentId}`);
    } catch (err) {
      const details = Array.isArray(err?.details) ? err.details : [];
      const next = {};
      for (const detail of details) {
        if (!detail || !detail.field || !detail.message || detail.field === 'body') continue;
        const key = FIELD_ALIAS[detail.field] || detail.field;
        if (!next[key]) next[key] = detail.message;
      }
      setFieldErrors(next);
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
        <div className="w-full space-y-5 lg:space-y-6">
          <PageHeader
            title="New Student"
            description={
              <>
                Fields marked <span className="text-fk-danger">*</span> are required.
              </>
            }
            actions={
              <Link
                href="/admin/students"
                aria-label="Close and go back"
                className={buttonVariants({ variant: 'ghost', size: 'icon' })}
              >
                <CloseIcon className="h-4 w-4" />
              </Link>
            }
          />

          <Card>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-6">
                {validationMsg || submitError ? (
                  <ErrorBanner title="Registration warning" message={validationMsg || submitError} />
                ) : null}
                {createdStudentId ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-fk-blue/40 bg-fk-blue/5 px-4 py-3 text-sm text-fk-blue">
                    <span>Student saved. Finishing the remaining steps — if a step failed, press “Retry Remaining Steps” below.</span>
                    <Link href={`/admin/students/${createdStudentId}`} className="font-semibold underline">
                      View Created Student →
                    </Link>
                  </div>
                ) : null}

                <section className="space-y-3">
                  <h2 className="font-serif text-lg font-semibold text-navy">1. Student details</h2>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="adm" required>Admission Number</Label>
                      <Input id="adm" value={form.admissionNumber} onChange={(e) => set('admissionNumber', e.target.value)} hasError={Boolean(fieldErrors.admissionNumber)} required placeholder="ADM-2026-0001" disabled={Boolean(createdStudentId)} />
                      <FieldError message={fieldErrors.admissionNumber} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="fn" required>Full Name</Label>
                      <Input id="fn" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} hasError={Boolean(fieldErrors.fullName)} required disabled={Boolean(createdStudentId)} />
                      <FieldError message={fieldErrors.fullName} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="dob" required>Date of Birth</Label>
                      <Input id="dob" type="date" value={form.dateOfBirth} onChange={(e) => set('dateOfBirth', e.target.value)} max={TODAY} hasError={Boolean(fieldErrors.dateOfBirth)} required disabled={Boolean(createdStudentId)} />
                      <FieldError message={fieldErrors.dateOfBirth} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="gen" required>Gender</Label>
                      <Select id="gen" value={form.gender} onChange={(e) => set('gender', e.target.value)} hasError={Boolean(fieldErrors.gender)} disabled={Boolean(createdStudentId)}>
                        <option>Male</option>
                        <option>Female</option>
                        <option>Other</option>
                      </Select>
                      <FieldError message={fieldErrors.gender} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="bg">Blood Group</Label>
                      <Select id="bg" value={form.bloodGroup} onChange={(e) => set('bloodGroup', e.target.value)} hasError={Boolean(fieldErrors.bloodGroup)} disabled={Boolean(createdStudentId)}>
                        <option value="">Select…</option>
                        {BLOOD_GROUPS.map((b) => (
                          <option key={b}>{b}</option>
                        ))}
                      </Select>
                      <FieldError message={fieldErrors.bloodGroup} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="cp">Contact Phone</Label>
                      <Input id="cp" value={form.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} hasError={Boolean(fieldErrors.contactPhone)} placeholder="10-digit mobile or +91…" disabled={Boolean(createdStudentId)} />
                      <FieldError message={fieldErrors.contactPhone} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ecn" required>Emergency Contact Name</Label>
                      <Input id="ecn" value={form.emergencyContactName} onChange={(e) => set('emergencyContactName', e.target.value)} hasError={Boolean(fieldErrors.emergencyContactName)} required disabled={Boolean(createdStudentId)} />
                      <FieldError message={fieldErrors.emergencyContactName} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ecp" required>Emergency Contact Phone</Label>
                      <Input id="ecp" value={form.emergencyContactPhone} onChange={(e) => set('emergencyContactPhone', e.target.value)} hasError={Boolean(fieldErrors.emergencyContactPhone)} required placeholder="10-digit mobile or +91…" disabled={Boolean(createdStudentId)} />
                      <FieldError message={fieldErrors.emergencyContactPhone} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ad" required>Admission Date</Label>
                      <Input id="ad" type="date" value={form.admissionDate} onChange={(e) => set('admissionDate', e.target.value)} max={TODAY} hasError={Boolean(fieldErrors.admissionDate)} required disabled={Boolean(createdStudentId)} />
                      <FieldError message={fieldErrors.admissionDate} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ls">Status</Label>
                      <Select id="ls" value={form.lifecycleStatus} onChange={(e) => set('lifecycleStatus', e.target.value)} disabled={Boolean(createdStudentId)}>
                        <option>ACTIVE</option>
                        <option>INACTIVE</option>
                        <option>ALUMNI</option>
                        <option>LEFT</option>
                      </Select>
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="ra">Residential Address</Label>
                      <Input id="ra" value={form.residentialAddress} onChange={(e) => set('residentialAddress', e.target.value)} hasError={Boolean(fieldErrors.residentialAddress)} disabled={Boolean(createdStudentId)} />
                      <FieldError message={fieldErrors.residentialAddress} />
                    </div>
                  </div>
                </section>

                <div className="border-t border-fk-border " />

                <section className="space-y-3">
                  <h2 className="font-serif text-lg font-semibold text-navy">2. Class &amp; roll number</h2>
                  <p className="text-xs text-fk-muted ">
                    Roll number auto-fills as the next serial in the class. Default password is the student’s Date of Birth (DDMMYYYY). Students can sign in immediately and change it in the Student Portal. Use Recover Account on the student profile if they forget it.
                  </p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="enr-session" required>Academic Session</Label>
                      <Select id="enr-session" value={effectiveSessionId} onChange={(e) => set('academicSessionId', e.target.value)} hasError={Boolean(fieldErrors.academicSessionId)} required>
                        <option value="">Select session…</option>
                        {sessions.data.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}{s.isActive ? ' (Active)' : ''}
                          </option>
                        ))}
                      </Select>
                      <FieldError message={fieldErrors.academicSessionId} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="enr-class" required>Class</Label>
                      <Select id="enr-class" value={form.classId} onChange={(e) => set('classId', e.target.value)} hasError={Boolean(fieldErrors.classId)} required>
                        <option value="">Select class…</option>
                        {classes.data.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}{c.section ? ` - ${c.section}` : ''}
                          </option>
                        ))}
                      </Select>
                      <FieldError message={fieldErrors.classId} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="enr-roll" required>Roll Number</Label>
                      <Input id="enr-roll" value={form.rollNumber} onChange={(e) => set('rollNumber', e.target.value)} placeholder="Select class to auto-fill…" hasError={Boolean(fieldErrors.rollNumber)} required />
                      <FieldError message={fieldErrors.rollNumber} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="enr-start" required>Enrollment Start Date (Class joining date)</Label>
                      <Input id="enr-start" type="date" value={form.enrollmentStartDate} onChange={(e) => set('enrollmentStartDate', e.target.value)} hasError={Boolean(fieldErrors.enrollmentStartDate)} required />
                      <FieldError message={fieldErrors.enrollmentStartDate} />
                    </div>
                  </div>
                </section>

                <div className="border-t border-fk-border " />

                <section className="space-y-3">
                  <h2 className="font-serif text-lg font-semibold text-navy">3. Parent / Guardian</h2>
                  <p className="text-xs text-fk-muted ">
                    The parent signs in with this WhatsApp number to view attendance, fees, and results.
                  </p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="pfn" required>Parent Full Name</Label>
                      <Input id="pfn" value={form.parentFullName} onChange={(e) => set('parentFullName', e.target.value)} hasError={Boolean(fieldErrors.parentFullName)} required disabled={Boolean(createdStudentId)} />
                      <FieldError message={fieldErrors.parentFullName} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="prel">Relationship</Label>
                      <Select id="prel" value={form.parentRelationship} onChange={(e) => set('parentRelationship', e.target.value)} disabled={Boolean(createdStudentId)}>
                        <option>Father</option>
                        <option>Mother</option>
                        <option>Guardian</option>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pphone" required>Parent Phone (login)</Label>
                      <Input id="pphone" value={form.parentPhone} onChange={(e) => set('parentPhone', e.target.value)} onBlur={handleParentPhoneBlur} hasError={Boolean(fieldErrors.parentPhone)} required placeholder="10-digit mobile or +91…" disabled={Boolean(createdStudentId)} />
                      {parentChecking ? <p className="text-xs text-fk-muted">Checking…</p> : null}
                      {parentMatchNote ? <p className="text-xs font-medium text-fk-green">{parentMatchNote}</p> : null}
                      <FieldError message={fieldErrors.parentPhone} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pemail">Parent Email</Label>
                      <Input id="pemail" type="email" value={form.parentEmail} onChange={(e) => set('parentEmail', e.target.value)} hasError={Boolean(fieldErrors.parentEmail)} placeholder="name@example.com" disabled={Boolean(createdStudentId)} />
                      <FieldError message={fieldErrors.parentEmail} />
                    </div>
                  </div>
                </section>

                <div className="flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end">
                  <Link href="/admin/students" className={buttonVariants({ variant: 'outline', className: 'max-sm:min-h-[44px]' })}>Cancel</Link>
                  <Button type="submit" value="add-another" variant="outline" className="max-sm:min-h-[44px]" disabled={submitting}>
                    Save &amp; add another
                  </Button>
                  <Button type="submit" value="register" className="max-sm:min-h-[44px]" disabled={submitting}>
                    {submitting ? 'Registering…' : createdStudentId ? 'Retry Remaining Steps' : 'Register Student'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </PortalShell>
  );
}

export default function AdminNewStudentPage() {
  return (
    <Suspense
      fallback={
        <PageContainer size="wide" padding="default">
          <LoadingSkeleton rows={4} />
        </PageContainer>
      }
    >
      <AdminNewStudentContent />
    </Suspense>
  );
}