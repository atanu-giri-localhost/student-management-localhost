'use client';

import { useRef, useState } from 'react';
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
 * Public landing-page Admission Enquiry section.
 */
export function AdmissionEnquiryForm() {
  const [form, setForm] = useState(EMPTY_FORM);
  const [touched, setTouched] = useState({});
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedReceipt, setSubmittedReceipt] = useState(null);
  const fieldRefs = useRef({});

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

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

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
        setTouched({});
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
      if (Object.keys(nextFieldErrors).length > 0) {
        focusFirstInvalidField(nextFieldErrors);
      }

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
    setTouched({});
    setFieldErrors({});
    setFormError('');
  }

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
            className="mx-auto mt-3 h-1 w-12 rounded-full bg-gradient-to-r from-gold to-gold-2"
          />
          <p className="mx-auto mt-3 max-w-md text-pretty text-sm leading-6 text-fk-muted sm:text-base">
            Fill in the details below and our office will contact you shortly.
          </p>
        </div>

        <div className="mt-7 rounded-[16px] border border-fk-border bg-fk-surface p-4 shadow-card sm:mt-8 sm:p-7">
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
            <form
              aria-labelledby="admission-heading"
              onSubmit={handleSubmit}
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
                  className="min-h-[48px] w-full text-sm font-semibold sm:min-h-[44px]"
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
