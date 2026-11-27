'use client';

import { useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { EmptyState } from '@/components/data-display/empty-state';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { SectionHeader } from '@/components/layout/SectionHeader';
import { StatCard } from '@/components/data-display/stat-card';
import { PortalShell } from '@/components/layout/portal-shell';
import { PortalRoleGuard } from '@/components/layout/portal-role-guard';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { ListControls } from '@/components/layout/list-controls';
import { useSession } from '@/lib/auth/use-session';
import { usePaginatedList } from '@/lib/auth/use-paginated-list';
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

const ACTION_VARIANT = {
  DELETE: 'danger',
  REVOKE: 'danger',
  REVERSAL: 'warning',
  ALLOCATION: 'info',
  CORRECTION: 'warning',
};

export default function AdminAuditLogsPage() {
  const { sessionData, loading, errorMsg, switchingPortal, handleRetry, handleLogout, switchPortal } = useSession({ portalKey: 'super_admin' });
  const isSuperAdmin = hasAnyRole(sessionData, ['SUPER_ADMIN']);
  const [filters, setFilters] = useState({ action: '', entityType: '' });
  const list = usePaginatedList(isSuperAdmin ? '/api/v1/admin/audit/logs' : null, { pageSize: 25, filters });
  const logs = list.data;

  if (loading) {
    return (
      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6">
        <LoadingSkeleton rows={4} />
      </main>
    );
  }

  if (errorMsg || !sessionData) {
    return (
      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-6">
        <ErrorBanner title="Session check failed" message={errorMsg || 'Please sign in again.'} onRetry={handleRetry} />
      </main>
    );
  }

  const adminRole = isSuperAdmin ? 'SUPER_ADMIN' : 'COACHING_ADMIN';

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
        restrictedMessage="Audit logs are restricted to Super Admins."
      >
        <div className="space-y-6">
        <SectionHeader title="Audit Logs" description="System activity trail across all modules (super admin only)." />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard title="Source" value="D1" subtitle="DB_AUDIT" />
          <StatCard title="Total Events" value={list.loading ? '—' : list.total} subtitle="All time" />
          <StatCard title="Loaded" value={list.loading ? '—' : logs.length} subtitle="On this page" />
          <StatCard title="Access" value="Super Admin" subtitle="Restricted" />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Activity Trail</CardTitle>
            <CardDescription>Recent create, update, revoke, and delete events.</CardDescription>
          </CardHeader>
          <ListControls
            filters={
              <>
                <Select
                  value={filters.action}
                  onChange={(e) => setFilters((f) => ({ ...f, action: e.target.value }))}
                  className="h-9 w-full sm:w-44"
                  aria-label="Filter by action"
                >
                  <option value="">All actions</option>
                  {AUDIT_ACTIONS.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </Select>
                <Select
                  value={filters.entityType}
                  onChange={(e) => setFilters((f) => ({ ...f, entityType: e.target.value }))}
                  className="h-9 w-full sm:w-44"
                  aria-label="Filter by entity type"
                >
                  <option value="">All entities</option>
                  <option value="STUDENT">Student</option>
                  <option value="ENROLLMENT">Enrollment</option>
                  <option value="INVOICE">Invoice</option>
                  <option value="PAYMENT">Payment</option>
                  <option value="USER">User</option>
                </Select>
              </>
            }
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
              <div className="p-4"><ErrorBanner title="Could not load audit logs" message={list.errorMsg} onRetry={list.reload} /></div>
            ) : logs.length === 0 ? (
              <div className="p-4"><EmptyState title="No audit events" description="Audit events will appear here once recorded and reconciled into DB_AUDIT." /></div>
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
                      <th className="px-4 py-3">Request</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                    {logs.map((log) => (
                      <tr key={log.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                          {log.createdAt ? log.createdAt.slice(0, 19).replace('T', ' ') : '—'}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={ACTION_VARIANT[log.action] || 'default'}>{log.action}</Badge>
                        </td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{log.entityType}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{log.entityId}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{log.actorUserId || '—'}</td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">{log.requestId || '—'}</td>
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
    </PortalShell>
  );
}