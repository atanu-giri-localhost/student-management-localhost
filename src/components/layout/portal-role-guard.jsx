'use client';

import { ErrorBanner } from '@/components/data-display/error-banner';
import { hasAnyRole } from '@/lib/portals';

/**
 * Reusable portal role guard for authenticated role pages.
 *
 * Renders `children` when the current session satisfies `allowedRoles`,
 * otherwise renders an accessible access-restricted banner.
 *
 * @param {{
 *   sessionData: { roles?: string[] } | null | undefined,
 *   allowedRoles: string[],
 *   restrictedTitle?: string,
 *   restrictedMessage?: string,
 *   children?: import('react').ReactNode,
 * }} props
 */
export function PortalRoleGuard({
  sessionData,
  allowedRoles = [],
  restrictedTitle = 'Access restricted',
  restrictedMessage = 'You do not have permission to view this portal.',
  children,
}) {
  if (hasAnyRole(sessionData, allowedRoles)) {
    return children !== undefined ? <>{children}</> : null;
  }

  return <ErrorBanner title={restrictedTitle} message={restrictedMessage} />;
}