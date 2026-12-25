'use client';

import Link from 'next/link';
import { useState } from 'react';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { PlusIcon } from '@/components/ui/icons';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { hasAnyRole } from '@/lib/portals';

const EMPTY_FORM = {
  phone: '',
  email: '',
  fullName: '',
  relationshipType: 'Father',
};

const FORM_FOOTER = 'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:justify-end';

function RegisterParentDialog({ open, onClose, onCreated }) {
  const [form, setForm] = useState(() => ({ ...EMPTY_FORM }));
  const { submit, loading, errorMsg } = useApiSubmit('POST');

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const phone = form.phone.trim();
    const parentPayload = {
      fullName: form.fullName.trim(),
      phoneNormalized: phone,
      email: form.email.trim() || null,
      relationshipType: form.relationshipType,
    };

    try {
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

      setForm({ ...EMPTY_FORM });
      onCreated?.();
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Register Parent"
      titleClassName="text-base"
      description="Add a guardian, then link them to a student."
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        {errorMsg ? <ErrorBanner title="Could not register parent" message={errorMsg} /> : null}

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fk-ink">Parent details</h3>
          <p className="text-xs text-fk-muted">Fields marked <span className="text-fk-danger">*</span> are required.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pfn" required>Full Name</Label>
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
            <div className="space-y-1.5">
              <Label htmlFor="pphone" required>Phone (login)</Label>
              <Input id="pphone" value={form.phone} onChange={(e) => set('phone', e.target.value)} required placeholder="10-digit mobile or +91…" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pemail">Email</Label>
              <Input id="pemail" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} placeholder="name@example.com" />
            </div>
          </div>
        </section>

        <p className="text-xs text-fk-muted">
          A login account with the PARENT role is created automatically from the phone number.
        </p>

        <div className={FORM_FOOTER}>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>{loading ? 'Registering…' : 'Register Parent'}</Button>
        </div>
      </form>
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
        <div className="space-y-5 lg:space-y-6">
          <PageHeader
            title="Parents"
            description="Guardian accounts. Inspect or manage linked students and verification status."
            actions={
              isSuperAdmin ? (
                <span className="hidden shrink-0 lg:inline-flex">
                  <button
                    type="button"
                    onClick={() => setRegisterOpen(true)}
                    className={PRIMARY_ACTION_CLASS}
                  >
                    <PlusIcon className="h-4 w-4" />
                    <span>Register Parent</span>
                  </button>
                </span>
              ) : null
            }
          />

          <Card>
            <CardHeader className="pb-3">
              <h2 className="font-serif text-lg font-semibold text-navy">Parent Directory</h2>
              <CardDescription className="text-xs sm:text-sm">
                {list.total > 0
                  ? `${list.total} guardian account${list.total === 1 ? '' : 's'} registered.`
                  : 'Search and manage guardian records.'}
              </CardDescription>
            </CardHeader>
            <ListControls
              searchInput={list.searchInput}
              onSearchChange={list.setSearchInput}
              searchPlaceholder="Search by name or phone…"
              activeFilterCount={list.searchInput.trim() ? 1 : 0}
              onClearFilters={() => list.setSearchInput('')}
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
                <LoadingSkeleton variant="table" rows={6} columns={6} />
              ) : list.errorMsg ? (
                <div className="p-4">
                  <ErrorBanner title="Could not load parents" message={list.errorMsg} onRetry={list.reload} />
                </div>
              ) : parents.length === 0 ? (
                <div className="p-4">
                  <EmptyState variant="plain" title="No parents" description="Register a parent to create a guardian account." />
                </div>
              ) : (
                <>
                  <div className="hidden lg:block">
                    <Table variant="plain" refreshing={Boolean(list.isRefreshing)}>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Sl No</TableHead>
                          <TableHead>Name</TableHead>
                          <TableHead>Phone</TableHead>
                          <TableHead>Email</TableHead>
                          <TableHead>Relationship</TableHead>
                          <TableHead>Linked Children</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {parents.map((p, i) => {
                          const childCount = p.linkedChildrenCount;
                          return (
                            <TableRow key={p.id}>
                              <TableCell className="whitespace-nowrap text-fk-muted">
                                {(list.page - 1) * list.pageSize + i + 1}
                              </TableCell>
                              <TableCell className="font-medium text-fk-ink">
                                <Link href={`/admin/parents/${p.id}`} className="hover:text-fk-blue hover:underline">
                                  {p.fullName}
                                </Link>
                              </TableCell>
                              <TableCell className="font-mono text-xs text-fk-muted">{p.phoneNormalized}</TableCell>
                              <TableCell>{p.email || '—'}</TableCell>
                              <TableCell>{p.relationshipType}</TableCell>
                              <TableCell className="text-xs text-fk-muted tabular-nums">
                                {typeof childCount === 'number' ? `${childCount} linked` : 'View'}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  <ul className={list.isRefreshing ? 'space-y-2.5 p-3.5 opacity-60 transition-opacity duration-150 sm:p-4 lg:hidden' : 'space-y-2.5 p-3.5 transition-opacity duration-150 sm:p-4 lg:hidden'}>
                    {parents.map((p) => {
                      const childCount = p.linkedChildrenCount;
                      return (
                        <li
                          key={p.id}
                          className="sms-cv-row rounded-xl border border-line bg-cream/40 px-3.5 py-3 transition-colors hover:border-navy/30 hover:bg-cream-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <Link
                                href={`/admin/parents/${p.id}`}
                                className="inline-flex min-h-[28px] items-center text-sm font-semibold text-navy hover:text-fk-blue hover:underline"
                              >
                                {p.fullName}
                              </Link>
                              <p className="font-mono text-xs text-fk-muted">{p.phoneNormalized}</p>
                            </div>
                            <Badge variant="default" className="shrink-0">{p.relationshipType || 'Guardian'}</Badge>
                          </div>
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-fk-muted">
                            <span className="truncate">{p.email || 'No email'}</span>
                            <span className="font-medium text-fk-ink tabular-nums">
                              {typeof childCount === 'number' ? `${childCount} linked` : 'View children'}
                            </span>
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

        <RegisterParentDialog
          key={isSuperAdmin ? 'sa' : 'ca'}
          open={registerOpen}
          onClose={() => setRegisterOpen(false)}
          onCreated={list.reload}
        />
        {isSuperAdmin && !registerOpen ? (
          <button
            type="button"
            onClick={() => setRegisterOpen(true)}
            aria-label="Register Parent"
            className="fixed bottom-24 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-fk-blue text-fk-surface shadow-lg shadow-fk-blue/40 transition-transform active:scale-95 lg:hidden"
          >
            <PlusIcon className="h-6 w-6" />
          </button>
        ) : null}
      </PortalRoleGuard>
    </PortalShell>
  );
}
