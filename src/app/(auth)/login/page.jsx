'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Brand } from '@/components/layout/brand';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  ArrowLeftIcon,
  LockIcon,
  PortalIcon,
} from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import {
  probeActiveSession,
  resetClientSessionCache,
  switchClientSessionPortal,
} from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import {
  getDashboardPathForRole,
  getPortalByKey,
  resolveRoleForPortal,
} from '@/lib/portals';
import { cn } from '@/lib/utils';
import { normalizePhoneToE164 } from '@/lib/validation/common';

function sanitizePhoneInput(rawValue) {
  const digits = rawValue.replace(/\D/g, '');

  if (digits.length > 10 && (digits.startsWith('91') || digits.startsWith('0'))) {
    return digits.slice(digits.startsWith('0') ? 1 : 2).slice(0, 10);
  }

  return digits.slice(0, 10);
}

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const portal = getPortalByKey(searchParams.get('portal'));
  const isStudentPortal = portal?.key === 'student';

  const [phoneInput, setPhoneInput] = useState('');
  const [classOptions, setClassOptions] = useState([]);
  const [classesLoaded, setClassesLoaded] = useState(false);
  const [classId, setClassId] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [activeSession, setActiveSession] = useState(null);
  const [continuingPortal, setContinuingPortal] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [sessionActionError, setSessionActionError] = useState('');

  const currentYear = new Date().getFullYear();

  useEffect(() => {
    let cancelled = false;
    probeActiveSession().then((session) => {
      if (!cancelled) {
        setActiveSession(session ?? null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const classesLoading = isStudentPortal && !classesLoaded;

  useEffect(() => {
    if (!isStudentPortal || classesLoaded) return undefined;
    let cancelled = false;
    fetch('/api/v1/auth/student/classes')
      .then((res) => res.json().catch(() => null))
      .then((payload) => {
        if (cancelled) return;
        const rows = Array.isArray(payload?.data) ? payload.data : [];
        setClassOptions(rows);
        if (rows[0]?.id) {
          setClassId((prev) => prev || rows[0].id);
        }
      })
      .catch(() => {
        /* handled by empty select state */
      })
      .finally(() => {
        if (!cancelled) setClassesLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isStudentPortal, classesLoaded]);

  async function handleContinueToPortal(targetRole) {
    if (!portal || !activeSession) return;
    setContinuingPortal(true);
    setSessionActionError('');
    try {
      const updated = await switchClientSessionPortal(portal.key);
      const resolvedRole = updated?.activeRole ?? updated?.data?.activeRole ?? targetRole;
      router.push(resolvedRole ? getDashboardPathForRole(resolvedRole) : '/dashboard');
    } catch (err) {
      setSessionActionError(err?.message || 'Unable to switch to the selected portal.');
    } finally {
      setContinuingPortal(false);
    }
  }

  async function handleSignOutCurrent() {
    setSigningOut(true);
    setSessionActionError('');
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session state even if server session already expired.
    } finally {
      resetClientSessionCache();
      setActiveSession(null);
      setSigningOut(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');

    if (isStudentPortal) {
      if (!classId || !rollNumber.trim() || !password) {
        setErrorMsg('Please select your class and enter your roll number and password.');
        return;
      }

      setSubmitting(true);
      try {
        const response = await fetch('/api/v1/auth/student/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            classId,
            rollNumber: rollNumber.trim(),
            password,
          }),
        });
        const payload = await response.json().catch(() => ({}));

        if (!response.ok) {
          setErrorMsg(payload?.error?.message || 'Invalid class, roll number, or password.');
          return;
        }

        resetClientSessionCache();
        router.push('/student/dashboard');
      } catch {
        setErrorMsg('Network error while signing in. Please try again.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    let normalizedPhone;
    try {
      normalizedPhone = normalizePhoneToE164(phoneInput);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Enter a valid 10-digit mobile number.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch('/api/v1/auth/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: normalizedPhone }),
      });
      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        setErrorMsg(payload?.error?.message || 'Unable to send WhatsApp OTP. Please try again.');
        return;
      }

      const params = new URLSearchParams({ phone: normalizedPhone });
      if (portal?.key) {
        params.set('portal', portal.key);
      }
      router.push(`/verify-otp?${params.toString()}`);
    } catch {
      setErrorMsg('Network error while requesting WhatsApp OTP. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  const assignedRoles = Array.isArray(activeSession?.assignedRoles)
    ? activeSession.assignedRoles
    : Array.isArray(activeSession?.roles)
      ? activeSession.roles
      : [];
  const matchedPortalRole =
    activeSession && portal ? resolveRoleForPortal(portal.key, assignedRoles) : null;

  return (
    <main className="flex min-h-screen flex-col bg-slate-50 lg:h-screen lg:overflow-hidden dark:bg-slate-950">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Brand />
          <div className="flex items-center gap-4">
            <ThemeToggle />
            <Link
              href="/"
              className={buttonVariants({ variant: 'ghost', size: 'sm' })}
            >
              <ArrowLeftIcon className="h-4 w-4" />
              <span className="hidden sm:inline">Back to home</span>
              <span className="sm:hidden">Back</span>
            </Link>
          </div>
        </div>
      </header>

      <div className="flex flex-1 items-start justify-center px-4 py-6 lg:items-center lg:overflow-y-auto">
        <div className="w-full max-w-4xl">
          <Card className="overflow-hidden rounded-xl border-slate-200 dark:border-slate-800 dark:bg-slate-900">
            <div className="grid lg:grid-cols-[0.92fr_1.08fr]">
              <aside className="hidden flex-col justify-between bg-slate-900 p-8 text-white lg:flex lg:p-8">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
                    Shri Ramkrishna Bhaban
                  </p>

                  <div className="mt-6 flex items-center gap-3">
                    <span
                      className={cn(
                        'flex h-12 w-12 shrink-0 items-center justify-center rounded-lg',
                        portal?.accent?.darkIcon ?? 'bg-white/10 text-white'
                      )}
                    >
                      <PortalIcon name={portal?.icon ?? 'admin'} className="h-5 w-5" />
                    </span>
                    <div className="min-h-[40px]">
                      <p className="text-xs text-slate-400">
                        {portal ? `${portal.label} portal` : 'Secure portal access'}
                      </p>
                      <h2 className="mt-1 text-lg font-semibold">
                        {portal ? `${portal.title} sign in` : 'Sign in to your portal'}
                      </h2>
                    </div>
                  </div>

                  <p className="mt-4 min-h-[48px] max-w-sm text-sm leading-6 text-slate-300 lg:min-h-[48px]">
                    {portal
                      ? portal.loginDescription
                      : 'Sign in once to see attendance, fees, and results. A 6-digit code is sent to your registered WhatsApp number.'}
                  </p>

                  <div className="mt-8 flex items-center gap-2 border-t border-white/10 pt-4 text-xs text-slate-400">
                    <LockIcon className="h-4 w-4" />
                    {isStudentPortal ? 'Roll Number & Password sign in.' : 'WhatsApp OTP. No password required.'}
                  </div>
                </div>
              </aside>

              <div className="p-6 sm:p-8 lg:p-8">
                <div className="mx-auto w-full max-w-md space-y-5">
                  {activeSession ? (
                    <div
                      className={cn(
                        'rounded-xl border p-3.5 text-sm',
                        portal && !matchedPortalRole
                          ? 'border-amber-200 bg-amber-50/70 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100'
                          : 'border-blue-200 bg-blue-50/70 text-slate-900 dark:border-blue-800 dark:bg-blue-950/30 dark:text-slate-100'
                      )}
                    >
                      {portal ? (
                        matchedPortalRole ? (
                          <div className="space-y-2.5">
                            <p className="text-xs font-medium">
                              Signed in as <span className="font-mono">{activeSession.user.phoneNormalized}</span>
                            </p>
                            {sessionActionError ? (
                              <p className="text-xs text-rose-600 dark:text-rose-400">
                                {sessionActionError}
                              </p>
                            ) : null}
                            <div className="flex flex-wrap items-center gap-2">
                              <Button
                                type="button"
                                size="sm"
                                disabled={continuingPortal || signingOut}
                                onClick={() => handleContinueToPortal(matchedPortalRole)}
                              >
                                {continuingPortal
                                  ? 'Opening...'
                                  : `Signed in as ${activeSession.user.phoneNormalized} — Continue to ${portal.label} Portal`}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={continuingPortal || signingOut}
                                onClick={handleSignOutCurrent}
                              >
                                {signingOut ? 'Signing out...' : 'Sign out'}
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            <p className="text-xs leading-5">
                              Signed in as <span className="font-mono font-medium">{activeSession.user.phoneNormalized}</span>.
                              This account does not have access to the {portal.label} portal.
                              Open your workspace or sign out to use a different number.
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                href="/dashboard"
                                className={buttonVariants({ variant: 'outline', size: 'sm' })}
                              >
                                Open Workspace
                              </Link>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={signingOut}
                                onClick={handleSignOutCurrent}
                              >
                                {signingOut ? 'Signing out...' : 'Sign out'}
                              </Button>
                            </div>
                          </div>
                        )
                      ) : (
                        <div className="space-y-2.5">
                          <p className="text-xs font-medium">
                            Already signed in as <span className="font-mono">{activeSession.user.phoneNormalized}</span>.
                            Open your workspace or sign out to use a different number.
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            <Link href="/dashboard" className={buttonVariants({ size: 'sm' })}>
                              Open Workspace
                            </Link>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={signingOut}
                              onClick={handleSignOutCurrent}
                            >
                              {signingOut ? 'Signing out...' : 'Sign out'}
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : null}

                  <div>
                    <div className="min-h-[96px]">
                      <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                        {portal ? `${portal.label} portal` : 'Portal sign in'}
                      </p>
                      <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                        {portal ? `Sign in as ${portal.title}` : 'Sign in to your portal'}
                      </h1>
                      <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
                        {isStudentPortal
                          ? 'Select your class and enter your roll number and password.'
                          : portal
                            ? `Enter the WhatsApp number registered to your ${portal.title.toLowerCase()} account. We will send a 6-digit code.`
                            : 'Enter the WhatsApp number registered with the institute. We will send a 6-digit code.'}
                      </p>
                    </div>

                    {errorMsg ? (
                      <p role="alert" className="mt-3 text-sm text-rose-600 dark:text-rose-400">
                        {errorMsg}
                      </p>
                    ) : null}

                    <form onSubmit={handleSubmit} className="mt-5 space-y-3">
                      {isStudentPortal ? (
                        <>
                          <div className="space-y-1.5">
                            <Label htmlFor="student-class" required>
                              Class
                            </Label>
                            <Select
                              id="student-class"
                              value={classId}
                              onChange={(event) => setClassId(event.target.value)}
                              disabled={classesLoading}
                              required
                            >
                              <option value="">
                                {classesLoading ? 'Loading classes...' : 'Select your class...'}
                              </option>
                              {classOptions.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}{c.section ? ` - ${c.section}` : ''}
                                </option>
                              ))}
                            </Select>
                          </div>

                          <div className="space-y-1.5">
                            <Label htmlFor="student-roll" required>
                              Roll Number
                            </Label>
                            <Input
                              id="student-roll"
                              type="text"
                              autoComplete="username"
                              placeholder="e.g. 01 or 10A-01"
                              value={rollNumber}
                              onChange={(event) => setRollNumber(event.target.value)}
                              hasError={Boolean(errorMsg)}
                              required
                            />
                          </div>

                          <div className="space-y-1.5">
                            <Label htmlFor="student-password" required>
                              Password
                            </Label>
                            <Input
                              id="student-password"
                              type="password"
                              autoComplete="current-password"
                              placeholder="Enter your password"
                              value={password}
                              onChange={(event) => setPassword(event.target.value)}
                              hasError={Boolean(errorMsg)}
                              aria-describedby="student-password-help"
                              required
                            />
                            <p id="student-password-help" className="text-xs text-slate-500 dark:text-slate-400">
                              Initial password is your Date of Birth (DDMMYYYY).
                            </p>
                          </div>

                          <Button type="submit" disabled={submitting || !classId} className="w-full">
                            {submitting ? 'Signing in...' : 'Sign in as Student'}
                          </Button>
                        </>
                      ) : (
                        <>
                          <div className="space-y-2">
                            <Label htmlFor="phone-input" required>
                              WhatsApp number
                            </Label>
                            <div className="flex items-center gap-2">
                              <span className="inline-flex h-10 shrink-0 items-center rounded-lg border border-slate-300 bg-slate-50 px-3 text-sm font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                +91
                              </span>
                              <div className="min-w-0 flex-1">
                                <Input
                                  id="phone-input"
                                  type="tel"
                                  inputMode="numeric"
                                  autoComplete="tel"
                                  placeholder="98765 43210"
                                  value={phoneInput}
                                  onChange={(event) => setPhoneInput(sanitizePhoneInput(event.target.value))}
                                  hasError={Boolean(errorMsg)}
                                  aria-describedby="phone-help"
                                  required
                                />
                              </div>
                            </div>
                            <p id="phone-help" className="text-xs text-slate-500 dark:text-slate-400">
                              10-digit mobile number registered with the institute.
                            </p>
                          </div>

                          <Button type="submit" disabled={submitting} className="w-full">
                            {submitting ? 'Sending OTP...' : 'Send WhatsApp OTP'}
                          </Button>
                        </>
                      )}
                    </form>

                    <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-500 dark:text-slate-400">
                      <LockIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>New here? Contact your administrator to get an account.</span>
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>

      <footer className="shrink-0 border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-1 px-4 py-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-6 dark:text-slate-400">
          <p>© {currentYear} Shri Ramkrishna Bhaban</p>
          <p>Student Management System</p>
        </div>
      </footer>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
          <p className="text-sm text-slate-500">Loading sign-in...</p>
        </main>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
