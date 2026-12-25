'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { apiFetch } from '@/lib/http/api-client';
import { cn } from '@/lib/utils';

const TABS = [
  { id: 'recovery-code', label: '24h Recovery Code' },
  { id: 'reset-password', label: 'Reset Password' },
];

const FORM_FOOTER =
  'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

const RECOVERY_EXPIRY_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

/**
 * Format an ISO expiry timestamp in IST (`en-IN`, `Asia/Kolkata`).
 *
 * @param {string | null | undefined} isoString
 * @returns {string}
 */
function formatExpiryIst(isoString) {
  if (!isoString) return '24 hours from issue';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return String(isoString);
  try {
    return `${RECOVERY_EXPIRY_FORMATTER.format(date)} IST`;
  } catch {
    return date.toLocaleString('en-IN');
  }
}

/**
 * Build friendly shareable login instructions containing the one-time recovery code.
 * Never log or persist the returned string.
 *
 * @param {{
 *   studentName?: string,
 *   classLabel?: string,
 *   rollNumber?: string,
 *   setupCode: string,
 *   expiresAt?: string,
 *   loginUrl: string,
 * }} params
 * @returns {string}
 */
function buildLoginInstructions({
  studentName,
  classLabel,
  rollNumber,
  setupCode,
  expiresAt,
  loginUrl,
}) {
  const details = [];
  if (classLabel?.trim()) details.push(`Class: ${classLabel.trim()}`);
  if (rollNumber?.trim()) details.push(`Roll No: ${rollNumber.trim()}`);

  const lines = [
    studentName?.trim()
      ? `Student Portal Recovery Instructions for ${studentName.trim()}`
      : 'Student Portal Recovery Instructions',
  ];
  if (details.length > 0) lines.push(details.join(' | '));
  lines.push(
    `Login page: ${loginUrl}`,
    `24-hour Recovery Code: ${setupCode}`,
    `Expires: ${formatExpiryIst(expiresAt)}`,
    'Choose "Recover account" on the Student sign-in screen and set a new password (8 to 15 characters).',
    'This code works once. Do not share it outside your family.'
  );
  return lines.join('\n');
}

/**
 * Resolve a clear inline error title/message pair, highlighting 429 cooldowns.
 *
 * @param {unknown} err
 * @param {string} defaultTitle
 * @param {string} fallbackMessage
 * @returns {{ title: string, message: string }}
 */
function formatRecoveryError(err, defaultTitle, fallbackMessage) {
  const status = err && typeof err === 'object' ? err.status : undefined;
  const rawMessage =
    err && typeof err === 'object' && typeof err.message === 'string' && err.message.trim()
      ? err.message.trim()
      : fallbackMessage;

  if (status === 429) {
    return {
      title: 'Please wait before trying again',
      message: rawMessage,
    };
  }
  return {
    title: defaultTitle,
    message: rawMessage,
  };
}

/**
 * Admin / Super Admin account recovery modal for a student account.
 *
 * Security invariants:
 * - Never persists generated recovery codes in `localStorage` or `sessionStorage`.
 * - Never logs recovery codes or passwords.
 * - Clears all transient code/password state when closed or when switching students.
 *
 * @param {{
 *   open: boolean,
 *   onClose: () => void,
 *   student: { id: string, fullName?: string, admissionNumber?: string } | null,
 *   classLabel?: string,
 *   rollNumber?: string,
 *   guardians?: Array<{
 *     linkId?: string,
 *     parentProfileId?: string,
 *     fullName?: string,
 *     relationshipType?: string,
 *     phoneNormalized?: string,
 *     verificationStatus?: string,
 *   }>,
 *   onUpdated?: () => void,
 * }} props
 */
export function RecoverAccountDialog({
  open,
  onClose,
  student,
  classLabel = '',
  rollNumber = '',
  guardians = [],
  onUpdated,
}) {
  const idPrefix = useId();
  const tabRefs = useRef({});
  const copyTimerRef = useRef(null);

  const [activeTab, setActiveTab] = useState('recovery-code');
  const [identityVerified, setIdentityVerified] = useState(false);

  const [codeAction, setCodeAction] = useState(''); // '' | 'generate' | `whatsapp:<parentProfileId>`
  const [codeError, setCodeError] = useState(null);
  const [issuedResult, setIssuedResult] = useState(null);
  const [copiedKind, setCopiedKind] = useState(''); // '' | 'code' | 'instructions'
  const [copyError, setCopyError] = useState('');

  const [passwordAction, setPasswordAction] = useState(''); // '' | 'dob' | 'custom'
  const [passwordError, setPasswordError] = useState(null);
  const [passwordSuccess, setPasswordSuccess] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const busy = Boolean(codeAction || passwordAction);
  const studentId = student?.id || '';
  const studentName = student?.fullName || '';
  const contextKey = `${open ? '1' : '0'}:${studentId}`;
  const [prevContextKey, setPrevContextKey] = useState(contextKey);

  function clearCopyTimer() {
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }

  function resetAllState() {
    clearCopyTimer();
    setActiveTab('recovery-code');
    setIdentityVerified(false);
    setCodeAction('');
    setCodeError(null);
    setIssuedResult(null);
    setCopiedKind('');
    setCopyError('');
    setPasswordAction('');
    setPasswordError(null);
    setPasswordSuccess('');
    setNewPassword('');
    setConfirmPassword('');
  }

  if (prevContextKey !== contextKey) {
    setPrevContextKey(contextKey);
    if (!open || !prevContextKey.endsWith(`:${studentId}`)) {
      setActiveTab('recovery-code');
      setIdentityVerified(false);
      setCodeAction('');
      setCodeError(null);
      setIssuedResult(null);
      setCopiedKind('');
      setCopyError('');
      setPasswordAction('');
      setPasswordError(null);
      setPasswordSuccess('');
      setNewPassword('');
      setConfirmPassword('');
    }
  }

  useEffect(() => {
    if (!open) {
      clearCopyTimer();
    }
    return () => {
      clearCopyTimer();
    };
  }, [open, studentId]);

  function handleClose() {
    if (busy) return;
    resetAllState();
    onClose?.();
  }

  function handleTabKeyDown(event, index) {
    let nextIndex = -1;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length;
    if (event.key === 'ArrowLeft') nextIndex = (index - 1 + TABS.length) % TABS.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = TABS.length - 1;
    if (nextIndex === -1) return;

    event.preventDefault();
    const nextTab = TABS[nextIndex];
    setActiveTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  }

  async function handleGenerateCode() {
    if (busy || !studentId) return;
    if (!identityVerified) {
      setCodeError({
        title: 'Verification required',
        message: 'Confirm that you verified this student or guardian against admission records first.',
      });
      return;
    }

    clearCopyTimer();
    setCopiedKind('');
    setCopyError('');
    setCodeError(null);
    setIssuedResult(null);
    setCodeAction('generate');
    try {
      const res = await apiFetch(`/api/v1/students/${studentId}/setup-code`, {
        method: 'POST',
        body: { identityVerified: true },
      });
      setIssuedResult(res?.data ?? null);
      onUpdated?.();
    } catch (err) {
      setCodeError(
        formatRecoveryError(err, 'Unable to generate recovery code', 'Unable to issue recovery code.')
      );
    } finally {
      setCodeAction('');
    }
  }

  async function handleSendWhatsApp(guardian) {
    if (busy || !studentId || !guardian?.parentProfileId) return;
    if (!identityVerified) {
      setCodeError({
        title: 'Verification required',
        message: 'Confirm that you verified this student or guardian against admission records first.',
      });
      return;
    }

    clearCopyTimer();
    setCopiedKind('');
    setCopyError('');
    setCodeError(null);
    setIssuedResult(null);
    setCodeAction(`whatsapp:${guardian.parentProfileId}`);
    try {
      const res = await apiFetch(`/api/v1/students/${studentId}/setup-code/send-whatsapp`, {
        method: 'POST',
        body: {
          parentProfileId: guardian.parentProfileId,
          identityVerified: true,
        },
      });
      setIssuedResult(res?.data ?? null);
      onUpdated?.();
    } catch (err) {
      setCodeError(
        formatRecoveryError(
          err,
          'Unable to send recovery code',
          'Unable to send recovery code via WhatsApp.'
        )
      );
    } finally {
      setCodeAction('');
    }
  }

  async function copyText(text, kind) {
    setCopyError('');
    clearCopyTimer();
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable.');
      }
      await navigator.clipboard.writeText(text);
      setCopiedKind(kind);
      copyTimerRef.current = setTimeout(() => {
        setCopiedKind('');
        copyTimerRef.current = null;
      }, 2500);
    } catch {
      setCopiedKind('');
      setCopyError('Unable to copy automatically. Select the recovery code above and copy it manually.');
    }
  }

  function handleCopyCode() {
    if (!issuedResult?.setupCode) return;
    copyText(issuedResult.setupCode, 'code');
  }

  function handleCopyInstructions() {
    if (!issuedResult?.setupCode) return;
    const loginUrl =
      typeof window !== 'undefined' && window.location?.origin
        ? `${window.location.origin}/login`
        : '/login';
    const text = buildLoginInstructions({
      studentName,
      classLabel,
      rollNumber,
      setupCode: issuedResult.setupCode,
      expiresAt: issuedResult.expiresAt,
      loginUrl,
    });
    copyText(text, 'instructions');
  }

  async function handleResetToDob() {
    if (busy || !studentId) return;
    setPasswordError(null);
    setPasswordSuccess('');
    setPasswordAction('dob');
    try {
      await apiFetch(`/api/v1/students/${studentId}/password`, {
        method: 'POST',
        body: { resetToDob: true },
      });
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess(
        'Password reset to date of birth (DDMMYYYY). The student must change it immediately on next sign-in and active sessions were signed out.'
      );
      onUpdated?.();
    } catch (err) {
      setPasswordError(
        formatRecoveryError(err, 'Password reset failed', 'Unable to reset password to date of birth.')
      );
    } finally {
      setPasswordAction('');
    }
  }

  async function handleCustomPasswordSubmit(event) {
    event.preventDefault();
    if (busy || !studentId) return;
    setPasswordError(null);
    setPasswordSuccess('');

    if (newPassword.length < 8 || newPassword.length > 15) {
      setPasswordError({
        title: 'Invalid password',
        message: 'Password must be 8 to 15 characters.',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError({
        title: 'Passwords do not match',
        message: 'Enter the same password in both fields.',
      });
      return;
    }

    setPasswordAction('custom');
    try {
      await apiFetch(`/api/v1/students/${studentId}/password`, {
        method: 'POST',
        body: { password: newPassword },
      });
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess(
        'Custom password saved. The student must change it on next sign-in and active sessions were signed out.'
      );
      onUpdated?.();
    } catch (err) {
      setPasswordError(
        formatRecoveryError(err, 'Password update failed', 'Unable to update student password.')
      );
    } finally {
      setPasswordAction('');
    }
  }

  const passwordsMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;
  const guardianList = Array.isArray(guardians) ? guardians : [];
  const subtitleParts = [student?.fullName, classLabel, rollNumber ? `Roll ${rollNumber}` : ''].filter(
    Boolean
  );
  const dialogDescription =
    subtitleParts.length > 0
      ? `Issue a one-time recovery code or reset password for ${subtitleParts.join(' · ')}.`
      : 'Issue a one-time recovery code or reset this student account password.';

  const recoveryTabId = `${idPrefix}-tab-recovery-code`;
  const passwordTabId = `${idPrefix}-tab-reset-password`;
  const recoveryPanelId = `${idPrefix}-panel-recovery-code`;
  const passwordPanelId = `${idPrefix}-panel-reset-password`;
  const verifyCheckboxId = `${idPrefix}-identity-verified`;
  const newPasswordId = `${idPrefix}-new-password`;
  const confirmPasswordId = `${idPrefix}-confirm-password`;

  return (
    <Dialog
      open={Boolean(open && student)}
      onClose={handleClose}
      title="Recover Account"
      titleClassName="text-base"
      description={dialogDescription}
      className="max-w-xl"
    >
      <div className="space-y-5">
        <div
          role="tablist"
          aria-label="Account recovery options"
          className="grid grid-cols-2 gap-1 rounded-xl border border-fk-border bg-fk-canvas p-1"
        >
          {TABS.map((tab, index) => {
            const selected = activeTab === tab.id;
            const tabId = tab.id === 'recovery-code' ? recoveryTabId : passwordTabId;
            const panelId = tab.id === 'recovery-code' ? recoveryPanelId : passwordPanelId;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                id={tabId}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={panelId}
                tabIndex={selected ? 0 : -1}
                disabled={busy}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                className={cn(
                  'rounded-lg px-3 py-2 text-xs font-semibold transition-colors max-sm:min-h-[44px] sm:text-sm',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fk-gold/60 focus-visible:ring-offset-1',
                  'disabled:cursor-not-allowed disabled:opacity-60',
                  selected
                    ? 'bg-fk-surface text-navy shadow-sm ring-1 ring-fk-border'
                    : 'text-fk-muted hover:text-fk-ink'
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeTab === 'recovery-code' ? (
          <div
            id={recoveryPanelId}
            role="tabpanel"
            aria-labelledby={recoveryTabId}
            className="space-y-5"
          >
            {codeError ? <ErrorBanner title={codeError.title} message={codeError.message} /> : null}

            <div className="rounded-xl border border-fk-border bg-cream/40 p-3.5">
              <label
                htmlFor={verifyCheckboxId}
                className="flex cursor-pointer items-start gap-2.5 text-sm text-fk-ink"
              >
                <input
                  id={verifyCheckboxId}
                  type="checkbox"
                  required
                  checked={identityVerified}
                  disabled={busy}
                  onChange={(e) => {
                    setIdentityVerified(e.target.checked);
                    if (e.target.checked && codeError?.title === 'Verification required') {
                      setCodeError(null);
                    }
                  }}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-input-border accent-navy"
                />
                <span>I verified this student or guardian against admission records.</span>
              </label>
            </div>

            <section className="space-y-2.5">
              <div>
                <h3 className="text-sm font-semibold text-navy">Send to Parent WhatsApp</h3>
                <p className="mt-0.5 text-xs text-fk-muted">
                  Issues a new 24-hour code and dispatches it to a verified guardian.
                </p>
              </div>

              {guardianList.length === 0 ? (
                <p className="rounded-xl border border-dashed border-fk-border bg-fk-canvas/50 px-3.5 py-3 text-xs text-fk-muted">
                  No guardians are linked to this student yet. Link and verify a guardian to send via WhatsApp, or use Generate Code Only below.
                </p>
              ) : (
                <ul className="space-y-2">
                  {guardianList.map((g, idx) => {
                    const isVerified = g.verificationStatus === 'VERIFIED';
                    const canSend = isVerified && Boolean(g.parentProfileId);
                    const isSendingThis = codeAction === `whatsapp:${g.parentProfileId}`;
                    return (
                      <li
                        key={g.linkId || g.parentProfileId || idx}
                        className="flex flex-col gap-2.5 rounded-xl border border-fk-border bg-fk-surface px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-semibold text-fk-ink">
                              {g.fullName || 'Guardian'}
                            </span>
                            {g.relationshipType ? (
                              <span className="text-xs text-fk-muted">{g.relationshipType}</span>
                            ) : null}
                            <Badge variant={isVerified ? 'success' : 'warning'}>
                              {g.verificationStatus || 'PENDING'}
                            </Badge>
                          </div>
                          <p className="font-mono text-xs text-fk-muted">
                            {g.phoneNormalized || '—'}
                          </p>
                          {!isVerified ? (
                            <p className="text-xs text-fk-muted">
                              Verify guardian link first to send via WhatsApp.
                            </p>
                          ) : null}
                        </div>

                        {canSend ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy || !identityVerified}
                            onClick={() => handleSendWhatsApp(g)}
                            className="shrink-0 max-sm:min-h-[44px] max-sm:w-full"
                          >
                            {isSendingThis ? 'Sending…' : 'Send via WhatsApp'}
                          </Button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="flex flex-col gap-2 border-t border-fk-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-fk-muted">
                Or generate a one-time code to share in person or by phone.
              </p>
              <Button
                type="button"
                disabled={busy || !identityVerified}
                onClick={handleGenerateCode}
                className="shrink-0 max-sm:min-h-[44px] max-sm:w-full"
              >
                {codeAction === 'generate' ? 'Generating…' : 'Generate Code Only'}
              </Button>
            </section>

            {issuedResult?.setupCode ? (
              <section
                aria-live="polite"
                className="space-y-3 rounded-xl border border-fk-border bg-fk-canvas/70 p-4"
              >
                {issuedResult.deliveryStatus === 'DELIVERED' ? (
                  <div
                    role="status"
                    className="rounded-lg border border-fk-green bg-fk-green/10 px-3 py-2 text-xs font-medium text-fk-green"
                  >
                    WhatsApp sent to {issuedResult.recipientName || 'verified guardian'}
                    {issuedResult.recipientPhoneMasked
                      ? ` (${issuedResult.recipientPhoneMasked})`
                      : ''}
                    .
                  </div>
                ) : issuedResult.deliveryStatus === 'FAILED' ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-fk-gold/60 bg-fk-gold/15 px-3 py-2 text-xs text-gold-text"
                  >
                    <p className="font-semibold">WhatsApp delivery failed — share this code manually.</p>
                    {issuedResult.deliveryError ? (
                      <p className="mt-1">{issuedResult.deliveryError}</p>
                    ) : null}
                  </div>
                ) : null}

                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-fk-muted">
                    One-time recovery code (shown once)
                  </p>
                  <p className="select-all break-all rounded-lg border border-fk-border bg-fk-surface px-3.5 py-2.5 text-center font-mono text-2xl font-bold tracking-[0.14em] text-navy sm:text-3xl">
                    {issuedResult.setupCode}
                  </p>
                  <p className="text-xs text-fk-muted">
                    Expires: <span className="font-medium text-fk-ink">{formatExpiryIst(issuedResult.expiresAt)}</span>
                    {' · '}Copy it now — it will be cleared when you close this dialog.
                  </p>
                </div>

                {copyError ? (
                  <p role="alert" className="text-xs font-medium text-fk-danger">
                    {copyError}
                  </p>
                ) : null}

                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCopyCode}
                    className="flex-1 max-sm:min-h-[44px]"
                  >
                    {copiedKind === 'code' ? 'Code Copied' : 'Copy Code'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCopyInstructions}
                    className="flex-1 max-sm:min-h-[44px]"
                  >
                    {copiedKind === 'instructions'
                      ? 'Instructions Copied'
                      : 'Copy Login Instructions'}
                  </Button>
                </div>
              </section>
            ) : null}

            <div className={FORM_FOOTER}>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={handleClose}
                className="max-sm:min-h-[44px]"
              >
                Close
              </Button>
            </div>
          </div>
        ) : (
          <div
            id={passwordPanelId}
            role="tabpanel"
            aria-labelledby={passwordTabId}
            className="space-y-5"
          >
            {passwordError ? (
              <ErrorBanner title={passwordError.title} message={passwordError.message} />
            ) : null}
            {passwordSuccess ? (
              <div
                role="status"
                className="rounded-lg border border-fk-green bg-fk-green/10 px-3 py-2 text-sm text-fk-green"
              >
                {passwordSuccess}
              </div>
            ) : null}

            <section className="space-y-2.5 rounded-xl border border-fk-border bg-cream/40 p-4">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-navy">Quick Reset</h3>
                <p className="text-xs text-fk-muted">
                  Student must change it immediately on next sign-in. Active sessions are signed out.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={handleResetToDob}
                className="w-full max-sm:min-h-[44px] sm:w-auto"
              >
                {passwordAction === 'dob'
                  ? 'Resetting…'
                  : 'Reset to Date of Birth (DDMMYYYY)'}
              </Button>
            </section>

            <form
              onSubmit={handleCustomPasswordSubmit}
              className="space-y-4 rounded-xl border border-fk-border bg-fk-surface p-4"
            >
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-navy">Custom Password</h3>
                <p className="text-xs text-fk-muted">
                  8 to 15 characters (not DOB). Student must change it on next sign-in.
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={newPasswordId} required>
                  New Password
                </Label>
                <Input
                  id={newPasswordId}
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={15}
                  required
                  disabled={busy}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="8 to 15 characters"
                  hasError={Boolean(newPassword.length > 0 && (newPassword.length < 8 || newPassword.length > 15))}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={confirmPasswordId} required>
                  Confirm Password
                </Label>
                <Input
                  id={confirmPasswordId}
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={15}
                  required
                  disabled={busy}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  hasError={passwordsMismatch}
                />
                {passwordsMismatch ? (
                  <p className="text-xs font-medium text-fk-danger">Passwords do not match.</p>
                ) : null}
              </div>

              <div className="flex justify-end">
                <Button
                  type="submit"
                  disabled={
                    busy ||
                    newPassword.length < 8 ||
                    newPassword.length > 15 ||
                    newPassword !== confirmPassword
                  }
                  className="max-sm:min-h-[44px] max-sm:w-full"
                >
                  {passwordAction === 'custom' ? 'Saving…' : 'Set Custom Password'}
                </Button>
              </div>
            </form>

            <div className={FORM_FOOTER}>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={handleClose}
                className="max-sm:min-h-[44px]"
              >
                Close
              </Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
