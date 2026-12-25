'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { CheckIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

const CLASS_OPTIONS = ['Class V', 'Class VI', 'Class VII', 'Class VIII', 'Class IX', 'Class X'];
const PROGRAM_OPTIONS = [
  { value: 'COACHING_AND_MESS', label: 'Coaching + Mess' },
  { value: 'COACHING_ONLY', label: 'Coaching Only' },
];
const INDIAN_MOBILE_PATTERN = /^[6-9]\d{9}$/;
const OTP_PATTERN = /^\d{6}$/;
const DEFAULT_COOLDOWN_SECONDS = 60;
const FIELD_ORDER = ['parentName', 'studentName', 'targetClass', 'programType', 'phone', 'message'];

const EMPTY_FORM = {
  parentName: '',
  studentName: '',
  targetClass: '',
  programType: 'COACHING_AND_MESS',
  phone: '',
  message: '',
  website: '',
};

const UNAVAILABLE_MESSAGE =
  'WhatsApp verification is temporarily unavailable. Please wait a minute and try again.';

function sanitizeMobileDigits(rawValue) {
  let digits = String(rawValue || '').replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) {
    digits = digits.slice(2);
  }
  return digits.slice(0, 10);
}

function sanitizeOtpDigits(rawValue) {
  return String(rawValue || '')
    .replace(/\D/g, '')
    .slice(0, 6);
}

function maskIndianPhone(rawDigits) {
  const digits = sanitizeMobileDigits(rawDigits);
  if (digits.length !== 10) {
    return rawDigits ? `+91 ${rawDigits}` : '';
  }
  return `+91 ${digits.slice(0, 2)}•••••${digits.slice(-3)}`;
}

function formatRetryAfter(rawValue) {
  const seconds = Number.parseInt(String(rawValue ?? ''), 10);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '';
  }
  if (seconds < 60) {
    return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  }
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (minutes < 60) {
    if (remainingSeconds === 0) {
      return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
    }
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ${remainingSeconds} ${
      remainingSeconds === 1 ? 'second' : 'seconds'
    }`;
  }
  const hours = Math.ceil(seconds / 3600);
  return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

function normalizeCooldownSeconds(rawValue) {
  const seconds = Number.parseInt(String(rawValue ?? DEFAULT_COOLDOWN_SECONDS), 10);
  if (!Number.isFinite(seconds) || seconds < 0) {
    return DEFAULT_COOLDOWN_SECONDS;
  }
  return seconds;
}

function isUnavailableError(status, code) {
  return (
    status === 503 || code === 'WHATSAPP_PROVIDER_UNAVAILABLE' || code === 'SERVICE_UNAVAILABLE'
  );
}

function findFieldIssue(details, targetField) {
  if (!Array.isArray(details)) return '';
  const match = details.find((issue) => issue && issue.field === targetField && issue.message);
  return match ? match.message : '';
}

function extractStepOneFieldErrors(details) {
  const nextErrors = {};
  if (!Array.isArray(details)) return nextErrors;
  for (const issue of details) {
    if (!issue || !issue.field || !issue.message || issue.field === 'body') continue;
    if (!FIELD_ORDER.includes(issue.field)) continue;
    if (!nextErrors[issue.field]) {
      nextErrors[issue.field] = issue.message;
    }
  }
  return nextErrors;
}

async function parseJsonSafe(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function validateField(field, rawValue) {
  switch (field) {
    case 'parentName': {
      const value = String(rawValue ?? '').trim();
      if (value.length < 2 || value.length > 120) {
        return 'Enter a parent or guardian name (2–120 characters).';
      }
      return undefined;
    }
    case 'studentName': {
      const value = String(rawValue ?? '').trim();
      if (value.length < 2 || value.length > 120) {
        return 'Enter the student name (2–120 characters).';
      }
      return undefined;
    }
    case 'targetClass': {
      if (!CLASS_OPTIONS.includes(rawValue)) {
        return 'Select a class from V to X.';
      }
      return undefined;
    }
    case 'programType': {
      if (!PROGRAM_OPTIONS.some((option) => option.value === rawValue)) {
        return 'Select an option.';
      }
      return undefined;
    }
    case 'phone': {
      const value = String(rawValue ?? '').trim();
      if (!INDIAN_MOBILE_PATTERN.test(value)) {
        return 'Enter a valid 10-digit Indian mobile number.';
      }
      return undefined;
    }
    case 'message': {
      const value = String(rawValue ?? '').trim();
      if (value.length > 1000) {
        return 'Message must be 1000 characters or fewer.';
      }
      return undefined;
    }
    default:
      return undefined;
  }
}

function validateFormValues(values) {
  const nextErrors = {};
  for (const field of FIELD_ORDER) {
    const errorMessage = validateField(field, values[field]);
    if (errorMessage) {
      nextErrors[field] = errorMessage;
    }
  }
  return nextErrors;
}

function FieldError({ id, message }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1 text-xs font-medium text-fk-danger">
      {message}
    </p>
  );
}

/**
 * Public landing-page Admission Enquiry section with 2-step WhatsApp OTP verification.
 */
export function AdmissionEnquiryForm() {
  const [step, setStep] = useState('details');
  const [form, setForm] = useState(EMPTY_FORM);
  const [touched, setTouched] = useState({});
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [requestingOtp, setRequestingOtp] = useState(false);
  const [resendingOtp, setResendingOtp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [challengeId, setChallengeId] = useState('');
  const [otp, setOtp] = useState('');
  const [otpError, setOtpError] = useState('');
  const [otpBlocked, setOtpBlocked] = useState(false);
  const [otpStatusMessage, setOtpStatusMessage] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [submittedReceipt, setSubmittedReceipt] = useState(null);
  const fieldRefs = useRef({});
  const otpInputRef = useRef(null);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timerId = window.setTimeout(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearTimeout(timerId);
  }, [cooldown]);

  useEffect(() => {
    if (step === 'otp' && !otpBlocked) {
      otpInputRef.current?.focus();
    }
  }, [step, challengeId, otpBlocked]);

  function focusFirstInvalidField(errors) {
    const firstField = FIELD_ORDER.find((field) => Boolean(errors[field]));
    if (firstField) {
      fieldRefs.current[firstField]?.focus();
    }
  }

  function updateField(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (formError) setFormError('');
    if (fieldErrors[field]) {
      const nextError = validateField(field, value);
      if (!nextError) {
        setFieldErrors((prev) => ({ ...prev, [field]: undefined }));
      }
    }
  }

  function handleBlur(field) {
    const currentValue = form[field];
    const hasValue = String(currentValue ?? '').trim().length > 0;
    if (!hasValue && !fieldErrors[field] && !touched[field]) {
      return;
    }
    setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
    const errorMessage = validateField(field, currentValue);
    setFieldErrors((prev) => {
      if (prev[field] === errorMessage) return prev;
      return { ...prev, [field]: errorMessage };
    });
  }

  async function requestOtpChallenge(mode) {
    const isResend = mode === 'resend';
    if (isResend) {
      setResendingOtp(true);
    } else {
      setRequestingOtp(true);
    }

    setFormError('');
    setOtpError('');
    setOtpStatusMessage('');

    try {
      const response = await fetch('/api/v1/public/admission-queries/otp/request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          phone: form.phone.trim(),
          website: form.website,
        }),
      });

      const body = await parseJsonSafe(response);

      if (response.status === 200 && response.ok && body?.data?.challengeId) {
        setChallengeId(body.data.challengeId);
        setCooldown(normalizeCooldownSeconds(body.data.cooldownSeconds));
        setOtp('');
        setOtpError('');
        setOtpBlocked(false);
        setFieldErrors({});
        setStep('otp');
        if (isResend) {
          setOtpStatusMessage('A new verification OTP has been sent to your WhatsApp.');
        }
        return;
      }

      const apiError = body?.error || {};
      const code = apiError.code || '';

      if (response.status === 429 || code === 'RATE_LIMITED') {
        const retryText = formatRetryAfter(response.headers.get('Retry-After'));
        setFormError(
          retryText
            ? `Too many OTP requests were sent recently. Please try again in ${retryText}.`
            : apiError.message ||
                'Too many OTP requests were sent recently. Please try again shortly.'
        );
        return;
      }

      if (isUnavailableError(response.status, code)) {
        setFormError(UNAVAILABLE_MESSAGE);
        return;
      }

      if (response.status === 400 && (code === 'INVALID_WHATSAPP_NUMBER' || code === 'VALIDATION_ERROR')) {
        const nextFieldErrors = extractStepOneFieldErrors(apiError.details);
        if (code === 'INVALID_WHATSAPP_NUMBER' && !nextFieldErrors.phone) {
          nextFieldErrors.phone =
            apiError.message ||
            'Please enter an active WhatsApp mobile number to receive the OTP.';
        }

        if (!isResend && Object.keys(nextFieldErrors).length > 0) {
          setFieldErrors(nextFieldErrors);
          focusFirstInvalidField(nextFieldErrors);
          return;
        }

        setFormError(
          nextFieldErrors.phone ||
            apiError.message ||
            'Please check your mobile number and try again.'
        );
        return;
      }

      setFormError(
        apiError.message || 'Unable to send verification OTP right now. Please try again.'
      );
    } catch {
      setFormError(
        'Network error while sending the verification OTP. Please check your connection and try again.'
      );
    } finally {
      if (isResend) {
        setResendingOtp(false);
      } else {
        setRequestingOtp(false);
      }
    }
  }

  async function handleRequestOtpSubmit(event) {
    event.preventDefault();
    if (requestingOtp || resendingOtp || submitting) return;

    setFormError('');
    const clientErrors = validateFormValues(form);
    if (Object.keys(clientErrors).length > 0) {
      const allTouched = {};
      for (const field of FIELD_ORDER) {
        allTouched[field] = true;
      }
      setTouched(allTouched);
      setFieldErrors(clientErrors);
      focusFirstInvalidField(clientErrors);
      return;
    }

    setFieldErrors({});
    await requestOtpChallenge('initial');
  }

  async function handleResendOtp() {
    if (resendingOtp || requestingOtp || submitting || cooldown > 0) return;
    await requestOtpChallenge('resend');
  }

  function handleEditDetails() {
    if (submitting || resendingOtp) return;
    setStep('details');
    setChallengeId('');
    setOtp('');
    setOtpError('');
    setOtpBlocked(false);
    setOtpStatusMessage('');
    setFormError('');
    setCooldown(0);
  }

  async function handleVerifySubmit(event) {
    event.preventDefault();
    if (submitting || resendingOtp || otpBlocked) return;

    setFormError('');
    setOtpStatusMessage('');

    const sanitizedOtp = sanitizeOtpDigits(otp);
    if (!OTP_PATTERN.test(sanitizedOtp)) {
      setOtpError('Enter the 6-digit OTP sent to your WhatsApp.');
      otpInputRef.current?.focus();
      return;
    }

    setOtpError('');
    setSubmitting(true);

    const trimmedMessage = form.message.trim();
    const payload = {
      parentName: form.parentName.trim(),
      studentName: form.studentName.trim(),
      targetClass: form.targetClass,
      programType: form.programType,
      phone: form.phone.trim(),
      ...(trimmedMessage ? { message: trimmedMessage } : {}),
      website: form.website,
      challengeId,
      otp: sanitizedOtp,
    };

    try {
      const response = await fetch('/api/v1/public/admission-queries', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const body = await parseJsonSafe(response);

      if (response.status === 201 && response.ok && body?.data) {
        setSubmittedReceipt(body.data);
        setForm(EMPTY_FORM);
        setTouched({});
        setFieldErrors({});
        setFormError('');
        setStep('details');
        setChallengeId('');
        setOtp('');
        setOtpError('');
        setOtpBlocked(false);
        setOtpStatusMessage('');
        setCooldown(0);
        return;
      }

      const apiError = body?.error || {};
      const code = apiError.code || '';

      if (code === 'OTP_MAX_ATTEMPTS') {
        setOtpBlocked(true);
        setFormError(
          apiError.message || 'Too many incorrect attempts. Please request a new OTP.'
        );
        return;
      }

      if (code === 'OTP_EXPIRED') {
        setOtpBlocked(true);
        setFormError(apiError.message || 'This OTP has expired. Please request a new OTP.');
        return;
      }

      if (code === 'INVALID_OTP') {
        const otpIssue = findFieldIssue(apiError.details, 'otp');
        setOtpError(
          otpIssue ||
            apiError.message ||
            'Incorrect OTP. Please check your WhatsApp message and try again.'
        );
        otpInputRef.current?.focus();
        return;
      }

      if (response.status === 429 || code === 'RATE_LIMITED') {
        const retryText = formatRetryAfter(response.headers.get('Retry-After'));
        setFormError(
          retryText
            ? `Too many enquiries were sent recently. Please try again in ${retryText}.`
            : apiError.message ||
                'Too many enquiries were sent recently. Please try again shortly.'
        );
        return;
      }

      if (response.status === 409 || code === 'CONFLICT') {
        setOtpBlocked(true);
        setFormError(
          apiError.message ||
            'This OTP has already been used or is no longer valid. Please request a new OTP.'
        );
        return;
      }

      if (isUnavailableError(response.status, code)) {
        setFormError(UNAVAILABLE_MESSAGE);
        return;
      }

      const otpIssue = findFieldIssue(apiError.details, 'otp');
      if (otpIssue) {
        setOtpError(otpIssue);
        otpInputRef.current?.focus();
        return;
      }

      const stepOneErrors = extractStepOneFieldErrors(apiError.details);
      if (Object.keys(stepOneErrors).length > 0) {
        setStep('details');
        setChallengeId('');
        setOtp('');
        setOtpBlocked(false);
        setFieldErrors(stepOneErrors);
        setFormError(apiError.message || 'Please review your enquiry details and try again.');
        focusFirstInvalidField(stepOneErrors);
        return;
      }

      setFormError(
        apiError.message || 'Unable to verify your OTP right now. Please try again.'
      );
    } catch {
      setFormError(
        'Network error while verifying your OTP. Please check your connection and try again.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  function handleResetForNewEnquiry() {
    setSubmittedReceipt(null);
    setStep('details');
    setForm(EMPTY_FORM);
    setTouched({});
    setFieldErrors({});
    setFormError('');
    setChallengeId('');
    setOtp('');
    setOtpError('');
    setOtpBlocked(false);
    setOtpStatusMessage('');
    setCooldown(0);
  }

  const selectedProgramLabel =
    PROGRAM_OPTIONS.find((option) => option.value === form.programType)?.label || form.programType;
  const otpDescribedBy = otpError ? 'enq-otp-help enq-otp-error' : 'enq-otp-help';

  return (
    <section
      id="admission"
      aria-labelledby="admission-heading"
      className="scroll-mt-20 border-t border-line bg-cream-2 py-12 sm:py-16 lg:py-20"
    >
      <div className="mx-auto w-full max-w-2xl px-3 sm:px-6">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gold-text">
            Admissions Open · Classes V–X
          </p>
          <h2
            id="admission-heading"
            className="mt-2 text-balance font-serif text-[clamp(1.75rem,1.25rem+1.6vw,2.25rem)] font-bold leading-tight text-navy"
          >
            Admission Enquiry
          </h2>
          <div
            aria-hidden="true"
            className="mx-auto mt-3 h-1 w-12 rounded-full bg-linear-to-r from-gold to-gold-2"
          />
          <p className="mx-auto mt-3 max-w-md text-pretty text-sm leading-6 text-fk-muted sm:text-base">
            Fill in the details below and our office will contact you shortly.
          </p>
        </div>

        <div className="mt-7 rounded-2xl border border-fk-border bg-fk-surface p-4 shadow-card sm:mt-8 sm:p-7">
          {submittedReceipt ? (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-col items-center py-6 text-center sm:py-8"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-fk-green/10 text-fk-green ring-1 ring-fk-green/20">
                <CheckIcon className="h-6 w-6" />
              </span>
              <h3 className="mt-4 font-serif text-2xl font-bold text-navy">Enquiry Received</h3>
              <p className="mt-2 max-w-sm text-sm leading-6 text-fk-muted">
                Thank you! Our office will contact you shortly.
              </p>
              <div className="mt-5 w-full max-w-xs rounded-xl border border-line bg-cream px-4 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-gold-text">
                  Reference Number
                </p>
                <p className="mt-1 break-all font-mono text-lg font-bold tabular-nums text-navy">
                  {submittedReceipt.referenceCode}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={handleResetForNewEnquiry}
                className="mt-6 min-h-11 w-full sm:w-auto"
              >
                Submit another enquiry
              </Button>
            </div>
          ) : step === 'otp' ? (
            <form
              aria-labelledby="admission-heading"
              onSubmit={handleVerifySubmit}
              noValidate
              className="space-y-5"
            >
              <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-cream/60 px-3.5 py-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-gold-text">
                    Enquiry Summary
                  </p>
                  <p className="mt-1 wrap-break-word text-sm leading-5 text-navy">
                    <span className="font-semibold">{form.parentName.trim()}</span>
                    <span aria-hidden="true" className="mx-1.5 text-gold-dk">
                      ·
                    </span>
                    <span>{form.studentName.trim()}</span>
                    <span aria-hidden="true" className="mx-1.5 text-gold-dk">
                      ·
                    </span>
                    <span>{form.targetClass}</span>
                    <span aria-hidden="true" className="mx-1.5 text-gold-dk">
                      ·
                    </span>
                    <span>{selectedProgramLabel}</span>
                    <span aria-hidden="true" className="mx-1.5 text-gold-dk">
                      ·
                    </span>
                    <span className="whitespace-nowrap font-mono tabular-nums">
                      {maskIndianPhone(form.phone)}
                    </span>
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleEditDetails}
                  disabled={submitting || resendingOtp}
                  className="min-h-11 shrink-0 self-start px-3 text-xs font-semibold text-navy hover:bg-cream-2 sm:min-h-9"
                >
                  Edit details
                </Button>
              </div>

              {formError ? (
                <div
                  role="alert"
                  className="rounded-lg border border-fk-danger/40 bg-fk-danger/5 px-3.5 py-2.5 text-sm text-fk-danger"
                >
                  {formError}
                </div>
              ) : null}

              {otpStatusMessage ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-lg border border-fk-green/30 bg-fk-green/5 px-3.5 py-2.5 text-sm text-fk-green"
                >
                  {otpStatusMessage}
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="enq-otp" required>
                  Enter 6-digit WhatsApp OTP
                </Label>
                <Input
                  ref={otpInputRef}
                  id="enq-otp"
                  name="otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="done"
                  required
                  maxLength={6}
                  disabled={submitting || otpBlocked}
                  value={otp}
                  onChange={(event) => {
                    setOtp(sanitizeOtpDigits(event.target.value));
                    if (otpError) setOtpError('');
                    if (otpStatusMessage) setOtpStatusMessage('');
                  }}
                  hasError={Boolean(otpError)}
                  aria-describedby={otpDescribedBy}
                  placeholder="••••••"
                  className="text-center font-mono text-lg tracking-[0.35em] tabular-nums max-sm:h-11 max-sm:text-base"
                />
                <FieldError id="enq-otp-error" message={otpError} />
                <p
                  id="enq-otp-help"
                  aria-live="polite"
                  className="pt-0.5 text-xs leading-5 text-fk-muted"
                >
                  Valid for 5 minutes · Up to 5 attempts.
                </p>
              </div>

              <div className="space-y-2.5">
                <Button
                  type="submit"
                  variant="cta"
                  disabled={submitting || resendingOtp || otpBlocked}
                  className="min-h-12 w-full text-sm font-semibold sm:min-h-11"
                >
                  {submitting ? 'Verifying...' : 'Verify & Send Enquiry'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleResendOtp}
                  disabled={resendingOtp || submitting || cooldown > 0}
                  className="min-h-11 w-full text-sm font-semibold"
                >
                  {resendingOtp
                    ? 'Resending...'
                    : cooldown > 0
                      ? `Resend OTP in ${cooldown}s`
                      : 'Resend OTP'}
                </Button>
                {otpBlocked ? (
                  <p aria-live="polite" className="text-center text-xs font-medium text-fk-muted">
                    {cooldown > 0
                      ? `You can request a new OTP in ${cooldown}s.`
                      : 'Tap Resend OTP above to receive a new verification code.'}
                  </p>
                ) : null}
              </div>
            </form>
          ) : (
            <form
              aria-labelledby="admission-heading"
              onSubmit={handleRequestOtpSubmit}
              noValidate
              className="grid gap-4 sm:grid-cols-2"
            >
              {formError ? (
                <div
                  role="alert"
                  className="rounded-lg border border-fk-danger/40 bg-fk-danger/5 px-3.5 py-2.5 text-sm text-fk-danger sm:col-span-2"
                >
                  {formError}
                </div>
              ) : null}

              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="enq-parent-name" required>
                  Parent / Guardian Name
                </Label>
                <Input
                  ref={(node) => {
                    fieldRefs.current.parentName = node;
                  }}
                  id="enq-parent-name"
                  name="parentName"
                  type="text"
                  autoComplete="name"
                  enterKeyHint="next"
                  required
                  maxLength={120}
                  value={form.parentName}
                  onChange={(event) => updateField('parentName', event.target.value)}
                  onBlur={() => handleBlur('parentName')}
                  hasError={Boolean(fieldErrors.parentName)}
                  aria-describedby={fieldErrors.parentName ? 'enq-parent-name-error' : undefined}
                  placeholder="Enter parent or guardian name"
                  className="max-sm:h-11 max-sm:text-base"
                />
                <FieldError id="enq-parent-name-error" message={fieldErrors.parentName} />
              </div>

              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="enq-student-name" required>
                  Student Name
                </Label>
                <Input
                  ref={(node) => {
                    fieldRefs.current.studentName = node;
                  }}
                  id="enq-student-name"
                  name="studentName"
                  type="text"
                  enterKeyHint="next"
                  required
                  maxLength={120}
                  value={form.studentName}
                  onChange={(event) => updateField('studentName', event.target.value)}
                  onBlur={() => handleBlur('studentName')}
                  hasError={Boolean(fieldErrors.studentName)}
                  aria-describedby={fieldErrors.studentName ? 'enq-student-name-error' : undefined}
                  placeholder="Enter student name"
                  className="max-sm:h-11 max-sm:text-base"
                />
                <FieldError id="enq-student-name-error" message={fieldErrors.studentName} />
              </div>

              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="enq-target-class" required>
                  Class
                </Label>
                <Select
                  ref={(node) => {
                    fieldRefs.current.targetClass = node;
                  }}
                  id="enq-target-class"
                  name="targetClass"
                  enterKeyHint="next"
                  required
                  value={form.targetClass}
                  onChange={(event) => updateField('targetClass', event.target.value)}
                  onBlur={() => handleBlur('targetClass')}
                  hasError={Boolean(fieldErrors.targetClass)}
                  aria-describedby={fieldErrors.targetClass ? 'enq-target-class-error' : undefined}
                  className="max-sm:h-11 max-sm:text-base"
                >
                  <option value="">Select class…</option>
                  {CLASS_OPTIONS.map((classLabel) => (
                    <option key={classLabel} value={classLabel}>
                      {classLabel}
                    </option>
                  ))}
                </Select>
                <FieldError id="enq-target-class-error" message={fieldErrors.targetClass} />
              </div>

              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="enq-program-type" required>
                  Program
                </Label>
                <Select
                  ref={(node) => {
                    fieldRefs.current.programType = node;
                  }}
                  id="enq-program-type"
                  name="programType"
                  enterKeyHint="next"
                  required
                  value={form.programType}
                  onChange={(event) => updateField('programType', event.target.value)}
                  onBlur={() => handleBlur('programType')}
                  hasError={Boolean(fieldErrors.programType)}
                  aria-describedby={fieldErrors.programType ? 'enq-program-type-error' : undefined}
                  className="max-sm:h-11 max-sm:text-base"
                >
                  {PROGRAM_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
                <FieldError id="enq-program-type-error" message={fieldErrors.programType} />
              </div>

              <div className="min-w-0 space-y-1.5 sm:col-span-2">
                <Label htmlFor="enq-phone" required>
                  Mobile Number
                </Label>
                <Input
                  ref={(node) => {
                    fieldRefs.current.phone = node;
                  }}
                  id="enq-phone"
                  name="phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="next"
                  required
                  maxLength={10}
                  value={form.phone}
                  onChange={(event) => updateField('phone', sanitizeMobileDigits(event.target.value))}
                  onBlur={() => handleBlur('phone')}
                  hasError={Boolean(fieldErrors.phone)}
                  aria-describedby={fieldErrors.phone ? 'enq-phone-error' : undefined}
                  placeholder="10-digit mobile number"
                  className="tabular-nums max-sm:h-11 max-sm:text-base"
                />
                <FieldError id="enq-phone-error" message={fieldErrors.phone} />
              </div>

              <div className="min-w-0 space-y-1.5 sm:col-span-2">
                <Label htmlFor="enq-message">Message (optional)</Label>
                <Textarea
                  ref={(node) => {
                    fieldRefs.current.message = node;
                  }}
                  id="enq-message"
                  name="message"
                  rows={3}
                  maxLength={1000}
                  value={form.message}
                  onChange={(event) => updateField('message', event.target.value)}
                  onBlur={() => handleBlur('message')}
                  hasError={Boolean(fieldErrors.message)}
                  aria-describedby={fieldErrors.message ? 'enq-message-error' : undefined}
                  placeholder="Questions about classes, timings, or admission…"
                  className="max-sm:text-base"
                />
                <FieldError id="enq-message-error" message={fieldErrors.message} />
              </div>

              <div
                aria-hidden="true"
                className="pointer-events-none fixed left-[-9999px] h-0 w-0 overflow-hidden opacity-0"
              >
                <input
                  type="text"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={form.website}
                  onChange={(event) => updateField('website', event.target.value)}
                />
              </div>

              <div className="sm:col-span-2">
                <Button
                  type="submit"
                  variant="cta"
                  disabled={requestingOtp}
                  className="min-h-12 w-full text-sm font-semibold sm:min-h-11"
                >
                  {requestingOtp ? 'Sending OTP...' : 'Send OTP on WhatsApp'}
                </Button>
                <p className="mt-2.5 text-center text-xs leading-5 text-fk-muted">
                  We will send a 6-digit verification code on WhatsApp. By submitting, you agree
                  that Shri Ramkrishna Bhaban may contact you regarding this admission enquiry.
                </p>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
