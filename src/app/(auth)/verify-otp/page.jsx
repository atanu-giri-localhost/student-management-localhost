'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Brand } from '@/components/layout/brand';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ArrowLeftIcon, LockIcon, PortalIcon } from '@/components/ui/icons';
import { resetClientSessionCache } from '@/lib/auth/use-session';
import { getDashboardPathForRole, getPortalByKey } from '@/lib/portals';
import { cn } from '@/lib/utils';

function maskPhone(phone) {
  if (!phone || phone.length < 6) return phone || '';
  return `${phone.slice(0, 3)} **** ${phone.slice(-3)}`;
}

function parseCooldownSeconds(rawValue, fallback = 60) {
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return fallback;
  }
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }
  return Math.min(Math.ceil(parsed), 3600);
}

function VerifyOtpContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const phone = searchParams.get('phone') || '';
  const portal = getPortalByKey(searchParams.get('portal'));

  const [digits, setDigits] = useState(['', '', '', '', '', '']);
  const [cooldown, setCooldown] = useState(() =>
    parseCooldownSeconds(searchParams.get('cooldown'), 60)
  );
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [portalForbidden, setPortalForbidden] = useState(false);
  const [statusMsg, setStatusMsg] = useState(
    'If your number is registered and enabled for this portal, check WhatsApp for your verification code.'
  );

  const inputRefs = useRef([]);
  const loginHref = portal ? `/login?portal=${portal.key}` : '/login';
  const currentYear = new Date().getFullYear();

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  function handleDigitChange(index, rawValue) {
    const cleaned = rawValue.replace(/\D/g, '');
    const prevDigit = digits[index];

    if (cleaned.length === 2 && prevDigit && cleaned.includes(prevDigit)) {
      const typedDigit = cleaned[0] === prevDigit ? cleaned[1] : cleaned[0];
      const next = [...digits];
      next[index] = typedDigit;
      setDigits(next);
      if (index < 5) {
        inputRefs.current[index + 1]?.focus();
      }
      return;
    }

    if (cleaned.length > 1) {
      const pasted = cleaned.slice(0, 6).split('');
      const next = ['', '', '', '', '', ''];
      for (let i = 0; i < pasted.length; i++) {
        next[i] = pasted[i];
      }
      setDigits(next);
      const focusIdx = Math.min(pasted.length, 5);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    setDigits(next);

    if (cleaned && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleKeyDown(index, event) {
    if (event.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  }

  async function handleVerify(event) {
    event.preventDefault();
    setErrorMsg('');
    setPortalForbidden(false);

    if (!phone) {
      setErrorMsg('Missing phone number. Please return to login.');
      return;
    }

    const otp = digits.join('');
    if (!/^\d{6}$/.test(otp)) {
      setErrorMsg('Please enter all 6 digits of your OTP.');
      return;
    }

    setVerifying(true);
    try {
      const requestBody = portal?.key
        ? { phone, otp, portal: portal.key }
        : { phone, otp };

      const response = await fetch('/api/v1/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });
      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (response.status === 403) {
          setPortalForbidden(true);
          setErrorMsg(
            payload?.error?.message ||
              'Your account does not have access to the selected portal.'
          );
          return;
        }
        setErrorMsg(payload?.error?.message || 'Invalid or expired verification code.');
        return;
      }

      resetClientSessionCache();

      const activeRole = payload?.data?.activeRole ?? null;
      const target = activeRole ? getDashboardPathForRole(activeRole) : '/dashboard';

      router.push(target);
    } catch {
      setErrorMsg('Network error while verifying OTP.');
    } finally {
      setVerifying(false);
    }
  }

  async function handleResend() {
    if (!phone || cooldown > 0 || resending) return;
    setErrorMsg('');
    setPortalForbidden(false);
    setResending(true);

    try {
      const response = await fetch('/api/v1/auth/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone,
          portal: portal?.key ?? null,
        }),
      });
      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        setErrorMsg(
          payload?.error?.message ||
            (response.status >= 500
              ? 'WhatsApp OTP delivery is temporarily unavailable. Please try again in a few moments.'
              : 'Please wait before requesting another code.')
        );
        return;
      }

      setCooldown(parseCooldownSeconds(payload?.data?.cooldownSeconds, 60));
      setStatusMsg(payload?.data?.message || 'OTP request processed.');
    } catch {
      setErrorMsg('Network error while resending OTP.');
    } finally {
      setResending(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col bg-gradient-to-b from-cream-2/50 to-fk-canvas">
      <header className="border-b border-fk-border bg-fk-surface/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:gap-4 sm:px-6">
          <Brand className="min-w-0 flex-1" />
          <div className="flex shrink-0 items-center gap-1 sm:gap-4">
            <Link href={loginHref} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
              <ArrowLeftIcon className="h-4 w-4" />
              <span className="hidden sm:inline">Back to sign in</span>
              <span className="sm:hidden">Back</span>
            </Link>
          </div>
        </div>
      </header>

      <div className="flex flex-1 items-start justify-center px-4 py-8 sm:py-12 lg:items-center">
        <div className="w-full max-w-md">
          <Card className="rounded-[16px] border-fk-border shadow-card">
            <CardHeader className="px-6 py-6 sm:px-8">
              <div className="flex items-center gap-3">
                <span
                  className={cn(
                    'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                    portal?.accent?.icon ?? 'bg-fk-blue/10 text-fk-blue'
                  )}
                >
                  <PortalIcon name={portal?.icon ?? 'admin'} className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wider text-gold-text">
                    {portal ? `${portal.label} portal` : 'Account verification'}
                  </p>
                  <CardTitle className="mt-0.5 font-serif text-xl font-bold text-navy sm:text-2xl">Enter WhatsApp OTP</CardTitle>
                </div>
              </div>
              <CardDescription className="mt-3 text-sm">
                {phone
                  ? `If this number is registered and enabled for this portal, we sent a 6-digit code to ${maskPhone(phone)} on WhatsApp.`
                  : 'If this number is registered and enabled for this portal, we sent a 6-digit code.'}
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-5 px-6 pb-6 sm:px-8 sm:pb-8">
              {errorMsg ? (
                <div
                  role="alert"
                  className={cn(
                    'space-y-2 rounded-lg border px-3.5 py-2.5 text-sm',
                    'border-fk-danger bg-fk-danger/10 text-fk-danger   '
                  )}
                >
                  <p>{errorMsg}</p>
                  {portalForbidden ? (
                    <div className="flex flex-wrap gap-3 pt-1 text-xs font-medium">
                      <Link
                        href="/login"
                        className="text-fk-blue-hover underline hover:text-fk-blue  "
                      >
                        Pick another portal
                      </Link>
                      <Link
                        href={loginHref}
                        className="text-fk-ink underline hover:text-fk-ink  "
                      >
                        Use a different phone number
                      </Link>
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="text-xs text-fk-muted ">{statusMsg}</p>
              )}

              <form onSubmit={handleVerify} className="space-y-5">
                <fieldset>
                  <legend className="mb-2 block text-sm font-medium text-fk-ink ">
                    6-digit verification code
                  </legend>
                  <div className="grid grid-cols-6 gap-1.5 sm:gap-2">
                    {digits.map((digit, index) => (
                      <input
                        key={index}
                        ref={(el) => {
                          inputRefs.current[index] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        autoComplete={index === 0 ? 'one-time-code' : 'off'}
                        maxLength={6}
                        aria-label={`OTP digit ${index + 1}`}
                        value={digit}
                        onChange={(event) => handleDigitChange(index, event.target.value)}
                        onKeyDown={(event) => handleKeyDown(index, event)}
                        className="h-12 w-full rounded-lg border border-input-border bg-input-bg text-center text-lg font-semibold text-navy transition-all focus-visible:border-fk-blue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-1 sm:h-14 sm:text-xl"
                      />
                    ))}
                  </div>
                </fieldset>

                <Button type="submit" variant="cta" disabled={verifying} className="w-full">
                  {verifying ? 'Verifying...' : 'Verify and sign in'}
                </Button>
              </form>

              <div className="flex items-center justify-between gap-2 border-t border-fk-border pt-4 text-sm ">
                <span className="text-xs text-fk-muted ">Did not receive it?</span>
                <button
                  type="button"
                  disabled={cooldown > 0 || resending || !phone}
                  onClick={handleResend}
                  className="font-medium text-fk-blue transition-colors hover:text-fk-blue-hover disabled:cursor-not-allowed disabled:text-fk-muted disabled:no-underline"
                >
                  {cooldown > 0
                    ? `Resend in ${cooldown}s`
                    : resending
                      ? 'Resending...'
                      : 'Resend OTP'}
                </button>
              </div>
            </CardContent>
          </Card>

          <p className="mt-5 flex items-start justify-center gap-2 px-4 text-center text-xs leading-5 text-fk-muted ">
            <LockIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            New here? Contact your administrator to get an account.
          </p>
          <p className="mt-2 flex items-start justify-center gap-2 px-4 text-center text-xs leading-5 text-fk-muted ">
            <LockIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            The code expires after a short time. Never share it with anyone.
          </p>
        </div>
      </div>

      <footer className="border-t border-fk-border bg-fk-surface  ">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-1 px-4 py-3 text-xs text-fk-muted sm:flex-row sm:items-center sm:justify-between sm:px-6 ">
          <p>© {currentYear} Shri Ramkrishna Bhaban</p>
          <p>Student Management System</p>
        </div>
      </footer>
    </main>
  );
}

export default function VerifyOtpPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-fk-canvas px-4">
          <p className="text-sm text-fk-muted">Loading verification...</p>
        </main>
      }
    >
      <VerifyOtpContent />
    </Suspense>
  );
}
