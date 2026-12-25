'use client';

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
import {
  formatNoticeDate,
  getNoticeCategoryMeta,
  NOTICE_CATEGORY_OPTIONS,
  PinGlyph,
} from '@/components/notices/notices-feed';
import { Badge } from '@/components/ui/badge';
import {
  Button,
  PRIMARY_ACTION_CLASS,
  SECONDARY_ACTION_CLASS,
} from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
import { Textarea } from '@/components/ui/textarea';
import { ToastBanner, useToastState } from '@/components/ui/toast';
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { formatDisplayDate, todayIsoDate } from '@/lib/dates/format';
import { hasAnyRole } from '@/lib/portals';
import { cn } from '@/lib/utils';

const STATUS_OPTIONS = [
  { value: 'PUBLISHED', label: 'Published', badgeVariant: 'success' },
  { value: 'DRAFT', label: 'Draft', badgeVariant: 'warning' },
  { value: 'ARCHIVED', label: 'Archived', badgeVariant: 'default' },
];

const AUDIENCE_OPTIONS = [
  { value: 'ALL', label: 'All' },
  { value: 'STUDENTS', label: 'Students' },
  { value: 'PARENTS', label: 'Parents' },
  { value: 'TEACHERS', label: 'Teachers' },
  { value: 'ADMINS', label: 'Admins' },
];

const STATUS_META = Object.fromEntries(STATUS_OPTIONS.map((item) => [item.value, item]));
const AUDIENCE_META = Object.fromEntries(AUDIENCE_OPTIONS.map((item) => [item.value, item]));

const FORM_FOOTER =
  'flex flex-col-reverse gap-2 border-t border-fk-border pt-4 sm:flex-row sm:items-center sm:justify-between';

function getStatusMeta(status) {
  return STATUS_META[status] || { value: status || 'DRAFT', label: status || '—', badgeVariant: 'default' };
}

function getAudienceLabel(audience) {
  return AUDIENCE_META[audience]?.label || audience || '—';
}

function NoticeFormDialog({ mode, item, onClose, onSaved, onDeleted }) {
  const isEdit = mode === 'edit' && Boolean(item);

  const [title, setTitle] = useState(isEdit ? item.title || '' : '');
  const [body, setBody] = useState(isEdit ? item.body || '' : '');
  const [category, setCategory] = useState(isEdit ? item.category || 'GENERAL' : 'GENERAL');
  const [audience, setAudience] = useState(isEdit ? item.audience || 'ALL' : 'ALL');
  const [status, setStatus] = useState(isEdit ? item.status || 'DRAFT' : 'PUBLISHED');
  const [expiresAt, setExpiresAt] = useState(isEdit ? item.expiresAt || '' : '');
  const [isPinned, setIsPinned] = useState(isEdit ? Boolean(item.isPinned) : false);
  const [validationMsg, setValidationMsg] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const createApi = useApiSubmit('POST');
  const patchApi = useApiSubmit('PATCH');
  const deleteApi = useApiSubmit('DELETE');
  const isBusy = createApi.loading || patchApi.loading || deleteApi.loading;

  async function handleSubmit(event) {
    event.preventDefault();
    setValidationMsg('');

    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();
    const normalizedExpiry = expiresAt.trim() || null;

    if (trimmedTitle.length < 2) {
      setValidationMsg('Title must be at least 2 characters.');
      return;
    }
    if (trimmedBody.length < 2) {
      setValidationMsg('Body must be at least 2 characters.');
      return;
    }

    if (!isEdit) {
      try {
        await createApi.submit('/api/v1/notices', {
          title: trimmedTitle,
          body: trimmedBody,
          category,
          audience,
          isPinned,
          status,
          expiresAt: normalizedExpiry,
        });
        onSaved?.(
          status === 'PUBLISHED'
            ? `Published notice "${trimmedTitle}".`
            : `Saved notice "${trimmedTitle}" as ${getStatusMeta(status).label}.`
        );
        onClose();
      } catch {
        /* error shown inline */
      }
      return;
    }

    const patchPayload = {};
    if (trimmedTitle !== item.title) patchPayload.title = trimmedTitle;
    if (trimmedBody !== item.body) patchPayload.body = trimmedBody;
    if (category !== item.category) patchPayload.category = category;
    if (audience !== item.audience) patchPayload.audience = audience;
    if (status !== item.status) patchPayload.status = status;
    if (isPinned !== Boolean(item.isPinned)) patchPayload.isPinned = isPinned;
    if (normalizedExpiry !== (item.expiresAt || null)) patchPayload.expiresAt = normalizedExpiry;

    if (Object.keys(patchPayload).length === 0) {
      setValidationMsg('No changes made.');
      return;
    }

    try {
      await patchApi.submit(`/api/v1/notices/${item.id}`, patchPayload);
      onSaved?.(`Updated notice "${trimmedTitle}".`);
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  async function handleConfirmDelete() {
    if (!isEdit) return;
    setValidationMsg('');
    try {
      await deleteApi.submit(`/api/v1/notices/${item.id}`);
      onDeleted?.(`Deleted notice "${item.title}".`);
      onClose();
    } catch {
      /* error shown inline */
    }
  }

  const inlineError = validationMsg || createApi.errorMsg || patchApi.errorMsg || deleteApi.errorMsg;

  return (
    <Dialog
      open
      onClose={isBusy ? undefined : onClose}
      title={isEdit ? 'Edit Notice' : 'Create Notice'}
      titleClassName="text-base"
      description={
        isEdit
          ? 'Update the announcement content, audience, visibility, or pin status.'
          : 'Publish an announcement to all portals or target a specific audience.'
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {inlineError ? <ErrorBanner title="Action could not be completed" message={inlineError} /> : null}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="notice-title" required>
              Title
            </Label>
            <span className="text-[11px] tabular-nums text-fk-muted">{title.length}/160</span>
          </div>
          <Input
            id="notice-title"
            value={title}
            onChange={(event) => {
              setValidationMsg('');
              setTitle(event.target.value);
            }}
            minLength={2}
            maxLength={160}
            required
            placeholder="e.g. Unit Test 2 Schedule Announced"
            disabled={isBusy}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="notice-body" required>
              Notice Body
            </Label>
            <span className="text-[11px] tabular-nums text-fk-muted">{body.length}/4000</span>
          </div>
          <Textarea
            id="notice-body"
            rows={5}
            value={body}
            onChange={(event) => {
              setValidationMsg('');
              setBody(event.target.value);
            }}
            minLength={2}
            maxLength={4000}
            required
            placeholder="Write the full announcement details…"
            disabled={isBusy}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="notice-category">Category</Label>
            <Select
              id="notice-category"
              value={category}
              onChange={(event) => {
                setValidationMsg('');
                setCategory(event.target.value);
              }}
              disabled={isBusy}
            >
              {NOTICE_CATEGORY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="notice-audience">Audience</Label>
            <Select
              id="notice-audience"
              value={audience}
              onChange={(event) => {
                setValidationMsg('');
                setAudience(event.target.value);
              }}
              disabled={isBusy}
            >
              {AUDIENCE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="notice-status">Status</Label>
            <Select
              id="notice-status"
              value={status}
              onChange={(event) => {
                setValidationMsg('');
                setStatus(event.target.value);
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
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:items-end">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="notice-expires-at">Expires On (Optional)</Label>
              {expiresAt ? (
                <button
                  type="button"
                  onClick={() => {
                    setValidationMsg('');
                    setExpiresAt('');
                  }}
                  disabled={isBusy}
                  className="text-xs font-medium text-fk-blue hover:underline disabled:opacity-50"
                >
                  Clear date
                </button>
              ) : null}
            </div>
            <Input
              id="notice-expires-at"
              type="date"
              value={expiresAt}
              onChange={(event) => {
                setValidationMsg('');
                setExpiresAt(event.target.value);
              }}
              placeholder="No expiry"
              disabled={isBusy}
            />
          </div>

          <label
            htmlFor="notice-is-pinned"
            className="flex min-h-[40px] cursor-pointer items-center gap-2.5 rounded-lg border border-fk-border bg-fk-canvas/50 px-3 py-2 text-sm text-fk-ink"
          >
            <input
              id="notice-is-pinned"
              type="checkbox"
              checked={isPinned}
              onChange={(event) => {
                setValidationMsg('');
                setIsPinned(event.target.checked);
              }}
              disabled={isBusy}
              className="h-4 w-4 rounded border-input-border text-fk-blue focus:ring-fk-gold"
            />
            <span className="font-medium">Pin to top</span>
          </label>
        </div>

        {isEdit && confirmingDelete ? (
          <div
            role="alert"
            className="space-y-3 rounded-xl border border-fk-danger bg-fk-danger/10 p-3.5 text-xs text-fk-danger"
          >
            <p className="font-semibold">
              Delete notice &ldquo;{item.title}&rdquo;? This cannot be undone.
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
            {isEdit && !confirmingDelete ? (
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
                Delete Notice
              </Button>
            ) : null}
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={onClose} disabled={isBusy}>
              Cancel
            </Button>
            <Button type="submit" disabled={isBusy}>
              {createApi.loading || patchApi.loading
                ? 'Saving…'
                : isEdit
                  ? 'Save Changes'
                  : status === 'PUBLISHED'
                    ? 'Publish Notice'
                    : 'Save Notice'}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}

export default function AdminNoticesPage() {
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
  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';

  const [statusFilter, setStatusFilter] = useState('');
  const [audienceFilter, setAudienceFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [dialogState, setDialogState] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const { toast, showToast, clearToast } = useToastState();
  const deleteRowApi = useApiSubmit('DELETE');

  const list = usePaginatedList(isAuthorized ? '/api/v1/notices' : null, {
    search: true,
    pageSize: 20,
    filters: {
      status: statusFilter,
      audience: audienceFilter,
      category: categoryFilter,
      includeExpired: 'true',
    },
  });

  const notices = list.data;
  const counts = list.meta?.counts || {};
  const todayIst = todayIsoDate();
  const dropdownFilterCount =
    (statusFilter ? 1 : 0) + (audienceFilter ? 1 : 0) + (categoryFilter ? 1 : 0);
  const activeFilterCount = dropdownFilterCount + (list.searchInput.trim() ? 1 : 0);

  const statItems = [
    { label: 'Total', value: counts.total ?? 0, color: 'ink' },
    { label: 'Published', value: counts.published ?? 0, color: 'green' },
    { label: 'Draft', value: counts.draft ?? 0, color: 'gold' },
    { label: 'Pinned', value: counts.pinned ?? 0, color: 'blue' },
  ];

  function handleClearFilters() {
    setStatusFilter('');
    setAudienceFilter('');
    setCategoryFilter('');
    list.setSearchInput('');
  }

  function handleSaved(message) {
    showToast({ variant: 'success', title: 'Saved', message });
    list.reload();
  }

  function handleDeleted(message) {
    setConfirmDeleteId(null);
    showToast({ variant: 'success', title: 'Deleted', message });
    list.reload();
  }

  async function handleInlineDelete(notice) {
    try {
      await deleteRowApi.submit(`/api/v1/notices/${notice.id}`);
      handleDeleted(`Deleted notice "${notice.title}".`);
    } catch (err) {
      setConfirmDeleteId(null);
      showToast({
        variant: 'error',
        title: 'Delete failed',
        message: err?.message || 'Unable to delete notice.',
      });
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
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Notices"
      activePath="/admin/notices"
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
        restrictedMessage="Administrator privileges are required to manage notices."
      >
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
            title="Notices"
            description="Create, publish, pin, and target announcements across portals."
            actions={
              <>
                <button
                  type="button"
                  onClick={list.reload}
                  disabled={list.loading}
                  className={cn(SECONDARY_ACTION_CLASS, 'disabled:opacity-50')}
                >
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => setDialogState({ mode: 'create', item: null })}
                  className={PRIMARY_ACTION_CLASS}
                >
                  <PlusIcon className="h-4 w-4" />
                  <span>New Notice</span>
                </button>
              </>
            }
          />

          <StatStrip items={statItems} />

          <Card className="min-w-0">
            <ListControls
              filters={
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setMobileFiltersOpen((open) => !open)}
                    className="w-full justify-between max-sm:min-h-[44px] sm:hidden"
                    aria-expanded={mobileFiltersOpen}
                  >
                    <span>Filters{dropdownFilterCount > 0 ? ` (${dropdownFilterCount})` : ''}</span>
                    <span className="text-xs text-fk-muted">{mobileFiltersOpen ? 'Hide' : 'Show'}</span>
                  </Button>
                  <div
                    className={cn(
                      'grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center',
                      mobileFiltersOpen ? 'grid' : 'hidden sm:flex'
                    )}
                  >
                    <Select
                      value={statusFilter}
                      onChange={(event) => setStatusFilter(event.target.value)}
                      className="w-full sm:h-9 sm:w-36"
                      aria-label="Filter by status"
                    >
                      <option value="">All Statuses</option>
                      {STATUS_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                    <Select
                      value={audienceFilter}
                      onChange={(event) => setAudienceFilter(event.target.value)}
                      className="w-full sm:h-9 sm:w-36"
                      aria-label="Filter by audience"
                    >
                      <option value="">All Audiences</option>
                      {AUDIENCE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                    <Select
                      value={categoryFilter}
                      onChange={(event) => setCategoryFilter(event.target.value)}
                      className="w-full sm:h-9 sm:w-36"
                      aria-label="Filter by category"
                    >
                      <option value="">All Categories</option>
                      {NOTICE_CATEGORY_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                </>
              }
              searchInput={list.searchInput}
              onSearchChange={list.setSearchInput}
              searchPlaceholder="Search notice title or content…"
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
                <LoadingSkeleton variant="table" rows={6} columns={8} />
              ) : list.errorMsg ? (
                <div className="p-4">
                  <ErrorBanner
                    title="Could not load notices"
                    message={list.errorMsg}
                    onRetry={list.reload}
                  />
                </div>
              ) : notices.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    variant="plain"
                    title="No notices found"
                    description={
                      activeFilterCount > 0
                        ? 'Try clearing your search or filters.'
                        : 'Create your first announcement to share updates with students, parents, and teachers.'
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
                          <TableHead>Notice</TableHead>
                          <TableHead>Category</TableHead>
                          <TableHead>Audience</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Published</TableHead>
                          <TableHead>Expires</TableHead>
                          <TableHead className="text-right">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {notices.map((notice, i) => {
                          const categoryMeta = getNoticeCategoryMeta(notice.category);
                          const statusMeta = getStatusMeta(notice.status);
                          const isExpired = Boolean(notice.expiresAt && notice.expiresAt < todayIst);
                          const isConfirming = confirmDeleteId === notice.id;

                          return (
                            <TableRow key={notice.id}>
                              <TableCell className="w-14 pl-4 pr-2 text-fk-muted tabular-nums">
                                {(list.page - 1) * list.pageSize + i + 1}
                              </TableCell>
                              <TableCell className="min-w-[220px] max-w-[360px] whitespace-normal">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {notice.isPinned ? (
                                    <Badge variant="warning" className="gap-1">
                                      <PinGlyph className="h-3 w-3" />
                                      <span>Pinned</span>
                                    </Badge>
                                  ) : null}
                                  <span className="break-words font-semibold text-fk-ink">
                                    {notice.title}
                                  </span>
                                </div>
                                <p className="mt-0.5 line-clamp-1 break-words text-[11px] text-fk-muted">
                                  {notice.body}
                                </p>
                              </TableCell>
                              <TableCell>
                                <Badge variant={categoryMeta.badgeVariant}>{categoryMeta.label}</Badge>
                              </TableCell>
                              <TableCell>{getAudienceLabel(notice.audience)}</TableCell>
                              <TableCell>
                                <Badge variant={statusMeta.badgeVariant}>{statusMeta.label}</Badge>
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-fk-muted">
                                {notice.publishedAt ? formatNoticeDate(notice.publishedAt) : '—'}
                              </TableCell>
                              <TableCell className="whitespace-nowrap text-fk-muted">
                                {notice.expiresAt ? (
                                  <span className={isExpired ? 'text-fk-danger' : 'text-fk-muted'}>
                                    {formatDisplayDate(notice.expiresAt)}
                                    {isExpired ? ' (Expired)' : ''}
                                  </span>
                                ) : (
                                  '—'
                                )}
                              </TableCell>
                              <TableCell className="text-right">
                                {isConfirming ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() => setConfirmDeleteId(null)}
                                      disabled={deleteRowApi.loading}
                                    >
                                      Cancel
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="destructive"
                                      size="sm"
                                      onClick={() => handleInlineDelete(notice)}
                                      disabled={deleteRowApi.loading}
                                    >
                                      {deleteRowApi.loading ? 'Deleting…' : 'Confirm'}
                                    </Button>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center gap-1.5">
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() => setDialogState({ mode: 'edit', item: notice })}
                                    >
                                      Edit
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => setConfirmDeleteId(notice.id)}
                                      className="text-fk-danger hover:bg-fk-danger/10 hover:text-fk-danger"
                                    >
                                      Delete
                                    </Button>
                                  </div>
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  <ul className={cn('space-y-2.5 p-3.5 transition-opacity duration-150 sm:p-4 lg:hidden', list.isRefreshing && 'opacity-60')}>
                    {notices.map((notice) => {
                      const categoryMeta = getNoticeCategoryMeta(notice.category);
                      const statusMeta = getStatusMeta(notice.status);
                      const isExpired = Boolean(notice.expiresAt && notice.expiresAt < todayIst);
                      const isConfirming = confirmDeleteId === notice.id;

                      return (
                        <li
                          key={notice.id}
                          className="sms-cv-row space-y-2.5 rounded-xl border border-line bg-cream/40 px-3.5 py-3 transition-colors hover:border-navy/30 hover:bg-cream-2"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            {notice.isPinned ? (
                              <Badge variant="warning" className="gap-1">
                                <PinGlyph className="h-3 w-3" />
                                <span>Pinned</span>
                              </Badge>
                            ) : null}
                            <Badge variant={categoryMeta.badgeVariant}>{categoryMeta.label}</Badge>
                            <Badge variant={statusMeta.badgeVariant}>{statusMeta.label}</Badge>
                          </div>

                          <div className="min-w-0 space-y-1">
                            <p className="break-words text-sm font-semibold text-navy">
                              {notice.title}
                            </p>
                            <p className="line-clamp-2 break-words text-xs text-fk-muted">
                              {notice.body}
                            </p>
                            <p className="text-xs text-fk-muted">
                              Audience: {getAudienceLabel(notice.audience)} ·{' '}
                              {notice.publishedAt
                                ? `Published ${formatNoticeDate(notice.publishedAt)}`
                                : 'Unpublished'}
                              {notice.expiresAt ? (
                                <span className={isExpired ? ' text-fk-danger' : ''}>
                                  {' '}
                                  · Expires {formatDisplayDate(notice.expiresAt)}
                                  {isExpired ? ' (Expired)' : ''}
                                </span>
                              ) : null}
                            </p>
                          </div>

                          {isConfirming ? (
                            <div
                              role="alert"
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-fk-danger bg-fk-danger/10 px-3 py-2 text-xs text-fk-danger"
                            >
                              <span className="font-semibold">Delete this notice?</span>
                              <div className="flex items-center gap-2">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="max-sm:min-h-[44px]"
                                  onClick={() => setConfirmDeleteId(null)}
                                  disabled={deleteRowApi.loading}
                                >
                                  Cancel
                                </Button>
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="sm"
                                  className="max-sm:min-h-[44px]"
                                  onClick={() => handleInlineDelete(notice)}
                                  disabled={deleteRowApi.loading}
                                >
                                  {deleteRowApi.loading ? 'Deleting…' : 'Confirm'}
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setDialogState({ mode: 'edit', item: notice })}
                                className="flex-1 max-sm:min-h-[44px]"
                              >
                                Edit
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setConfirmDeleteId(notice.id)}
                                className="flex-1 text-fk-danger hover:bg-fk-danger/10 hover:text-fk-danger max-sm:min-h-[44px]"
                              >
                                Delete
                              </Button>
                            </div>
                          )}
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

        {dialogState ? (
          <NoticeFormDialog
            key={dialogState.mode === 'edit' ? dialogState.item?.id : 'create'}
            mode={dialogState.mode}
            item={dialogState.item}
            onClose={() => setDialogState(null)}
            onSaved={handleSaved}
            onDeleted={handleDeleted}
          />
        ) : null}
      </PortalRoleGuard>
    </PortalShell>
  );
}
