'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ErrorBanner } from '@/components/data-display/error-banner';
import { Button } from '@/components/ui/button';
import {
  getDashboardPathForRole,
  getPortalByKey,
  getPortalKeyForRole,
  hasAnyRole,
  hasAssignedRole,
  resolveRoleForPortal,
} from '@/lib/portals';

/**
 * Reusable portal role guard for authenticated role pages.
 *
 * Renders `children` when the current session satisfies `allowedRoles`,
 * otherwise renders an accessible access-restricted banner and (for multi-role
 * users whose assigned roles include an allowed role) a one-click Switch button.
 *
 * @param {{
 *   sessionData: { roles?: string[], assignedRoles?: string[] } | null | undefined,
 *   allowedRoles: string[],
 *   targetPortalKey?: string,
 *   targetPortalLabel?: string,
 *   onSwitchPortal?: (portalKey: string) => Promise<unknown>,
 *   switchingPortal?: boolean,
 *   restrictedTitle?: string,
 *   restrictedMessage?: string,
 *   children?: import('react').ReactNode,
 * }} props
 */
export function PortalRoleGuard({
  sessionData,
  allowedRoles = [],
  targetPortalKey,
  targetPortalLabel,
  onSwitchPortal,
  switchingPortal = false,
  restrictedTitle = 'Access restricted',
  restrictedMessage = 'You do not have permission to view this portal.',
  children,
}) {
  const router = useRouter();
  const [switchError, setSwitchError] = useState('');

  if (hasAnyRole(sessionData, allowedRoles)) {
    return children !== undefined ? <>{children}</> : null;
  }

  const assignedRoles = Array.isArray(sessionData?.assignedRoles)
    ? sessionData.assignedRoles
    : Array.isArray(sessionData?.roles)
      ? sessionData.roles
      : [];

  const matchingAssignedRole = allowedRoles.find((role) => assignedRoles.includes(role)) || null;
  const resolvedPortalKey =
    targetPortalKey || (matchingAssignedRole ? getPortalKeyForRole(matchingAssignedRole) : '');
  const resolvedPortalLabel =
    targetPortalLabel ||
    (resolvedPortalKey ? getPortalByKey(resolvedPortalKey)?.label : '') ||
    'Allowed';

  const canSwitchToTarget =
    hasAssignedRole(sessionData, allowedRoles) &&
    Boolean(resolvedPortalKey) &&
    typeof onSwitchPortal === 'function';

  async function handleSwitch() {
    if (!canSwitchToTarget) return;
    setSwitchError('');
    try {
      const nextSession = await onSwitchPortal(resolvedPortalKey);
      const targetRole =
        nextSession?.activeRole ??
        nextSession?.data?.activeRole ??
        resolveRoleForPortal(resolvedPortalKey, assignedRoles);
      if (targetRole && !allowedRoles.includes(targetRole)) {
        router.push(getDashboardPathForRole(targetRole));
      }
    } catch (err) {
      setSwitchError(err?.message || 'Unable to switch portal.');
    }
  }

  return (
    <div className="space-y-4">
      <ErrorBanner title={restrictedTitle} message={restrictedMessage} />
      {switchError ? <ErrorBanner title="Portal switch failed" message={switchError} /> : null}
      {canSwitchToTarget ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Your account holds access to the <span className="font-semibold text-slate-900 dark:text-slate-100">{resolvedPortalLabel}</span> portal.
          </p>
          <Button type="button" onClick={handleSwitch} disabled={switchingPortal}>
            {switchingPortal ? 'Switching…' : `Switch to ${resolvedPortalLabel} Portal`}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
