'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { useApiList } from '@/lib/auth/use-api-list';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const ALL_ROLES = [
  { value: 'SUPER_ADMIN', label: 'Super Admin' },
  { value: 'COACHING_ADMIN', label: 'Coaching Admin' },
  { value: 'TEACHER', label: 'Teacher' },
  { value: 'PARENT', label: 'Parent' },
  { value: 'STUDENT', label: 'Student' },
];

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

function RoleCheckboxes({ selectedRoles, onToggle, idPrefix }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {ALL_ROLES.map((role) => {
        const checked = selectedRoles.includes(role.value);
        const inputId = `${idPrefix}-${role.value.toLowerCase()}`;
        return (
          <label
            key={role.value}
            htmlFor={inputId}
            className="flex cursor-pointer items-center gap-2 rounded-lg border border-fk-border px-3 py-2 text-xs font-medium text-fk-ink transition-colors hover:bg-fk-canvas   "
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
    setValidationMsg('');
    setForm((f) => ({ ...f, roles: toggleRoleValue(f.roles, roleValue) }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (form.roles.length === 0) {
      setValidationMsg('Select at least one role.');
      return;
    }
    try {
      await submit('/api/v1/users', {
        phone: form.phone.trim(),
        email: form.email.trim() || null,
        roles: form.roles,
        isActive: form.isActive,
      });
      setForm(EMPTY_FORM);
      setValidationMsg('');
      onCreated('User account created.');
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Create User"
      titleClassName="text-base"
      description="Register a login account and assign one or more portal roles."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {validationMsg || errorMsg ? (
          <ErrorBanner title="Could not create user" message={validationMsg || errorMsg} />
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
          <h3 className="text-sm font-semibold text-fk-ink">Roles &amp; status</h3>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label required>Assigned Roles</Label>
              <RoleCheckboxes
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
            {loading ? 'Creating…' : 'Create User'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function EditUserDialog({ user, open, onClose, onSaved }) {
  const [form, setForm] = useState(() => ({
    phone: user?.phoneNormalized || '',
    email: user?.email || '',
    roles: Array.isArray(user?.roles) ? [...user.roles] : [],
  }));
  const [validationMsg, setValidationMsg] = useState('');
  const { submit, loading, errorMsg } = useApiSubmit('PATCH');

  function set(field, value) {
    setValidationMsg('');
    setForm((f) => ({ ...f, [field]: value }));
  }

  function handleRoleToggle(roleValue) {
    setValidationMsg('');
    setForm((f) => ({ ...f, roles: toggleRoleValue(f.roles, roleValue) }));
  }

  const nextPhone = form.phone.trim();
  const nextEmail = form.email.trim() || null;
  const origPhone = user?.phoneNormalized || '';
  const origEmail = user?.email || null;
  const phoneChanged = nextPhone !== origPhone;
  const emailChanged = nextEmail !== origEmail;
  const rolesChanged = !sameRoles(form.roles, user?.roles);
  const willRevokeSessions = phoneChanged || rolesChanged;

  async function handleSubmit(event) {
    event.preventDefault();
    if (!user?.id) return;
    if (form.roles.length === 0) {
      setValidationMsg('Select at least one role.');
      return;
    }

    const payload = {};
    if (phoneChanged) payload.phone = nextPhone;
    if (emailChanged) payload.email = nextEmail;
    if (rolesChanged) payload.roles = form.roles;

    if (Object.keys(payload).length === 0) {
      setValidationMsg('No changes made.');
      return;
    }

    try {
      await submit(`/api/v1/users/${user.id}`, payload);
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
      description={user ? `Update login details and assigned roles for ${user.phoneNormalized}.` : ''}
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
            <Label required>Assigned Roles</Label>
            <RoleCheckboxes
              selectedRoles={form.roles}
              onToggle={handleRoleToggle}
              idPrefix="edit-role"
            />
          </div>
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
          <Button type="submit" disabled={loading || form.roles.length === 0}>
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
        <div className="space-y-6 text-sm">
          <div className="grid gap-3 rounded-lg border border-fk-border p-3 sm:grid-cols-2 ">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-fk-muted">User ID</p>
              <p className="mt-0.5 break-all font-mono text-xs text-fk-ink ">{detail.id}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-fk-muted">Phone</p>
              <p className="mt-0.5 font-mono text-xs text-fk-ink ">{detail.phoneNormalized}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-fk-muted">Email</p>
              <p className="mt-0.5 text-fk-ink ">{detail.email || '—'}</p>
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
                <span
                  key={r}
                  className="inline-flex items-center whitespace-nowrap rounded-md border border-fk-border bg-fk-canvas px-2 py-0.5 text-[11px] font-medium text-fk-muted   "
                >
                  {r}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-fk-muted">Linked Domain Profiles</p>
            <div className="space-y-2 rounded-lg border border-fk-border p-3 ">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-fk-muted ">Student Profile</span>
                {detail.profiles?.studentId ? (
                  <Link
                    href={`/admin/students/${detail.profiles.studentId}`}
                    className="font-mono text-xs text-fk-blue hover:underline "
                  >
                    {detail.profiles.studentId}
                  </Link>
                ) : (
                  <span className="text-xs text-fk-muted">Not linked</span>
                )}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-fk-muted ">Teacher Profile</span>
                {detail.profiles?.teacherProfileId ? (
                  <Link
                    href={`/admin/teachers/${detail.profiles.teacherProfileId}`}
                    className="font-mono text-xs text-fk-blue hover:underline "
                  >
                    {detail.profiles.teacherProfileId}
                  </Link>
                ) : (
                  <span className="text-xs text-fk-muted">Not linked</span>
                )}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-fk-muted ">Parent Profile</span>
                {detail.profiles?.parentProfileId ? (
                  <Link
                    href="/admin/parents"
                    className="font-mono text-xs text-fk-blue hover:underline "
                  >
                    {detail.profiles.parentProfileId}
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
  const activeCount = useApiList(isAuthorized ? '/api/v1/users?isActive=1&pageSize=1' : null);
  const inactiveCount = useApiList(isAuthorized ? '/api/v1/users?isActive=0&pageSize=1' : null);

  const users = list.data;
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [deactivateTarget, setDeactivateTarget] = useState(null);
  const [reactivateTarget, setReactivateTarget] = useState(null);
  const [revokeTarget, setRevokeTarget] = useState(null);
  const [detailUserId, setDetailUserId] = useState(null);
  const [statusMsg, setStatusMsg] = useState('');
  const anyModalOpen =
    dialogOpen ||
    Boolean(editTarget || deactivateTarget || reactivateTarget || revokeTarget || detailUserId);

  function handleMutationSuccess(msg) {
    setStatusMsg(msg || '');
    list.reload();
    activeCount.reload();
    inactiveCount.reload();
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
        <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
          {statusMsg ? (
            <p role="status" className="rounded-xl border border-fk-green bg-fk-green/10 px-4 py-3 text-sm text-fk-green   ">
              {statusMsg}
            </p>
          ) : null}

          <Card>
            <CardHeader className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 sm:py-4">
              <div className="min-w-0">
                <CardTitle>All Users</CardTitle>
                <CardDescription className="text-xs sm:text-sm">Login accounts, assigned roles, and session controls.</CardDescription>
              </div>
              <span className="hidden lg:inline-flex">
                <Button onClick={() => setDialogOpen(true)} size="sm" className="shrink-0">
                  Create User
                </Button>
              </span>
            </CardHeader>
            <ListControls
              filters={
                <>
                  <Select
                    value={filters.role}
                    onChange={(e) => setFilters((f) => ({ ...f, role: e.target.value }))}
                    className="h-9 w-full sm:w-40"
                    aria-label="Filter by role"
                  >
                    <option value="">All roles</option>
                    <option>SUPER_ADMIN</option>
                    <option>COACHING_ADMIN</option>
                    <option>TEACHER</option>
                    <option>STUDENT</option>
                    <option>PARENT</option>
                  </Select>
                  <Select
                    value={filters.isActive}
                    onChange={(e) => setFilters((f) => ({ ...f, isActive: e.target.value }))}
                    className="h-9 w-full sm:w-36"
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
              page={list.page}
              totalPages={list.totalPages}
              total={list.total}
              pageSize={list.pageSize}
              onPageChange={list.setPage}
              loading={list.loading}
              showPagination={false}
            />
            <CardContent className="p-0">
              {list.loading ? (
                <div className="p-4"><LoadingSkeleton rows={4} /></div>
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
                <Table variant="plain">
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
                                <span
                                  key={r}
                                  className="inline-flex items-center whitespace-nowrap rounded-md border border-fk-border bg-fk-canvas px-2 py-0.5 text-[11px] font-medium text-fk-muted   "
                                >
                                  {r}
                                </span>
                              ))}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap font-mono text-xs text-fk-muted ">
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
              )}
            </CardContent>
            <div className="border-t border-fk-border px-4 py-3 lg:px-5 ">
              <ListPagination
                page={list.page}
                totalPages={list.totalPages}
                total={list.total}
                pageSize={list.pageSize}
                onPageChange={list.setPage}
                loading={list.loading}
              />
            </div>
          </Card>
        </div>
      )}

      <RegisterUserDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onCreated={handleMutationSuccess}
      />
      {editTarget ? (
        <EditUserDialog
          key={editTarget.id}
          user={editTarget}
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
          aria-label="Create User"
          className="fixed bottom-24 right-4 z-50 flex h-12 w-12 items-center justify-center rounded-full bg-fk-blue text-fk-surface shadow-lg shadow-fk-blue/40 transition-transform active:scale-95 lg:hidden"
        >
          <PlusIcon className="h-6 w-6" />
        </button>
      ) : null}
    </PortalShell>
  );
}
