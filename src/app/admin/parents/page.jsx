'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const EMPTY_FORM = {
  linkExisting: false,
  phone: '',
  loginPhone: '',
  email: '',
  fullName: '',
  relationshipType: 'Father',
};

function RegisterParentDialog({ open, onClose, onCreated, isSuperAdmin }) {
  const [form, setForm] = useState(() => ({ ...EMPTY_FORM, linkExisting: !isSuperAdmin }));
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const phone = form.phone.trim();
    const loginPhone = form.loginPhone.trim() || phone;
    const parentPayload = {
      fullName: form.fullName.trim(),
      phoneNormalized: phone,
      email: form.email.trim() || null,
      relationshipType: form.relationshipType,
    };

    try {
      if (form.linkExisting || !isSuperAdmin) {
        await submit('/api/v1/parents', {
          ...parentPayload,
          ...(loginPhone !== phone ? { loginPhone } : {}),
        });
      } else {
        let userId = null;
        try {
          const userRes = await submit('/api/v1/users', {
            phone,
            email: form.email.trim() || null,
            roles: ['PARENT'],
            isActive: true,
          });
          userId = userRes?.data?.id ?? null;
        } catch (err) {
          if (err?.status !== 409) {
            throw err;
          }
        }

        await submit(
          '/api/v1/parents',
          userId ? { ...parentPayload, userId } : parentPayload
        );
      }

      setForm({ ...EMPTY_FORM, linkExisting: !isSuperAdmin });
      onCreated?.();
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  const linkingExisting = form.linkExisting || !isSuperAdmin;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Register Parent"
      description="Create a guardian profile linked to a new or existing registered user phone."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}

        {isSuperAdmin ? (
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={form.linkExisting}
              onChange={(e) => set('linkExisting', e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            Link to existing registered user (by phone)
          </label>
        ) : (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Links to an existing login account by phone. Ask a Super Admin to create new user accounts or grant the PARENT role first.
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="pphone">Phone</Label>
            <Input id="pphone" value={form.phone} onChange={(e) => set('phone', e.target.value)} required placeholder="+91…" />
          </div>
          {linkingExisting ? (
            <div className="space-y-1.5">
              <Label htmlFor="plogin">Existing Login Phone (optional if same)</Label>
              <Input
                id="plogin"
                value={form.loginPhone}
                onChange={(e) => set('loginPhone', e.target.value)}
                placeholder="Same as Phone"
              />
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="pemail">Email</Label>
              <Input id="pemail" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="pfn">Full Name</Label>
            <Input id="pfn" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="prel">Relationship</Label>
            <Select id="prel" value={form.relationshipType} onChange={(e) => set('relationshipType', e.target.value)}>
              <option>Father</option>
              <option>Mother</option>
              <option>Guardian</option>
            </Select>
          </div>
        </div>

        {linkingExisting ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Ensure the target user holds the PARENT role in Users &amp; Admins to access the Parent portal.
          </p>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Registering…' : 'Register Parent'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function EditParentDialog({ parent, open, onClose, onSaved }) {
  const [form, setForm] = useState(() => ({
    fullName: parent?.fullName || '',
    phone: parent?.phoneNormalized || '',
    email: parent?.email || '',
    relationshipType: parent?.relationshipType || 'Father',
  }));
  const { submit, loading, errorMsg } = useApiSubmit('PATCH');

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!parent?.id) return;
    try {
      await submit(`/api/v1/parents/${parent.id}`, {
        fullName: form.fullName.trim(),
        phoneNormalized: form.phone.trim(),
        email: form.email.trim() || null,
        relationshipType: form.relationshipType,
      });
      onSaved?.();
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Edit Parent" description={parent ? `Update ${parent.fullName}'s profile.` : ''}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="ep-name">Full Name</Label>
            <Input id="ep-name" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ep-phone">Contact Phone</Label>
            <Input id="ep-phone" value={form.phone} onChange={(e) => set('phone', e.target.value)} required placeholder="+91…" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ep-email">Email</Label>
            <Input id="ep-email" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ep-rel">Relationship</Label>
            <Select id="ep-rel" value={form.relationshipType} onChange={(e) => set('relationshipType', e.target.value)}>
              <option>Father</option>
              <option>Mother</option>
              <option>Guardian</option>
            </Select>
          </div>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Updates guardian profile and contact details. To change the WhatsApp OTP login phone, edit the linked account in Users &amp; Admins.
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Saving…' : 'Save Changes'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function LinkStudentDialog({ parent, open, onClose, onLinked }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [studentResults, setStudentResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [isPrimary, setIsPrimary] = useState(true);
  const [verificationStatus, setVerificationStatus] = useState('VERIFIED');
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 250);
    return () => clearTimeout(id);
  }, [searchTerm]);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    async function run() {
      setSearching(true);
      try {
        const qs = new URLSearchParams({ page: '1', pageSize: '25' });
        if (debouncedSearch) qs.set('search', debouncedSearch);
        const res = await apiFetch(`/api/v1/students?${qs.toString()}`);
        if (!cancelled) {
          setStudentResults(Array.isArray(res?.data) ? res.data : []);
        }
      } catch {
        if (!cancelled) setStudentResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }
    run();
    return () => {
      cancelled = true;
    };
  }, [open, debouncedSearch]);

  async function handleSubmit(event) {
    event.preventDefault();
    if (!parent?.id || !studentId) return;
    try {
      await submit(`/api/v1/parents/${parent.id}/students`, {
        studentId,
        isPrimary,
        verificationStatus,
      });
      setStudentId('');
      setSearchTerm('');
      onLinked?.();
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Link Student" description={parent ? `Link a student to ${parent.fullName}.` : ''}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMsg ? <p className="text-sm text-rose-600 dark:text-rose-400">{errorMsg}</p> : null}
        <div className="space-y-1.5">
          <Label htmlFor="lsearch">Search Students (name or admission number)</Label>
          <Input
            id="lsearch"
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search across all students…"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lstudent">Student</Label>
          <Select id="lstudent" value={studentId} onChange={(e) => setStudentId(e.target.value)} required>
            <option value="">Select a student…</option>
            {studentResults.map((s) => (
              <option key={s.id} value={s.id}>{s.fullName} ({s.admissionNumber})</option>
            ))}
          </Select>
          {searching ? <p className="text-xs text-slate-500">Searching students…</p> : null}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="lstatus">Verification</Label>
            <Select id="lstatus" value={verificationStatus} onChange={(e) => setVerificationStatus(e.target.value)}>
              <option value="VERIFIED">VERIFIED</option>
              <option value="PENDING">PENDING</option>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lprimary">Primary</Label>
            <Select id="lprimary" value={isPrimary ? '1' : '0'} onChange={(e) => setIsPrimary(e.target.value === '1')}>
              <option value="1">Yes</option>
              <option value="0">No</option>
            </Select>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading || !studentId}>{loading ? 'Linking…' : 'Link Student'}</Button>
        </div>
      </form>
    </Dialog>
  );
}

function LinkedChildrenDialog({ parent, open, onClose, onChanged, onOpenLink }) {
  const parentId = parent?.id || '';
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(Boolean(open && parentId));
  const [errorMsg, setErrorMsg] = useState('');
  const [busyStudentId, setBusyStudentId] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  function loadDetail() {
    if (!open || !parentId) return;
    setLoading(true);
    setErrorMsg('');
    setReloadTick((t) => t + 1);
  }

  useEffect(() => {
    if (!open || !parentId) return undefined;
    let cancelled = false;
    apiFetch(`/api/v1/parents/${parentId}`)
      .then((res) => {
        if (cancelled) return;
        setDetail(res?.data ?? null);
        setErrorMsg('');
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err?.message || 'Unable to load linked children.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, parentId, reloadTick]);

  async function handlePatchLink(child, patch) {
    if (!parentId || !child?.studentId) return;
    setBusyStudentId(child.studentId);
    setErrorMsg('');
    try {
      await apiFetch(`/api/v1/parents/${parentId}/students/${child.studentId}`, {
        method: 'PATCH',
        body: patch,
      });
      loadDetail();
      onChanged?.();
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to update child link.');
    } finally {
      setBusyStudentId('');
    }
  }

  async function handleUnlink(child) {
    if (!parentId || !child?.studentId) return;
    setBusyStudentId(child.studentId);
    setErrorMsg('');
    try {
      await apiFetch(`/api/v1/parents/${parentId}/students/${child.studentId}`, {
        method: 'DELETE',
      });
      loadDetail();
      onChanged?.();
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to unlink student.');
    } finally {
      setBusyStudentId('');
    }
  }

  const children = Array.isArray(detail?.children) ? detail.children : [];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Linked Children"
      description={parent ? `Manage student links and verification status for ${parent.fullName}.` : ''}
      className="max-w-2xl"
    >
      <div className="space-y-4">
        {errorMsg ? <ErrorBanner title="Action failed" message={errorMsg} onRetry={loadDetail} /> : null}
        {loading ? (
          <LoadingSkeleton rows={3} />
        ) : children.length === 0 ? (
          <EmptyState
            title="No students linked"
            description="Link a student to grant this guardian Parent Portal access."
            action={
              onOpenLink ? (
                <Button
                  size="sm"
                  onClick={() => {
                    onClose();
                    onOpenLink(parent);
                  }}
                >
                  Link Student
                </Button>
              ) : null
            }
          />
        ) : (
          <div className="space-y-2.5">
            {children.map((child) => {
              const busy = busyStudentId === child.studentId;
              const isVerified = child.verificationStatus === 'VERIFIED';
              return (
                <div
                  key={child.linkId || child.studentId}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 p-3 sm:flex-row sm:items-center dark:border-slate-700"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/admin/students/${child.studentId}`}
                        className="text-sm font-semibold text-slate-900 hover:text-blue-600 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                      >
                        {child.fullName}
                      </Link>
                      <Badge variant={isVerified ? 'success' : 'warning'}>
                        {child.verificationStatus}
                      </Badge>
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {child.isPrimary ? 'Primary' : 'Secondary'}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                      {child.admissionNumber} · {child.lifecycleStatus}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        handlePatchLink(child, {
                          verificationStatus: isVerified ? 'PENDING' : 'VERIFIED',
                        })
                      }
                    >
                      {isVerified ? 'Set Pending' : 'Verify'}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => handlePatchLink(child, { isPrimary: !child.isPrimary })}
                    >
                      {child.isPrimary ? 'Unset Primary' : 'Make Primary'}
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={busy}
                      onClick={() => handleUnlink(child)}
                    >
                      Unlink
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex justify-between gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              onClose();
              onOpenLink?.(parent);
            }}
          >
            Link Another Student
          </Button>
          <Button type="button" variant="outline" onClick={onClose}>Close</Button>
        </div>
      </div>
    </Dialog>
  );
}

export default function AdminParentsPage() {
  const {
    sessionData,
    loading: sessionLoading,
    errorMsg: sessionError,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'admin' });
  const isAuthorized = hasAnyRole(sessionData, ['SUPER_ADMIN', 'COACHING_ADMIN']);
  const list = usePaginatedList(isAuthorized ? '/api/v1/parents' : null, { search: true, pageSize: 25 });
  const parents = list.data;
  const [registerOpen, setRegisterOpen] = useState(false);
  const [linkTarget, setLinkTarget] = useState(null);
  const [editTarget, setEditTarget] = useState(null);
  const [childrenTarget, setChildrenTarget] = useState(null);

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

  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';
  const canManage = isAuthorized;
  const linkedOnPage = parents.filter((p) => Number(p.linkedChildrenCount ?? 0) > 0).length;

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Parents"
      activePath="/admin/parents"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <PortalRoleGuard
        sessionData={sessionData}
        allowedRoles={['SUPER_ADMIN', 'COACHING_ADMIN']}
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
      >
        <div className="space-y-3.5 sm:space-y-6 lg:space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <SectionHeader
              title="Parents"
              description="Manage guardian profiles, linked children, and verification status."
              className="mb-0 hidden flex-1 border-b-0 pb-0 sm:flex"
            />
            {canManage ? (
              <Button onClick={() => setRegisterOpen(true)} className="shrink-0">Register Parent</Button>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <StatCard title="Total Parents" value={list.loading ? '—' : list.total} subtitle="Guardian profiles" />
            <StatCard title="With Children" value={list.loading ? '—' : linkedOnPage} subtitle="On current page" />
          </div>

          <Card>
            <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
              <CardTitle>Parent Directory</CardTitle>
              <CardDescription>Guardian accounts. Inspect or manage linked students and verification status.</CardDescription>
            </CardHeader>
            <ListControls
              searchInput={list.searchInput}
              onSearchChange={list.setSearchInput}
              searchPlaceholder="Search by name or phone…"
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
                  <ErrorBanner title="Could not load parents" message={list.errorMsg} onRetry={list.reload} />
                </div>
              ) : parents.length === 0 ? (
                <div className="p-4">
                  <EmptyState variant="plain" title="No parents" description="Register a parent to create a guardian account." />
                </div>
              ) : (
                <Table variant="plain">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Phone</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Relationship</TableHead>
                      <TableHead>Linked Children</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {parents.map((p) => {
                      const childCount = p.linkedChildrenCount;
                      return (
                        <TableRow key={p.id}>
                          <TableCell className="font-medium text-slate-900 dark:text-slate-100">{p.fullName}</TableCell>
                          <TableCell className="font-mono text-xs text-slate-600 dark:text-slate-400">{p.phoneNormalized}</TableCell>
                          <TableCell>{p.email || '—'}</TableCell>
                          <TableCell>{p.relationshipType}</TableCell>
                          <TableCell className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                            {typeof childCount === 'number' ? `${childCount} linked` : 'View'}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              {canManage ? (
                                <Button variant="outline" size="sm" onClick={() => setChildrenTarget(p)}>
                                  Children
                                </Button>
                              ) : null}
                              {canManage ? (
                                <Button variant="outline" size="sm" onClick={() => setEditTarget(p)}>
                                  Edit
                                </Button>
                              ) : null}
                              {canManage ? (
                                <Button variant="outline" size="sm" onClick={() => setLinkTarget(p)}>
                                  Link Student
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
            <div className="border-t border-slate-100 px-4 py-3 lg:px-5 dark:border-slate-700">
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

        <RegisterParentDialog
          key={isSuperAdmin ? 'sa' : 'ca'}
          open={registerOpen}
          onClose={() => setRegisterOpen(false)}
          onCreated={list.reload}
          isSuperAdmin={isSuperAdmin}
        />
        {editTarget ? (
          <EditParentDialog
            key={editTarget.id}
            parent={editTarget}
            open
            onClose={() => setEditTarget(null)}
            onSaved={list.reload}
          />
        ) : null}
        <LinkStudentDialog
          parent={linkTarget}
          open={Boolean(linkTarget)}
          onClose={() => setLinkTarget(null)}
          onLinked={list.reload}
        />
        {childrenTarget ? (
          <LinkedChildrenDialog
            key={childrenTarget.id}
            parent={childrenTarget}
            open
            onClose={() => setChildrenTarget(null)}
            onChanged={list.reload}
            onOpenLink={(p) => setLinkTarget(p)}
          />
        ) : null}
      </PortalRoleGuard>
    </PortalShell>
  );
}
