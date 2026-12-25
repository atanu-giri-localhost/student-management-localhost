'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Button, PRIMARY_ACTION_CLASS } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { PlusIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { resetClientSessionCache, useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';
import { cn } from '@/lib/utils';

const ADMIN_CREATION_ROLES = [
  { value: 'COACHING_ADMIN', label: 'Coaching Admin' },
  { value: 'SUPER_ADMIN', label: 'Super Admin' },
];

const ADMIN_ROLE_VALUES = new Set(ADMIN_CREATION_ROLES.map((r) => r.value));

const NON_ADMIN_ROLE_META = {
  TEACHER: { label: 'Teacher', managedIn: 'Teachers' },
  PARENT: { label: 'Parent', managedIn: 'Parents' },
  STUDENT: { label: 'Student', managedIn: 'Students' },
};

const EMPTY_FORM = { phone: '', email: '', roles: ['COACHING_ADMIN'], isActive: true };

const FORM_FOOTER = 'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

function toggleRoleValue(roles, roleValue) {
  return roles.includes(roleValue) ? roles.filter((r) => r !== roleValue) : [...roles, roleValue];
}

function sameRoles(a, b) {
  const left = [...(a || [])].sort();
  const right = [...(b || [])].sort();
  if (left.length !== right.length) return false;
  return left.every((val, idx) => val === right[idx]);
}

function extractAdminRoles(roles) {
  return [...new Set((Array.isArray(roles) ? roles : []).filter((r) => ADMIN_ROLE_VALUES.has(r)))];
}

function extractOtherRoles(roles) {
  return [...new Set((Array.isArray(roles) ? roles : []).filter((r) => !ADMIN_ROLE_VALUES.has(r)))];
}

function AdminRoleCheckboxes({ selectedRoles, onToggle, idPrefix }) {
  const superAdminSelected = selectedRoles.includes('SUPER_ADMIN');
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {ADMIN_CREATION_ROLES.map((role) => {
          const checked = selectedRoles.includes(role.value);
          const inputId = `${idPrefix}-${role.value.toLowerCase()}`;
          return (
            <label
              key={role.value}
              htmlFor={inputId}
              className="flex cursor-pointer items-center gap-2 rounded-lg border border-fk-border px-3 py-2 text-xs font-medium text-fk-ink transition-colors hover:bg-fk-canvas"
            >
              <input
                id={inputId}
                type="checkbox"
                checked={checked}
                onChange={() => onToggle(role.value)}
                className="h-4 w-4 rounded border-fk-border text-fk-blue focus:ring-fk-blue"
              />
              <span>{role.label}</span>
            </label>
          );
        })}
      </div>
      {superAdminSelected ? (
        <p
          role="note"
          className="rounded-lg border border-fk-gold/50 bg-fk-gold/10 px-3 py-2 text-xs text-gold-text"
        >
          Super Admins have full system access, including payment reversals and managing other admins.
        </p>
      ) : null}
    </div>
  );
}

function RegisterUserDialog({ open, onClose, onCreated }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [validationMsg, setValidationMsg] = useState('');
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  function handleRoleToggle(roleValue) {
    if (!ADMIN_ROLE_VALUES.has(roleValue)) return;
    setValidationMsg('');
    setForm((f) => ({ ...f, roles: toggleRoleValue(extractAdminRoles(f.roles), roleValue) }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const adminRoles = extractAdminRoles(form.roles);
    if (adminRoles.length === 0) {
      setValidationMsg('Select at least one admin role.');
      return;
    }
    try {
      await submit('/api/v1/users', {
        phone: form.phone.trim(),
        email: form.email.trim() || null,
        roles: adminRoles,
        isActive: form.isActive,
      });
      setForm(EMPTY_FORM);
      setValidationMsg('');
      onCreated('Admin account created.');
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create Admin"
      titleClassName="text-base"
      description="Create a Coaching Admin or Super Admin login. To add Teachers, Parents, or Students, use their dedicated pages."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {validationMsg || errorMsg ? (
          <ErrorBanner title="Could not create admin" message={validationMsg || errorMsg} />
        ) : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Account details</h3>
          <p className="text-xs text-fk-muted">Fields marked <span className="text-fk-danger">*</span> are required.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="aphone" required>Phone (login)</Label>
              <Input
                id="aphone"
                value={form.phone}
                onChange={(e) => set('phone', e.target.value)}
                required
                placeholder="+91…"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="aemail">Email</Label>
              <Input
                id="aemail"
                type="email"
                value={form.email}
                onChange={(e) => set('email', e.target.value)}
              />
            </div>
          </div>
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Admin roles &amp; status</h3>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label required>Admin Roles</Label>
              <AdminRoleCheckboxes
                selectedRoles={form.roles}
                onToggle={handleRoleToggle}
                idPrefix="create-role"
              />
            </div>
            <div>
              <label className="flex items-center gap-2 text-sm font-medium text-fk-ink">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => set('isActive', e.target.checked)}
                  className="h-4 w-4 rounded border-fk-border text-fk-blue focus:ring-fk-blue"
                />
                Account is active
              </label>
            </div>
          </div>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={loading || form.roles.length === 0}>
            {loading ? 'Creating…' : 'Create Admin'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function EditUserDialog({ user, isSelf, open, onClose, onSaved }) {
  const [lockedOtherRoles] = useState(() => extractOtherRoles(user?.roles));
  const [form, setForm] = useState(() => ({
    phone: user?.phoneNormalized || '',
    email: user?.email || '',
    roles: [...extractAdminRoles(user?.roles), ...extractOtherRoles(user?.roles)],
  }));
  const [validationMsg, setValidationMsg] = useState('');
  const { submit, loading, errorMsg } = useApiSubmit('PATCH');

  function set(field, value) {
    setValidationMsg('');
    setForm((f) => ({ ...f, [field]: value }));
  }

  function handleAdminRoleToggle(roleValue) {
    if (!ADMIN_ROLE_VALUES.has(roleValue)) return;
    setValidationMsg('');
    setForm((f) => {
      const nextAdminRoles = toggleRoleValue(extractAdminRoles(f.roles), roleValue);
      return { ...f, roles: [...nextAdminRoles, ...lockedOtherRoles] };
    });
  }

  const nextPhone = form.phone.trim();
  const nextEmail = form.email.trim() || null;
  const nextRoles = [...extractAdminRoles(form.roles), ...lockedOtherRoles];
  const origPhone = user?.phoneNormalized || '';
  const origEmail = user?.email || null;
  const phoneChanged = nextPhone !== origPhone;
  const emailChanged = nextEmail !== origEmail;
  const rolesChanged = !sameRoles(nextRoles, user?.roles);
  const willRevokeSessions = phoneChanged || rolesChanged;

  async function handleSubmit(event) {
    event.preventDefault();
    if (!user?.id) return;
    if (nextRoles.length === 0) {
      setValidationMsg('Select at least one role.');
      return;
    }

    const payload = {};
    if (phoneChanged) payload.phone = nextPhone;
    if (emailChanged) payload.email = nextEmail;
    if (rolesChanged) payload.roles = nextRoles;

    if (Object.keys(payload).length === 0) {
      setValidationMsg('No changes made.');
      return;
    }

    try {
      await submit(`/api/v1/users/${user.id}`, payload);
      if (isSelf && willRevokeSessions) {
        resetClientSessionCache();
        window.location.assign('/login');
        return;
      }
      onSaved?.(
        willRevokeSessions
          ? `Updated ${nextPhone} and revoked active sessions.`
          : `Updated email for ${nextPhone}.`
      );
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Edit User & Roles"
      titleClassName="text-base"
      description={user ? `Update login details and admin roles for ${user.phoneNormalized}.` : ''}
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {validationMsg || errorMsg ? (
          <ErrorBanner title="Could not save changes" message={validationMsg || errorMsg} />
        ) : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Account details</h3>
          <p className="text-xs text-fk-muted">Fields marked <span className="text-fk-danger">*</span> are required.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ephone" required>Phone (login)</Label>
              <Input
                id="ephone"
                value={form.phone}
                onChange={(e) => set('phone', e.target.value)}
                required
                placeholder="+91…"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="eemail">Email</Label>
              <Input
                id="eemail"
                type="email"
                value={form.email}
                onChange={(e) => set('email', e.target.value)}
              />
            </div>
          </div>
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Assigned roles</h3>
          <div className="space-y-1.5">
            <Label required={lockedOtherRoles.length === 0}>Admin Roles</Label>
            <AdminRoleCheckboxes
              selectedRoles={nextRoles}
              onToggle={handleAdminRoleToggle}
              idPrefix="edit-role"
            />
          </div>
          {lockedOtherRoles.length > 0 ? (
            <div className="space-y-1.5">
              <Label>Other Portal Roles</Label>
              <div className="flex flex-wrap gap-1.5">
                {lockedOtherRoles.map((role) => {
                  const meta = NON_ADMIN_ROLE_META[role];
                  const chipLabel = meta
                    ? `${meta.label} (managed in ${meta.managedIn})`
                    : `${role} (read-only)`;
                  return (
                    <Badge key={role} variant="default">
                      {chipLabel}
                    </Badge>
                  );
                })}
              </div>
              <p className="text-xs text-fk-muted">
                These roles are preserved automatically when you update admin access.
              </p>
            </div>
          ) : null}
          {nextRoles.length === 0 ? (
            <p className="text-xs text-fk-danger">Select at least one role to save changes.</p>
          ) : null}
          <p className="text-xs text-gold-text">
            {willRevokeSessions
              ? 'Phone or role changes will immediately revoke all active sessions for this user.'
              : 'Email-only updates preserve existing active sessions.'}
          </p>
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={loading || nextRoles.length === 0}>
            {loading ? 'Saving…' : 'Save Changes'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function DeactivateUserDialog({ user, open, onClose, onDeactivated }) {
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  async function handleConfirm() {
    if (!user?.id) return;
    try {
      await submit(`/api/v1/users/${user.id}/deactivate`);
      onDeactivated?.(`Deactivated ${user.phoneNormalized} and revoked active sessions.`);
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Deactivate User"
      titleClassName="text-base"
      description="Deactivating a user immediately revokes their active sessions and blocks OTP sign-in."
    >
      <div className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not deactivate user" message={errorMsg} /> : null}
        {user ? (
          <p className="text-sm text-fk-ink">
            Are you sure you want to deactivate{' '}
            <span className="font-mono font-semibold text-fk-ink">
              {user.phoneNormalized}
            </span>
            ?
          </p>
        ) : null}
        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" onClick={handleConfirm} disabled={loading}>
            {loading ? 'Deactivating…' : 'Confirm Deactivation'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function ReactivateUserDialog({ user, open, onClose, onReactivated }) {
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  async function handleConfirm() {
    if (!user?.id) return;
    try {
      await submit(`/api/v1/users/${user.id}/reactivate`);
      onReactivated?.(`Reactivated ${user.phoneNormalized}.`);
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Reactivate User"
      titleClassName="text-base"
      description="Allow this deactivated user to sign in via WhatsApp OTP again."
    >
      <div className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not reactivate user" message={errorMsg} /> : null}
        {user ? (
          <p className="text-sm text-fk-ink">
            Reactivate account{' '}
            <span className="font-mono font-semibold text-fk-ink">
              {user.phoneNormalized}
            </span>
            ?
          </p>
        ) : null}
        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" onClick={handleConfirm} disabled={loading}>
            {loading ? 'Reactivating…' : 'Confirm Reactivation'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function RevokeSessionsDialog({ user, isSelf, open, onClose, onRevoked }) {
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  async function handleConfirm() {
    if (!user?.id) return;
    try {
      const res = await submit('/api/v1/auth/session/revoke', { userId: user.id });
      if (isSelf) {
        resetClientSessionCache();
        window.location.assign('/login');
        return;
      }
      const count = res?.data?.revokedCount ?? 0;
      onRevoked?.(`Revoked ${count} active session(s) for ${user.phoneNormalized}.`);
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Revoke Active Sessions"
      titleClassName="text-base"
      description="Force-logout every active browser or device session for this user without deactivating their account."
    >
      <div className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not revoke sessions" message={errorMsg} /> : null}
        {user ? (
          <p className="text-sm text-fk-ink">
            Revoke all active sessions for{' '}
            <span className="font-mono font-semibold text-fk-ink">
              {user.phoneNormalized}
            </span>
            ?
          </p>
        ) : null}
        {isSelf ? (
          <p className="rounded-lg border border-fk-gold bg-fk-gold/10 p-3 text-xs text-gold-text">
            Warning: this is your own account. Revoking your sessions will sign you out immediately.
          </p>
        ) : null}
        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" onClick={handleConfirm} disabled={loading}>
            {loading ? 'Revoking…' : 'Revoke All Sessions'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function UserDetailDialog({ userId, open, onClose }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open || !userId) return undefined;
    let cancelled = false;
    async function load() {
      setLoading(true);
      setErrorMsg('');
      try {
        const res = await apiFetch(`/api/v1/users/${userId}`);
        if (!cancelled) setDetail(res?.data ?? null);
      } catch (err) {
        if (!cancelled) setErrorMsg(err?.message || 'Unable to load user details.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [open, userId]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="User Details & Linked Profiles"
      titleClassName="text-base"
      description="Identity record and hydrated cross-database portal profiles."
    >
      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : errorMsg ? (
        <ErrorBanner title="Could not load user" message={errorMsg} />
      ) : !detail ? (
        <EmptyState variant="plain" title="No details" description="Select a user to inspect." />
      ) : (
        <div className="space-y-5 text-sm">
          <div className="grid gap-3 rounded-xl border border-line bg-cream/40 p-3.5 sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-fk-muted">Phone</p>
              <p className="mt-0.5 font-mono text-xs text-fk-ink">{detail.phoneNormalized}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-fk-muted">Email</p>
              <p className="mt-0.5 text-fk-ink">{detail.email || '—'}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-fk-muted">Status</p>
              <Badge variant={detail.isActive ? 'success' : 'default'} className="mt-0.5">
                {detail.isActive ? 'ACTIVE' : 'INACTIVE'}
              </Badge>
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-fk-muted">Assigned Roles</p>
            <div className="flex flex-wrap gap-1.5">
              {(detail.roles || []).map((r) => (
                <Badge key={r} variant="default">
                  {r}
                </Badge>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-fk-muted">Linked Domain Profiles</p>
            <div className="space-y-2 rounded-xl border border-line bg-cream/40 p-3.5">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-fk-muted">Student Profile</span>
                {detail.profiles?.studentId ? (
                  <Link
                    href={`/admin/students/${detail.profiles.studentId}`}
                    className="text-xs font-semibold text-fk-blue hover:underline"
                  >
                    View Student Profile →
                  </Link>
                ) : (
                  <span className="text-xs text-fk-muted">Not linked</span>
                )}
              </div>
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-fk-muted">Teacher Profile</span>
                {detail.profiles?.teacherProfileId ? (
                  <Link
                    href={`/admin/teachers/${detail.profiles.teacherProfileId}`}
                    className="text-xs font-semibold text-fk-blue hover:underline"
                  >
                    View Teacher Profile →
                  </Link>
                ) : (
                  <span className="text-xs text-fk-muted">Not linked</span>
                )}
              </div>
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-fk-muted">Parent Profile</span>
                {detail.profiles?.parentProfileId ? (
                  <Link
                    href={`/admin/parents/${detail.profiles.parentProfileId}`}
                    className="text-xs font-semibold text-fk-blue hover:underline"
                  >
                    View Parent Profile →
                  </Link>
                ) : (
                  <span className="text-xs text-fk-muted">Not linked</span>
                )}
              </div>
            </div>
          </div>

          <div className={FORM_FOOTER}>
            <Button type="button" variant="outline" onClick={onClose}>Close</Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

export default function AdminUsersPage() {
  const {
    sessionData,
    loading: sessionLoading,
    errorMsg: sessionError,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'super_admin' });
  const isAuthorized = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const [filters, setFilters] = useState({ role: '', isActive: '' });
  const list = usePaginatedList(isAuthorized ? '/api/v1/users' : null, {
    search: true,
    pageSize: 25,
    filters,
  });

  const users = list.data;
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [deactivateTarget, setDeactivateTarget] = useState(null);
  const [reactivateTarget, setReactivateTarget] = useState(null);
  const [revokeTarget, setRevokeTarget] = useState(null);
  const [detailUserId, setDetailUserId] = useState(null);
  const { toast, showToast, clearToast } = useToastState();
  const anyModalOpen =
    dialogOpen ||
    Boolean(editTarget || deactivateTarget || reactivateTarget || revokeTarget || detailUserId);
  const activeFilterCount =
    (filters.role ? 1 : 0) + (filters.isActive ? 1 : 0) + (list.searchInput.trim() ? 1 : 0);

  function clearFilters() {
    setFilters({ role: '', isActive: '' });
    list.setSearchInput('');
  }

  function handleMutationSuccess(msg) {
    if (msg) {
      showToast({ variant: 'success', title: 'Account updated', message: msg });
    }
    list.reload();
  }

  if (sessionLoading) {
    return (
      <PageContainer size="wide" padding="default">
        <LoadingSkeleton rows={4} />
      </PageContainer>
    );
  }

  if (sessionError || !sessionData) {
    return (
      <PageContainer size="wide" padding="default">
        <ErrorBanner
          title="Session check failed"
          message={sessionError || 'Please sign in again.'}
          onRetry={handleRetry}
        />
      </PageContainer>
    );
  }

  return (
    <PortalShell
      roleName="SUPER_ADMIN"
      roleLabel="Super Administrator"
      pageTitle="Users & Admins"
      activePath="/admin/users"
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
          allowedRoles={['SUPER_ADMIN']}
          targetPortalKey="super_admin"
          targetPortalLabel="Super Admin"
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="User management is restricted to Super Admins."
        />
      ) : (
        <div className="space-y-5 lg:space-y-6">
          {toast ? (
            <ToastBanner
              variant={toast.variant}
              title={toast.title}
              message={toast.message}
              onDismiss={clearToast}
            />
          ) : null}

          <PageHeader
            title="Users & Admins"
            description="New admins are created here. Teachers, Parents, and Students are added from their own pages."
            actions={
              <span className="hidden shrink-0 lg:inline-flex">
                <button
                  type="button"
                  onClick={() => setDialogOpen(true)}
                  className={PRIMARY_ACTION_CLASS}
                >
                  <PlusIcon className="h-4 w-4" />
                  <span>Create Admin</span>
                </button>
              </span>
            }
          />

          <Card>
            <CardHeader className="pb-3">
              <h2 className="font-serif text-lg font-semibold text-navy">Admin &amp; User Accounts</h2>
              <CardDescription className="text-xs sm:text-sm">
                {list.total > 0
                  ? `${list.total} login account${list.total === 1 ? '' : 's'} registered.`
                  : 'Inspect linked profiles, update roles, or manage sessions.'}
              </CardDescription>
            </CardHeader>
            <ListControls
              filters={
                <>
                  <Select
                    value={filters.role}
                    onChange={(e) => setFilters((f) => ({ ...f, role: e.target.value }))}
                    className="w-full sm:h-9 sm:w-40"
                    aria-label="Filter by role"
                  >
                    <option value="">All accounts</option>
                    <option>SUPER_ADMIN</option>
                    <option>COACHING_ADMIN</option>
                    <option>TEACHER</option>
                    <option>STUDENT</option>
                    <option>PARENT</option>
                  </Select>
                  <Select
                    value={filters.isActive}
                    onChange={(e) => setFilters((f) => ({ ...f, isActive: e.target.value }))}
                    className="w-full sm:h-9 sm:w-36"
                    aria-label="Filter by active status"
                  >
                    <option value="">Any status</option>
                    <option value="1">Active</option>
                    <option value="0">Inactive</option>
                  </Select>
                </>
              }
              searchInput={list.searchInput}
              onSearchChange={list.setSearchInput}
              searchPlaceholder="Search by phone or email…"
              activeFilterCount={activeFilterCount}
              onClearFilters={clearFilters}
              page={list.page}
              totalPages={list.totalPages}
              total={list.total}
              pageSize={list.pageSize}
              onPageChange={list.setPage}
              loading={Boolean(list.isFetching)}
              refreshing={Boolean(list.isRefreshing)}
              showPagination={false}
            />
            <CardContent className="p-0">
              {list.loading ? (
                <LoadingSkeleton variant="table" rows={6} columns={7} />
              ) : list.errorMsg ? (
                <div className="p-4">
                  <ErrorBanner title="Could not load users" message={list.errorMsg} onRetry={list.reload} />
                </div>
              ) : users.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    variant="plain"
                    title="No users"
                    description="User accounts will appear here once created."
                  />
                </div>
              ) : (
                <>
                  <div className="hidden lg:block">
                    <Table variant="plain" refreshing={Boolean(list.isRefreshing)}>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Sl No</TableHead>
                          <TableHead>Phone</TableHead>
                          <TableHead>Email</TableHead>
                          <TableHead>Roles</TableHead>
                          <TableHead>Created</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {users.map((u, i) => {
                          const isSelf = u.id === sessionData.user.id;
                          return (
                            <TableRow key={u.id}>
                              <TableCell className="whitespace-nowrap text-fk-muted">
                                {(list.page - 1) * list.pageSize + i + 1}
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-xs">
                                {u.phoneNormalized}
                              </TableCell>
                              <TableCell>{u.email || '—'}</TableCell>
                              <TableCell>
                                <div className="flex flex-wrap gap-1.5">
                                  {(u.roles || []).map((r) => (
                                    <Badge key={r} variant="default" className="whitespace-nowrap">
                                      {r}
                                    </Badge>
                                  ))}
                                </div>
                              </TableCell>
                              <TableCell className="whitespace-nowrap font-mono text-xs text-fk-muted">
                                {u.createdAt ? u.createdAt.slice(0, 10) : '—'}
                              </TableCell>
                              <TableCell>
                                <Badge variant={u.isActive ? 'success' : 'default'}>
                                  {u.isActive ? 'ACTIVE' : 'INACTIVE'}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-right">
                                <div className="flex flex-wrap justify-end gap-1.5">
                                  <Button variant="outline" size="sm" onClick={() => setDetailUserId(u.id)}>
                                    Details
                                  </Button>
                                  <Button variant="outline" size="sm" onClick={() => setEditTarget(u)}>
                                    Edit Roles
                                  </Button>
                                  {u.isActive ? (
                                    <Button variant="outline" size="sm" onClick={() => setRevokeTarget(u)}>
                                      Revoke Sessions
                                    </Button>
                                  ) : null}
                                  {u.isActive && !isSelf ? (
                                    <Button variant="destructive" size="sm" onClick={() => setDeactivateTarget(u)}>
                                      Deactivate
                                    </Button>
                                  ) : null}
                                  {!u.isActive ? (
                                    <Button variant="secondary" size="sm" onClick={() => setReactivateTarget(u)}>
                                      Reactivate
                                    </Button>
                                  ) : null}
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  <ul className={cn('space-y-2.5 p-3.5 transition-opacity duration-150 sm:p-4 lg:hidden', list.isRefreshing && 'opacity-60')}>
                    {users.map((u) => {
                      const isSelf = u.id === sessionData.user.id;
                      return (
                        <li
                          key={u.id}
                          className="space-y-2.5 rounded-xl border border-line bg-cream/40 px-3.5 py-3 transition-colors hover:border-navy/30 hover:bg-cream-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-mono text-sm font-semibold text-navy">{u.phoneNormalized}</p>
                              <p className="truncate text-xs text-fk-muted">
                                {u.email || 'No email'} · {u.createdAt ? u.createdAt.slice(0, 10) : '—'}
                              </p>
                            </div>
                            <Badge variant={u.isActive ? 'success' : 'default'} className="shrink-0">
                              {u.isActive ? 'ACTIVE' : 'INACTIVE'}
                            </Badge>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {(u.roles || []).map((r) => (
                              <Badge key={r} variant="default">
                                {r}
                              </Badge>
                            ))}
                          </div>

                          <div className="grid grid-cols-2 gap-2 pt-0.5">
                            <Button
                              variant="outline"
                              size="sm"
                              className="max-sm:min-h-[44px]"
                              onClick={() => setDetailUserId(u.id)}
                            >
                              Details
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="max-sm:min-h-[44px]"
                              onClick={() => setEditTarget(u)}
                            >
                              Edit Roles
                            </Button>
                            {u.isActive ? (
                              <Button
                                variant="outline"
                                size="sm"
                                className={cn('max-sm:min-h-[44px]', isSelf ? 'col-span-2' : '')}
                                onClick={() => setRevokeTarget(u)}
                              >
                                Revoke Sessions
                              </Button>
                            ) : null}
                            {u.isActive && !isSelf ? (
                              <Button
                                variant="destructive"
                                size="sm"
                                className="max-sm:min-h-[44px]"
                                onClick={() => setDeactivateTarget(u)}
                              >
                                Deactivate
                              </Button>
                            ) : null}
                            {!u.isActive ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                className="col-span-2 max-sm:min-h-[44px]"
                                onClick={() => setReactivateTarget(u)}
                              >
                                Reactivate
                              </Button>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </CardContent>
            <div className="border-t border-fk-border px-4 py-3 sm:px-5">
              <ListPagination
                page={list.page}
                totalPages={list.totalPages}
                total={list.total}
                pageSize={list.pageSize}
                onPageChange={list.setPage}
                loading={Boolean(list.isFetching)}
                refreshing={Boolean(list.isRefreshing)}
              />
            </div>
          </Card>
        </div>
      )}

      {dialogOpen ? (
        <RegisterUserDialog
          open
          onClose={() => setDialogOpen(false)}
          onCreated={handleMutationSuccess}
        />
      ) : null}
      {editTarget ? (
        <EditUserDialog
          key={editTarget.id}
          user={editTarget}
          isSelf={editTarget.id === sessionData?.user?.id}
          open
          onClose={() => setEditTarget(null)}
          onSaved={handleMutationSuccess}
        />
      ) : null}
      <DeactivateUserDialog
        user={deactivateTarget}
        open={Boolean(deactivateTarget)}
        onClose={() => setDeactivateTarget(null)}
        onDeactivated={handleMutationSuccess}
      />
      <ReactivateUserDialog
        user={reactivateTarget}
        open={Boolean(reactivateTarget)}
        onClose={() => setReactivateTarget(null)}
        onReactivated={handleMutationSuccess}
      />
      <RevokeSessionsDialog
        user={revokeTarget}
        isSelf={Boolean(revokeTarget && revokeTarget.id === sessionData?.user?.id)}
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onRevoked={handleMutationSuccess}
      />
      <UserDetailDialog
        userId={detailUserId}
        open={Boolean(detailUserId)}
        onClose={() => setDetailUserId(null)}
      />
      {isAuthorized && !anyModalOpen ? (
        <button
          type="button"
          onClick={() => setDialogOpen(true)}
          aria-label="Create Admin"
          className="fixed bottom-24 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-fk-blue text-fk-surface shadow-lg shadow-fk-blue/40 transition-transform active:scale-95 lg:hidden"
        >
          <PlusIcon className="h-6 w-6" />
        </button>
      ) : null}
    </PortalShell>
  );
}
