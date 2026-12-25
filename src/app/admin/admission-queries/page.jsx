'use client';

import Link from 'next/link';
import { useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatStrip } from '@/components/data-display/stat-strip';
import { ListControls, ListPagination } from '@/components/layout/list-controls';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageHeader } from '@/components/layout/PageHeader';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { MessageCircleIcon } from '@/components/ui/icons';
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
import { Textarea } from '@/components/ui/textarea';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { hasAnyRole } from '@/lib/portals';

const STATUS_OPTIONS = [
  { value: 'NEW', label: 'New', badgeVariant: 'warning' },
  { value: 'CONTACTED', label: 'Contacted', badgeVariant: 'info' },
  { value: 'ADMITTED', label: 'Admitted', badgeVariant: 'success' },
  { value: 'CLOSED', label: 'Closed', badgeVariant: 'default' },
];

const STATUS_META = Object.fromEntries(STATUS_OPTIONS.map((item) => [item.value, item]));

const PROGRAM_TYPE_LABELS = {
  COACHING_AND_MESS: 'Coaching + Mess',
  COACHING_ONLY: 'Coaching Only',
};

const DATE_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata',
});

const FORM_FOOTER =
  'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:items-center sm:justify-between';

function formatProgramType(programType) {
  return PROGRAM_TYPE_LABELS[programType] || programType || '—';
}

function getStatusMeta(status) {
  return STATUS_META[status] || { value: status || 'UNKNOWN', label: status || '—', badgeVariant: 'default' };
}

function formatEnquiryDate(isoString) {
  if (!isoString) return '—';
  const parsed = new Date(isoString);
  if (!Number.isFinite(parsed.getTime())) return '—';
  return DATE_FORMATTER.format(parsed);
}

function formatEnquiryDateTime(isoString) {
  if (!isoString) return '—';
  const parsed = new Date(isoString);
  if (!Number.isFinite(parsed.getTime())) return '—';
  return DATE_TIME_FORMATTER.format(parsed);
}

function sanitizePhoneDigits(phone) {
  return String(phone || '').replace(/\D/g, '');
}

function toLocalTenDigitPhone(phone) {
  const digits = sanitizePhoneDigits(phone);
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function buildSafeTelHref(phone) {
  const digits = sanitizePhoneDigits(phone);
  if (!digits) return '';
  return `tel:+${digits}`;
}

function buildSafeWhatsAppHref(phone) {
  const digits = sanitizePhoneDigits(phone);
  if (!digits) return '';
  const waDigits = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${waDigits}`;
}

function buildConvertToAdmissionHref(item) {
  const localPhone = toLocalTenDigitPhone(item?.phoneNormalized);
  const params = new URLSearchParams();
  if (item?.studentName) params.set('fullName', item.studentName);
  if (localPhone) params.set('contactPhone', localPhone);
  if (item?.parentName) params.set('parentFullName', item.parentName);
  if (localPhone) params.set('parentPhone', localPhone);
  const query = params.toString();
  return query ? `/admin/students/new?${query}` : '/admin/students/new';
}

function QueryDetailDialog({ item, onClose, onSaved, onDeleted }) {
  const [status, setStatus] = useState(item.status || 'NEW');
  const [adminNotes, setAdminNotes] = useState(item.adminNotes || '');
  const [validationMsg, setValidationMsg] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const patchApi = useApiSubmit('PATCH');
  const deleteApi = useApiSubmit('DELETE');
  const isBusy = patchApi.loading || deleteApi.loading;

  const statusMeta = getStatusMeta(item.status);
  const telHref = buildSafeTelHref(item.phoneNormalized);
  const waHref = buildSafeWhatsAppHref(item.phoneNormalized);
  const convertHref = buildConvertToAdmissionHref(item);

  const normalizedOriginalNotes = (item.adminNotes || '').trim() || null;
  const normalizedNextNotes = adminNotes.trim() || null;
  const statusChanged = status !== item.status;
  const notesChanged = normalizedNextNotes !== normalizedOriginalNotes;
  const hasChanges = statusChanged || notesChanged;

  async function handleSave(event) {
    event.preventDefault();
    setValidationMsg('');

    if (!hasChanges) {
      setValidationMsg('No changes made.');
      return;
    }

    const payload = {};
    if (statusChanged) payload.status = status;
    if (notesChanged) payload.adminNotes = normalizedNextNotes;

    try {
      await patchApi.submit(`/api/v1/admission-queries/${item.id}`, payload);
      onSaved?.(`Updated enquiry ${item.referenceCode}.`);
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  async function handleConfirmDelete() {
    setValidationMsg('');
    try {
      await deleteApi.submit(`/api/v1/admission-queries/${item.id}`);
      onDeleted?.(`Deleted enquiry ${item.referenceCode}.`);
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  const inlineError = validationMsg || patchApi.errorMsg || deleteApi.errorMsg;

  return (
    <Dialog
      open
      onClose={isBusy ? undefined : onClose}
      title={`Enquiry ${item.referenceCode}`}
      titleClassName="text-base"
      description="Review parent details, follow up directly, or update status and notes."
    >
      <div className="space-y-5">
        {inlineError ? <ErrorBanner title="Action could not be completed" message={inlineError} /> : null}

        <section className="space-y-3 rounded-xl border border-line bg-cream/40 p-3.5 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-fk-muted">Enquiry Status</span>
            <Badge variant={statusMeta.badgeVariant}>{statusMeta.label}</Badge>
          </div>

          <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="font-medium uppercase tracking-wide text-fk-muted">Student Name</dt>
              <dd className="mt-0.5 break-words font-semibold text-fk-ink">{item.studentName || '—'}</dd>
            </div>
            <div className="min-w-0">
              <dt className="font-medium uppercase tracking-wide text-fk-muted">Parent / Guardian</dt>
              <dd className="mt-0.5 break-words text-fk-ink">{item.parentName || '—'}</dd>
            </div>
            <div className="min-w-0">
              <dt className="font-medium uppercase tracking-wide text-fk-muted">Target Class</dt>
              <dd className="mt-0.5 text-fk-ink">{item.targetClass || '—'}</dd>
            </div>
            <div className="min-w-0">
              <dt className="font-medium uppercase tracking-wide text-fk-muted">Option</dt>
              <dd className="mt-0.5 text-fk-ink">{formatProgramType(item.programType)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="font-medium uppercase tracking-wide text-fk-muted">Mobile</dt>
              <dd className="mt-0.5 font-mono text-fk-ink">{item.phoneNormalized || '—'}</dd>
            </div>
            <div className="min-w-0">
              <dt className="font-medium uppercase tracking-wide text-fk-muted">Received</dt>
              <dd className="mt-0.5 text-fk-ink">{formatEnquiryDateTime(item.createdAt)}</dd>
            </div>
            <div className="min-w-0 sm:col-span-2">
              <dt className="font-medium uppercase tracking-wide text-fk-muted">Last Updated</dt>
              <dd className="mt-0.5 text-fk-ink">{formatEnquiryDateTime(item.updatedAt)}</dd>
            </div>
            <div className="min-w-0 sm:col-span-2">
              <dt className="font-medium uppercase tracking-wide text-fk-muted">Message</dt>
              <dd className="mt-0.5 whitespace-pre-wrap break-words text-fk-ink">
                {item.message || 'No additional message provided.'}
              </dd>
            </div>
          </dl>
        </section>

        <div className="flex flex-wrap gap-2">
          {telHref ? (
            <a
              href={telHref}
              className={buttonVariants({ variant: 'outline', size: 'sm', className: 'max-sm:min-h-[44px]' })}
            >
              Call Parent
            </a>
          ) : null}
          {waHref ? (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({ variant: 'outline', size: 'sm', className: 'max-sm:min-h-[44px]' })}
            >
              <MessageCircleIcon className="h-3.5 w-3.5 text-wa" />
              <span>WhatsApp</span>
            </a>
          ) : null}
          <Link
            href={convertHref}
            className={buttonVariants({ variant: 'secondary', size: 'sm', className: 'max-sm:min-h-[44px]' })}
          >
            Convert to Admission
          </Link>
        </div>

        <form onSubmit={handleSave} className="space-y-4 border-t border-fk-border pt-4">
          <div className="space-y-1.5">
            <Label htmlFor="query-status">Status</Label>
            <Select
              id="query-status"
              value={status}
              onChange={(e) => {
                setValidationMsg('');
                setStatus(e.target.value);
              }}
              disabled={isBusy}
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="query-admin-notes">Admin Notes</Label>
              <span className="text-[11px] tabular-nums text-fk-muted">{adminNotes.length}/1000</span>
            </div>
            <Textarea
              id="query-admin-notes"
              rows={3}
              maxLength={1000}
              value={adminNotes}
              onChange={(e) => {
                setValidationMsg('');
                setAdminNotes(e.target.value);
              }}
              placeholder="Add follow-up notes, call outcome, or admission remarks…"
              disabled={isBusy}
            />
          </div>

          {confirmingDelete ? (
            <div
              role="alert"
              className="space-y-3 rounded-xl border border-fk-danger bg-fk-danger/10 p-3.5 text-xs text-fk-danger"
            >
              <p className="font-semibold">
                Delete enquiry <span className="font-mono">{item.referenceCode}</span>? This cannot be undone.
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmingDelete(false)}
                  disabled={deleteApi.loading}
                >
                  Cancel Delete
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  onClick={handleConfirmDelete}
                  disabled={deleteApi.loading}
                >
                  {deleteApi.loading ? 'Deleting…' : 'Confirm Delete'}
                </Button>
              </div>
            </div>
          ) : null}

          <div className={FORM_FOOTER}>
            <div className="flex flex-wrap gap-2">
              {!confirmingDelete ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setValidationMsg('');
                    setConfirmingDelete(true);
                  }}
                  disabled={isBusy}
                  className="text-fk-danger hover:bg-fk-danger/10 hover:text-fk-danger"
                >
                  Delete Enquiry
                </Button>
              ) : null}
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button type="button" variant="outline" onClick={onClose} disabled={isBusy}>
                Cancel
              </Button>
              <Button type="submit" disabled={isBusy}>
                {patchApi.loading ? 'Saving…' : 'Save Changes'}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </Dialog>
  );
}

export default function AdminAdmissionQueriesPage() {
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

  const [statusFilter, setStatusFilter] = useState('');
  const [selectedItem, setSelectedItem] = useState(null);
  const { toast, showToast, clearToast } = useToastState();

  const list = usePaginatedList(isAuthorized ? '/api/v1/admission-queries' : null, {
    search: true,
    pageSize: 20,
    filters: { status: statusFilter },
  });

  const queries = list.data;
  const counts = list.meta?.counts || {};
  const activeFilterCount = (statusFilter ? 1 : 0) + (list.searchInput.trim() ? 1 : 0);

  const statItems = [
    { label: 'Total', value: counts.total ?? 0, color: 'ink' },
    { label: 'New', value: counts.new ?? 0, color: 'gold' },
    { label: 'Contacted', value: counts.contacted ?? 0, color: 'blue' },
    { label: 'Admitted', value: counts.admitted ?? 0, color: 'green' },
  ];

  function handleClearFilters() {
    setStatusFilter('');
    list.setSearchInput('');
  }

  function handleMutationSuccess(message) {
    showToast({ variant: 'success', title: 'Saved', message });
    list.reload();
  }

  function handleDeleteSuccess(message) {
    showToast({ variant: 'success', title: 'Deleted', message });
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
      pageTitle="Admission Query"
      activePath="/admin/admission-queries"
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
          restrictedMessage="Admission queries are restricted to Super Admins."
        />
      ) : (
        <div className="min-w-0 space-y-5 lg:space-y-6">
          {toast ? (
            <ToastBanner
              variant={toast.variant}
              title={toast.title}
              message={toast.message}
              onDismiss={clearToast}
            />
          ) : null}

          <PageHeader
            title="Admission Queries"
            description="Review enquiries submitted from the public landing page."
            actions={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={list.reload}
                disabled={list.loading}
                className="shrink-0 max-sm:min-h-[44px]"
              >
                Refresh
              </Button>
            }
          />

          <StatStrip items={statItems} />

          <Card className="min-w-0">
            <ListControls
              filters={
                <Select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-full sm:h-9 sm:w-44"
                  aria-label="Filter by enquiry status"
                >
                  <option value="">All Statuses</option>
                  {STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              }
              searchInput={list.searchInput}
              onSearchChange={list.setSearchInput}
              searchPlaceholder="Search ref, student, parent, or mobile..."
              activeFilterCount={activeFilterCount}
              onClearFilters={handleClearFilters}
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
                <LoadingSkeleton variant="table" rows={6} columns={9} />
              ) : list.errorMsg ? (
                <div className="p-4">
                  <ErrorBanner
                    title="Could not load admission queries"
                    message={list.errorMsg}
                    onRetry={list.reload}
                  />
                </div>
              ) : queries.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    variant="plain"
                    title="No admission queries found"
                    description={
                      activeFilterCount > 0
                        ? 'Try clearing your search or status filter.'
                        : 'New enquiries submitted on the public landing page will appear here.'
                    }
                  />
                </div>
              ) : (
                <>
                  <div className="hidden lg:block">
                    <Table variant="plain" refreshing={Boolean(list.isRefreshing)}>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-14 pl-4 pr-2">Sl No</TableHead>
                          <TableHead>Ref</TableHead>
                          <TableHead>Student &amp; Parent</TableHead>
                          <TableHead>Class</TableHead>
                          <TableHead>Option</TableHead>
                          <TableHead>Mobile</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Received</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {queries.map((item, i) => {
                          const statusMeta = getStatusMeta(item.status);
                          return (
                            <TableRow key={item.id}>
                              <TableCell className="w-14 pl-4 pr-2 text-fk-muted tabular-nums">
                                {(list.page - 1) * list.pageSize + i + 1}
                              </TableCell>
                              <TableCell className="font-mono text-[11px] font-medium text-fk-ink">
                                {item.referenceCode}
                              </TableCell>
                              <TableCell className="min-w-[160px] max-w-[260px] whitespace-normal">
                                <p className="break-words font-semibold text-fk-ink">
                                  {item.studentName || '—'}
                                </p>
                                <p className="break-words text-[11px] text-fk-muted">
                                  Parent: {item.parentName || '—'}
                                </p>
                              </TableCell>
                              <TableCell>{item.targetClass || '—'}</TableCell>
                              <TableCell>{formatProgramType(item.programType)}</TableCell>
                              <TableCell className="font-mono text-[11px]">
                                {item.phoneNormalized || '—'}
                              </TableCell>
                              <TableCell>
                                <Badge variant={statusMeta.badgeVariant}>{statusMeta.label}</Badge>
                              </TableCell>
                              <TableCell className="text-fk-muted">
                                {formatEnquiryDate(item.createdAt)}
                              </TableCell>
                              <TableCell className="text-right">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setSelectedItem(item)}
                                >
                                  View / Update
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  <ul className={list.isRefreshing ? 'space-y-2.5 p-3.5 opacity-60 transition-opacity duration-150 sm:p-4 lg:hidden' : 'space-y-2.5 p-3.5 transition-opacity duration-150 sm:p-4 lg:hidden'}>
                    {queries.map((item) => {
                      const statusMeta = getStatusMeta(item.status);
                      const telHref = buildSafeTelHref(item.phoneNormalized);
                      return (
                        <li
                          key={item.id}
                          className="sms-cv-row space-y-2.5 rounded-xl border border-line bg-cream/40 px-3.5 py-3 transition-colors hover:border-navy/30 hover:bg-cream-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-xs font-medium text-fk-ink">
                              {item.referenceCode}
                            </span>
                            <Badge variant={statusMeta.badgeVariant}>{statusMeta.label}</Badge>
                          </div>

                          <div className="min-w-0 space-y-0.5">
                            <p className="break-words text-sm font-semibold text-navy">
                              {item.studentName || '—'}
                            </p>
                            <p className="break-words text-xs text-fk-muted">
                              Parent: {item.parentName || '—'}
                            </p>
                            <p className="text-xs text-fk-muted">
                              {item.targetClass || '—'} · {formatProgramType(item.programType)} ·{' '}
                              {formatEnquiryDate(item.createdAt)}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {telHref ? (
                              <a
                                href={telHref}
                                className={buttonVariants({
                                  variant: 'outline',
                                  size: 'sm',
                                  className: 'flex-1 font-mono text-xs max-sm:min-h-[44px]',
                                })}
                              >
                                {item.phoneNormalized}
                              </a>
                            ) : null}
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => setSelectedItem(item)}
                              className="flex-1 max-sm:min-h-[44px]"
                            >
                              View / Update
                            </Button>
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

      {selectedItem ? (
        <QueryDetailDialog
          key={selectedItem.id}
          item={selectedItem}
          onClose={() => setSelectedItem(null)}
          onSaved={handleMutationSuccess}
          onDeleted={handleDeleteSuccess}
        />
      ) : null}
    </PortalShell>
  );
}
