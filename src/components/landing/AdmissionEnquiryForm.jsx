'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ArrowRightIcon, CheckIcon, MessageCircleIcon } from '@/components/ui/icons';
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

const EMPTY_FORM = {
  parentName: '',
  studentName: '',
  targetClass: '',
  programType: 'COACHING_AND_MESS',
  phone: '',
  message: '',
  website: '',
};

function sanitizeMobileDigits(rawValue) {
  let digits = String(rawValue || '').replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) {
    digits = digits.slice(2);
  }
  return digits.slice(0, 10);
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

function FieldError({ id, message }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1 text-xs font-medium text-fk-danger">
      {message}
    </p>
  );
}

/**
 * Public landing-page Admission Enquiry section.
 */
export function AdmissionEnquiryForm() {
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedReceipt, setSubmittedReceipt] = useState(null);

  function updateField(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (formError) setFormError('');
    setFieldErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
  }

  function validateClient() {
    const nextErrors = {};
    const parentName = form.parentName.trim();
    const studentName = form.studentName.trim();
    const phone = form.phone.trim();
    const message = form.message.trim();

    if (parentName.length < 2 || parentName.length > 120) {
      nextErrors.parentName = 'Enter a parent or guardian name (2–120 characters).';
    }
    if (studentName.length < 2 || studentName.length > 120) {
      nextErrors.studentName = 'Enter the student name (2–120 characters).';
    }
    if (!CLASS_OPTIONS.includes(form.targetClass)) {
      nextErrors.targetClass = 'Select a class from V to X.';
    }
    if (!PROGRAM_OPTIONS.some((option) => option.value === form.programType)) {
      nextErrors.programType = 'Select an option.';
    }
    if (!INDIAN_MOBILE_PATTERN.test(phone)) {
      nextErrors.phone = 'Enter a valid 10-digit Indian mobile number.';
    }
    if (message.length > 1000) {
      nextErrors.message = 'Message must be 1000 characters or fewer.';
    }

    return nextErrors;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

    setFormError('');
    const clientErrors = validateClient();
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      return;
    }

    setFieldErrors({});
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

      let body = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }

      if (response.status === 201 && response.ok && body?.data) {
        setSubmittedReceipt(body.data);
        setForm(EMPTY_FORM);
        return;
      }

      const apiError = body?.error || {};
      const code = apiError.code || '';
      const details = Array.isArray(apiError.details) ? apiError.details : [];
      const nextFieldErrors = {};

      for (const issue of details) {
        if (!issue || !issue.field || !issue.message || issue.field === 'body') continue;
        if (!nextFieldErrors[issue.field]) {
          nextFieldErrors[issue.field] = issue.message;
        }
      }
      setFieldErrors(nextFieldErrors);

      if (response.status === 429 || code === 'RATE_LIMITED') {
        const retryHeader = response.headers.get('Retry-After');
        const retryText = formatRetryAfter(retryHeader);
        setFormError(
          retryText
            ? `Too many enquiries were sent recently. Please try again in ${retryText}.`
            : apiError.message || 'Too many enquiries were sent recently. Please try again shortly.'
        );
      } else {
        setFormError(
          apiError.message || 'Unable to submit your enquiry right now. Please try again.'
        );
      }
    } catch {
      setFormError('Network error while submitting your enquiry. Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleResetForNewEnquiry() {
    setSubmittedReceipt(null);
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setFormError('');
  }

  return (
    <section
      id="admission"
      aria-labelledby="admission-heading"
      className="relative scroll-mt-16 border-t border-line bg-cream-2 pb-12 pt-14 sm:pb-16 sm:pt-16 lg:pb-14 lg:pt-[70px]"
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex -translate-y-1/2 items-center justify-center px-4">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-gradient-to-r from-transparent via-gold to-transparent"
        />
        <a
          href="#admission"
          className="pointer-events-auto relative inline-flex min-h-[42px] items-center gap-2.5 whitespace-nowrap rounded-full border border-gold-dk bg-gradient-to-b from-gold-2 to-gold py-1.5 pl-4 pr-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-navy shadow-card transition-all duration-150 hover:-translate-y-0.5 hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 sm:pl-5 sm:pr-2 sm:text-[13px] sm:tracking-[0.08em]"
        >
          <span>Admissions Open Now</span>
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-navy shadow-sm">
            <ArrowRightIcon className="h-3.5 w-3.5" />
          </span>
        </a>
      </div>

      <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 sm:px-6 lg:grid-cols-[1fr_1.2fr] lg:items-start lg:gap-10">
        <div id="contact" className="min-w-0 scroll-mt-20">
          <div className="flex items-center gap-2.5">
            <span aria-hidden="true" className="h-0.5 w-7 shrink-0 rounded-full bg-gold" />
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-gold-text sm:text-sm sm:tracking-[0.18em]">
              Admissions
            </p>
          </div>
          <h2
            id="admission-heading"
            className="mt-3 font-serif text-3xl font-bold leading-tight text-navy sm:text-4xl"
          >
            Admission Enquiry
          </h2>
          <div
            aria-hidden="true"
            className="mt-3.5 h-1 w-14 rounded-full bg-gradient-to-r from-gold to-gold-2"
          />
          <p className="mt-4 max-w-md text-sm leading-6 text-fk-muted sm:text-base sm:leading-7">
            Classes V–X · Coaching &amp; mess facility for boys. Fill the form and our office
            will contact you.
          </p>
          <p className="mt-5 inline-flex max-w-md items-start gap-2.5 rounded-xl border border-line bg-cream/80 px-3.5 py-2.5 text-sm text-fk-muted">
            <MessageCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-gold-dk" />
            <span>Need help? Contact the institute office.</span>
          </p>
        </div>

        <div className="min-w-0 rounded-[16px] border border-fk-border bg-fk-surface p-4 shadow-card sm:p-6">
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
                className="mt-6 min-h-[44px] w-full sm:w-auto"
              >
                Submit another enquiry
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="grid gap-3.5 sm:grid-cols-2">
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
                  id="enq-parent-name"
                  name="parentName"
                  type="text"
                  autoComplete="name"
                  required
                  maxLength={120}
                  value={form.parentName}
                  onChange={(event) => updateField('parentName', event.target.value)}
                  hasError={Boolean(fieldErrors.parentName)}
                  aria-describedby={fieldErrors.parentName ? 'enq-parent-name-error' : undefined}
                  placeholder="Enter parent or guardian name"
                  className="h-11 sm:h-10"
                />
                <FieldError id="enq-parent-name-error" message={fieldErrors.parentName} />
              </div>

              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="enq-student-name" required>
                  Student Name
                </Label>
                <Input
                  id="enq-student-name"
                  name="studentName"
                  type="text"
                  required
                  maxLength={120}
                  value={form.studentName}
                  onChange={(event) => updateField('studentName', event.target.value)}
                  hasError={Boolean(fieldErrors.studentName)}
                  aria-describedby={fieldErrors.studentName ? 'enq-student-name-error' : undefined}
                  placeholder="Enter student name"
                  className="h-11 sm:h-10"
                />
                <FieldError id="enq-student-name-error" message={fieldErrors.studentName} />
              </div>

              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="enq-target-class" required>
                  Class
                </Label>
                <Select
                  id="enq-target-class"
                  name="targetClass"
                  required
                  value={form.targetClass}
                  onChange={(event) => updateField('targetClass', event.target.value)}
                  hasError={Boolean(fieldErrors.targetClass)}
                  aria-describedby={fieldErrors.targetClass ? 'enq-target-class-error' : undefined}
                  className="h-11 sm:h-10"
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
                  Required
                </Label>
                <Select
                  id="enq-program-type"
                  name="programType"
                  required
                  value={form.programType}
                  onChange={(event) => updateField('programType', event.target.value)}
                  hasError={Boolean(fieldErrors.programType)}
                  aria-describedby={fieldErrors.programType ? 'enq-program-type-error' : undefined}
                  className="h-11 sm:h-10"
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
                  id="enq-phone"
                  name="phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  required
                  maxLength={10}
                  value={form.phone}
                  onChange={(event) => updateField('phone', sanitizeMobileDigits(event.target.value))}
                  hasError={Boolean(fieldErrors.phone)}
                  aria-describedby={fieldErrors.phone ? 'enq-phone-error' : undefined}
                  placeholder="10-digit mobile number"
                  className="h-11 tabular-nums sm:h-10"
                />
                <FieldError id="enq-phone-error" message={fieldErrors.phone} />
              </div>

              <div className="min-w-0 space-y-1.5 sm:col-span-2">
                <Label htmlFor="enq-message">Message (optional)</Label>
                <Textarea
                  id="enq-message"
                  name="message"
                  rows={3}
                  maxLength={1000}
                  value={form.message}
                  onChange={(event) => updateField('message', event.target.value)}
                  hasError={Boolean(fieldErrors.message)}
                  aria-describedby={fieldErrors.message ? 'enq-message-error' : undefined}
                  placeholder="Questions about classes, timings, or admission…"
                />
                <FieldError id="enq-message-error" message={fieldErrors.message} />
              </div>

              <div
                aria-hidden="true"
                className="pointer-events-none fixed -left-[9999px] h-0 w-0 overflow-hidden opacity-0"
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
                  disabled={submitting}
                  className="min-h-[44px] w-full text-sm font-semibold"
                >
                  {submitting ? 'Submitting...' : 'Send Admission Enquiry'}
                </Button>
                <p className="mt-2.5 text-center text-xs leading-5 text-fk-muted">
                  By submitting, you agree that Shri Ramkrishna Bhaban may contact you regarding
                  this admission enquiry.
                </p>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
