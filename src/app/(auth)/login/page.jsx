'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Brand } from '@/components/layout/brand';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  ArrowLeftIcon,
  InstitutionIcon,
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
  const [settingUp, setSettingUp] = useState(false);
  const [setupCode, setSetupCode] = useState('');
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
            ...(settingUp ? { setupCode: setupCode.trim() } : {}),
          }),
        });
        const payload = await response.json().catch(() => ({}));

        if (!response.ok) {
          setErrorMsg(payload?.error?.message || 'Invalid class, roll number, or password.');
          return;
        }

        resetClientSessionCache();
        if (payload?.data?.user?.mustChangePassword) {
          window.location.replace('/student/profile?forcePasswordChange=1');
          return;
        }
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
        body: JSON.stringify({
          phone: normalizedPhone,
          portal: portal?.key ?? null,
        }),
      });
      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        setErrorMsg(
          payload?.error?.message ||
            (response.status >= 500
              ? 'WhatsApp OTP delivery is temporarily unavailable. Please try again in a few moments.'
              : 'Unable to send WhatsApp OTP. Please try again.')
        );
        return;
      }

      const params = new URLSearchParams({ phone: normalizedPhone });
      if (portal?.key) {
        params.set('portal', portal.key);
      }
      const rawCooldown = payload?.data?.cooldownSeconds;
      if (typeof rawCooldown === 'number' && Number.isFinite(rawCooldown) && rawCooldown >= 0) {
        params.set('cooldown', String(Math.min(Math.ceil(rawCooldown), 3600)));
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
    <main className="flex min-h-screen flex-col bg-gradient-to-b from-cream-2/50 to-fk-canvas lg:h-screen lg:overflow-hidden">
      <header className="border-b border-fk-border bg-fk-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Brand />
          <div className="flex items-center gap-4">            <Link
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
          <Card className="overflow-hidden rounded-[16px] border-fk-border shadow-card">
            <div className="grid lg:grid-cols-[0.92fr_1.08fr]">
              <aside className="hidden flex-col justify-between border-r-2 border-gold/70 bg-navy p-8 text-white lg:flex lg:p-8">
                <div>
                  <div className="flex items-center gap-3">
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy text-gold-2 ring-1 ring-gold/40"
                      style={{ '--lbg': 'var(--navy)' }}
                    >
                      <InstitutionIcon className="h-6 w-6" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-serif text-base font-bold leading-tight text-white">
                        Shri Ramkrishna Bhaban
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-white/75">
                        <span
                          aria-hidden="true"
                          className="h-0.5 w-4 shrink-0 rounded-full bg-gold"
                        />
                        <span>Coaching Centre &amp; Mess</span>
                      </p>
                    </div>
                  </div>

                  <div className="mt-8 flex items-center gap-3">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/10 text-gold-2 ring-1 ring-gold/30">
                      <PortalIcon name={portal?.icon ?? 'admin'} className="h-5 w-5" />
                    </span>
                    <div className="min-h-[40px]">
                      <p className="text-xs text-white/75">
                        {portal ? `${portal.label} portal` : 'Secure portal access'}
                      </p>
                      <h2 className="mt-0.5 font-serif text-xl font-bold tracking-tight text-white">
                        {portal ? `${portal.title} sign in` : 'Sign in to your portal'}
                      </h2>
                    </div>
                  </div>

                  <p className="mt-4 min-h-[48px] max-w-sm text-sm leading-6 text-white/80 lg:min-h-[48px]">
                    {portal
                      ? portal.loginDescription
                      : 'Sign in once to see attendance, fees, and results. A 6-digit code is sent to your registered WhatsApp number.'}
                  </p>

                  <div className="mt-8 flex items-center gap-2 border-t border-gold/30 pt-4 text-xs text-white/80">
                    <LockIcon className="h-4 w-4 shrink-0 text-gold-2" />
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
                          ? 'border-fk-gold bg-fk-gold/15 text-gold-text'
                          : 'border-fk-blue bg-fk-blue/10 text-fk-ink'
                      )}
                    >
                      {portal ? (
                        matchedPortalRole ? (
                          <div className="space-y-2.5">
                            <p className="text-xs font-medium">
                              Signed in as <span className="font-mono">{activeSession.user.phoneNormalized}</span>
                            </p>
                            {sessionActionError ? (
                              <p className="text-xs text-fk-danger ">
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
                      <p className="text-xs font-semibold uppercase tracking-wider text-gold-text">
                        {portal ? `${portal.label} portal` : 'Portal sign in'}
                      </p>
                      <h1 className="mt-2 font-serif text-2xl font-bold tracking-tight text-navy sm:text-[1.75rem]">
                        {portal ? `Sign in as ${portal.title}` : 'Sign in to your portal'}
                      </h1>
                      <p className="mt-2 text-sm leading-6 text-fk-muted">
                        {isStudentPortal
                          ? 'Select your class and enter your roll number and password.'
                          : portal
                            ? `Enter the WhatsApp number registered to your ${portal.title.toLowerCase()} account. We will send a 6-digit code.`
                            : 'Enter the WhatsApp number registered with the institute. We will send a 6-digit code.'}
                      </p>
                    </div>

                    {errorMsg ? (
                      <p role="alert" className="mt-3 text-sm text-fk-danger ">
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

                          {settingUp ? (
                            <div className="space-y-1.5">
                              <Label htmlFor="student-setup-code" required>Recovery code</Label>
                              <Input
                                id="student-setup-code"
                                type="text"
                                autoComplete="one-time-code"
                                placeholder="e.g. K7M4-P9Q2"
                                maxLength={12}
                                className="font-mono uppercase tracking-wider"
                                value={setupCode}
                                onChange={(event) => setSetupCode(event.target.value)}
                                hasError={Boolean(errorMsg)}
                                aria-describedby="student-setup-code-help"
                                required
                              />
                              <p id="student-setup-code-help" className="text-xs text-fk-muted">
                                Enter the 8-character code issued by the institute office (valid for 24 hours).
                              </p>
                            </div>
                          ) : null}
                          <div className="space-y-1.5">
                            <Label htmlFor="student-password" required>{settingUp ? 'New password' : 'Password'}</Label>
                            <Input
                              id="student-password"
                              type="password"
                              autoComplete={settingUp ? 'new-password' : 'current-password'}
                              minLength={settingUp ? 8 : undefined}
                              maxLength={settingUp ? 15 : 128}
                              value={password}
                              onChange={(event) => setPassword(event.target.value)}
                              hasError={Boolean(errorMsg)}
                              aria-describedby="student-password-help"
                              required
                            />
                            <p id="student-password-help" className="text-xs text-fk-muted">
                              {settingUp
                                ? 'Use 8 to 15 characters (do not use your date of birth).'
                                : 'First-time sign-in uses your Date of Birth (DDMMYYYY).'}
                            </p>
                          </div>

                          <Button type="submit" variant="cta" disabled={submitting || !classId} className="w-full">
                            {submitting ? 'Please wait…' : settingUp ? 'Reset Password & Sign In' : 'Sign in as Student'}
                          </Button>
                          <Button type="button" variant="ghost" disabled={submitting} className="w-full" onClick={() => {
                            setSettingUp(!settingUp);
                            setSetupCode('');
                            setPassword('');
                            setErrorMsg('');
                          }}>
                            {settingUp ? 'Back to sign in' : 'Recover account'}
                          </Button>
                        </>
                      ) : (
                        <>
                          <div className="space-y-2">
                            <Label htmlFor="phone-input" required>
                              WhatsApp number
                            </Label>
                            <div className="flex items-center gap-2">
                              <span className="inline-flex h-10 shrink-0 items-center rounded-lg border border-input-border bg-input-bg px-3 text-sm font-medium text-fk-ink">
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
                            <p id="phone-help" className="text-xs text-fk-muted ">
                              10-digit mobile number registered with the institute.
                            </p>
                          </div>

                          <Button type="submit" variant="cta" disabled={submitting} className="w-full">
                            {submitting ? 'Sending OTP...' : 'Send WhatsApp OTP'}
                          </Button>
                        </>
                      )}
                    </form>

                    <p className="mt-4 flex items-start gap-2 text-xs leading-5 text-fk-muted ">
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

      <footer className="shrink-0 border-t border-fk-border bg-fk-surface  ">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-1 px-4 py-3 text-xs text-fk-muted sm:flex-row sm:items-center sm:justify-between sm:px-6 ">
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
        <main className="flex min-h-screen items-center justify-center bg-fk-canvas px-4">
          <p className="text-sm text-fk-muted">Loading sign-in...</p>
        </main>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
