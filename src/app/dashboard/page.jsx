'use client';

import Link from 'next/link';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { LoadingSkeleton } from '@/components/data-display/loading-skeleton';
import { StatStrip } from '@/components/data-display/stat-strip';
import { PortalShell } from '@/components/layout/portal-shell';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PortalIcon } from '@/components/ui/icons';
import { useSession } from '@/lib/auth/use-session';
import {
  getAvailablePortalsForRoles,
  getDashboardPathForRole,
  getPortalByKey,
  getPortalKeyForRole,
  resolveRoleForPortal,
} from '@/lib/portals';

export default function AuthenticatedDashboardPage() {
  const { sessionData, loading, errorMsg, handleRetry, handleLogout } = useSession();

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
        <div className="space-y-4">
          <ErrorBanner
            title="Session check failed"
            message={errorMsg || 'Please sign in again.'}
            onRetry={handleRetry}
          />
          <div>
            <Link href="/login" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              Go to sign in
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const assignedRoles = Array.isArray(sessionData.assignedRoles)
    ? sessionData.assignedRoles
    : Array.isArray(sessionData.roles)
      ? sessionData.roles
      : [];
  const activeRole = sessionData.activeRole ?? null;
  const activePortalKey = getPortalKeyForRole(activeRole);
  const activePortal = getPortalByKey(activePortalKey);
  const availablePortals = getAvailablePortalsForRoles(assignedRoles);

  return (
    <PortalShell
      roleName={activeRole || ''}
      roleLabel={activePortal?.label ?? (activeRole ? activeRole.replace(/_/g, ' ') : 'Workspace')}
      pageTitle="Authenticated Workspace"
      activePath="/dashboard"
      userLabel={sessionData.user.phoneNormalized}
      onLogout={handleLogout}
    >
      <div className="space-y-6">
        <StatStrip
          items={[
            { label: 'Phone', value: sessionData.user.phoneNormalized, color: 'blue' },
            { label: 'Active Portal', value: activePortal?.label ?? (activeRole ? activeRole.replace(/_/g, ' ') : 'None selected'), color: 'ink' },
            { label: 'Roles', value: String(assignedRoles.length), color: 'ink' },
            { label: 'Portals', value: String(availablePortals.length), color: 'blue' },
            { label: 'Session', value: 'Active', color: 'green' },
          ]}
        />

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <CardTitle className="font-serif text-lg font-bold text-navy">Available Portals</CardTitle>
                <CardDescription>Open any portal assigned to your account.</CardDescription>
              </div>
              {!activeRole ? (
                <Button variant="outline" size="sm" onClick={handleLogout} className="shrink-0">
                  Sign out
                </Button>
              ) : null}
            </div>
          </CardHeader>
          <CardContent className="space-y-5 text-sm text-fk-muted ">
            <div className="grid gap-4 sm:grid-cols-3 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-fk-muted ">Student ID</span>
                <span className="font-medium text-fk-ink ">
                  {sessionData.profiles?.studentId ?? 'none'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-fk-muted ">Teacher ID</span>
                <span className="font-medium text-fk-ink ">
                  {sessionData.profiles?.teacherProfileId ?? 'none'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-fk-muted ">Parent ID</span>
                <span className="font-medium text-fk-ink ">
                  {sessionData.profiles?.parentProfileId ?? 'none'}
                </span>
              </div>
            </div>

            {availablePortals.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {availablePortals.map((portal) => {
                  const isCurrent = activePortalKey === portal.key;
                  const targetRole = resolveRoleForPortal(portal.key, assignedRoles);
                  const targetPath = targetRole ? getDashboardPathForRole(targetRole) : '/dashboard';
                  return (
                    <div
                      key={portal.key}
                      className="flex flex-col justify-between gap-3 rounded-[16px] border border-fk-border bg-fk-surface p-4 shadow-sm transition-colors hover:border-gold/70"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-fk-blue/10 text-fk-blue">
                            <PortalIcon name={portal.icon} className="h-4 w-4" />
                          </span>
                          <div>
                            <p className="font-serif text-base font-semibold text-navy">
                              {portal.label}
                            </p>
                            <p className="text-xs text-fk-muted">
                              {portal.description}
                            </p>
                          </div>
                        </div>
                        {isCurrent ? <Badge variant="info">Active</Badge> : null}
                      </div>

                      <Link
                        href={targetPath}
                        className={buttonVariants({
                          size: 'sm',
                          variant: isCurrent ? 'outline' : 'default',
                        })}
                      >
                        {isCurrent ? `Continue to ${portal.label}` : `Open ${portal.label} Portal`}
                      </Link>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-fk-muted ">
                No role portals are currently assigned to your account. Contact an administrator.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </PortalShell>
  );
}