'use client';

import Link from 'next/link';
import { useRouter, useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { CloseIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const RELATIONSHIPS = ['Father', 'Mother', 'Guardian'];
const FORM_FOOTER = 'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

function Field({ label, value, mono }) {
  return (
    <div>
      <div className="text-xs font-semibold uppercase tracking-wider text-fk-muted">{label}</div>
      <div className={mono ? 'mt-1 break-all font-mono text-xs text-fk-ink' : 'mt-1 text-fk-ink'}>
        {value || '—'}
      </div>
    </div>
  );
}

export default function AdminParentDetailPage() {
  const params = useParams();
  const parentId = params?.id;
  const router = useRouter();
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
  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const canManage = isAuthorized;
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';

  const [parent, setParent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [editOpen, setEditOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState('');
  const [deleteErr, setDeleteErr] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [busyStudentId, setBusyStudentId] = useState('');
  const [childErr, setChildErr] = useState('');
  const { toast, showToast, clearToast } = useToastState();

  useEffect(() => {
    if (!parentId || !isAuthorized) return undefined;
    let cancelled = false;
    async function run() {
      setLoading(true);
      try {
        const res = await apiFetch(`/api/v1/parents/${parentId}`);
        if (cancelled) return;
        setParent(res?.data ?? null);
        setLoadError('');
      } catch (err) {
        if (!cancelled) setLoadError(err?.message || 'Unable to load parent.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    run();
    return () => {
      cancelled = true;
    };
  }, [parentId, isAuthorized, reloadKey]);

  async function handlePatchLink(child, patch) {
    if (!parentId || !child?.studentId) return;
    setBusyStudentId(child.studentId);
    setChildErr('');
    try {
      await apiFetch(`/api/v1/parents/${parentId}/students/${child.studentId}`, {
        method: 'PATCH',
        body: patch,
      });
      setReloadKey((k) => k + 1);
      showToast({ variant: 'success', title: 'Child link updated', message: 'Changes saved.' });
    } catch (err) {
      setChildErr(err?.message || 'Unable to update child link.');
    } finally {
      setBusyStudentId('');
    }
  }

  async function handleUnlink(child) {
    if (!parentId || !child?.studentId) return;
    setBusyStudentId(child.studentId);
    setChildErr('');
    try {
      await apiFetch(`/api/v1/parents/${parentId}/students/${child.studentId}`, { method: 'DELETE' });
      setReloadKey((k) => k + 1);
      showToast({ variant: 'success', title: 'Student unlinked', message: 'The link was removed.' });
    } catch (err) {
      setChildErr(err?.message || 'Unable to unlink student.');
    } finally {
      setBusyStudentId('');
    }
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
        <ErrorBanner title="Session check failed" message={sessionError || 'Please sign in again.'} onRetry={handleRetry} />
      </PageContainer>
    );
  }

  const children = Array.isArray(parent?.children) ? parent.children : [];

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Parent Detail"
      activePath="/admin/parents"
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
          allowedRoles={['SUPER_ADMIN', 'COACHING_ADMIN']}
          onSwitchPortal={switchPortal}
          switchingPortal={switchingPortal}
          restrictedMessage="Parent record details are restricted to institute administrators."
        />
      ) : (
        <div className="space-y-5 lg:space-y-6">
          {toast ? (
            <ToastBanner variant={toast.variant} title={toast.title} message={toast.message} onDismiss={clearToast} />
          ) : null}

          {loading ? (
            <LoadingSkeleton rows={6} />
          ) : loadError ? (
            <ErrorBanner title="Could not load parent" message={loadError} onRetry={() => setReloadKey((k) => k + 1)} />
          ) : !parent ? (
            <EmptyState title="Parent not found" description="This parent may have been removed or is outside your scope." />
          ) : (
            <>
              <PageHeader
                showTitle
                title={
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <span>{parent.fullName || '—'}</span>
                    <Badge variant="default">{parent.relationshipType || 'Guardian'}</Badge>
                  </span>
                }
                actions={
                  <>
                    {canManage ? (
                      <Button
                        variant="outline"
                        size="sm"
                        className="max-sm:min-h-[44px]"
                        onClick={() => setEditOpen(true)}
                      >
                        Edit
                      </Button>
                    ) : null}
                    <Link
                      href="/admin/parents"
                      aria-label="Close and go back"
                      className={buttonVariants({ variant: 'ghost', size: 'icon' })}
                    >
                      <CloseIcon className="h-4 w-4" />
                    </Link>
                  </>
                }
              />

              <Card>
                <CardContent className="grid gap-4 text-sm sm:grid-cols-3">
                  <Field label="Phone" value={parent.phoneNormalized} mono />
                  <Field label="Email" value={parent.email} />
                  <Field label="Linked Children" value={children.length} />
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-col gap-2 pb-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-serif text-lg font-semibold text-navy">Linked Children</h2>
                    <CardDescription>Students connected to this parent or guardian.</CardDescription>
                  </div>
                  {canManage ? (
                    <Button
                      size="sm"
                      className="shrink-0 max-sm:min-h-[44px]"
                      onClick={() => setLinkOpen(true)}
                    >
                      Link Student
                    </Button>
                  ) : null}
                </CardHeader>
                <CardContent className="space-y-3 pt-0">
                  {childErr ? (
                    <ErrorBanner title="Action failed" message={childErr} />
                  ) : null}
                  {children.length === 0 ? (
                    <EmptyState
                      variant="plain"
                      title="No students linked yet"
                      description="Use Link Student above to connect a student to this guardian."
                    />
                  ) : (
                    <div className="space-y-2.5">
                      {children.map((child) => {
                        const busy = busyStudentId === child.studentId;
                        const isVerified = child.verificationStatus === 'VERIFIED';
                        return (
                          <div
                            key={child.linkId || child.studentId}
                            className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-cream/40 px-3.5 py-3 transition-colors hover:border-navy/30 hover:bg-cream-2 sm:flex-row sm:items-center"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <Link
                                  href={`/admin/students/${child.studentId}`}
                                  className="text-sm font-semibold text-navy hover:text-fk-blue hover:underline"
                                >
                                  {child.fullName}
                                </Link>
                                <Badge variant={isVerified ? 'success' : 'warning'}>{child.verificationStatus}</Badge>
                                <span className="text-xs font-medium text-fk-muted">
                                  {child.isPrimary ? 'Primary' : 'Secondary'}
                                </span>
                              </div>
                              <p className="mt-0.5 font-mono text-xs text-fk-muted">
                                {child.admissionNumber} · {child.lifecycleStatus}
                              </p>
                            </div>
                            {canManage ? (
                              <div className="flex shrink-0 flex-wrap gap-2">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="max-sm:min-h-[44px]"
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
                                  className="max-sm:min-h-[44px]"
                                  disabled={busy}
                                  onClick={() => handlePatchLink(child, { isPrimary: !child.isPrimary })}
                                >
                                  {child.isPrimary ? 'Unset Primary' : 'Make Primary'}
                                </Button>
                                <Button
                                  variant="destructive"
                                  size="sm"
                                  className="max-sm:min-h-[44px]"
                                  disabled={busy}
                                  onClick={() => handleUnlink(child)}
                                >
                                  Unlink
                                </Button>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>

              {canManage ? (
                <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-fk-danger">Delete parent</p>
                    <p className="text-xs text-fk-muted">
                      Permanently remove this parent and unlink all children. This cannot be undone.
                    </p>
                  </div>
                  <Button
                    variant="destructive"
                    size="sm"
                    className="shrink-0 max-sm:min-h-[44px]"
                    onClick={() => {
                      setDeleteText('');
                      setDeleteErr('');
                      setDeleteOpen(true);
                    }}
                  >
                    Delete parent
                  </Button>
                </div>
              ) : null}

              {editOpen ? (
                <EditParentDialog
                  parent={parent}
                  open
                  onClose={() => setEditOpen(false)}
                  onSaved={() => {
                    setReloadKey((k) => k + 1);
                    showToast({ variant: 'success', title: 'Parent updated', message: 'Profile changes saved.' });
                  }}
                />
              ) : null}

              {linkOpen ? (
                <LinkStudentDialog
                  parent={parent}
                  open
                  onClose={() => setLinkOpen(false)}
                  onLinked={() => {
                    setReloadKey((k) => k + 1);
                    showToast({ variant: 'success', title: 'Student linked', message: 'The student was linked.' });
                  }}
                />
              ) : null}

              {deleteOpen ? (
                <Dialog
                  open
                  onClose={() => {
                    if (!deleteBusy) setDeleteOpen(false);
                  }}
                  title={`Delete ${parent.fullName} (parent)`}
                  titleClassName="text-base"
                  description="This permanently removes the parent and unlinks all children."
                >
                  <div className="space-y-4">
                    {deleteErr ? <ErrorBanner title="Delete failed" message={deleteErr} /> : null}
                    <p className="text-sm text-fk-muted">
                      Type <span className="font-mono font-semibold text-fk-ink">{parent.fullName}</span> to confirm.
                    </p>
                    <div className="space-y-1.5">
                      <Label htmlFor="delete-parent-detail-confirm">Confirmation</Label>
                      <Input
                        id="delete-parent-detail-confirm"
                        value={deleteText}
                        onChange={(e) => setDeleteText(e.target.value)}
                        placeholder={parent.fullName}
                        hasError={Boolean(deleteErr)}
                      />
                    </div>
                    <div className={FORM_FOOTER}>
                      <Button type="button" variant="outline" disabled={deleteBusy} onClick={() => setDeleteOpen(false)}>
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        disabled={deleteBusy || deleteText !== parent.fullName}
                        onClick={async () => {
                          setDeleteBusy(true);
                          setDeleteErr('');
                          try {
                            await apiFetch(`/api/v1/parents/${parent.id}`, { method: 'DELETE' });
                            setDeleteOpen(false);
                            router.push('/admin/parents');
                          } catch (err) {
                            setDeleteErr(err?.message || 'Unable to delete parent.');
                          } finally {
                            setDeleteBusy(false);
                          }
                        }}
                      >
                        {deleteBusy ? 'Deleting…' : 'Delete parent'}
                      </Button>
                    </div>
                  </div>
                </Dialog>
              ) : null}
            </>
          )}
        </div>
      )}
    </PortalShell>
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
      /* inline error */
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Edit Parent" titleClassName="text-base" description="Update the guardian's profile and contact details.">
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not save changes" message={errorMsg} /> : null}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Parent details</h3>
          <p className="text-xs text-fk-muted">Fields marked <span className="text-fk-danger">*</span> are required.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ep-name" required>Full Name</Label>
              <Input id="ep-name" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ep-phone" required>Contact Phone</Label>
              <Input id="ep-phone" value={form.phone} onChange={(e) => set('phone', e.target.value)} required placeholder="10-digit mobile number" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ep-email">Email</Label>
              <Input id="ep-email" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="name@example.com" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ep-rel">Relationship</Label>
              <Select id="ep-rel" value={form.relationshipType} onChange={(e) => set('relationshipType', e.target.value)}>
                {RELATIONSHIPS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </Select>
            </div>
          </div>
          <p className="text-xs text-fk-muted">
            To change the WhatsApp OTP login phone, edit the linked account in Users &amp; Admins.
          </p>
        </section>
        <div className={FORM_FOOTER}>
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
      /* inline error */
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Link Student" titleClassName="text-base" description={parent ? `Link a student to ${parent.fullName}.` : ''}>
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not link student" message={errorMsg} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Find the student</h3>
          <p className="text-xs text-fk-muted">Search by name, then pick the matching student.</p>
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
            <Label htmlFor="lstudent" required>Student</Label>
            <Select id="lstudent" value={studentId} onChange={(e) => setStudentId(e.target.value)} required>
              <option value="">Select a student…</option>
              {studentResults.map((s) => (
                <option key={s.id} value={s.id}>{s.fullName} ({s.admissionNumber})</option>
              ))}
            </Select>
            {searching ? <p className="text-xs text-fk-muted">Searching students…</p> : null}
          </div>
        </section>

        <div className="border-t border-fk-border" />

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Link settings</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="lstatus">Verification</Label>
              <Select id="lstatus" value={verificationStatus} onChange={(e) => setVerificationStatus(e.target.value)}>
                <option value="VERIFIED">Verified</option>
                <option value="PENDING">Pending</option>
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
        </section>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading || !studentId}>{loading ? 'Linking…' : 'Link Student'}</Button>
        </div>
      </form>
    </Dialog>
  );
}