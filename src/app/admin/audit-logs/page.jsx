'use client';

import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/data-display/empty-state';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatCard } from '@/components/data-display/stat-card';
import { ListControls } from '@/components/layout/list-controls';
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
import { useApiSubmit } from '@/lib/auth/use-api-submit';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
import { useSession } from '@/lib/auth/use-session';
import { apiFetch } from '@/lib/http/api-client';
import { hasAnyRole } from '@/lib/portals';

const AUDIT_ACTIONS = [
  'CREATE',
  'UPDATE',
  'DELETE',
  'CORRECTION',
  'ALLOCATION',
  'REVERSAL',
  'REVOKE',
  'UNLINK',
];

const ENTITY_TYPES = [
  'USER',
  'SESSION',
  'INSTITUTE_SETTINGS',
  'STUDENT',
  'STUDENT_LIFECYCLE',
  'ENROLLMENT',
  'ENROLLMENT_PROMOTION',
  'PARENT_PROFILE',
  'PARENT_STUDENT',
  'FILE_OBJECT',
  'TEACHER_PROFILE',
  'TEACHER_ASSIGNMENT',
  'ACADEMIC_SESSION',
  'CLASS',
  'SUBJECT',
  'CLASS_SUBJECT',
  'DAILY_ATTENDANCE',
  'PERIOD_ATTENDANCE',
  'ATTENDANCE_CORRECTION',
  'EXAMINATION',
  'EXAM_SUBJECT',
  'EXAM_MARK',
  'GRADING_SCALE',
  'PERFORMANCE_RECORD',
  'ROOM',
  'TIMETABLE_SLOT',
  'ACADEMIC_CALENDAR',
  'FEE_COMPONENT',
  'FEE_STRUCTURE',
  'STUDENT_FEE_ASSIGNMENT',
  'INVOICE',
  'PAYMENT',
  'PAYMENT_ALLOCATION',
  'FEE_ADJUSTMENT',
  'PAYMENT_REVERSAL',
];

const ACTION_VARIANT = {
  DELETE: 'danger',
  REVOKE: 'danger',
  UNLINK: 'warning',
  REVERSAL: 'warning',
  ALLOCATION: 'info',
  CORRECTION: 'warning',
  CREATE: 'success',
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseJsonValue(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function formatJsonDisplay(parsed) {
  if (parsed === null || parsed === undefined) return '—';
  if (typeof parsed === 'string') return parsed;
  try {
    return JSON.stringify(parsed, null, 2);
  } catch {
    return String(parsed);
  }
}

function AuditDetailDialog({ log, open, onClose }) {
  if (!log) return null;
  const oldParsed = parseJsonValue(log.oldValues);
  const newParsed = parseJsonValue(log.newValues);

  const oldObj = oldParsed && typeof oldParsed === 'object' && !Array.isArray(oldParsed) ? oldParsed : null;
  const newObj = newParsed && typeof newParsed === 'object' && !Array.isArray(newParsed) ? newParsed : null;
  const diffKeys =
    oldObj && newObj
      ? Array.from(new Set([...Object.keys(oldObj), ...Object.keys(newObj)])).filter(
          (k) => JSON.stringify(oldObj[k]) !== JSON.stringify(newObj[k])
        )
      : [];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Audit Event Details"
      description={`${log.action} on ${log.entityType}`}
      className="max-w-2xl"
    >
      <div className="space-y-4 text-sm">
        <div className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-2 dark:border-slate-700">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Timestamp</p>
            <p className="mt-0.5 font-mono text-xs text-slate-800 dark:text-slate-200">
              {log.createdAt || '—'}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Action</p>
            <Badge variant={ACTION_VARIANT[log.action] || 'default'} className="mt-0.5">
              {log.action}
            </Badge>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Entity Type</p>
            <p className="mt-0.5 font-medium text-slate-800 dark:text-slate-200">{log.entityType}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Entity ID</p>
            <p className="mt-0.5 break-all font-mono text-xs text-slate-800 dark:text-slate-200">{log.entityId}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Actor User ID</p>
            <p className="mt-0.5 break-all font-mono text-xs text-slate-800 dark:text-slate-200">
              {log.actorUserId || 'System'}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">IP Address</p>
            <p className="mt-0.5 font-mono text-xs text-slate-800 dark:text-slate-200">
              {log.ipAddress || '—'}
            </p>
          </div>
          <div className="sm:col-span-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Request ID</p>
            <p className="mt-0.5 break-all font-mono text-xs text-slate-800 dark:text-slate-200">
              {log.requestId || '—'}
            </p>
          </div>
        </div>

        {diffKeys.length > 0 ? (
          <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 dark:border-blue-800 dark:bg-blue-950/40">
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-800 dark:text-blue-300">
              Changed Fields ({diffKeys.length})
            </p>
            <div className="mt-2 space-y-1.5 text-xs">
              {diffKeys.map((key) => (
                <div key={key} className="grid grid-cols-3 gap-2 font-mono">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{key}</span>
                  <span className="truncate text-rose-700 dark:text-rose-300">
                    - {JSON.stringify(oldObj[key] ?? null)}
                  </span>
                  <span className="truncate text-emerald-700 dark:text-emerald-300">
                    + {JSON.stringify(newObj[key] ?? null)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Old Values</p>
            <pre className="max-h-56 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {formatJsonDisplay(oldParsed)}
            </pre>
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-500">New Values</p>
            <pre className="max-h-56 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {formatJsonDisplay(newParsed)}
            </pre>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Close</Button>
        </div>
      </div>
    </Dialog>
  );
}

export default function AdminAuditLogsPage() {
  const {
    sessionData,
    loading,
    errorMsg,
    switchingPortal,
    handleRetry,
    handleLogout,
    switchPortal,
  } = useSession({ portalKey: 'super_admin' });
  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);

  const [actorInput, setActorInput] = useState('');
  const [requestInput, setRequestInput] = useState('');
  const [filters, setFilters] = useState({
    action: '',
    entityType: '',
    actorUserId: '',
    requestId: '',
    fromDate: '',
    toDate: '',
  });

  const actorValid = !actorInput.trim() || UUID_REGEX.test(actorInput.trim());

  const list = usePaginatedList(isSuperAdmin ? '/api/v1/admin/audit/logs' : null, {
    pageSize: 25,
    filters,
  });
  const logs = list.data;

  const [outboxState, setOutboxState] = useState({
    loading: true,
    errorMsg: '',
    summary: null,
    domains: [],
  });
  const [outboxTick, setOutboxTick] = useState(0);
  const [reconcileSummary, setReconcileSummary] = useState(null);
  const { submit: runReconcile, loading: reconciling, errorMsg: reconcileError } = useApiSubmit('POST');
  const [inspectLog, setInspectLog] = useState(null);

  function loadOutbox() {
    setOutboxState((prev) => ({ ...prev, loading: true, errorMsg: '' }));
    setOutboxTick((t) => t + 1);
  }

  useEffect(() => {
    if (!isSuperAdmin) return undefined;
    let cancelled = false;
    apiFetch('/api/v1/admin/audit/outbox')
      .then((res) => {
        if (cancelled) return;
        const data = res?.data ?? {};
        setOutboxState({
          loading: false,
          errorMsg: '',
          summary: data.summary ?? null,
          domains: Array.isArray(data.domains) ? data.domains : [],
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setOutboxState({
          loading: false,
          errorMsg: err?.message || 'Unable to load outbox status.',
          summary: null,
          domains: [],
        });
      });
    return () => {
      cancelled = true;
    };
  }, [isSuperAdmin, outboxTick]);

  async function handleReconcile(targetDomains) {
    setReconcileSummary(null);
    try {
      const body = targetDomains ? { domains: targetDomains, batchSize: 50 } : { batchSize: 50 };
      const res = await runReconcile('/api/v1/admin/audit/reconcile', body);
      setReconcileSummary(res?.data ?? null);
      loadOutbox();
      list.reload();
    } catch {
      /* error shown inline */
    }
  }

  function applyActorAndRequestFilters(event) {
    event.preventDefault();
    const trimmedActor = actorInput.trim();
    if (trimmedActor && !UUID_REGEX.test(trimmedActor)) {
      return;
    }
    setFilters((f) => ({
      ...f,
      actorUserId: trimmedActor,
      requestId: requestInput.trim(),
    }));
  }

  function resetAllFilters() {
    setActorInput('');
    setRequestInput('');
    setFilters({
      action: '',
      entityType: '',
      actorUserId: '',
      requestId: '',
      fromDate: '',
      toDate: '',
    });
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <LoadingSkeleton rows={4} />
      </main>
    );
  }

  if (errorMsg || !sessionData) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
        <ErrorBanner
          title="Session check failed"
          message={errorMsg || 'Please sign in again.'}
          onRetry={handleRetry}
        />
      </main>
    );
  }

  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';
  const totalPending = outboxState.summary?.totalPending ?? 0;
  const totalFailed = outboxState.summary?.totalFailed ?? 0;
  const totalDelivered = outboxState.summary?.totalDelivered ?? 0;

  return (
    <PortalShell
      roleName={adminRole}
      roleLabel={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
      pageTitle="Audit Logs"
      activePath="/admin/audit-logs"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
      assignedRoles={sessionData.assignedRoles}
      activeRole={sessionData.activeRole}
      onSwitchPortal={switchPortal}
      switchingPortal={switchingPortal}
    >
      <PortalRoleGuard
        sessionData={sessionData}
        allowedRoles={['SUPER_ADMIN']}
        targetPortalKey="super_admin"
        targetPortalLabel="Super Admin"
        onSwitchPortal={switchPortal}
        switchingPortal={switchingPortal}
        restrictedMessage="Audit logs and outbox reconciliation are restricted to Super Admins."
      >
        <div className="space-y-3.5 sm:space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <SectionHeader
              title="Audit Logs & Outbox Reconciliation"
              description="Immutable DB_AUDIT activity trail and domain outbox delivery controls (Super Admin only)."
              className="mb-0 hidden flex-1 border-b-0 pb-0 sm:flex"
            />
            <Button onClick={() => handleReconcile()} disabled={reconciling} className="shrink-0">
              {reconciling ? 'Reconciling…' : 'Reconcile All Outboxes'}
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
            <StatCard title="Central Audit Events" value={list.loading ? '—' : list.total} subtitle="In DB_AUDIT" />
            <StatCard
              title="Outbox Pending"
              value={outboxState.loading ? '—' : totalPending}
              subtitle="Awaiting delivery"
            />
            <StatCard
              title="Outbox Failed"
              value={outboxState.loading ? '—' : totalFailed}
              subtitle="Exceeded max attempts"
            />
            <StatCard
              title="Outbox Delivered"
              value={outboxState.loading ? '—' : totalDelivered}
              subtitle="Reconciled from domains"
            />
          </div>

          <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Domain Audit Outboxes</CardTitle>
                <CardDescription>
                  Critical mutations write atomically to domain outboxes before reconciliation into DB_AUDIT.
                </CardDescription>
              </div>
              <Button variant="outline" size="sm" onClick={loadOutbox} disabled={outboxState.loading}>
                Refresh Status
              </Button>
            </CardHeader>
            <CardContent className="space-y-3 px-3.5 py-3 sm:space-y-4 sm:px-5 sm:py-4">
              {reconcileError ? (
                <ErrorBanner title="Outbox reconciliation failed" message={reconcileError} />
              ) : null}
              {reconcileSummary ? (
                <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                  Reconciliation completed: attempted {reconcileSummary.totalAttempted}, delivered{' '}
                  {reconcileSummary.totalDelivered}, failed {reconcileSummary.totalFailed}.
                </p>
              ) : null}
              {outboxState.errorMsg ? (
                <ErrorBanner title="Could not load outbox status" message={outboxState.errorMsg} onRetry={loadOutbox} />
              ) : outboxState.loading ? (
                <LoadingSkeleton rows={2} />
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-4">
                  {outboxState.domains.map((d) => (
                    <div
                      key={d.domain}
                      className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700"
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                          {d.domain}
                        </span>
                        <Badge variant={d.failed > 0 ? 'danger' : d.pending > 0 ? 'warning' : 'success'}>
                          {d.failed > 0 ? `${d.failed} failed` : d.pending > 0 ? `${d.pending} pending` : 'Synced'}
                        </Badge>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Pending: {d.pending} · Delivered: {d.delivered} · Failed: {d.failed}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={reconciling || d.pending === 0}
                        onClick={() => handleReconcile([d.domain])}
                      >
                        Reconcile {d.domain.replace('DB_', '')}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="px-3.5 py-3 sm:px-5 sm:py-4">
              <CardTitle>Activity Trail</CardTitle>
              <CardDescription>Search and inspect redacted old/new change snapshots.</CardDescription>
            </CardHeader>
            <div className="space-y-3 border-b border-slate-100 px-4 py-3 dark:border-slate-700">
              <form onSubmit={applyActorAndRequestFilters} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <div className="space-y-1">
                  <Label htmlFor="al-action">Action</Label>
                  <Select
                    id="al-action"
                    value={filters.action}
                    onChange={(e) => setFilters((f) => ({ ...f, action: e.target.value }))}
                    className="h-9"
                  >
                    <option value="">All actions</option>
                    {AUDIT_ACTIONS.map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="al-entity">Entity Type</Label>
                  <Select
                    id="al-entity"
                    value={filters.entityType}
                    onChange={(e) => setFilters((f) => ({ ...f, entityType: e.target.value }))}
                    className="h-9"
                  >
                    <option value="">All entities</option>
                    {ENTITY_TYPES.map((et) => (
                      <option key={et} value={et}>{et}</option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="al-from">From Date</Label>
                  <Input
                    id="al-from"
                    type="date"
                    value={filters.fromDate}
                    onChange={(e) => setFilters((f) => ({ ...f, fromDate: e.target.value }))}
                    className="h-9"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="al-to">To Date</Label>
                  <Input
                    id="al-to"
                    type="date"
                    value={filters.toDate}
                    onChange={(e) => setFilters((f) => ({ ...f, toDate: e.target.value }))}
                    className="h-9"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="al-actor">Actor User UUID</Label>
                  <Input
                    id="al-actor"
                    value={actorInput}
                    onChange={(e) => setActorInput(e.target.value)}
                    placeholder="User UUID…"
                    hasError={!actorValid}
                    className="h-9 font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="al-req">Request ID</Label>
                  <Input
                    id="al-req"
                    value={requestInput}
                    onChange={(e) => setRequestInput(e.target.value)}
                    placeholder="req_…"
                    className="h-9 font-mono text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2 lg:col-span-6">
                  {!actorValid ? (
                    <span className="text-xs text-rose-600 dark:text-rose-400">
                      Actor filter must be a valid UUID.
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      Click Apply to search by Actor UUID or Request ID.
                    </span>
                  )}
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={resetAllFilters}>
                      Reset
                    </Button>
                    <Button type="submit" size="sm" disabled={!actorValid}>
                      Apply Search
                    </Button>
                  </div>
                </div>
              </form>
            </div>

            <ListControls
              page={list.page}
              totalPages={list.totalPages}
              total={list.total}
              pageSize={list.pageSize}
              onPageChange={list.setPage}
              loading={list.loading}
            />

            <CardContent className="p-0">
              {list.loading ? (
                <div className="p-4"><LoadingSkeleton rows={4} /></div>
              ) : list.errorMsg ? (
                <div className="p-4">
                  <ErrorBanner title="Could not load audit logs" message={list.errorMsg} onRetry={list.reload} />
                </div>
              ) : logs.length === 0 ? (
                <div className="p-4">
                  <EmptyState
                    title="No audit events"
                    description="No matching audit events found in DB_AUDIT. Try reconciling pending domain outboxes above."
                  />
                </div>
              ) : (
                <div className="w-full overflow-x-auto">
                  <table className="w-full min-w-full border-collapse text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-3">When</th>
                        <th className="px-4 py-3">Action</th>
                        <th className="px-4 py-3">Entity</th>
                        <th className="px-4 py-3">Entity ID</th>
                        <th className="px-4 py-3">Actor</th>
                        <th className="px-4 py-3">IP</th>
                        <th className="px-4 py-3">Request</th>
                        <th className="px-4 py-3 text-right">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                      {logs.map((log) => (
                        <tr key={log.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                          <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                            {log.createdAt ? log.createdAt.slice(0, 19).replace('T', ' ') : '—'}
                          </td>
                          <td className="px-4 py-3">
                            <Badge variant={ACTION_VARIANT[log.action] || 'default'}>{log.action}</Badge>
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{log.entityType}</td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                            {log.entityId ? `${log.entityId.slice(0, 8)}…` : '—'}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                            {log.actorUserId ? `${log.actorUserId.slice(0, 8)}…` : '—'}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                            {log.ipAddress || '—'}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                            {log.requestId || '—'}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button variant="outline" size="sm" onClick={() => setInspectLog(log)}>
                              Inspect Diff
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </PortalRoleGuard>

      <AuditDetailDialog
        log={inspectLog}
        open={Boolean(inspectLog)}
        onClose={() => setInspectLog(null)}
      />
    </PortalShell>
  );
}
